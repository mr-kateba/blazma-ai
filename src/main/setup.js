'use strict';

// Drives first-run and every start: detect hardware -> ensure engine ->
// resolve model -> start llama-server (which downloads the model) -> ready.
// Publishes a single state object that the renderer renders.

const { lang } = require('./i18n');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { net } = require('electron');
const settings = require('./settings');
const models = require('./models');
const { detectNvidia, detectGpus } = require('./hardware/gpu');
const { ensureEngine, updateEngine, installedEngine } = require('./engine');
const external = require('./external');
const magnitude = require('./magnitude');
const { LlamaServer, isPortFree, pickPort, cleanupOrphan } = require('./server');
const { freeBytes } = require('./download');
const { toAppError, AppError } = require('./errors');

const NETWORK_RETRY_MS = 5000;
const SLEEP_CHECK_MS = 10000;
const DISK_MARGIN = 512 * 1024 * 1024;

class Setup extends EventEmitter {
  constructor() {
    super();
    this.server = new LlamaServer();
    this.proxy = new external.ExternalProxy();
    this.externalModels = []; // [{ kind, name }] from Ollama / LM Studio while one is the engine
    this.mag = new magnitude.MagnitudeServer(); // the Magnitude engine (magnitude.js), started only when used
    this.magnitudeModels = []; // Magnitude's downloaded models, shaped by magnitude.listModels
    this.mag.on('crashed', (log) => this.onMagnitudeCrash(log));
    this.nvidia = null;
    this.port = null;
    this.runId = 0;
    this.progressTimer = null;
    this.retryTimer = null;
    this.entry = null;
    this.state = {
      phase: 'detecting',
      hardware: null,
      models: [],
      recommendedId: null,
      modelId: null,
      engine: null,
      progress: null,
      error: null,
      vision: false,
      sleeping: false, // the model is unloaded after idle time (settings: idleUnloadMin)
    };

    this.server.on('state', (s) => this.onServerState(s));
    this.server.on('exit', (e) => this.onServerExit(e));
  }

  snapshot() {
    return JSON.parse(JSON.stringify(this.state));
  }

  update(patch) {
    Object.assign(this.state, patch);
    this.emit('state', this.snapshot());
  }

  // Called before the window loads so the CSP can name the port.
  async choosePort() {
    this.port = await pickPort(settings.get().port);
    return this.port;
  }

  async init() {
    await cleanupOrphan();
    await magnitude.cleanupOrphan().catch(() => false);
    this.loadMagnitudeCache();
    this.nvidia = await detectNvidia();
    const gpus = await detectGpus().catch(() => []);
    const recommended = models.recommend(this.nvidia);
    this.update({
      hardware: {
        nvidia: this.nvidia.available
          ? {
              name: this.nvidia.best.name,
              vramMB: this.nvidia.best.vramMB,
              driver: this.nvidia.best.driver,
              cuda: this.nvidia.cuda ? `${this.nvidia.cuda.major}.${this.nvidia.cuda.minor}` : null,
            }
          : null,
        ramMB: Math.round(os.totalmem() / 1024 / 1024),
        gpus,
      },
      models: this.modelList(),
      recommendedId: recommended ? recommended.id : null,
    });

    const active = settings.get().activeModelId;
    if (active && (models.findModel(active) || isExternalId(active))) this.start(active);
    else this.update({ phase: 'choose' });
  }

  // How a model fits this computer: 'ok' (all on the card, or a small CPU
  // model), 'slow' (part in system memory, or on the CPU without a card), or
  // 'too-big'. The RAM share leaves room for Windows and other programs.
  fitLevel(m, vram) {
    const ramMB = Math.round(os.totalmem() / 1024 / 1024);
    const needMB = Math.round((m.sizeBytes || 0) / 1024 / 1024) + 1536;
    if (m.cpu || (vram && m.minVramMB <= vram)) return 'ok';
    return needMB <= vram + ramMB * 0.6 ? 'slow' : 'too-big';
  }

  modelList() {
    const mag = settings.get().magnitudeEnabled ? this.magnitudeModels.filter((m) => m.downloaded).map(magnitudeEntry) : [];
    return [...this.builtinModels(), ...this.externalModels.map((m) => externalEntry(m.kind, m.name)), ...mag];
  }

