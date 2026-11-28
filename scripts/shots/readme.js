// README pictures of the 1.0 look.
module.exports = async ({ win, shot }) => {
  await win.click('.nav-item[data-page="device"]');
  await win.waitForTimeout(9000);
  await shot('readme-device');
  for (const page of ['engines', 'models']) {
    await win.click(`.nav-item[data-page="${page}"]`);
    await win.waitForTimeout(4000);
    await shot(`readme-${page}`);
  }
  await win.click('.nav-item[data-page="chat"]');
  await win.click('#btn-new-chat');
  await win.fill('#chat-input', 'اشرح لي باختصار الفرق بين الرام وكرت الشاشة، في جدول صغير');
  await win.click('#btn-send');
  await win.waitForTimeout(1500);
  await win.waitForSelector('#btn-send:not([hidden])', { timeout: 180000 });
  await win.waitForTimeout(1000);
  await shot('readme-chat');
};
