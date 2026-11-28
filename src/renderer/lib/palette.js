// Ctrl+K: one box to reach everything — pages, a new chat, the chat
// switches, the models on this computer and the saved conversations.

import { ui } from '../i18n/index.js';
import { el } from './dom.js';

const P = ui.palette;
let layer = null;

function click(id) {
  const n = document.getElementById(id);
  if (n && !n.hidden && !n.disabled) n.click();
}
const page = (name) => window.dispatchEvent(new CustomEvent('blazma:show-page', { detail: name }));

async function commands() {
  const list = [
    { icon: '＋', text: P.newChat, keys: 'Ctrl+N', run: () => (page('chat'), click('btn-new-chat')) },
    ...['chat', 'studio', 'device', 'models', 'engines', 'tools', 'settings'].map((p, i) => ({ icon: '→', text: P.go(ui.html[`nav${p[0].toUpperCase()}${p.slice(1)}`] || (p === 'studio' ? 'VS Code' : p)), keys: `Ctrl+${i + 1}`, run: () => page(p) })),
    { icon: '🌐', text: P.web, run: () => (page('chat'), click('btn-web')) },
    { icon: '📂', text: P.agent, run: () => (page('chat'), click('btn-agent')) },
    { icon: '🔎', text: P.research, run: () => (page('chat'), click('btn-research')) },
    { icon: '📚', text: P.library, run: () => (page('chat'), click('btn-kb')) },
    { icon: '🖼', text: P.image, run: () => (page('chat'), click('btn-image-gen')) },
    { icon: '⇩', text: P.export, run: () => (page('chat'), click('btn-export-chat')) },
    {
      icon: '◐',
      text: P.theme,
      run: async () => {
        const s = await window.blazma.getSettings();
        const dark = document.documentElement.dataset.theme !== 'light';
        window.blazma.updateSettings({ theme: s.theme === 'system' ? (dark ? 'light' : 'dark') : dark ? 'light' : 'dark' });
      },
    },
  ];
  const st = await window.blazma.getSetupState().catch(() => null);
  if (st)
    for (const m of st.models.filter((x) => x.downloaded && x.id !== st.modelId))
      list.push({ icon: '◆', text: P.useModel(m.name), run: () => window.blazma.modelsUse(m.id) });
  const chats = await window.blazma.chatsList().catch(() => []);
  for (const c of (Array.isArray(chats) ? chats : []).slice(0, 300))
    list.push({
      icon: '💬',
      text: c.title || ui.chat.untitled,
      chat: true,
      run: () => {
        page('chat');
        setTimeout(() => {
          const item = document.querySelector(`.chat-item[data-id="${CSS.escape(c.id)}"]`);
          if (item) item.click();
        }, 50);
      },
    });
  return list;
}

const norm = (s) => String(s).toLowerCase().replace(/[\u064B-\u065F\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

function close() {
  if (layer) layer.remove();
  layer = null;
}

export async function openPalette() {
  if (layer) return close();
  const all = await commands();
  const input = el('input', { type: 'text', class: 'pal-input', placeholder: P.placeholder, dir: 'auto', 'aria-label': P.placeholder });
  const box = el('div', { class: 'pal-list', role: 'listbox' });
  let shown = [];
  let active = 0;
  const draw = () => {
    const q = norm(input.value.trim());
    const words = q.split(/\s+/).filter(Boolean);
    shown = all.filter((c) => (!q ? !c.chat : words.every((w) => norm(c.text).includes(w)))).slice(0, 40);
    active = Math.min(active, Math.max(0, shown.length - 1));
    box.replaceChildren(
      ...(shown.length
        ? shown.map((c, i) => {
            const row = el('button', { type: 'button', class: `pal-item${i === active ? ' active' : ''}`, role: 'option' }, el('span', { class: 'pal-icon' }, c.icon), el('span', { class: 'pal-text', dir: 'auto' }, c.text), c.keys ? el('kbd', { dir: 'ltr' }, c.keys) : null);
            row.addEventListener('mousemove', () => {
              if (active !== i) {
                active = i;
                draw();
              }
            });
            row.addEventListener('click', () => {
              close();
              c.run();
            });
            return row;
          })
        : [el('div', { class: 'pal-empty' }, P.nothing)]),
    );
    const cur = box.querySelector('.pal-item.active');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => {
    active = 0;
    draw();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') active = Math.min(active + 1, shown.length - 1);
    else if (e.key === 'ArrowUp') active = Math.max(active - 1, 0);
    else if (e.key === 'Enter' && shown[active]) {
      const c = shown[active];
      close();
      c.run();
      return;
    } else if (e.key === 'Escape') return close();
    else return;
    e.preventDefault();
    draw();
  });
  layer = el('div', { class: 'pal-layer' }, el('div', { class: 'pal', role: 'dialog', 'aria-label': P.title }, input, box, el('div', { class: 'pal-foot' }, P.hint)));
  layer.addEventListener('mousedown', (e) => e.target === layer && close());
  document.body.append(layer);
  draw();
  input.focus();
}

export function initPalette() {
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') {
      e.preventDefault();
      openPalette();
    } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyN' && !layer) {
      e.preventDefault();
      page('chat');
      click('btn-new-chat');
    }
  });
}
