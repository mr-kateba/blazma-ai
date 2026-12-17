// Engines page after a restart with Magnitude on: it starts by itself and the
// model in use is shown; Arabic and English.
module.exports = async ({ win, shot, log }) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await win.click('.nav-item[data-page="engines"]');
  for (let i = 0; i < 90; i++) {
    const r = await win.evaluate(() => window.blazma.magnitudeStatus());
    if (r.ok && r.result.state === 'ready' && r.result.models.length) {
      log('state', r.result.state, 'port', r.result.port, 'models', r.result.models.length, 'recommended', r.result.recommendedId);
      break;
    }
    await sleep(2000);
  }
  await sleep(2500);
  await win.evaluate(() => {
    const d = document.querySelector('.mag-adv');
    if (d && !d.open) d.querySelector('summary').click();
  });
  await sleep(800);
  await shot('mag-12-engines-restart-ar');
  await win.evaluate(async () => {
    await window.blazma.updateSettings({ language: 'en' });
    localStorage.setItem('blazma.lang', 'en');
  });
  await win.reload();
  await sleep(4000);
  await win.click('.nav-item[data-page="engines"]');
  await sleep(4000);
  await win.evaluate(() => {
    const d = document.querySelector('.mag-adv');
    if (d && !d.open) d.querySelector('summary').click();
  });
  await sleep(800);
  await shot('mag-13-engines-en');
  await win.evaluate(async () => {
    await window.blazma.updateSettings({ language: 'ar' });
    localStorage.setItem('blazma.lang', 'ar');
  });
};
