// "المحركات": the builds of llama.cpp (main/engine.js) and the other
// programs the app can drive (main/external.js), each with what it is good
// and bad at, the one that suits this computer, and download / use / remove.

import { ui } from '../i18n/index.js';
import { el } from '../lib/dom.js';
import { confirmDialog } from '../lib/dialog.js';

const T = ui.engines;
let data = null;
let busy = null; // kind being prepared
let progress = null; // { stage, done, total }
let message = null; // { kind: 'ok' | 'error', text }
let visible = false;

const errorText = (res) => {
  const e = res && res.error;
  const m = e && ui.errors[e.code];
  return m ? `${m.title}. ${m.hint || ''}` : T.failed;
};

function list(title, items, cls) {
  return el('div', { class: `eng-list ${cls}` }, el('b', null, title), el('ul', null, ...items.map((x) => el('li', null, x))));
}

function card(kind, info) {
  const L = T.list[kind];
  const ext = kind === 'ollama' || kind === 'lmstudio';
  const active = data.active === kind;
  const recommended = data.recommended === kind;
  const FOR = { cuda: 'nvidia', rocm: 'amd', sycl: 'intel', openvino: 'intel' };
  const mismatch = FOR[kind] && data.vendor !== FOR[kind];
  const tags = [];
  if (active) tags.push(el('span', { class: 'tag tag-ok' }, T.active));
  if (recommended) tags.push(el('span', { class: 'tag tag-accent' }, T.recommended));
  if (!ext && info.installed && !active) tags.push(el('span', { class: 'tag' }, T.installed));
  if (mismatch && !active) tags.push(el('span', { class: 'tag tag-warn' }, T.notForDevice));
  if (ext) tags.push(el('span', { class: `tag${info.running ? ' tag-ok' : ''}` }, info.running ? T.running(info.models.length) : T.notRunning));

  const actions = el('div', { class: 'row' });
  if (busy === kind) {
    const pct = progress && progress.total ? Math.floor((progress.done / progress.total) * 100) : null;
    actions.append(el('button', { type: 'button', class: 'btn', disabled: true }, progress && progress.stage === 'test' ? T.testing : pct != null ? T.downloading(pct) : T.working));
  } else if (!active) {
    if (ext && !info.running) {
      actions.append(el('button', { type: 'button', class: 'btn', onclick: () => window.blazma.openExternal(info.download) }, T.getIt));
      actions.append(el('button', { type: 'button', class: 'btn ghost', onclick: refresh }, T.connect));
    } else if (ext || info.available) {
      actions.append(el('button', { type: 'button', class: `btn${recommended || ext ? ' primary' : mismatch ? ' ghost' : ''}`, disabled: Boolean(busy), onclick: () => use(kind) }, ext ? T.connect : info.installed ? T.use : T.download));
    }
    if (!ext && info.installed)
      actions.append(
        el(
          'button',
          {
            type: 'button',
            class: 'btn ghost',
            disabled: Boolean(busy),
            onclick: async () => {
              if (!(await confirmDialog({ text: T.confirmRemove(L.name), ok: T.remove, danger: true }))) return;
              const res = await window.blazma.enginesRemove(kind);
              message = res.ok ? { kind: 'ok', text: T.removed } : { kind: 'error', text: errorText(res) };
              refresh();
            },
          },
          T.remove,
        ),
      );
  }

  return el(
    'article',
    { class: `eng-card${active ? ' active' : ''}${recommended ? ' recommended' : ''}${mismatch && !active ? ' dim' : ''}` },
    el('div', { class: 'eng-head' }, el('h3', { dir: 'ltr' }, L.name), el('div', { class: 'row' }, ...tags)),
    el('p', { class: 'muted' }, L.desc),
    el('div', { class: 'eng-pc' }, list(T.pros, L.pros, 'pros'), list(T.cons, L.cons, 'cons')),
    el('div', { class: 'eng-foot' }, el('span', { class: 'muted small' }, !ext && info.size && !info.installed ? T.size(Math.round(info.size / 1048576)) : ''), actions),
  );
}

async function use(kind) {
  busy = kind;
  progress = null;
  message = null;
  render();
  const res = await window.blazma.enginesUse(kind);
  busy = null;
  progress = null;
  if (!res.ok) message = { kind: 'error', text: errorText(res) };
  await refresh();
}

function render() {
  if (!data) return;
  const gpus = data.gpus.map((g) => g.name).join('، ');
  const builds = data.builds.filter((b) => b.available || b.installed);
  const keep = document.getElementById('mag-root');
  document.getElementById('engines-root').replaceChildren(
    el('div', { class: 'eng-device' }, gpus ? T.yourDevice(gpus) : T.noGpu),
    message ? el('div', { class: `notice ${message.kind === 'error' ? 'notice-error' : ''}` }, message.text) : '',
    el('h2', { class: 'eng-section' }, M.title),
    keep || el('div', { class: 'mag-box', id: 'mag-root' }),
    el('h2', { class: 'eng-section' }, T.builtinTitle),
    el('p', { class: 'muted small' }, T.builtinDesc),
    el('div', { class: 'eng-grid' }, ...builds.map((b) => card(b.id, b))),
    el('h2', { class: 'eng-section' }, T.externalTitle),
    el('p', { class: 'muted small' }, T.externalDesc),
    el('div', { class: 'eng-grid' }, card('ollama', data.external.ollama), card('lmstudio', data.external.lmstudio)),
  );
  renderMag();
}

