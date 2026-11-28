// README pictures with a clean conversation list: a few real chats first.
const fs = require('node:fs');
const waitIdle = async (win) => {
  await win.waitForTimeout(1500);
  let calm = 0;
  for (let i = 0; i < 600 && calm < 3; i++) {
    await win.waitForTimeout(500);
    calm = (await win.evaluate(() => document.getElementById('btn-stop-gen').hidden && !document.getElementById('btn-send').hidden)) ? calm + 1 : 0;
  }
};
const ask = async (win, text) => {
  await win.click('#btn-new-chat');
  await win.fill('#chat-input', text);
  await win.press('#chat-input', 'Enter');
  await waitIdle(win);
};

module.exports = async ({ app, win, shot }) => {
  const out = process.argv[3];
  await win.evaluate(() => window.blazma.updateSettings({ webSearch: false, kbInChat: false }));
  await win.click('.nav-item[data-page="chat"]');
  for (const q of ['اكتب بيتين شعر عن النخلة', 'اقترح لي 5 أسماء لمقهى في طرابلس', 'لخّص لي فوائد التمر في 3 نقاط', 'ترجم للإنجليزية: أهلاً بك في استوديو نخلة']) await ask(win, q);
  await ask(win, 'اشرح لي باختصار الفرق بين الرام وكرت الشاشة، في جدول صغير');
  await shot('r-chat');

  await win.keyboard.press('Control+KeyK');
  await win.waitForTimeout(400);
  await win.keyboard.type('ال');
  await win.waitForTimeout(400);
  await shot('r-palette');
  await win.keyboard.press('Escape');

  await win.click('.nav-item[data-page="settings"]');
  await win.waitForTimeout(3000);
  await shot('r-settings');

  // VS Code is its own view on top of the window: captured apart and laid on the page.
  await win.click('.nav-item[data-page="chat"]');
};