  builtinModels() {
    const manifest = models.manifest();
    const vram = this.nvidia && this.nvidia.available ? this.nvidia.best.vramMB : 0;
    // Catalog texts in the interface language (noteEn etc. when English).
    const en = lang() === 'en';
    const pick = (m, k) => (en && m[`${k}En`]) || m[k] || null;
    return models.getCatalog().map((m) => ({
      id: m.id,
      name: m.name,
      hf: m.hf,
      sizeBytes: m.sizeBytes,
      note: pick(m, 'note'),
      license: pick(m, 'license'),
      cpu: Boolean(m.cpu),
      custom: Boolean(m.custom),
      vision: Boolean(m.vision),
      fits: this.fitLevel(m, vram) === 'ok',
      fit: this.fitLevel(m, vram),
      minVramMB: m.minVramMB || 0,
      maker: pick(m, 'maker'),
      origin: m.origin || null,
      tags: Array.isArray(m.tags) ? m.tags : [],
      featured: Boolean(m.featured),
      thinking: Boolean(m.thinking),
      draft: m.draft || null,
      downloaded: m.local ? fs.existsSync(m.path) : models.isComplete(manifest[m.hf]),
      onDisk: m.local ? 0 : models.sizeOnDisk(m.hf),
      local: Boolean(m.local),
      source: m.source || null,
      path: m.local ? m.path : null,
      hasTemplate: m.local ? m.hasTemplate : null,
    }));
  }

  refreshModels() {
    this.update({ models: this.modelList() });
    return this.state.models;
  }

  // Deleting the model that is running would pull files from under the
  // server, so that one must be switched away from first.
  async deleteModel(id) {
    const model = models.findModel(id);
    if (!model) return { ok: false, code: 'model-invalid' };
    const running = this.state.modelId === id && ['ready', 'loading', 'model-download', 'engine', 'model-resolve'].includes(this.state.phase);
    if (running) return { ok: false, code: 'model-in-use' };
    models.deleteDownload(model.hf);
    this.refreshModels();
    return { ok: true };
  }

  clearTimers() {
    clearInterval(this.sleepTimer);
    clearInterval(this.progressTimer);
    clearTimeout(this.retryTimer);
    this.progressTimer = null;
    this.retryTimer = null;
  }

  async start(modelId) {
    if (isExternalId(modelId)) return this.startExternal(modelId);
    const model = models.findModel(modelId);
    if (!model) return;
    const run = ++this.runId;
    this.clearTimers();
    await this.server.stop();
    await this.proxy.stop();
    await this.mag.stop(); // frees the card for llama.cpp
    if (run !== this.runId) return;
    // Ollama / LM Studio / Magnitude was the engine and a built-in model is chosen: back to llama.cpp.
    if (['ollama', 'lmstudio', 'magnitude'].includes(settings.get().engineKind)) settings.update({ engineKind: 'auto' });

    this.update({ phase: 'engine', modelId, error: null, progress: null, notice: null });
    try {
      const engine = await ensureEngine({
        nvidia: this.nvidia,
        kind: settings.get().engineKind,
        onProgress: (p) => run === this.runId && this.update({ progress: p }),
      });
      if (run !== this.runId) return;
      this.update({
        engine: { tag: engine.tag, variant: engine.variant, kind: engine.kind, fallbackFrom: engine.fallbackFrom || [] },
        progress: null,
      });

      // A model already on this computer (a GGUF file, or Ollama's copy).
      if (model.local) {
        if (!fs.existsSync(model.path)) throw new AppError('local-missing', model.path);
        settings.update({ activeModelId: modelId, lastBuiltinModelId: modelId });
        this.entry = null; // nothing to verify against a download
        this.localActive = true;
        await this.launch(engine, model, null, true, run);
        return;
      }

      let entry = models.manifest()[model.hf];
      if (!entry) {
        this.update({ phase: 'model-resolve' });
        entry = await models.resolveRemote(model.hf, { vision: Boolean(model.vision) });
        if (run !== this.runId) return;
        entry.verified = false;
        models.saveManifestEntry(model.hf, entry);
      } else if (model.vision && !entry.vision) {
        // Downloaded before image support: add the vision projector. Without
        // internet, keep chatting with text only rather than blocking.
        try {
          const upgraded = await models.resolveRemote(model.hf, { vision: true });
          if (run !== this.runId) return;
          entry = { ...upgraded, verified: false };
          models.saveManifestEntry(model.hf, entry);
        } catch (err) {
          if (toAppError(err).code !== 'network') throw err;
        }
      }
      this.entry = entry;
      this.localActive = false;

      const complete = models.isComplete(entry);
      if (!complete) {
        const remaining = entry.size - models.localProgress(entry).done;
        if ((await freeBytes(settings.modelsDir())) < remaining + DISK_MARGIN) {
          throw new AppError('disk-full', `need ${remaining} more bytes`);
        }
      }
      settings.update({ activeModelId: modelId, lastBuiltinModelId: modelId });
      await this.launch(engine, model, entry, complete, run);
    } catch (err) {
      if (run !== this.runId) return;
      const e = toAppError(err);
      if (e.code === 'network') this.waitForNetwork(modelId, run);
      else this.update({ phase: 'error', error: { code: e.code, detail: e.detail } });
    }
  }