// ---- Magnitude (main/magnitude.js) -----------------------------------------
// Simple: one switch and the model suggested for this computer. Advanced
// (collapsed): every model with download / cancel / use / remove, the port and
// the engine log.

const M = T.magnitude;
let mag = null; // magnitude:status result
let magBusy = false;
let magProgress = null; // install progress { stage, done, total }
let magError = null;
let magTimer = null;
let magLog = '';
let advancedOpen = false;
const gb = (b) => (b / 1024 ** 3).toFixed(b >= 10 * 1024 ** 3 ? 0 : 1);

function modelMeta(m) {
  const parts = [];
  if (m.maker) parts.push(m.maker);
  if (m.sizeBytes) parts.push(M.size(gb(m.sizeBytes)));
  if (m.speed) parts.push(M.speed(m.speed));
  if (m.inRamBytes > 0) parts.push(M.split(gb(m.onGpuBytes), gb(m.inRamBytes)));
  else if (m.onGpuBytes > 0) parts.push(M.onGpu);
  if (m.license) parts.push(m.license);
  return parts;
}

function modelRow(m, { big = false } = {}) {
  const actions = el('div', { class: 'row' });
  const downloading = m.state === 'Installing' || m.state === 'Downloading' || (m.progress && !m.downloaded);
  if (mag.active === m.id) actions.append(el('span', { class: 'tag tag-ok' }, M.active));
  else if (m.downloaded) {
    actions.append(el('button', { type: 'button', class: `btn${big ? ' primary' : ''}`, disabled: magBusy || !mag.enabled, onclick: () => magUse(m.id) }, M.use));
    if (!big) actions.append(el('button', { type: 'button', class: 'btn ghost', disabled: magBusy, onclick: () => magRemove(m) }, M.remove));
  } else if (downloading) {
    actions.append(el('button', { type: 'button', class: 'btn ghost', onclick: () => magCall(() => window.blazma.magnitudeCancel(m.id)) }, M.cancel));
  } else {
    actions.append(el('button', { type: 'button', class: `btn${big ? ' primary' : ''}`, disabled: magBusy || !mag.enabled, onclick: () => magCall(() => window.blazma.magnitudePull(m.id)) }, M.download));
  }
  let bar = '';
  if (downloading && m.progress && m.progress.total) {
    const pct = Math.floor((m.progress.done / m.progress.total) * 100);
    const fill = el('div', { class: 'progress-fill' });
    fill.style.width = `${pct}%`; // CSSOM: style attributes are blocked by the page's CSP
    bar = el(
      'div',
      { class: 'mag-progress' },
      el('div', { class: 'progress' }, fill),
      el('span', { class: 'muted small', dir: 'auto' }, M.downloadingModel(pct, `${gb(m.progress.done)} GB`, `${gb(m.progress.total)} GB`)),
    );
  }
  return el(
    'div',
    { class: `mag-model${mag.active === m.id ? ' active' : ''}${big ? ' big' : ''}` },
    el('div', { class: 'mag-model-text' }, el('b', { dir: 'ltr' }, m.name || m.id), el('span', { class: 'muted small' }, ...modelMeta(m).flatMap((p, i) => [i ? ' · ' : '', el('bdi', null, p)]))),
    actions,
    bar,
  );
}

async function magCall(fn) {
  magError = null;
  const res = await fn();
  if (res && res.ok === false) magError = errorText(res);
  await magRefresh();
}

async function magUse(id) {
  magBusy = true;
  renderMag();
  await window.blazma.magnitudeUse(id);
  magBusy = false;
  setTimeout(magRefresh, 800);
}

async function magRemove(m) {
  if (!(await confirmDialog({ text: M.confirmRemove(m.name || m.id), ok: M.remove, danger: true }))) return;
  magCall(() => window.blazma.magnitudeRemove(m.id));
}

async function magToggle(on) {
  magBusy = true;
  magError = null;
  magProgress = null;
  if (mag) mag.enabled = on;
  renderMag();
  const res = await window.blazma.magnitudeEnable(on);
  magBusy = false;
  magProgress = null;
  if (!res.ok) magError = errorText(res);
  await magRefresh();
}

function magStatusLine() {
  if (magBusy && mag.enabled) {
    if (magProgress && magProgress.stage === 'download' && magProgress.total) return M.installing(Math.floor((magProgress.done / magProgress.total) * 100));
    if (magProgress && magProgress.stage === 'verify') return M.verifying;
    return M.starting;
  }
  if (!mag.enabled) return M.off;
  if (mag.state === 'ready') return M.ready(mag.version || '');
  if (mag.state === 'starting' || mag.state === 'stopped') return M.starting;
  return M.failed;
}

