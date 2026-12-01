// Ctrl+K box, the update bar and a backup round trip (dialogs stubbed).
module.exports = async ({ app, win, shot, log }) => {
  await win.keyboard.press('Control+KeyK');
  await win.waitForTimeout(500);
  await shot('palette');
  await win.keyboard.type('محركات');
  await win.waitForTimeout(300);
  log('palette items', await win.evaluate(() => [...document.querySelectorAll('.pal-item .pal-text')].map((n) => n.textContent).join(' | ')));
  await win.keyboard.press('Enter');
  await win.waitForTimeout(800);
  log('page after enter', await win.evaluate(() => document.querySelector('.page:not([hidden])').dataset.page));

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('updates:available', { latest: 'v1.0.0', current: '0.2.4', canInstall: true }));
  await win.click('.nav-item[data-page="chat"]');
  await win.waitForTimeout(600);
  await shot('update-bar');

  const file = require('node:path').join(process.argv[2], 'backup-test.json');
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: f });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
  }, file);
  const b = await win.evaluate(() => window.blazma.chatsBackup());
  const data = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
  log('backup', JSON.stringify(b), 'chats', data.chats.length, 'settings keys', Object.keys(data.settings).join(','), 'personas', data.personas.length);
  const r = await win.evaluate(() => window.blazma.chatsRestore());
  log('restore', JSON.stringify(r));
  require('node:fs').rmSync(file);
};
