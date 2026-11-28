'use strict';

// Finds, downloads, verifies and tests a Windows build of llama.cpp from the
// latest GitHub release. Asset names are read from the release at runtime and
// matched by pattern; see docs/PLAN.md for the naming this relies on.

const fs = require('node:fs');
const path = require('node:path');
const { net } = require('electron');
const paths = require('./paths');
const { run } = require('./exec');
const { readJson, writeJson } = require('./jsonfile');
const { downloadFile, freeBytes } = require('./download');
const { extractZip } = require('./extract');
const { AppError } = require('./errors');

const RELEASES_API = 'https://api.github.com/repos/ggml-org/llama.cpp/releases';
const EXE_NAME = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';

const currentFile = () => path.join(paths.engineRoot(), 'current.json');

async function githubJson(url) {
  let res;
  try {
    res = await net.fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Blazma-AI' } });
  } catch (err) {
    throw new AppError('network', err.message);
  }
  if (!res.ok) throw new AppError('engine-release', `GitHub API HTTP ${res.status} for ${url}`);
  return res.json();
}

function toRelease(json) {
  return {
    tag: String(json.tag_name || ''),
    assets: (json.assets || []).map((a) => ({
      name: a.name,
      size: a.size,
      url: a.browser_download_url,
      sha256: /^sha256:([a-f0-9]{64})$/i.exec(a.digest || '')?.[1] || null,
    })),
  };
}

// Windows builds are published as prereleases named bNNNN (release.yml,
// `prerelease: true`), while the release GitHub marks "latest" is a
// versioned one (e.g. v0.5.0, make-release.yml) without Windows archives.
// So take the newest non-draft release that has usable Windows assets.
async function findRelease(nvidia, kind = 'auto') {
  const recent = await githubJson(`${RELEASES_API}?per_page=15`);
  const releases = (Array.isArray(recent) ? recent : []).filter((r) => !r.draft).map(toRelease);
  const usable = releases.find((r) => planVariants(r.assets, nvidia, kind).length);
  if (usable) return usable;
  throw new AppError(
    'engine-no-asset',
    releases.map((r) => `${r.tag}: ${r.assets.filter((a) => /win/i.test(a.name)).length} windows assets`).join('\n') || 'no releases',
  );
}

// The builds of llama.cpp a user can choose between (the engines page). Each
// one is the same program built for a different kind of hardware.
const KINDS = {
  cuda: { asset: null, device: /^\s*CUDA\d+:/m },
  vulkan: { asset: /^llama-.+-bin-win-vulkan-x64\.zip$/, device: /^\s*Vulkan\d+:/m },
  rocm: { asset: /^llama-.+-bin-win-(?:rocm|hip)[\w.-]*-x64\.zip$/, device: /^\s*(?:ROCm|HIP)\d+:/m },
  sycl: { asset: /^llama-.+-bin-win-sycl-x64\.zip$/, device: /^\s*SYCL\d+:/m },
  openvino: { asset: /^llama-.+-bin-win-openvino[\w.-]*-x64\.zip$/, device: null },
  cpu: { asset: /^llama-.+-bin-win-cpu-x64\.zip$/, device: null },
};

// One build of a kind from a release (CUDA: the newest the driver runs).
function variantOf(assets, nvidia, kind) {
  if (kind === 'cuda') {
    if (!nvidia || !nvidia.available) return null;
    return planVariants(assets, nvidia).find((v) => v.kind === 'cuda') || null;
  }
  const k = KINDS[kind];
  const a = k && k.asset ? assets.find((x) => k.asset.test(x.name)) : null;
  return a ? { id: kind, kind, files: [a] } : null;
}

