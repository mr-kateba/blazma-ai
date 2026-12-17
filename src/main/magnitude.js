'use strict';

// Magnitude (https://github.com/magnitudedev/magnitude, Apache-2.0) as a
// built-in engine. Everything lives in <userData>/magnitude:
//   cli/<version>/magnitude.exe   the official Windows CLI, downloaded by the app
//   cli/current                   the version in use
//   home/.magnitude               Magnitude's own data: models, cache, logs, config
// Nothing is installed on the system: no PATH, registry, service or admin.
// The program and its models are downloaded only when the user turns it on.
//
// Download checks (the same ones Magnitude's install.ps1 makes):
//   1. the release offer from magnitude.dev names a GitHub release asset;
//   2. size and SHA-256 match the offer, and GitHub's own digest of the asset;
//   3. every program file carries a valid Authenticode signature of
//      "Magnitude AI Inc." with a timestamp;
//   4. the downloaded magnitude.exe checks the offer's publisher signature.
//
// "magnitude serve" refuses to run outside a kill-on-close Windows job (its
// own launcher looks for the CLI in the user's profile), so a hidden
// PowerShell puts itself in such a job and starts the server inside it: when
// the app stops it, or the app dies, the whole tree goes with it.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn, execFile } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { net } = require('electron');
const paths = require('./paths');
const { downloadFile, sha256File, freeBytes } = require('./download');
const { extractTarGz } = require('./untar');
const { killTree } = require('./server');
const { AppError, toAppError } = require('./errors');

const ORIGIN = 'https://magnitude.dev';
const PUBLISHER = 'Magnitude AI Inc.';
const ASSET_RE = /^https:\/\/github\.com\/magnitudedev\/magnitude\/releases\/download\/[^\s?#]+$/;
const REQUIRED = ['magnitude.exe', 'magnitude-service.exe', 'desktop-host.node', 'magnitude-launcher.exe'];
const SIGNED = ['magnitude.exe', 'magnitude-service.exe', 'desktop-host.node'];
const LOG_LINES = 400;
const START_TIMEOUT_MS = 6 * 60 * 1000; // the first start measures the card and can take minutes
const MAX_RESTARTS = 3;

const root = () => path.join(paths.userData(), 'magnitude');
const cliRoot = () => path.join(root(), 'cli');
const home = () => path.join(root(), 'home');
const dataDir = () => path.join(home(), '.magnitude');
const hostScript = () => path.join(root(), 'nakhla-host.ps1');
const pidFile = () => path.join(root(), 'host.pid');
const logFile = () => path.join(root(), 'nakhla-magnitude.log');

function installedVersion() {
  try {
    const v = fs.readFileSync(path.join(cliRoot(), 'current'), 'utf8').trim();
    if (/^[0-9A-Za-z.+-]+$/.test(v) && fs.existsSync(path.join(cliRoot(), v, 'magnitude.exe'))) return v;
  } catch {}
  return null;
}

const exePath = (v = installedVersion()) => (v ? path.join(cliRoot(), v, 'magnitude.exe') : null);

function childEnv(port) {
  const env = { ...process.env, HOME: home(), USERPROFILE: home(), NO_COLOR: '1' };
  if (port) env.MAGNITUDE_PORT = String(port);
  // Never inherit a proxy for loopback calls between Magnitude's processes.
  env.NO_PROXY = [env.NO_PROXY, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
  return env;
}

// Magnitude's settings for this copy: updates come with Nakhla AI (pinned),
// only this computer can reach it, no first-run screens.
function writeConfig(version) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const file = path.join(dataDir(), 'config.json');
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch {}
  cfg.autoDownloadUpdates = false;
  if (version) cfg.pinnedVersion = version;
  cfg.onboarding = 'Completed';
  cfg.network = { ...(cfg.network || {}), enabled: false };
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2), 'utf8');
}

function run(file, args, { env, timeoutMs = 120000, cwd } = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { env, cwd, windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ ok: !err, code: err ? err.code : 0, stdout: String(stdout || ''), stderr: String(stderr || '') }),
    );
  });
}

const powershell = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

async function authenticode(file) {
  const script =
    "$ErrorActionPreference='Stop';$s=Get-AuthenticodeSignature -LiteralPath $env:NAKHLA_FILE;" +
    "[Console]::Out.Write(('{0}|{1}|{2}' -f $s.Status,$s.SignerCertificate.GetNameInfo('SimpleName',$false),[bool]$s.TimeStamperCertificate))";
  const r = await run(powershell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    env: { ...process.env, NAKHLA_FILE: file },
    timeoutMs: 60000,
  });
  const [status, signer, stamped] = r.stdout.trim().split('|');
  return status === 'Valid' && signer === PUBLISHER && stamped === 'True';
}