  async launch(engine, model, entry, complete, run) {
    if (!(await isPortFree(this.port))) {
      this.port = await pickPort(0);
      this.emit('port-changed', this.port);
    }
    if (run !== this.runId) return;

    const useGpu = this.nvidia.available && engine.kind !== 'cpu';
    this.server.start({
      exe: engine.exe,
      hf: model.hf,
      modelsDir: settings.modelsDir(),
      // Some models were trained on a short context (ALLaM: 4096).
      contextSize: Math.min(settings.get().contextSize, model.maxContext || Infinity),
      gpuLayers: useGpu ? settings.get().gpuLayers : 0,
      kvCache: settings.get().kvCache,
      idleUnloadMin: settings.get().idleUnloadMin,
      speculative: settings.get().speculative,
      // The helper model only when it is already downloaded, so starting
      // never needs the internet for it.
      draftHf: settings.get().speculative === 'draft' && model.draft && models.isComplete(models.manifest()[model.draft]) ? model.draft : null,
      apiKey: settings.get().apiEnabled ? settings.get().apiKey : null,
      port: this.port,
      offline: complete,
      vision: model.local ? Boolean(model.mmproj) : Boolean(entry.vision),
      modelPath: model.local ? model.path : null,
      mmprojPath: model.local && model.mmproj && fs.existsSync(model.mmproj) ? model.mmproj : null,
      hfEndpoint: process.env.BLAZMA_HF_ENDPOINT || null,
    });
    this.update({ vision: model.local ? Boolean(model.mmproj) : Boolean(entry.vision) });

    if (complete) {
      this.update({ phase: 'loading', progress: null });
      return;
    }
    this.update({ phase: 'model-download', progress: models.localProgress(entry) });
    this.progressTimer = setInterval(() => {
      if (models.isComplete(entry)) {
        clearInterval(this.progressTimer);
        this.progressTimer = null;
        this.update({ phase: 'loading', progress: null, models: this.modelList() });
      } else {
        this.update({ progress: models.localProgress(entry) });
      }
    }, 700);
  }

  // While idle unloading is on, asks llama-server whether the model is
  // asleep (GET /props "is_sleeping"; it does not wake the model).
  watchSleep() {
    clearInterval(this.sleepTimer);
    if (!settings.get().idleUnloadMin) return;
    this.sleepTimer = setInterval(() => {
      if (this.state.phase !== 'ready' || !this.server.apiKey) return;
      const req = http.get(
        { host: '127.0.0.1', port: this.server.port, path: '/props', timeout: 2000, headers: { Authorization: `Bearer ${this.server.apiKey}` } },
        (res) => {
          let body = '';
          res.on('data', (d) => (body += d));
          res.on('end', () => {
            try {
              const sleeping = Boolean(JSON.parse(body).is_sleeping);
              if (sleeping !== this.state.sleeping) this.update({ sleeping });
            } catch {
              /* not JSON: leave as is */
            }
          });
        },
      );
      req.on('timeout', () => req.destroy());
      req.on('error', () => {});
    }, SLEEP_CHECK_MS);
  }