// Ordered list of builds to try: newest CUDA the driver supports, older CUDA,
// then Vulkan, then CPU. Without an NVIDIA GPU only the CPU build is used.
// kind: only that build (chosen on the engines page).
function planVariants(assets, nvidia, kind = 'auto') {
  if (kind && kind !== 'auto') {
    const v = kind === 'cuda' ? null : variantOf(assets, nvidia, kind);
    if (kind !== 'cuda') return v ? [v] : [];
  }
  const variants = [];

  if (nvidia && nvidia.available) {
    const cudaBuilds = [];
    for (const a of assets) {
      const m = /^llama-.+-bin-win-cuda-(\d+)\.(\d+)-x64\.zip$/.exec(a.name);
      if (!m) continue;
      const runtime = assets.find((r) => r.name === `cudart-llama-bin-win-cuda-${m[1]}.${m[2]}-x64.zip`);
      if (!runtime) continue;
      const major = Number(m[1]);
      // CUDA minor-version compatibility: a driver supporting CUDA X.y runs
      // any X.z build, but never a newer major version.
      if (nvidia.cuda && major > nvidia.cuda.major) continue;
      cudaBuilds.push({ id: `cuda-${m[1]}.${m[2]}`, kind: 'cuda', major, minor: Number(m[2]), files: [a, runtime] });
    }
    cudaBuilds.sort((x, y) => y.major - x.major || y.minor - x.minor);
    variants.push(...cudaBuilds);

    const vulkan = assets.find((a) => /^llama-.+-bin-win-vulkan-x64\.zip$/.test(a.name));
    if (vulkan) variants.push({ id: 'vulkan', kind: 'vulkan', files: [vulkan] });
  }

  if (kind === 'cuda') return variants.filter((v) => v.kind === 'cuda');
  const cpu = assets.find((a) => /^llama-.+-bin-win-cpu-x64\.zip$/.test(a.name));
  if (cpu) variants.push({ id: 'cpu', kind: 'cpu', files: [cpu] });
  return variants;
}

function findExeDir(root, depth = 2) {
  if (fs.existsSync(path.join(root, EXE_NAME))) return root;
  if (depth === 0) return null;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const found = findExeDir(path.join(root, entry.name), depth - 1);
    if (found) return found;
  }
  return null;
}

async function installVariant(tag, variant, onProgress) {
  const root = paths.engineRoot();
  const target = path.join(root, `${tag}-${variant.id}`);
  const existing = fs.existsSync(target) ? findExeDir(target) : null;
  if (existing) return existing;

  const total = variant.files.reduce((s, f) => s + f.size, 0);
  const needed = total * 3; // archives + extracted files + margin
  if ((await freeBytes(root)) < needed) throw new AppError('disk-full', `need ${needed} bytes for engine`);

  const dlDir = path.join(root, 'downloads');
  fs.mkdirSync(dlDir, { recursive: true });
  let before = 0;
  for (const file of variant.files) {
    const dest = path.join(dlDir, file.name);
    if (!fs.existsSync(dest)) {
      await downloadFile(file.url, dest, {
        expectedSize: file.size,
        sha256: file.sha256,
        onProgress: (done) => onProgress({ stage: 'download', done: before + done, total }),
      });
    }
    before += file.size;
  }

  onProgress({ stage: 'extract', done: total, total });
  const tmp = `${target}.tmp`;
  fs.rmSync(tmp, { recursive: true, force: true });
  const [main, ...runtimes] = variant.files;
  await extractZip(path.join(dlDir, main.name), tmp);
  const exeDir = findExeDir(tmp);
  if (!exeDir) throw new AppError('engine-extract', `${EXE_NAME} not found in ${main.name}`);
  // CUDA runtime DLLs (cudart, cublas) must sit next to llama-server.exe.
  for (const rt of runtimes) await extractZip(path.join(dlDir, rt.name), exeDir);

  fs.renameSync(tmp, target);
  for (const file of variant.files) fs.rmSync(path.join(dlDir, file.name), { force: true });
  return findExeDir(target);
}

// Asks the build which devices it can use. A CUDA build that cannot load its
// backend (old driver, missing DLL) lists no CUDA device.
async function testVariant(exeDir, variant) {
  const r = await run(path.join(exeDir, EXE_NAME), ['--list-devices'], { cwd: exeDir, timeoutMs: 60000 });
  const out = `${r.stdout}\n${r.stderr}`;
  let ok = r.ok;
  const device = KINDS[variant.kind] && KINDS[variant.kind].device;
  if (device) ok = ok && device.test(out);
  return { ok, output: out.trim() };
}

function installedEngine() {
  if (process.env.BLAZMA_LLAMA_SERVER) {
    // Development only: use a locally built llama-server instead of a release.
    const exe = process.env.BLAZMA_LLAMA_SERVER;
    return { exe, dir: path.dirname(exe), tag: 'dev', variant: 'dev', kind: 'dev' };
  }
  const cur = readJson(currentFile(), null);
  if (!cur || typeof cur.dir !== 'string') return null;
  const exe = path.join(cur.dir, EXE_NAME);
  return fs.existsSync(exe) ? { ...cur, exe } : null;
}