async function fetchJson(url) {
  let res;
  try {
    res = await net.fetch(url, { headers: { 'User-Agent': 'Nakhla-AI', Accept: 'application/json' } });
  } catch (err) {
    throw new AppError('network', err.message);
  }
  if (!res.ok) throw new AppError('network', `HTTP ${res.status} for ${url}`);
  return res.json();
}

// Downloads and checks the newest stable CLI unless it is already here.
// onProgress({ stage: 'download' | 'verify', done, total })
async function install({ onProgress = () => {}, force = false } = {}) {
  const current = installedVersion();
  if (current && !force) return { version: current, fresh: false };

  const offer = await fetchJson(`${ORIGIN}/api/installer?os=windows&arch=${process.arch === 'arm64' ? 'arm64' : 'x64'}&package=cli-only&offer=1`);
  const version = String((offer.release && offer.release.version) || '');
  const bytes = Number(offer.release && offer.release.bytes);
  const sha = String((offer.release && offer.release.sha256) || '');
  const url = String(offer.download || '');
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version) || !ASSET_RE.test(url) || !(bytes > 0 && bytes < 2 ** 31) || !/^[a-f0-9]{64}$/.test(sha)) {
    throw new AppError('magnitude-verify', 'unexpected release offer');
  }
  if (current === version && !force) return { version, fresh: false };

  // GitHub's own record of the asset must agree with the offer.
  const tag = decodeURIComponent(url.split('/releases/download/')[1].split('/')[0]);
  const asset = url.split('/').pop();
  try {
    const rel = await fetchJson(`https://api.github.com/repos/magnitudedev/magnitude/releases/tags/${encodeURIComponent(tag)}`);
    const a = (rel.assets || []).find((x) => x.name === asset);
    if (a && a.digest && a.digest !== `sha256:${sha}`) throw new AppError('magnitude-verify', 'GitHub digest differs from the offer');
  } catch (err) {
    if (err instanceof AppError && err.code === 'magnitude-verify') throw err;
    // GitHub's API is rate limited; the offer's checksum and the signatures still apply.
  }

  fs.mkdirSync(root(), { recursive: true });
  // The archive, the unpacked copy and room to spare.
  if ((await freeBytes(root())) < bytes * 4) throw new AppError('disk-full', `need ${bytes * 4} bytes`);

  const archive = path.join(root(), `magnitude-cli-${version}.tar.gz`);
  const offerFile = path.join(root(), `offer-${version}.json`);
  fs.writeFileSync(offerFile, JSON.stringify(offer), 'utf8');
  await downloadFile(url, archive, { expectedSize: bytes, sha256: sha, onProgress: (done, total) => onProgress({ stage: 'download', done, total }) });
  onProgress({ stage: 'verify', done: 0, total: 0 });
  if ((await sha256File(archive)) !== sha) throw new AppError('magnitude-verify', 'checksum');

  const staging = path.join(cliRoot(), `.staging-${version}`);
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  try {
    await extractTarGz(archive, staging);
    for (const f of REQUIRED) if (!fs.existsSync(path.join(staging, f))) throw new AppError('magnitude-verify', `missing ${f}`);
    for (const f of SIGNED) if (!(await authenticode(path.join(staging, f)))) throw new AppError('magnitude-verify', `signature of ${f}`);
    const v = await run(path.join(staging, 'magnitude.exe'), ['_verify-windows-installation', offerFile, archive, 'stable', 'cli-only'], { env: childEnv(), timeoutMs: 120000 });
    if (!v.ok) throw new AppError('magnitude-verify', `publisher signature: ${(v.stderr || v.stdout).trim().slice(0, 300)}`);
    const reported = await run(path.join(staging, 'magnitude.exe'), ['--version'], { env: childEnv(), timeoutMs: 60000 });
    if (reported.stdout.trim() !== version) throw new AppError('magnitude-verify', `reports ${reported.stdout.trim()}`);
    const target = path.join(cliRoot(), version);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(staging, target);
    fs.writeFileSync(path.join(cliRoot(), 'current'), version, 'utf8');
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.rmSync(archive, { force: true });
    fs.rmSync(offerFile, { force: true });
  }
  // Older versions of the program (never the models).
  for (const name of fs.readdirSync(cliRoot())) {
    if (name !== version && name !== 'current') fs.rmSync(path.join(cliRoot(), name), { recursive: true, force: true });
  }
  writeConfig(version);
  return { version, fresh: true };
}