  onServerState(s) {
    // A downloaded model has an entry (checked in the background once it
    // runs); a model from a local file has none.
    if (s !== 'ready' || (!this.entry && !this.localActive)) return;
    this.clearTimers();
    this.update({ phase: 'ready', progress: null, error: null, sleeping: false, models: this.modelList() });
    this.watchSleep();
    if (this.entry && !this.entry.verified) this.verifyInBackground(this.entry, this.runId);
  }

  async verifyInBackground(entry, run) {
    const ok = await models.verify(entry).catch(() => false);
    if (run !== this.runId) return;
    if (ok) {
      models.saveManifestEntry(entry.hf, { ...entry, verified: true });
      return;
    }
    await this.server.stop();
    models.removeLocal(entry);
    models.saveManifestEntry(entry.hf, null);
    this.update({ phase: 'error', error: { code: 'verify-failed', detail: entry.hf } });
  }

  onServerExit(e) {
    if (e.expected) return;
    clearInterval(this.progressTimer);
    this.progressTimer = null;
    const run = this.runId;
    if (e.errorCode === 'network' && this.state.modelId) {
      this.waitForNetwork(this.state.modelId, run);
      return;
    }
    if (e.errorCode === 'port-in-use' && this.state.modelId) {
      pickPort(0).then((p) => {
        this.port = p;
        this.emit('port-changed', p);
        this.start(this.state.modelId);
      });
      return;
    }
    this.update({ phase: 'error', progress: null, error: { code: e.errorCode, detail: e.log } });
  }