// Downloads and tests the builds of one release in order, keeping the first
// that works. current.json changes only after a build passes its test.
async function installRelease(release, nvidia, onProgress, kind = 'auto') {
  const variants = planVariants(release.assets, nvidia, kind);
  const failures = [];
  for (const variant of variants) {
    onProgress({ stage: 'download', variant: variant.id, done: 0, total: 0 });
    const dir = await installVariant(release.tag, variant, (p) => onProgress({ ...p, variant: variant.id }));
    onProgress({ stage: 'test', variant: variant.id });
    const test = await testVariant(dir, variant);
    if (test.ok) {
      const info = {
        tag: release.tag,
        variant: variant.id,
        kind: variant.kind,
        dir,
        fallbackFrom: failures.map((f) => f.variant),
      };
      writeJson(currentFile(), info);
      return { ...info, exe: path.join(dir, EXE_NAME) };
    }
    failures.push({ variant: variant.id, output: test.output.slice(-2000) });
    fs.rmSync(path.join(paths.engineRoot(), `${release.tag}-${variant.id}`), { recursive: true, force: true });
  }
  throw new AppError('engine-test-failed', failures.map((f) => `[${f.variant}]\n${f.output}`).join('\n\n'));
}

// kind: 'auto' (the first build that works here) or one build from the
// engines page. A build already downloaded is switched to without the internet.
async function ensureEngine({ nvidia, onProgress, kind = 'auto' }) {
  const installed = installedEngine();
  if (installed && (kind === 'auto' || installed.kind === kind || installed.kind === 'dev')) return installed;
  const have = installedEngines().find((e) => e.kind === kind);
  if (have) {
    writeJson(currentFile(), { tag: have.tag, variant: have.variant, kind: have.kind, dir: have.dir, fallbackFrom: [] });
    return installedEngine();
  }
  if (process.platform !== 'win32') throw new AppError('unsupported-os', process.platform);

  onProgress({ stage: 'release' });
  const release = await findRelease(nvidia, kind);
  return installRelease(release, nvidia, onProgress, kind);
}

// Every build on disk (engine/<tag>-<variant>), newest first per kind.
function installedEngines() {
  const root = paths.engineRoot();
  if (!fs.existsSync(root)) return [];
  const list = [];
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    const m = /^(b\d+)-(cuda-[\d.]+|vulkan|rocm|sycl|openvino|cpu)$/.exec(d.name);
    if (!d.isDirectory() || !m) continue;
    const dir = findExeDir(path.join(root, d.name));
    if (!dir) continue;
    const kind = m[2].startsWith('cuda') ? 'cuda' : m[2];
    list.push({ tag: m[1], variant: m[2], kind, dir, top: path.join(root, d.name) });
  }
  list.sort((a, b) => tagNumber(b.tag) - tagNumber(a.tag));
  return list.filter((e, i) => list.findIndex((x) => x.kind === e.kind) === i);
}

// Download size of each build in the newest release (for the engines page).
async function releaseSizes(nvidia) {
  const release = await findRelease(nvidia);
  const out = { tag: release.tag };
  for (const kind of Object.keys(KINDS)) {
    const v = variantOf(release.assets, nvidia, kind);
    if (v) out[kind] = v.files.reduce((s, f) => s + f.size, 0);
  }
  return out;
}

// Removes a downloaded build that is not the one in use.
function removeEngine(kind) {
  const cur = installedEngine();
  for (const e of installedEngines()) {
    if (e.kind !== kind) continue;
    if (cur && path.resolve(cur.dir) === path.resolve(e.dir)) throw new AppError('engine-in-use');
    fs.rmSync(e.top, { recursive: true, force: true });
  }
}

// Release tags are bNNNN; a larger number is newer.
const tagNumber = (tag) => Number(/^b(\d+)$/.exec(String(tag))?.[1] || 0);

// User-initiated from the settings page. The old build is removed only after
// the new one passed its test.
async function updateEngine({ nvidia, onProgress }) {
  const installed = installedEngine();
  if (installed && installed.kind === 'dev') throw new AppError('engine-dev');
  if (process.platform !== 'win32') throw new AppError('unsupported-os', process.platform);
  onProgress({ stage: 'release' });
  // The same build kind as now (a user who chose Vulkan stays on Vulkan).
  const kind = installed ? installed.kind : 'auto';
  const release = await findRelease(nvidia, kind);
  if (installed && tagNumber(release.tag) <= tagNumber(installed.tag)) return { updated: false, tag: installed.tag };
  const info = await installRelease(release, nvidia, onProgress, kind);
  if (installed && installed.dir) {
    const oldTop = path.join(paths.engineRoot(), `${installed.tag}-${installed.variant}`);
    if (oldTop !== path.join(paths.engineRoot(), `${info.tag}-${info.variant}`)) fs.rmSync(oldTop, { recursive: true, force: true });
  }
  return { updated: true, tag: info.tag, variant: info.variant };
}

module.exports = { ensureEngine, updateEngine, installedEngine, installedEngines, removeEngine, releaseSizes, planVariants, findRelease, tagNumber, KINDS };
