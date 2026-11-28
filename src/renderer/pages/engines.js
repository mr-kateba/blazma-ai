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
  document.getElementById('engines-root').replaceChildren(
    el('div', { class: 'eng-device' }, gpus ? T.yourDevice(gpus) : T.noGpu),
    message ? el('div', { class: `notice ${message.kind === 'error' ? 'notice-error' : ''}` }, message.text) : '',
    el('h2', { class: 'eng-section' }, T.builtinTitle),
    el('p', { class: 'muted small' }, T.builtinDesc),
    el('div', { class: 'eng-grid' }, ...builds.map((b) => card(b.id, b))),
    el('h2', { class: 'eng-section' }, T.externalTitle),
    el('p', { class: 'muted small' }, T.externalDesc),
    el('div', { class: 'eng-grid' }, card('ollama', data.external.ollama), card('lmstudio', data.external.lmstudio)),
  );
}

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
  if (on) refresh();
}