  // Keeps the partial download and restarts once the internet is back;
  // llama.cpp resumes the file with an HTTP Range request.
  waitForNetwork(modelId, run) {
    this.update({ phase: 'waiting-network', error: null });
    const probe = async () => {
      if (run !== this.runId) return;
      const url = installedEngine() ? `${models.HF_ENDPOINT}/api/models/${models.findModel(modelId).hf.split(':')[0]}` : 'https://api.github.com/';
      const online = await net
        .fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) })
        .then((r) => r.status < 500)
        .catch(() => false);
      if (run !== this.runId) return;
      if (online) this.start(modelId);
      else this.retryTimer = setTimeout(probe, NETWORK_RETRY_MS);
    };
    this.retryTimer = setTimeout(probe, NETWORK_RETRY_MS);
  }

  // Ollama or LM Studio as the engine (external.js): their models are listed,
  // and the app's port forwards to the chosen one.
  async refreshExternal(kind = settings.get().engineKind) {
    if (!external.SERVERS[kind]) {
      this.externalModels = [];
      return { running: false, models: [] };
    }
    const p = await external.probe(kind);
    this.externalModels = p.models.map((name) => ({ kind, name }));
    this.update({ models: this.modelList() });
    return p;
  }

  async startExternal(modelId) {
    const [, kind, name] = /^ext:(\w+):(.+)$/.exec(modelId) || [];
    if (kind === 'magnitude') return this.startMagnitude(modelId, name);
    const run = ++this.runId;
    this.clearTimers();
    await this.server.stop();
    await this.proxy.stop();
    await this.mag.stop();
    if (run !== this.runId || !external.SERVERS[kind]) return;
    this.update({ phase: 'engine', modelId, error: null, progress: null, engine: { tag: '', variant: kind, kind, fallbackFrom: [] } });
    const p = await this.refreshExternal(kind);
    if (run !== this.runId) return;
    if (!p.running) return this.update({ phase: 'error', error: { code: 'external-off', detail: external.SERVERS[kind].name } });
    if (!p.models.includes(name)) return this.update({ phase: 'error', error: { code: 'external-model', detail: name } });
    if (!(await isPortFree(this.port))) {
      this.port = await pickPort(0);
      this.emit('port-changed', this.port);
    }
    try {
      await this.proxy.start({ kind, model: name, port: this.port });
    } catch (err) {
      return this.update({ phase: 'error', error: { code: 'port-in-use', detail: String(err.message) } });
    }
    if (run !== this.runId) return;
    settings.update({ activeModelId: modelId, engineKind: kind });
    this.update({ phase: 'ready', vision: false, sleeping: false, progress: null, error: null, models: this.modelList() });
  }

  // ---- Magnitude (magnitude.js) ------------------------------------------

  loadMagnitudeCache() {
    try {
      const j = JSON.parse(fs.readFileSync(require('node:path').join(magnitude.root(), 'models-cache.json'), 'utf8'));
      if (Array.isArray(j)) this.magnitudeModels = j;
    } catch {}
  }

  saveMagnitudeCache() {
    try {
      fs.mkdirSync(magnitude.root(), { recursive: true });
      fs.writeFileSync(require('node:path').join(magnitude.root(), 'models-cache.json'), JSON.stringify(this.magnitudeModels.filter((m) => m.downloaded)), 'utf8');
    } catch {}
  }

  // The program downloaded (once) and the server running on its own port.
  async ensureMagnitude(opts = {}) {
    // One start at a time: the page polls while it starts.
    if (!this.magStarting) this.magStarting = this.ensureMagnitudeOnce(opts).finally(() => (this.magStarting = null));
    return this.magStarting;
  }

  async ensureMagnitudeOnce({ onProgress } = {}) {
    await magnitude.install({ onProgress });
    if (this.mag.child) {
      await this.mag.whenReady();
      return this.mag.port;
    }
    const wanted = settings.get().magnitudePort;
    let port = wanted && (await isPortFree(wanted)) ? wanted : await pickPort(0);
    if (port === this.port) port = await pickPort(0);
    await this.mag.start(port);
    return port;
  }

  async magnitudeList() {
    if (!this.mag.child || this.mag.state !== 'ready') return { running: false, models: this.magnitudeModels, initializing: false };
    const r = await magnitude.listModels(this.mag.port);
    this.magnitudeModels = r.models;
    this.saveMagnitudeCache();
    this.update({ models: this.modelList() });
    return { running: true, ...r };
  }

  async startMagnitude(modelId, name) {
    const run = ++this.runId;
    this.clearTimers();
    await this.server.stop();
    await this.proxy.stop();
    if (run !== this.runId) return;
    this.update({ phase: 'engine', modelId, error: null, progress: null, notice: null, engine: { tag: magnitude.installedVersion() || '', variant: 'magnitude', kind: 'magnitude', fallbackFrom: [] } });
    try {
      const port = await this.ensureMagnitude({ onProgress: (p) => run === this.runId && this.update({ progress: p }) });
      if (run !== this.runId) return;
      this.update({ phase: 'loading', progress: null, engine: { tag: magnitude.installedVersion() || '', variant: 'magnitude', kind: 'magnitude', fallbackFrom: [] } });
      const list = await this.magnitudeList();
      if (run !== this.runId) return;
      const m = list.models.find((x) => x.id === name);
      if (!m || !m.downloaded) throw new AppError('external-model', name);
      // Load it now so the first message does not wait for it.
      await magnitude.cli(['models', 'load', name], { port, timeoutMs: 10 * 60 * 1000 }).catch(() => null);
      if (run !== this.runId) return;
      if (!(await isPortFree(this.port))) {
        this.port = await pickPort(0);
        this.emit('port-changed', this.port);
      }
      await this.proxy.start({ kind: 'magnitude', model: name, port: this.port, base: `http://127.0.0.1:${port}` });
      if (run !== this.runId) return;
      settings.update({ activeModelId: modelId, engineKind: 'magnitude', magnitudeModel: name });
      this.update({ phase: 'ready', vision: Boolean(m.vision), sleeping: false, progress: null, error: null, models: this.modelList() });
    } catch (err) {
      if (run !== this.runId) return;
      this.magnitudeFallback(toAppError(err, 'magnitude-start'));
    }
  }

  // Magnitude did not start or stopped working: back to the usual engine
  // with its last model, and say why (the chat shows the notice).
  async magnitudeFallback(e) {
    const detail = `${e.code}: ${e.detail || ''}\n${this.mag.logTail(15)}`.trim();
    await this.mag.stop();
    await this.proxy.stop();
    if (settings.get().engineKind === 'magnitude') settings.update({ engineKind: 'auto' });
    const back = settings.get().lastBuiltinModelId;
    const model = back && models.findModel(back);
    const onDisk = model && (model.local ? fs.existsSync(model.path) : models.isComplete(models.manifest()[model.hf]));
    if (onDisk) {
      await this.start(back);
      this.update({ notice: { code: 'magnitude-fallback', detail } });
    } else {
      this.update({ phase: 'error', progress: null, error: { code: e.code === 'network' || e.code === 'disk-full' ? e.code : 'magnitude-start', detail } });
    }
  }

  onMagnitudeCrash(log) {
    if (settings.get().engineKind !== 'magnitude' || !String(this.state.modelId || '').startsWith('ext:magnitude:')) return;
    this.runId++;
    this.magnitudeFallback(new AppError('magnitude-start', log));
  }

  // The Magnitude switch was turned off: stop it, back to llama.cpp if it was in use.
  async magnitudeOff() {
    const inUse = String(this.state.modelId || '').startsWith('ext:magnitude:');
    await this.mag.stop();
    if (inUse) {
      await this.proxy.stop();
      settings.update({ engineKind: 'auto' });
      const back = settings.get().lastBuiltinModelId;
      if (back && models.findModel(back)) this.start(back);
      else this.update({ phase: 'choose' });
    }
    this.update({ models: this.modelList() });
  }

  async stopServer() {
    this.runId++;
    this.clearTimers();
    await this.proxy.stop();
    await this.mag.stop();
    await this.server.stop();
    this.update({ phase: 'stopped', progress: null });
  }

  // Settings > updates: install the newest engine, then start the model again
  // (with the old engine if the update failed).
  async updateEngine() {
    const modelId = this.state.modelId || settings.get().activeModelId;
    this.runId++;
    this.clearTimers();
    await this.server.stop();
    const run = this.runId;
    this.update({ phase: 'engine', error: null, progress: null });
    let result;
    let failure = null;
    try {
      result = await updateEngine({ nvidia: this.nvidia, onProgress: (p) => run === this.runId && this.update({ progress: p }) });
    } catch (err) {
      failure = toAppError(err);
    }
    if (run === this.runId) {
      if (modelId) this.start(modelId);
      else this.update({ phase: 'stopped', progress: null });
    }
    if (failure) throw failure;
    return result;
  }

  // Settings > engine: apply context size, GPU layers or port.
  async restart() {
    // A port changed in the settings is taken here (the page is reloaded so
    // its CSP names the new port).
    const wanted = settings.get().port;
    if (wanted !== this.port && this.state.phase !== 'model-download') {
      const p = await pickPort(wanted);
      if (p !== this.port) {
        this.port = p;
        this.emit('port-changed', p);
      }
    }
    const id = this.state.modelId || settings.get().activeModelId;
    if (id) this.start(id);
  }

  retry() {
    const id = this.state.modelId || this.state.recommendedId;
    if (id) this.start(id);
  }

  connection() {
    if (this.state.phase === 'ready' && this.proxy.server) return { port: this.proxy.port, apiKey: this.proxy.apiKey, external: this.proxy.kind };
    if (this.state.phase !== 'ready' || !this.server.apiKey) return null;
    return { port: this.server.port, apiKey: this.server.apiKey };
  }

  shutdownSync() {
    this.runId++;
    this.clearTimers();
    this.proxy.stop();
    this.server.stopSync();
    this.mag.stopSync();
  }
}

const isExternalId = (id) => /^ext:(ollama|lmstudio|magnitude):./.test(String(id || ''));

// A Magnitude model in the catalog's shape (listed in the chat's model menu).
function magnitudeEntry(m) {
  return {
    ...externalEntry('magnitude', m.id),
    name: m.name || m.id,
    sizeBytes: m.sizeBytes || 0,
    license: m.license || null,
    vision: Boolean(m.vision),
    note: m.maker ? `Magnitude · ${m.maker}` : 'Magnitude',
  };
}

// A model of Ollama / LM Studio in the same shape as the catalog's.
function externalEntry(kind, name) {
  return {
    id: `ext:${kind}:${name}`,
    name,
    hf: null,
    sizeBytes: 0,
    note: null,
    license: null,
    cpu: false,
    custom: false,
    vision: false,
    fits: true,
    fit: 'ok',
    minVramMB: 0,
    maker: external.SERVERS[kind].name,
    origin: null,
    tags: [],
    featured: false,
    thinking: false,
    draft: null,
    downloaded: true,
    onDisk: 0,
    local: true,
    source: kind,
    path: null,
    hasTemplate: true,
    external: kind,
  };
}

module.exports = { Setup, isExternalId };
