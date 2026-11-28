'use strict';

// Owns the llama-server child process: start, health polling, stop, and
// cleanup of a server left behind by a previous crash of the app.

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const paths = require('./paths');
const { run } = require('./exec');

const LOG_LINES = 300;

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}

function randomFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// The preferred port when it is free, else one the system assigns.
// pickPort(0) means "any free port" (port 0 itself always binds, so it is
// never returned: the program would listen elsewhere than we connect).
async function pickPort(preferred) {
  return preferred > 0 && (await isPortFree(preferred)) ? preferred : randomFreePort();
}

// Maps llama-server's log to an error code. Patterns are taken from the
// llama.cpp sources (download.cpp, hf-cache.cpp, ggml-cuda, server-http.cpp).
function classifyLog(log, { gpu }) {
  if (/couldn't bind HTTP server socket/.test(log)) return 'port-in-use';
  if (/No space left on device|not enough space|ENOSPC/i.test(log)) return 'disk-full';
  if (/cudaMalloc failed|out of memory|failed to allocate|unable to allocate/i.test(log)) {
    return gpu ? 'vram-insufficient' : 'ram-insufficient';
  }
  if (/failed to download model|download failed|get_repo_commit: error|failed to resolve commit/.test(log)) {
    return 'network';
  }
  if (/error loading model|failed to load model/.test(log)) return 'model-load-failed';
  return 'server-crashed';
}

class LlamaServer extends EventEmitter {
  constructor() {
    super();
    this.child = null;
    this.state = 'stopped'; // stopped | starting | loading | ready
    this.port = null;
    this.apiKey = null;
    this.log = [];
    this.stopping = false;
    this.healthTimer = null;
    this.options = null;
  }

  logTail(n = 60) {
    return this.log.slice(-n).join('\n');
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.emit('state', state);
  }

  // options: { exe, hf | modelPath (+ mmprojPath), modelsDir, contextSize,
  //            gpuLayers, kvCache, idleUnloadMin, speculative, draftHf, port, offline, vision, apiKey }
  start(options) {
    if (this.child) throw new Error('llama-server already running');
    this.options = options;
    this.port = options.port;
    // A fixed key when other programs may use the server (settings > API),
    // otherwise a new random key each start, known only to this app.
    this.apiKey = options.apiKey || crypto.randomBytes(24).toString('hex');
    this.log = [];
    this.stopping = false;

    // A model from Hugging Face (-hf, cached under LLAMA_CACHE) or a GGUF file
    // already on this computer (-m), e.g. imported from Ollama.
    const source = options.modelPath ? ['-m', options.modelPath] : ['-hf', options.hf];
    const args = [
      ...source,
      '--jinja',
      // Automatic (-1): no -ngl, so llama.cpp's --fit (on by default) puts
      // all layers on the card when they fit, and otherwise keeps the rest
      // (MoE expert weights first) in system memory instead of failing.
      ...(options.gpuLayers >= 0 ? ['-ngl', String(options.gpuLayers)] : []),
      '-c', String(options.contextSize),
      '--host', '127.0.0.1',
      '--port', String(options.port),
      '--no-webui',
      '--cors-origins', 'app://blazma',
    ];
    // Without --no-mmproj, -hf also fetches and loads the model's vision
    // projector (mmproj) so the chat can take images.
    if (options.modelPath) {
      if (options.mmprojPath) args.push('--mmproj', options.mmprojPath);
    } else {
      if (!options.vision) args.push('--no-mmproj');
      if (options.offline) args.push('--offline');
    }
    // A picture is read in one pass with non-causal attention, so the batch
    // must hold all its tokens: a 1536 px screenshot is about 700 tokens on
    // Gemma 4, more than the default 512, and llama-server aborts
    // (GGML_ASSERT n_ubatch >= n_tokens, llama-context.cpp).
    // 1536 holds the largest picture the chat sends (about 1100 tokens) and
    // takes ~600 MB less of the card than 2048. The vision part runs on the
    // processor (1.6 s per picture instead of 1.2 s, ~300 MB less): together
    // about 2 GB stay free on a 12 GB card with a 12B model and 64K context.
    // Without that room anything else that needs the card (speech, a browser
    // video, a game) makes Windows move part of the model to normal memory,
    // and it stays at ~3 tokens/s until the engine restarts.
    if (options.mmprojPath || (!options.modelPath && options.vision)) args.push('-b', '2048', '-ub', '1536', '--no-mmproj-offload');
    // Quantized KV cache: about half (q8_0) or a quarter (q4_0) of the memory
    // for the same context. A quantized V cache switches Flash Attention on
    // automatically when it is 'auto' (the default; llama-context.cpp).
    if (options.kvCache && options.kvCache !== 'f16') args.push('-ctk', options.kvCache, '-ctv', options.kvCache);
    // Sleep on idle (tools/server/README.md, "Sleeping on Idle"): the model and
    // its memory leave the card and RAM after this many seconds without a
    // request, and the next request loads it again. /health does not wake it.
    if (options.idleUnloadMin > 0) args.push('--sleep-idle-seconds', String(Number(process.env.BLAZMA_IDLE_SECONDS) || options.idleUnloadMin * 60)); // env: testing
    // Speculative decoding (common/arg.cpp): a small model of the same family
    // proposes the next words and the big one checks them in one step
    // (--spec-draft-hf + --spec-type draft-simple), and/or words are proposed
    // from text already in the conversation (--spec-default, ngram-mod), which
    // helps most when code or text is repeated. The answer is the same.
    if (options.draftHf) args.push('--spec-draft-hf', options.draftHf, '--spec-type', 'draft-simple');
    if (options.speculative === 'ngram' || options.speculative === 'draft') args.push('--spec-default');

    const env = {
      ...process.env,
      LLAMA_CACHE: options.modelsDir,
      // Passed by environment so the key never shows up in the process list.
      LLAMA_API_KEY: this.apiKey,
    };
    if (options.hfEndpoint) env.HF_ENDPOINT = options.hfEndpoint;

    fs.mkdirSync(options.modelsDir, { recursive: true });
    const child = spawn(options.exe, args, {
      cwd: path.dirname(options.exe),
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;

    const onData = (buf) => {
      for (const line of buf.toString('utf8').split(/\r?\n/)) {
        if (!line.trim()) continue;
        this.log.push(line);
        if (this.log.length > LOG_LINES) this.log.shift();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);

    child.once('error', (err) => {
      this.log.push(`spawn error: ${err.message}`);
    });
    child.once('exit', (code, signal) => {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
      this.child = null;
      removePidFile();
      const expected = this.stopping;
      const tail = this.logTail();
      this.setState('stopped');
      this.emit('exit', {
        code,
        signal,
        expected,
        errorCode: expected ? null : classifyLog(tail, { gpu: options.gpuLayers !== 0 }),
        log: tail,
      });
    });

    writePidFile(child.pid, options.exe);
    this.setState('starting');
    this.healthTimer = setInterval(() => this.pollHealth(), 500);
  }

  async pollHealth() {
    if (!this.child) return;
    try {
      const res = await fetch(`http://127.0.0.1:${this.port}/health`, { signal: AbortSignal.timeout(2000) });
      if (res.status === 200) this.setState('ready');
      else if (res.status === 503) this.setState('loading');
    } catch {
      // Not listening yet (still downloading) or already gone.
    }
  }

  stop() {
    const child = this.child;
    if (!child) return Promise.resolve();
    this.stopping = true;
    return new Promise((resolve) => {
      child.once('exit', () => resolve());
      killTree(child.pid);
      setTimeout(() => {
        if (this.child === child) killTree(child.pid, true);
      }, 3000);
    });
  }

  // Synchronous variant for app shutdown paths where awaiting is not possible.
  stopSync() {
    if (!this.child) return;
    this.stopping = true;
    killTree(this.child.pid, true);
    removePidFile();
  }
}

function killTree(pid, force = false) {
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
    }
  } catch {
    // Already exited.
  }
}

function writePidFile(pid, exe) {
  try {
    fs.writeFileSync(paths.pidFile(), JSON.stringify({ pid, exe }), 'utf8');
  } catch {}
}

function removePidFile() {
  try {
    fs.rmSync(paths.pidFile(), { force: true });
  } catch {}
}

// If the app crashed last time, its llama-server may still be running and
// holding GPU memory. Kill it, but only after confirming the PID still
// belongs to llama-server (PIDs get reused).
async function cleanupOrphan() {
  let info;
  try {
    info = JSON.parse(fs.readFileSync(paths.pidFile(), 'utf8'));
  } catch {
    return false;
  }
  removePidFile();
  const pid = Number(info && info.pid);
  if (!Number.isInteger(pid) || pid <= 0) return false;

  let isOurs = false;
  if (process.platform === 'win32') {
    const r = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
    isOurs = r.ok && /"llama-server\.exe"/i.test(r.stdout);
  } else {
    try {
      isOurs = fs.readlinkSync(`/proc/${pid}/exe`) === info.exe;
    } catch {}
  }
  if (isOurs) killTree(pid, true);
  return isOurs;
}

module.exports = { LlamaServer, pickPort, isPortFree, cleanupOrphan, classifyLog, killTree };
