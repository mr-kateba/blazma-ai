// The README pictures (docs/screenshots): a real answer, engines, models, my device.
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

module.exports = async ({ win, shot }) => {
  await win.evaluate(() => window.blazma.updateSettings({ webSearch: false, kbInChat: false }));
  await win.click('.nav-item[data-page="chat"]');
  await ask(win, 'اشرح لي باختصار الفرق بين الرام وكرت الشاشة، في جدول صغير');
  await win.waitForTimeout(3000);
  await shot('chat');
  for (const page of ['engines', 'models', 'device']) {
    await win.click(`.nav-item[data-page="${page}"]`);
    await win.waitForTimeout(page === 'device' ? 8000 : 4000);
    await shot(page);
  }
  await win.click('.nav-item[data-page="chat"]');
};
