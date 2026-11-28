// VS Code page: the editor is its own view, captured apart and saved next to the page shot.
const fs = require('node:fs');
module.exports = async ({ app, win, shot, log }) => {
  await win.click('.nav-item[data-page="studio"]');
  await win.waitForTimeout(20000);
  await shot('r-studio-page');
  const list = await app.evaluate(async ({ webContents }) => {
    const out = [];
    for (const w of webContents.getAllWebContents()) {
      const img = await w.capturePage().catch(() => null);
      const size = img && !img.isEmpty() ? img.getSize() : null;
      out.push({ id: w.id, type: w.getType(), url: w.getURL().slice(0, 50), size, data: size && size.width > 600 ? img.toPNG().toString('base64') : null });
    }
    return out;
  });
  for (const w of list) {
    log(w.id, w.type, w.url, JSON.stringify(w.size));
    if (w.data && w.url.startsWith('http://127.0.0.1')) fs.writeFileSync(`${process.argv[3]}/r-studio-view-${w.id}.png`, Buffer.from(w.data, 'base64'));
  }
};