function renderMag() {
  const box = document.getElementById('mag-root');
  if (!box || !mag) return;
  // Not while the user is typing in it (the port).
  if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
  const sw = el('input', { type: 'checkbox', role: 'switch', checked: mag.enabled, disabled: magBusy, 'aria-label': M.switch });
  sw.addEventListener('change', () => magToggle(sw.checked));
  const head = el(
    'div',
    { class: 'mag-head' },
    el('div', { class: 'mag-head-text' }, el('h3', null, M.switch), el('p', { class: 'muted small' }, M.desc)),
    el('label', { class: `switch${magBusy ? ' disabled' : ''}` }, sw, el('span', { class: 'switch-track' }, el('span', { class: 'switch-thumb' }))),
  );
  const status = el('div', { class: `mag-status${mag.enabled && mag.state === 'ready' ? ' ok' : ''}` }, magBusy ? el('span', { class: 'spinner small' }) : '', el('span', null, magStatusLine()));

  const parts = [head, status];
  if (magError) parts.push(el('div', { class: 'notice notice-error' }, magError));
  if (mag.enabled && mag.state === 'ready') {
    const rec = mag.models.find((m) => m.id === mag.recommendedId);
    // Models already downloaded (the one in use first), then the suggested one.
    const mine = mag.models.filter((m) => m.downloaded && m.id !== mag.recommendedId).sort((a, b) => (b.id === mag.active) - (a.id === mag.active));
    for (const m of mine) parts.push(modelRow(m));
    parts.push(el('div', { class: 'mag-sub' }, M.recommendedTitle));
    if (rec) parts.push(modelRow(rec, { big: true }));
    else parts.push(el('p', { class: 'muted small' }, mag.initializing || !mag.models.length ? M.checking : M.noRecommended));
    if (mag.freeRamMB < 4096) parts.push(el('p', { class: 'muted small' }, M.lowRam));

    const portInput = el('input', { type: 'number', min: '0', max: '65535', value: String(mag.portSetting || 0), class: 'set-number mag-port', dir: 'ltr', 'aria-label': M.port });
    const logBox = el('pre', { class: 'mag-log', dir: 'ltr' }, magLog || '');
    const adv = el(
      'details',
      { class: 'set-advanced mag-adv', open: advancedOpen },
      el('summary', null, M.advanced),
      el('div', { class: 'mag-sub' }, M.allModels),
      ...mag.models.filter((m) => m.id !== mag.recommendedId && !m.downloaded).map((m) => modelRow(m)),
      el(
        'div',
        { class: 'mag-line' },
        el('span', null, M.port),
        portInput,
        el('button', { type: 'button', class: 'btn', onclick: () => magCall(() => window.blazma.magnitudeSetPort(Number(portInput.value) || 0)) }, M.save),
        el('span', { class: 'muted small' }, M.portHint),
      ),
      el('div', { class: 'mag-line muted small' }, el('span', null, `${M.folder}: `), el('bdi', { dir: 'ltr' }, mag.folder), el('span', null, ` · ${M.disk(gb(mag.freeDisk))}`), mag.port ? el('bdi', { dir: 'ltr' }, ` · 127.0.0.1:${mag.port}`) : ''),
      el(
        'div',
        { class: 'mag-line' },
        el('span', null, M.logs),
        el(
          'button',
          {
            type: 'button',
            class: 'btn ghost small',
            onclick: async () => {
              const r = await window.blazma.magnitudeLogs();
              magLog = r.result || '';
              logBox.textContent = magLog;
              logBox.scrollTop = logBox.scrollHeight;
            },
          },
          M.refresh,
        ),
      ),
      logBox,
      el('p', { class: 'muted small' }, M.license),
    );
    adv.addEventListener('toggle', () => {
      advancedOpen = adv.open;
    });
    // Remembered at once: a refresh may redraw the panel before "toggle" fires.
    adv.firstChild.addEventListener('click', () => {
      advancedOpen = !adv.open;
    });
    parts.push(adv);
  }
  box.replaceChildren(...parts);
}

async function magRefresh() {
  const res = await window.blazma.magnitudeStatus();
  if (res.ok) mag = res.result;
  renderMag();
  // Poll while something changes: a model downloading, or the list being prepared.
  clearTimeout(magTimer);
  const moving = mag && (mag.initializing || mag.state === 'starting' || (mag.enabled && mag.state === 'stopped') || mag.models.some((m) => m.progress && !m.downloaded));
  if (visible && moving) magTimer = setTimeout(magRefresh, 1500);
}

window.blazma.onMagnitudeProgress((p) => {
  magProgress = p;
  if (visible) renderMag();
});

async function refresh() {
  const res = await window.blazma.enginesList();
  if (res.ok) data = res.result;
  render();
}

window.blazma.onEnginesProgress((p) => {
  progress = p;
  if (visible) render();
});
window.blazma.onSetupState((s) => {
  if (visible && s.phase === 'ready' && !busy) refresh();
});

export function setEnginesVisible(on) {
  visible = on;
  if (on) {
    refresh();
    magRefresh();
  } else clearTimeout(magTimer);
}
