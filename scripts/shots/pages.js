// Every page of the app, plus the chat with a short conversation (ASK=...).
module.exports = async ({ win, shot }) => {
  for (const page of ['chat', 'engines', 'models', 'device', 'settings', 'tools']) {
    await win.click(`.nav-item[data-page="${page}"]`);
    await win.waitForTimeout(['engines', 'settings'].includes(page) ? 4000 : 1200);
    await shot(`page-${page}`);
  }
  await win.click('.nav-item[data-page="chat"]');
  if (process.env.ASK) {
    await win.fill('#chat-input', process.env.ASK);
    await win.click('#btn-send');
    await win.waitForTimeout(1500);
    await win.waitForSelector('#btn-send:not([hidden])', { timeout: 120000 });
    await win.waitForTimeout(800);
    await shot('page-chat-answer');
  }
};
