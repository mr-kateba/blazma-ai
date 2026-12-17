'use strict';

// Every channel the renderer may call is registered here and mirrored in
// preload.js. Calls from any frame not served by app://blazma are rejected.

const fs = require('node:fs');
const crypto = require('node:crypto');
const { app, dialog, ipcMain, nativeTheme, shell } = require('electron');
const { APP_ORIGIN } = require('./protocol');
const settings = require('./settings');
const models = require('./models');
const { runBenchmark } = require('./benchmark');
const { exportReport } = require('./report');
const { toAppError, AppError } = require('./errors');
const web = require('./web');
const chats = require('./chats');
const vscode = require('./vscode');
const updates = require('./updates');
const documents = require('./documents');
const localmodels = require('./localmodels');
const knowledge = require('./knowledge');
const voice = require('./voice');
const tts = require('./tts');
const coder = require('./coder');
const { t: tr } = require('./i18n');
const images = require('./images');
const personas = require('./personas');
const { exportChat } = require('./exporter');
const paths = require('./paths');
const preview = require('./preview');
const crashLog = require('./crashlog');

// Settings the renderer may change (more are added with the settings page).
// What a backup carries besides the chats (no keys, ports or folders).
const BACKUP_SETTINGS = ['memory', 'memoryEnabled', 'memoryAuto', 'systemPrompt', 'language', 'theme', 'temperature', 'webSearch', 'kbInChat', 'shareDeviceInfo', 'contextSize', 'kvCache', 'quickEnabled', 'quickKey', 'quickScreenKey', 'tasks', 'mcpServers', 'brainFolders', 'agentMode', 'autoUpdateCheck'];

const EDITABLE_SETTINGS = [
  'monitorIntervalMs',
  'autoUpdateCheck',
  'lhmEnabled',
  'overlayEnabled',
  'theme',
  'overlayCorner',
  'lhmPort',
  'gpuTempWarn',
  'gpuTempDanger',
  'webSearch',
  'kbInChat',
  'tourDone',
  'voiceModel',
  'language',
  'ttsEngine',
  'shareDeviceInfo',
  'systemPrompt',
  'temperature',
  'contextSize',
  'gpuLayers',
  'kvCache',
  'idleUnloadMin',
  'speculative',
  'port',
  'memoryEnabled',
  'memory',
  'memoryAuto',
  'agentMode',
  'brainEnabled',
  'brainFolders',
  'quickEnabled',
  'quickKey',
  'quickScreenKey',
  'tasks',
  'mcpServers',
];

// Starting with Windows uses the OS login items; elsewhere it is not offered.
const loginSupported = () => process.platform === 'win32';

// File extensions for "حفظ كملف" on code blocks, by the block's language tag.
const CODE_EXT = {
  python: 'py', py: 'py', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', html: 'html', css: 'css',
  json: 'json', java: 'java', c: 'c', cpp: 'cpp', 'c++': 'cpp', csharp: 'cs', cs: 'cs', go: 'go', rust: 'rs',
  php: 'php', ruby: 'rb', sql: 'sql', bash: 'sh', sh: 'sh', shell: 'sh', powershell: 'ps1', ps1: 'ps1',
  kotlin: 'kt', swift: 'swift', dart: 'dart', yaml: 'yaml', yml: 'yml', xml: 'xml', markdown: 'md', md: 'md',
};

// Tool calls return { ok, result } or { ok: false, error } instead of throwing,
// so the model can be told what went wrong and carry on.
async function wrap(fn) {
  try {
    return { ok: true, result: await fn() };
  } catch (err) {
    const e = toAppError(err, 'web-failed');
    return { ok: false, error: { code: e.code, detail: e.detail } };
  }
}

function isTrustedSender(event) {
  const url = event.senderFrame && event.senderFrame.url;
  return typeof url === 'string' && url.startsWith(`${APP_ORIGIN}/`);
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) throw new Error(`Rejected IPC from untrusted sender: ${channel}`);
    return fn(...args);
  });
}