// One CLI command against the running server, answered as JSON.
async function cli(args, { port, timeoutMs = 60000 } = {}) {
  const exe = exePath();
  if (!exe) throw new AppError('magnitude-missing');
  const r = await run(exe, [...args, '--json'], { env: childEnv(port), timeoutMs, cwd: path.dirname(exe) });
  const text = r.stdout.trim();
  let json = null;
  try {
    json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {}
  if (!r.ok && !json) throw new AppError('magnitude-cli', (r.stderr || r.stdout).trim().slice(0, 400) || `exit ${r.code}`);
  return json;
}

const HOST_PS1 = String.raw`# Nakhla AI: runs "magnitude.exe serve" inside a kill-on-close job object.
param([Parameter(Mandatory = $true)][string]$Exe)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NakhlaJob {
  [StructLayout(LayoutKind.Sequential)] struct BASIC { public long a; public long b; public uint LimitFlags; public UIntPtr c; public UIntPtr d; public uint e; public UIntPtr f; public uint g; public uint h; }
  [StructLayout(LayoutKind.Sequential)] struct IO { public ulong a, b, c, d, e, f; }
  [StructLayout(LayoutKind.Sequential)] struct EXT { public BASIC Basic; public IO Io; public UIntPtr p1, p2, p3, p4; }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateJobObjectW(IntPtr a, IntPtr n);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, ref EXT info, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  static IntPtr job;
  public static void Enter() {
    job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
    if (job == IntPtr.Zero) throw new Exception("CreateJobObject " + Marshal.GetLastWin32Error());
    EXT info = new EXT();
    info.Basic.LimitFlags = 0x2000;
    if (!SetInformationJobObject(job, 9, ref info, Marshal.SizeOf(typeof(EXT)))) throw new Exception("SetInformationJobObject " + Marshal.GetLastWin32Error());
    if (!AssignProcessToJobObject(job, GetCurrentProcess())) throw new Exception("AssignProcessToJobObject " + Marshal.GetLastWin32Error());
  }
}
'@
[NakhlaJob]::Enter()
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $Exe
$psi.Arguments = 'serve'
$psi.WorkingDirectory = Split-Path -Parent $Exe
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.StandardOutputEncoding = [Text.Encoding]::UTF8
$psi.StandardErrorEncoding = [Text.Encoding]::UTF8
$psi.EnvironmentVariables['MAGNITUDE_CLI_LAUNCHER_PROTOCOL'] = '1'
# Magnitude's data folder is Nakhla AI's; PowerShell itself keeps the user's own profile.
$psi.EnvironmentVariables['HOME'] = $env:NAKHLA_MAGNITUDE_HOME
$psi.EnvironmentVariables['USERPROFILE'] = $env:NAKHLA_MAGNITUDE_HOME
$p = [System.Diagnostics.Process]::Start($psi)
[Console]::Out.WriteLine("nakhla-host: magnitude pid $($p.Id)")
[Console]::Out.Flush()
$o = $p.StandardOutput; $e = $p.StandardError
$t1 = $o.ReadLineAsync(); $t2 = $e.ReadLineAsync()
while ($true) {
  if ($t1 -ne $null -and $t1.IsCompleted) { $l = $t1.Result; if ($l -eq $null) { $t1 = $null } else { [Console]::Out.WriteLine($l); [Console]::Out.Flush(); $t1 = $o.ReadLineAsync() } }
  if ($t2 -ne $null -and $t2.IsCompleted) { $l = $t2.Result; if ($l -eq $null) { $t2 = $null } else { [Console]::Out.WriteLine($l); [Console]::Out.Flush(); $t2 = $e.ReadLineAsync() } }
  if ($t1 -eq $null -and $t2 -eq $null) { break }
  Start-Sleep -Milliseconds 50
}
$p.WaitForExit()
exit $p.ExitCode
`;

function getJson(port, p, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(body);
        } catch {}
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve({ status: 0, json: null }));
  });
}

// The server's lifecycle: start hidden on a free loopback port, health check,
// restart after a crash (a few times), stop only its own process tree.
class MagnitudeServer extends EventEmitter {
  constructor() {
    super();
    this.child = null;
    this.port = null;
    this.state = 'stopped'; // stopped | starting | ready | failed
    this.log = [];
    this.stopping = false;
    this.restarts = [];
    this.readyWaiters = [];
    this.healthTimer = null;
  }

  logTail(n = 60) {
    return this.log.slice(-n).join('\n');
  }