function registerIpc({ setup, monitor, getWindow }) {
  handle('app:getInfo', () => ({ name: app.getName(), version: app.getVersion() }));
  handle('setup:getState', () => setup.snapshot());
  handle('setup:start', (modelId) => {
    if (typeof modelId === 'string') setup.start(modelId);
  });
  handle('setup:retry', () => setup.retry());

  // Engines page: the builds of llama.cpp and the other programs (external.js).
  handle('engines:list', () =>
    wrap(async () => {
      const engine = require('./engine');
      const external = require('./external');
      const gpus = (setup.state.hardware && setup.state.hardware.gpus) || [];
      const vendor = setup.nvidia && setup.nvidia.available ? 'nvidia' : (gpus.find((g) => g.vendor !== 'other') || {}).vendor || null;
      const recommended = vendor === 'nvidia' ? 'cuda' : vendor === 'amd' || vendor === 'intel' ? 'vulkan' : 'cpu';
      const sizes = await engine.releaseSizes(setup.nvidia).catch(() => ({}));
      const installed = engine.installedEngines();
      const cur = engine.installedEngine();
      const [ollama, lmstudio] = await Promise.all([external.probe('ollama'), external.probe('lmstudio')]);
      const chosen = settings.get().engineKind;
      const active = ['ollama', 'lmstudio'].includes(chosen) ? chosen : cur ? cur.kind : null;
      return {
        vendor,
        gpus,
        recommended,
        active,
        latest: sizes.tag || null,
        builds: Object.keys(engine.KINDS).map((id) => {
          const have = installed.find((e) => e.kind === id);
          return { id, size: sizes[id] || null, available: Boolean(sizes[id]) || Boolean(have), installed: Boolean(have), tag: have ? have.tag : null, variant: have ? have.variant : null };
        }),
        external: {
          ollama: { ...ollama, download: external.SERVERS.ollama.download },
          lmstudio: { ...lmstudio, download: external.SERVERS.lmstudio.download },
        },
      };
    }),
  );
  // A llama.cpp build: downloaded if needed, then the model starts on it.
  handle('engines:use', (kind) =>
    wrap(async () => {
      const id = String(kind);
      if (['ollama', 'lmstudio'].includes(id)) {
        const p = await setup.refreshExternal(id);
        if (!p.running) throw new AppError('external-off', require('./external').SERVERS[id].name);
        if (!p.models.length) throw new AppError('external-empty', require('./external').SERVERS[id].name);
        const last = settings.get().activeModelId;
        const pick = last && last.startsWith(`ext:${id}:`) && p.models.includes(last.slice(id.length + 5)) ? last : `ext:${id}:${p.models[0]}`;
        setup.start(pick);
        return { started: pick };
      }
      const engine = require('./engine');
      if (!engine.KINDS[id]) throw new AppError('engine-release', id);
      // Downloaded and tested first, while the current model keeps running:
      // a build that does not work here (no driver for it) changes nothing.
      const send = (p) => {
        const w = getWindow();
        if (w && !w.isDestroyed()) w.webContents.send('engines:progress', { kind: id, ...p });
      };
      await engine.ensureEngine({ nvidia: setup.nvidia, kind: id, onProgress: send });
      settings.update({ engineKind: id });
      const model = settings.get().activeModelId;
      const builtin = model && !model.startsWith('ext:') ? model : settings.get().lastBuiltinModelId || setup.state.recommendedId;
      if (builtin) setup.start(builtin);
      return { started: builtin };
    }),
  );
  handle('engines:remove', (kind) => wrap(() => require('./engine').removeEngine(String(kind))));

  // Magnitude (magnitude.js): the switch, its models and its log.
  const magnitude = require('./magnitude');
  const sendMag = (p) => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.send('magnitude:progress', p);
  };
  const magStatus = async () => {
    const s = settings.get();
    // Turned on but not running (the app was restarted): start it in the
    // background; the page shows "starting" and polls.
    if (s.magnitudeEnabled && magnitude.installedVersion() && !setup.mag.child) setup.ensureMagnitude().catch(() => {});
    const list = s.magnitudeEnabled ? await setup.magnitudeList().catch(() => ({ running: false, models: setup.magnitudeModels })) : { running: false, models: setup.magnitudeModels };
    const free = await magnitude.freeBytes(magnitude.root()).catch(() => 0);
    const rec = magnitude.pickRecommended(list.models || [], free);
    const active = String(setup.state.modelId || '').startsWith('ext:magnitude:') ? setup.state.modelId.slice(14) : null;
    return {
      enabled: s.magnitudeEnabled,
      version: magnitude.installedVersion(),
      state: setup.mag.state,
      port: setup.mag.port,
      portSetting: s.magnitudePort,
      hardware: setup.mag.hardware || null,
      freeDisk: free,
      freeRamMB: Math.round(require('node:os').freemem() / 1048576),
      folder: magnitude.root(),
      initializing: Boolean(list.initializing),
      models: list.models || [],
      recommendedId: rec ? rec.id : null,
      active,
    };
  };
  handle('magnitude:status', () => wrap(magStatus));
  handle('magnitude:enable', (on) =>
    wrap(async () => {
      if (!on) {
        settings.update({ magnitudeEnabled: false });
        await setup.magnitudeOff();
        return magStatus();
      }
      settings.update({ magnitudeEnabled: true });
      await setup.ensureMagnitude({ onProgress: sendMag });
      sendMag(null);
      return magStatus();
    }),
  );
  handle('magnitude:pull', (id) =>
    wrap(async () => {
      const mid = String(id);
      const m = setup.magnitudeModels.find((x) => x.id === mid);
      const free = await magnitude.freeBytes(magnitude.root());
      if (m && m.sizeBytes && free < m.sizeBytes + 2 * 2 ** 30) throw new AppError('disk-full', `need ${m.sizeBytes} bytes`);
      await setup.ensureMagnitude({ onProgress: sendMag });
      return magnitude.cli(['models', 'pull', mid], { port: setup.mag.port });
    }),
  );
  handle('magnitude:cancel', (id) => wrap(() => magnitude.cli(['models', 'cancel', String(id)], { port: setup.mag.port })));
  handle('magnitude:remove', (id) =>
    wrap(async () => {
      const mid = String(id);
      if (setup.state.modelId === `ext:magnitude:${mid}`) throw new AppError('model-in-use');
      await magnitude.cli(['models', 'rm', mid], { port: setup.mag.port });
      return setup.magnitudeList();
    }),
  );
  handle('magnitude:use', (id) => {
    setup.start(`ext:magnitude:${String(id)}`);
    return { ok: true };
  });
  handle('magnitude:logs', () => ({ ok: true, result: setup.mag.logTail(300) }));
  handle('magnitude:setPort', (port) =>
    wrap(async () => {
      const p = Number(port) || 0;
      if (p !== 0 && !(Number.isInteger(p) && p >= 1024 && p <= 65535)) throw new AppError('invalid-port', String(port));
      settings.update({ magnitudePort: p });
      return magStatus();
    }),
  );

  // Models page.
  handle('models:list', () => setup.refreshModels());
  handle('models:use', (id) => setup.start(String(id)));
  handle('models:delete', (id) => setup.deleteModel(String(id)));
  handle('models:addCustom', async (hf) => {
    const res = await wrap(() => models.addCustom(String(hf || '').slice(0, 200)));
    setup.refreshModels();
    return res;
  });
  // A GGUF file on this computer, picked by the user.
  handle('models:addLocalFile', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      title: tr('pickGguf'),
      properties: ['openFile'],
      filters: [{ name: 'GGUF', extensions: ['gguf'] }],
    });
    if (canceled || !filePaths[0]) return { ok: true, result: null };
    const res = await wrap(() => localmodels.addFile(filePaths[0]));
    setup.refreshModels();
    return res;
  });
  // Image generation: stable-diffusion.cpp + Z-Image Turbo (images.js). The
  // chat model is paused while drawing so both do not compete for memory.
  handle('images:status', () => images.status());
  handle('images:plan', () => wrap(() => images.plan()));
  handle('images:install', () =>
    wrap(() =>
      images.install({ gpu: Boolean(setup.nvidia && setup.nvidia.available) }, (p) => {
        const w = getWindow();
        if (w && !w.isDestroyed()) w.webContents.send('images:progress', p);
      }),
    ),
  );
  handle('images:generate', async (req) => {
    const wasRunning = ['ready', 'loading'].includes(setup.snapshot().phase);
    if (wasRunning) await setup.stopServer();
    try {
      const vram = setup.nvidia && setup.nvidia.available ? setup.nvidia.best.vramMB : 0;
      const size = vram >= 8000 ? '1024x1024' : vram >= 4000 ? '768x768' : '512x512';
      return await wrap(() => images.generate({ prompt: String((req && req.prompt) || ''), size }));
    } finally {
      if (wasRunning) setup.restart();
    }
  });
  handle('images:cancel', () => images.cancel());
  handle('images:save', async (dataUrl) => {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) return { ok: false };
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), { title: tr('saveImage'), defaultPath: 'nakhla-image.png', filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (canceled || !filePath) return { ok: true, result: null };
    fs.writeFileSync(filePath, Buffer.from(m[1], 'base64'));
    return { ok: true, result: filePath };
  });
  // Voice input: whisper.cpp on this computer (voice.js).
  handle('voice:status', () => voice.status());
  handle('voice:install', () =>
    wrap(() =>
      voice.install((p) => {
        const w = getWindow();
        if (w && !w.isDestroyed()) w.webContents.send('voice:progress', p);
      }),
    ),
  );
  // The app's own Arabic voice for "استمع" (tts.js).
  handle('tts:status', () => tts.status());
  handle('tts:plan', () => wrap(() => tts.plan()));
  handle('tts:install', () =>
    wrap(() =>
      tts.install((p) => {
        const w = getWindow();
        if (w && !w.isDestroyed()) w.webContents.send('tts:progress', p);
      }),
    ),
  );
  handle('tts:synth', (text) => wrap(async () => new Uint8Array(await tts.synth(String(text || '')))));
  // The model answers next: whisper leaves the graphics card at once.
  handle('voice:transcribe', (wav) => wrap(() => voice.transcribe(wav instanceof Uint8Array ? wav : new Uint8Array(wav || [])).finally(voice.release)));
  handle('voice:segments', (wav) => wrap(() => voice.transcribe(wav instanceof Uint8Array ? wav : new Uint8Array(wav || []), { segments: true }).finally(voice.release)));
  // "مكتبتي": the user's document folders, indexed for answers (knowledge.js).
  handle('kb:status', () => knowledge.status());
  // "وضع الوكيل" (agent.js): reads run at once; changes are planned, shown, then run.
  handle('agent:read', (name, args) => wrap(() => require('./agent').read(String(name), args && typeof args === 'object' ? args : {})));
  handle('agent:plan', (name, args) => wrap(() => require('./agent').plan(String(name), args && typeof args === 'object' ? args : {})));
  handle('agent:run', (planId, journalId) => wrap(() => require('./agent').run(String(planId), String(journalId))));
  handle('agent:undo', (journalId) => wrap(() => require('./agent').undo(String(journalId))));
  handle('agent:places', () => require('./agent').places());
  // "عقل جهازك" (brain.js)
  handle('brain:status', () => require('./brain').status());
  handle('brain:enable', (on) => wrap(() => require('./brain').enable(Boolean(on))));
  handle('brain:refresh', () => wrap(() => require('./brain').refresh(true).then(() => require('./brain').status())));
  handle('brain:addFolder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), { title: tr('pickDocs'), properties: ['openDirectory'] });
    if (canceled || !filePaths[0]) return require('./brain').status();
    const b = require('./brain');
    return b.setFolders([...(settings.get().brainFolders || []), filePaths[0]]);
  });
  handle('brain:removeFolder', (folder) => require('./brain').setFolders((settings.get().brainFolders || []).filter((d) => d !== String(folder))));
  handle('kb:addFolder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), { title: tr('pickDocs'), properties: ['openDirectory'] });
    if (canceled || !filePaths[0]) return { ok: true, result: null };
    return wrap(() => knowledge.addFolder(filePaths[0]));
  });
  handle('kb:removeFolder', (folder) => wrap(() => knowledge.removeFolder(String(folder || ''))));
  handle('kb:update', () =>
    wrap(() =>
      knowledge.update((p) => {
        const w = getWindow();
        if (w && !w.isDestroyed()) w.webContents.send('kb:progress', p);
      }),
    ),
  );
  handle('kb:files', () => knowledge.files());
  handle('kb:fileText', (file) => knowledge.fileText(String(file)));
  handle('kb:addUrl', (url) =>
    wrap(async () => {
      const page = await web.openPage(String(url || '').slice(0, 2000));
      if (!page.text || page.text.trim().length < 50) throw new AppError('file-empty');
      return knowledge.addPage(page);
    }),
  );
  // A short summary of one file, written by the running model and kept in
  // the index; it is sent with that file's passages so answers see the whole.
  handle('kb:summarize', (file) =>
    wrap(async () => {
      const text = knowledge.fileText(String(file));
      if (!text) throw new AppError('file-empty');
      const conn = setup.connection();
      if (!conn) throw new AppError('server-not-ready');
      const ar = settings.get().language !== 'en';
      const prompt = ar
        ? `اكتب ملخصاً منظماً لهذا المستند في 8 نقاط أو أقل: موضوعه، وأقسامه، وأهم الأرقام والتواريخ والشروط. بالعربية.\n\n${text.slice(0, 24000)}`
        : `Write a structured summary of this document in at most 8 bullet points: its subject, sections, and key numbers, dates and conditions.\n\n${text.slice(0, 24000)}`;
      const out = await require('./llm').complete(conn, { system: settings.get().systemPrompt, prompt, useWeb: false });
      knowledge.setSummary(String(file), out.content);
      return out.content;
    }),
  );
  handle('kb:search', (question, folders) => wrap(() => knowledge.search(String(question || ''), 5, Array.isArray(folders) && folders.length ? folders.map(String).slice(0, 20) : null)));
  // Shows a source file in Explorer; only files that are in the index.
  handle('kb:reveal', (file) => {
    // Only a file that is in the index (a source shown under a reply).
    const f = String(file || '');
    if (knowledge.isIndexed(f)) shell.showItemInFolder(f);
  });
  // Every GGUF in a folder the user picks, or in LM Studio's models folder.
  handle('models:scanFolder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      title: tr('pickGgufFolder'),
      properties: ['openDirectory'],
    });
    if (canceled || !filePaths[0]) return { ok: true, result: null };
    return wrap(() => localmodels.scanFolder(filePaths[0], 'folder'));
  });
  handle('models:scanLmStudio', () => wrap(() => localmodels.scanFolder(localmodels.lmStudioDir(), 'lmstudio')));
  handle('models:addScanned', async (key) => {
    const res = await wrap(() => localmodels.addScanned(String(key || '')));
    setup.refreshModels();
    return res;
  });
  // A .gguf dropped on the models page (its path comes from webUtils in the
  // preload; addFile checks the extension, the file and its GGUF header).
  handle('models:addDropped', async (file) => {
    const res = await wrap(() => localmodels.addFile(String(file || ''), 'file'));
    setup.refreshModels();
    return res;
  });
  // Models downloaded by Ollama, used in place.
  handle('models:scanOllama', () => wrap(() => localmodels.scanOllama()));
  handle('models:addOllama', async (key) => {
    const res = await wrap(() => localmodels.addOllama(String(key || '')));
    setup.refreshModels();
    return res;
  });
  handle('models:removeCustom', async (id) => {
    const model = models.findModel(String(id));
    if (!model || !model.custom) return { ok: false, code: 'model-invalid' };
    const res = await setup.deleteModel(model.id);
    if (!res.ok) return res;
    models.removeCustom(model.id);
    setup.refreshModels();
    return { ok: true };
  });
  handle('server:stop', () => setup.stopServer());
  handle('server:getConnection', () => setup.connection());
  // Per-request generation options: the active model's recommended sampling
  // (from catalog.json), the user's temperature if set, and thinking on/off.
  handle('chat:getSettings', () => {
    const s = settings.get();
    const model = models.findModel(s.activeModelId);
    const sampling = { ...((model && model.sampling) || {}) };
    if (s.temperature !== null) sampling.temperature = s.temperature;
    // On the CPU, thinking first can mean minutes before the answer starts.
    const onGpu = Boolean(setup.snapshot().hardware && setup.snapshot().hardware.nvidia);
    return {
      systemPrompt: s.systemPrompt,
      sampling,
      thinking: Boolean(model && model.thinking && onGpu),
      vision: Boolean(setup.snapshot().vision),
      webSearch: s.webSearch,
      kbInChat: s.kbInChat,
      shareDeviceInfo: s.shareDeviceInfo,
      contextSize: s.contextSize,
      memoryEnabled: s.memoryEnabled,
      memory: s.memory,
    };
  });

  const settingsView = () => {
    const s = settings.get();
    return {
      ...Object.fromEntries(EDITABLE_SETTINGS.map((k) => [k, s[k]])),
      modelsDir: settings.modelsDir(),
      modelsDirCustom: Boolean(s.modelsDir),
      apiEnabled: s.apiEnabled,
      apiKey: s.apiEnabled ? s.apiKey : '',
      defaults: {
        systemPrompt: settings.defaultPrompt(),
        contextSize: settings.DEFAULTS.contextSize,
        gpuLayers: settings.DEFAULTS.gpuLayers,
        kvCache: settings.DEFAULTS.kvCache,
        port: settings.DEFAULTS.port,
      },
      launchAtLogin: { supported: loginSupported(), enabled: loginSupported() ? app.getLoginItemSettings().openAtLogin : false },
    };
  };
  handle('settings:get', settingsView);
  handle('settings:update', (patch) => {
    const clean = {};
    for (const k of EDITABLE_SETTINGS) if (patch && k in patch) clean[k] = patch[k];
    settings.update(clean);
    if (clean.theme) {
      nativeTheme.themeSource = settings.get().theme;
      sendTheme();
    }
    return settingsView();
  });
  // Light or dark for the page (<html data-theme>). Sent explicitly: the
  // page's prefers-color-scheme did not follow themeSource in every test.
  // nativeTheme "updated" covers Windows switching while on "system".
  const sendTheme = () => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.send('theme:changed', { dark: nativeTheme.shouldUseDarkColors });
  };
  nativeTheme.on('updated', sendTheme);
  handle('theme:get', () => ({ dark: nativeTheme.shouldUseDarkColors }));
  // The folder for new model downloads. Files already downloaded stay where they are.
  handle('settings:chooseModelsDir', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      title: tr('pickModelsDir'),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths[0]) return settingsView();
    try {
      fs.accessSync(filePaths[0], fs.constants.W_OK);
    } catch {
      return { ...settingsView(), error: 'not-writable' };
    }
    settings.update({ modelsDir: filePaths[0] });
    setup.refreshModels();
    return settingsView();
  });
  handle('settings:resetModelsDir', () => {
    settings.update({ modelsDir: '' });
    setup.refreshModels();
    return settingsView();
  });
  handle('preview:set', (code, lang) => wrap(() => preview.set(String(code || '').slice(0, 2e6), String(lang || ''))));
  handle('preview:diagram', (code, dark) => wrap(() => preview.setDiagram(String(code || ''), Boolean(dark))));
  handle('crash:status', () => crashLog.exists());
  handle('quick:setKey', (key, kind) => {
    const k = String(key || '');
    const which = kind === 'screen' ? 'screen' : 'text';
    if (!(which === 'screen' && k === '') && !/^((Ctrl|Alt|Shift|Super)\+){1,3}([A-Z0-9]|Space|F([1-9]|1[0-2]))$/.test(k)) return { ok: false };
    return { ok: require('./quick').setKey(k, which) };
  });
  handle('quick:replace', (text) => require('./quick').replaceSelection(String(text || '').slice(0, 40000)));
  handle('quick:setEnabled', (on) => ({ ok: require('./quick').setEnabled(Boolean(on)) }));
  handle('quick:context', () => require('./quick').getContext());
  handle('quick:hide', () => require('./quick').hide());
  handle('quick:toChat', (text) => {
    require('./quick').hide();
    const w = getWindow();
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
    w.webContents.send('quick:toChat', String(text || '').slice(0, 40000));
  });
  handle('mcp:ensure', () => wrap(() => require('./mcp').ensure()));
  handle('mcp:tools', () => require('./mcp').chatTools());
  handle('mcp:call', (server, tool, args) => wrap(() => require('./mcp').call(String(server), String(tool), args && typeof args === 'object' ? args : {})));
  handle('tasks:run', (id) => wrap(() => require('./tasks').run(String(id))));
  handle('crash:open', () => (crashLog.exists() ? shell.openPath(crashLog.file()) : ''));
  handle('settings:openFolder', (kind) => {
    const dir = kind === 'models' ? settings.modelsDir() : paths.userData();
    fs.mkdirSync(dir, { recursive: true });
    return shell.openPath(dir);
  });
  handle('settings:setLaunchAtLogin', (enabled) => {
    if (loginSupported()) app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    return settingsView();
  });
  handle('server:restart', () => setup.restart());
  // Local API for other programs: the same llama-server (127.0.0.1 only),
  // with a key that stays the same between starts. Applied by restarting.
  const newApiKey = () => `bz-${crypto.randomBytes(24).toString('hex')}`;
  handle('api:setEnabled', (on) => {
    const s = settings.get();
    settings.update({ apiEnabled: Boolean(on), apiKey: on && !s.apiKey ? newApiKey() : s.apiKey });
    setup.restart();
    return settingsView();
  });
  handle('api:newKey', () => {
    settings.update({ apiKey: newApiKey() });
    if (settings.get().apiEnabled) setup.restart();
    refreshAiConfig();
    return settingsView();
  });
  handle('personas:list', () => personas.list());
  handle('personas:save', (p) => wrap(() => personas.save(p || {})));
  handle('personas:delete', (id) => personas.remove(String(id)));
  handle('chats:export', (payload) => wrap(() => exportChat(getWindow(), payload || {})));
  handle('files:extract', (name, bytes) => wrap(() => documents.extractFile(name, bytes)));

  // Updates: only when the user presses the button.
  handle('updates:check', async () => {
    const [appRes, engineRes] = await Promise.all([wrap(() => updates.checkApp()), wrap(() => updates.checkEngine(setup.nvidia))]);
    return { app: appRes, engine: engineRes };
  });
  handle('updates:engine', () => wrap(() => setup.updateEngine()));
  handle('updates:downloadApp', () =>
    wrap(() =>
      updates.downloadApp((pct) => {
        const w = getWindow();
        if (w && !w.isDestroyed()) w.webContents.send('updates:progress', pct);
      }),
    ),
  );
  handle('updates:installApp', () => wrap(() => updates.installApp()));
  handle('updates:openRelease', (url) => {
    if (typeof url === 'string' && url.startsWith(updates.APP_RELEASES_PAGE)) shell.openExternal(url);
  });

  handle('web:search', (query) => wrap(() => web.search(String(query || '').slice(0, 300))));
  handle('web:open', (url) => wrap(() => web.openPage(String(url || '').slice(0, 2000))));
  // Source links under answers open in the user's browser (https/http only).
  handle('web:openExternal', (url) => {
    try {
      const u = new URL(String(url));
      if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href);
    } catch {}
  });

  handle('chats:list', () => chats.list());
  handle('chats:get', (id) => chats.get(String(id)));
  handle('chats:save', (chat) => chats.save(chat || {}));
  handle('chats:rename', (id, title) => chats.rename(String(id), String(title || '')));
  handle('chats:delete', (id) => chats.remove(String(id)));
  handle('chats:setMeta', (id, meta) => chats.setMeta(String(id), { pinned: meta && meta.pinned !== undefined ? Boolean(meta.pinned) : undefined, folder: meta && meta.folder !== undefined ? String(meta.folder) : undefined }));
  // Backup of every chat in one file, and restoring from such a file. The
  // user picks the file each time.
  handle('chats:backup', () =>
    wrap(async () => {
      const stamp = new Date().toISOString().slice(0, 10);
      const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), { title: tr('backup'), defaultPath: `nakhla-chats-${stamp}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (canceled || !filePath) return null;
      // 1.0: the memory, instructions, personas and choices go with the chats.
      const s = settings.get();
      const data = { ...chats.exportAll(), settings: Object.fromEntries(BACKUP_SETTINGS.filter((k) => k in s).map((k) => [k, s[k]])), personas: personas.list() };
      fs.writeFileSync(filePath, JSON.stringify(data), 'utf8');
      return { count: data.chats.length };
    }),
  );
  handle('chats:restore', () =>
    wrap(async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), { title: tr('restore'), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (canceled || !filePaths[0]) return null;
      const st = fs.statSync(filePaths[0]);
      if (st.size > 1024 * 1024 * 1024) throw new AppError('backup-invalid', 'file over 1 GB');
      let data;
      try {
        data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
      } catch (err) {
        throw new AppError('backup-invalid', err.message);
      }
      let res;
      try {
        res = chats.importAll(data);
      } catch (err) {
        throw new AppError('backup-invalid', err.message);
      }
      if (data.settings && typeof data.settings === 'object') settings.update(Object.fromEntries(Object.entries(data.settings).filter(([k]) => BACKUP_SETTINGS.includes(k))));
      if (Array.isArray(data.personas)) for (const p of data.personas.slice(0, 200)) wrap(() => personas.save(p || {}));
      return res;
    }),
  );
  handle('chats:search', (q) => chats.search(String(q || '').slice(0, 200)));
  // A Word or PDF file translated whole (translate.js).
  handle('translate:parse', (name, bytes) => wrap(() => require('./translate').parse(name, bytes)));
  handle('translate:build', (id, list, lang, suffix) => wrap(() => require('./translate').build(getWindow(), id, list, String(lang || ''), String(suffix || ''))));
  handle('translate:reveal', (file) => require('./translate').reveal(file));

  handle('device:summary', () => monitor.modelSummary());

  // Programming page: VS Code (VSCodium) shown inside the window (vscode.js).
  const cleanBounds = (b) => (b && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(Number(b[k]))) ? { x: Number(b.x), y: Number(b.y), width: Number(b.width), height: Number(b.height) } : null);
  // The AI in VS Code follows the running model and the API's port and key.
  const refreshAiConfig = () => {
    const s = settings.get();
    if (!vscode.aiInstalled() || !s.apiEnabled || !s.apiKey) return false;
    const model = models.findModel(setup.snapshot().modelId || s.activeModelId);
    vscode.syncContinueConfig({ port: setup.port || s.port, apiKey: s.apiKey, modelName: model && model.name });
    return true;
  };
  // The engine moved to another port: Continue follows.
  setup.on('port-changed', () => refreshAiConfig());
  let codeFolder = null; // a folder to open next time the page shows (then cleared)
  // Code completion: the coding model's server, and Continue pointed at it.
  const refreshCoder = async () => {
    if (!settings.get().codeComplete || !vscode.aiInstalled()) return false;
    const s = await coder.ensureServer();
    vscode.syncAutocomplete({ port: s.port, key: s.key }, coder.MODEL_NAME);
    return true;
  };
  handle('vscode:codeComplete', (on) =>
    wrap(async () => {
      settings.update({ codeComplete: Boolean(on) });
      if (on) return refreshCoder();
      coder.stop();
      vscode.syncAutocomplete(null);
      return false;
    }),
  );
  handle('vscode:status', () => ({ ...vscode.status(), codeComplete: settings.get().codeComplete, ai: vscode.aiInstalled(), aiReady: vscode.aiInstalled() && settings.get().apiEnabled, folder: vscode.currentFolder() || codeFolder || vscode.projectsDir() }));
  handle('vscode:plan', () => wrap(() => vscode.plan()));
  handle('vscode:install', () =>
    wrap(() =>
      vscode.install((p) => {
        const w = getWindow();
        if (w && !w.isDestroyed()) w.webContents.send('vscode:progress', p);
      }),
    ),
  );
  handle('vscode:show', (bounds) =>
    wrap(async () => {
      const b = cleanBounds(bounds);
      if (!b) throw new AppError('vscode-failed', 'bad bounds');
      fs.mkdirSync(vscode.projectsDir(), { recursive: true });
      refreshAiConfig();
      refreshCoder().catch(() => {}); // in the background; the page opens meanwhile
      const folder = codeFolder;
      codeFolder = null;
      return vscode.showView(getWindow(), b, folder);
    }),
  );
  handle('vscode:bounds', (bounds) => vscode.setBounds(cleanBounds(bounds)));
  handle('vscode:hide', () => vscode.hideView());
  handle('vscode:openFolder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), { title: tr('pickProject'), properties: ['openDirectory', 'createDirectory'] });
    if (canceled || !filePaths.length) return null;
    codeFolder = filePaths[0];
    return codeFolder;
  });
  handle('vscode:openProjects', () => {
    fs.mkdirSync(vscode.projectsDir(), { recursive: true });
    codeFolder = vscode.projectsDir();
    return codeFolder;
  });
  handle('vscode:snippet', (code, lang) => {
    codeFolder = vscode.saveSnippet(String(code || '').slice(0, 2_000_000), String(lang || ''));
    return codeFolder;
  });
  handle('vscode:restart', () => {
    vscode.stop();
    return true;
  });
  // Turns on the local API (fixed key) if needed, installs Continue from
  // Open VSX, and points it at the running model.
  handle('vscode:askAi', () => vscode.focusAi());
  handle('vscode:connectAi', () =>
    wrap(async () => {
      const s = settings.get();
      if (!s.apiEnabled || !s.apiKey) {
        settings.update({ apiEnabled: true, apiKey: s.apiKey || newApiKey() });
        await setup.restart(); // the port is settled after this
      }
      await vscode.installAi();
      refreshAiConfig();
      vscode.reloadView();
      return true;
    }),
  );

  // User-initiated only (a click on a code block): the save dialog decides
  // where the file goes.
  handle('file:saveText', async (content, lang) => {
    const ext = CODE_EXT[String(lang || '').toLowerCase()] || 'txt';
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
      title: tr('saveCode'),
      defaultPath: `code.${ext}`,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }, { name: '*', extensions: ['*'] }],
    });
    if (canceled || !filePath) return { saved: false };
    fs.writeFileSync(filePath, String(content ?? ''), 'utf8');
    return { saved: true };
  });

  handle('monitor:info', () => monitor.info());
  handle('monitor:start', (intervalMs, client) => monitor.start(client === 'overlay' ? 'overlay' : 'device', Number(intervalMs)));
  handle('monitor:stop', (client) => monitor.stop(client === 'overlay' ? 'overlay' : 'device'));
  handle('monitor:last', () => monitor.last);

  let lastBench = null;
  handle('bench:run', async () => {
    try {
      lastBench = await runBenchmark({ connection: setup.connection(), nvidia: setup.nvidia });
      return { ok: true, result: lastBench };
    } catch (err) {
      const e = toAppError(err, 'bench-failed');
      return { ok: false, error: { code: e.code, detail: e.detail } };
    }
  });
  handle('report:export', async () =>
    exportReport(getWindow(), { info: await monitor.info(), last: monitor.last, bench: lastBench, setupState: setup.snapshot() }),
  );
}

module.exports = { registerIpc };