  setState(s, detail = null) {
    if (this.state === s) return;
    this.state = s;
    this.emit('state', s, detail);
    if (s === 'ready' || s === 'failed' || s === 'stopped') {
      const waiters = this.readyWaiters;
      this.readyWaiters = [];
      for (const w of waiters) w(s === 'ready' ? null : new AppError('magnitude-start', detail || this.logTail(20)));
    }
  }

  pushLog(line) {
    this.log.push(line);
    if (this.log.length > LOG_LINES) this.log.shift();
    try {
      fs.appendFileSync(logFile(), `${line}\n`);
    } catch {}
  }

  running() {
    return Boolean(this.child) && this.state === 'ready';
  }

  // Resolves once /health answers Ready; rejects with magnitude-start.
  async start(port) {
    if (this.child && this.port === port) return this.whenReady();
    await this.stop();
    const version = installedVersion();
    if (!version) throw new AppError('magnitude-missing');
    writeConfig(version);
    fs.writeFileSync(hostScript(), HOST_PS1, 'utf8');
    try {
      fs.writeFileSync(logFile(), '');
    } catch {}
    this.port = port;
    this.stopping = false;
    this.log = [];
    this.spawn(version);
    return this.whenReady();
  }

  spawn(version) {
    const exe = exePath(version);
    const child = spawn(powershell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', hostScript(), '-Exe', exe], {
      cwd: root(),
      // PowerShell keeps the real profile and LOCALAPPDATA (its caches go
      // there, not into the app folder); only magnitude.exe gets the app's.
      env: { ...process.env, MAGNITUDE_PORT: String(this.port), NAKHLA_MAGNITUDE_HOME: home(), NO_COLOR: '1', NO_PROXY: childEnv().NO_PROXY },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    this.startedAt = Date.now();
    try {
      fs.writeFileSync(pidFile(), JSON.stringify({ pid: child.pid }), 'utf8');
    } catch {}
    const onData = (buf) => {
      for (const line of buf.toString('utf8').split(/\r?\n/)) if (line.trim()) this.pushLog(line);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('error', (err) => this.pushLog(`spawn error: ${err.message}`));
    child.once('exit', (code) => this.onExit(child, code));
    this.setState('starting');
    clearInterval(this.healthTimer);
    this.healthTimer = setInterval(() => this.poll(), 1000);
  }

  async poll() {
    if (!this.child) return;
    const r = await getJson(this.port, '/health');
    const tag = r.json && r.json.state && r.json.state._tag;
    if (r.status === 200 && (tag === 'Ready' || !tag)) {
      this.hardware = (r.json && r.json.state && r.json.state.hardware) || null;
      this.version = (r.json && r.json.version) || installedVersion();
      this.setState('ready');
    } else if (this.state === 'ready' && r.status === 0) {
      this.pushLog('nakhla: health check failed');
    } else if (this.state === 'starting' && Date.now() - this.startedAt > START_TIMEOUT_MS) {
      this.pushLog('nakhla: start timed out');
      const c = this.child;
      this.stopping = true;
      this.setState('failed', 'start timed out');
      if (c) killTree(c.pid, true);
    }
  }

  onExit(child, code) {
    if (this.child !== child) return;
    clearInterval(this.healthTimer);
    this.healthTimer = null;
    this.child = null;
    try {
      fs.rmSync(pidFile(), { force: true });
    } catch {}
    this.pushLog(`nakhla: server exited (${code})`);
    if (this.stopping) return this.setState('stopped');
    const wasReady = this.state === 'ready';
    const now = Date.now();
    this.restarts = this.restarts.filter((t) => now - t < 10 * 60 * 1000);
    // A crash after it had worked: start again, a few times at most.
    if (wasReady && this.restarts.length < MAX_RESTARTS) {
      this.restarts.push(now);
      this.emit('restarting');
      setTimeout(() => {
        if (!this.child && !this.stopping) this.spawn(installedVersion());
      }, 1500 * this.restarts.length);
      this.state = 'starting';
      return;
    }
    this.setState('failed', this.logTail(20));
    this.emit('crashed', this.logTail(20));
  }

  whenReady() {
    if (this.state === 'ready') return Promise.resolve();
    if (!this.child) return Promise.reject(new AppError('magnitude-start', this.logTail(20)));
    return new Promise((resolve, reject) => this.readyWaiters.push((err) => (err ? reject(err) : resolve())));
  }

  stop() {
    const child = this.child;
    clearInterval(this.healthTimer);
    this.healthTimer = null;
    if (!child) {
      this.setState('stopped');
      return Promise.resolve();
    }
    this.stopping = true;
    return new Promise((resolve) => {
      child.once('exit', () => resolve());
      killTree(child.pid, true);
      setTimeout(resolve, 5000);
    });
  }

  stopSync() {
    if (!this.child) return;
    this.stopping = true;
    killTree(this.child.pid, true);
    try {
      fs.rmSync(pidFile(), { force: true });
    } catch {}
  }
}

// A host left running by a crashed app: kill it only if that PID is still
// our PowerShell running nakhla-host.ps1 (PIDs get reused).
async function cleanupOrphan() {
  let pid;
  try {
    pid = Number(JSON.parse(fs.readFileSync(pidFile(), 'utf8')).pid);
  } catch {
    return false;
  }
  fs.rmSync(pidFile(), { force: true });
  if (!Number.isInteger(pid) || pid <= 0) return false;
  const r = await run(powershell(), ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], { timeoutMs: 30000 });
  if (!/nakhla-host\.ps1/i.test(r.stdout)) return false;
  killTree(pid, true);
  return true;
}

// ---- models ----------------------------------------------------------------

const speedAt = (assessment) => {
  const perf = assessment && assessment.residency && assessment.residency.performance;
  const s = perf && Array.isArray(perf.samples) ? perf.samples[0] : null;
  return s ? Math.round(s.estimatedTokensPerSecond) : null;
};

// One model in the shape the pages use.
function shape(x, extra = {}) {
  const ex = x.explore || {};
  const pres = x.presentation || {};
  const serving = x.servingState || {};
  const a = serving.assessment || {};
  const placement = a.placement || {};
  const acq = x.acquisitionState || null;
  return {
    id: x.modelId,
    base: ex.groupId || null,
    name: [pres.displayName, pres.variantLabel].filter(Boolean).join(' '),
    maker: (pres.developer && pres.developer.name) || null,
    license: pres.license || null,
    sizeBytes: (ex.quant && ex.quant.downloadBytes) || x.storageBytes || 0,
    params: (ex.parameterization && ex.parameterization.totalParameters) || null,
    intelligence: ex.intelligence || null,
    fits: a._tag === 'Fits',
    speed: speedAt(a),
    onGpuBytes: placement.deviceBytes || 0,
    inRamBytes: placement.hostBytes || 0,
    fromDisk: Boolean(placement.diskBytes),
    vision: Boolean(serving.capabilities && serving.capabilities.vision),
    state: acq ? acq._tag : extra.installed ? 'Installed' : 'Available',
    progress: acq && acq.progress ? { done: acq.progress.completedBytes || 0, total: acq.progress.totalBytes || 0, rate: acq.progress.bytesPerSecond || 0 } : null,
    ...extra,
  };
}

async function listModels(port) {
  const [rec, loc] = await Promise.all([cli(['models', 'recommend', '--limit', '12'], { port }).catch(() => null), cli(['models', 'list'], { port }).catch(() => null)]);
  const local = ((loc && loc.models) || []).map((m) => {
    const done = !m.acquisitionState || m.acquisitionState._tag === 'Installed';
    return shape(m, { downloaded: done, installed: done });
  });
  const ids = new Set(local.map((m) => m.id));
  const recommended = ((rec && rec.models) || []).map((r) => r.model).filter((m) => m && !ids.has(m.modelId)).map((m) => shape(m, { downloaded: false }));
  for (const m of local) m.recommended = ((rec && rec.models) || []).some((r) => r.model && r.model.modelId === m.id);
  for (const m of recommended) m.recommended = true;
  return { initializing: Boolean((rec && rec.initializing) || (loc && loc.initializing)), models: [...local, ...recommended] };
}

// The model Simple mode suggests: runs fully in memory (no disk streaming),
// at a usable speed, downloadable with the free space, the smartest of those.
function pickRecommended(models, freeDisk) {
  const ok = models.filter((m) => m.fits && !m.fromDisk && (m.speed == null || m.speed >= 15) && m.sizeBytes > 0 && m.sizeBytes < freeDisk - 5 * 2 ** 30);
  ok.sort((a, b) => (b.intelligence || 0) - (a.intelligence || 0) || a.sizeBytes - b.sizeBytes);
  return ok[0] || null;
}

module.exports = {
  root,
  dataDir,
  installedVersion,
  install,
  cli,
  listModels,
  pickRecommended,
  MagnitudeServer,
  cleanupOrphan,
  getJson,
  logFile,
  toAppError,
  freeBytes,
  osFree: () => os.freemem(),
};
