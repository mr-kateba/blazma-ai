// Magnitude engine, for real: turn it on (the app downloads, checks and
// starts the official CLI hidden), download one small recommended model
// through Magnitude, chat with it in the chat page (streamed), compare the
// speed with the usual engine, check the fallback, screenshots in ar + en.
// MAG_MODEL=<substring of the model id> picks the model (default: the recommended one);
// MIN_FREE_RAM_GB (default 8): no inference below that much free memory.
const { execFileSync } = require('node:child_process');
const os = require('node:os');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitState(win, test, ms) {
  const t = Date.now();
  for (;;) {
    const s = await win.evaluate(() => window.blazma.getSetupState());
    if (test(s) || Date.now() - t > ms) return s;
    await sleep(1000);
  }
}

function gpu() {
  try {
    return execFileSync('nvidia-smi', ['--query-gpu=memory.used,memory.free', '--format=csv,noheader'], { windowsHide: true }).toString().trim();
  } catch {
    return 'n/a';
  }
}

function magProcs() {
  try {
    const out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true }).toString();
    return out
      .split(/\r?\n/)
      .filter((l) => /magnitude/i.test(l))
      .map((l) => l.split('","').map((x) => x.replace(/"/g, '')))
      .map((c) => `${c[0]}:${c[4]}`)
      .join(', ');
  } catch {
    return 'n/a';
  }
}

const freeRamGb = () => os.freemem() / 1024 ** 3;

// Inference only with enough free memory: wait for it (up to RAM_WAIT_MIN minutes).
async function waitRam(minGb, log, minutes = Number(process.env.RAM_WAIT_MIN || 20)) {
  const until = Date.now() + minutes * 60000;
  while (freeRamGb() <= minGb && Date.now() < until) await sleep(10000);
  log('free RAM GB', freeRamGb().toFixed(1));
  return freeRamGb() > minGb;
}

// One streamed request through the app's port; tokens/s from the timings
// the proxy adds (Magnitude) or llama-server sends.
async function streamSpeed(win, prompt) {
  return win.evaluate(async (p) => {
    const c = await window.blazma.getConnection();
    const t0 = performance.now();
    const r = await fetch(`http://127.0.0.1:${c.port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}` },
      body: JSON.stringify({ stream: true, timings_per_token: true, max_tokens: 200, temperature: 0.7, messages: [{ role: 'user', content: p }], chat_template_kwargs: { enable_thinking: false } }),
    });
    const text = await r.text();
    let content = '';
    let timings = null;
    let chunks = 0;
    for (const line of text.split('\n')) {
      const m = /^data: (.*)$/.exec(line.trim());
      if (!m || m[1] === '[DONE]') continue;
      try {
        const j = JSON.parse(m[1]);
        const d = j.choices && j.choices[0] && j.choices[0].delta;
        if (d && d.content) {
          content += d.content;
          chunks++;
        }
        if (j.timings) timings = j.timings;
      } catch {}
    }
    return { status: r.status, ms: Math.round(performance.now() - t0), chunks, tps: timings ? Math.round(timings.predicted_per_second * 10) / 10 : null, n: timings ? timings.predicted_n : null, text: content.slice(0, 120) };
  }, prompt);
}

async function lastReply(win) {
  for (let calm = 0, i = 0; calm < 3 && i < 240; i++) {
    await sleep(1000);
    calm = (await win.evaluate(() => document.getElementById('btn-stop-gen').hidden && !document.getElementById('btn-send').hidden)) ? calm + 1 : 0;
  }
  return win.evaluate(() => {
    const msgs = [...document.querySelectorAll('.msg')];
    const last = msgs[msgs.length - 1];
    if (!last) return null;
    const stats = last.querySelector('.stats');
    return { text: (last.querySelector('.msg-body') || last).innerText.slice(0, 300), stats: stats ? stats.innerText : null };
  });
}

async function page(win, name) {
  await win.click(`.nav-item[data-page="${name}"]`);
  await sleep(name === 'engines' ? 3500 : 1200);
}

async function setLang(win, lang) {
  await win.evaluate(async (l) => {
    await window.blazma.updateSettings({ language: l });
    localStorage.setItem('blazma.lang', l);
  }, lang);
  await win.reload();
  await win.waitForLoadState('load');
  await sleep(4000);
}

module.exports = async ({ win, shot, log }) => {
  const want = process.env.MAG_MODEL || ''; // default: the one recommended for this computer
  const minRam = Number(process.env.MIN_FREE_RAM_GB || 8);
  const result = { model: null };
  log('start', 'free RAM GB', freeRamGb().toFixed(1), 'GPU used,free', gpu());

  // The usual engine first: speed of the current built-in model.
  const s0 = await win.evaluate(() => window.blazma.getSetupState());
  log('builtin model', s0.modelId, s0.phase, JSON.stringify(s0.engine));
  if (s0.phase === 'ready' && (await waitRam(minRam, log, 1))) {
    await streamSpeed(win, 'Hi');
    result.builtin = await streamSpeed(win, 'اكتب فقرة قصيرة عن النخيل في ليبيا.');
    log('builtin speed', JSON.stringify(result.builtin));
  } else log('builtin speed skipped (free RAM GB)', freeRamGb().toFixed(1));

  await page(win, 'engines');
  await shot('mag-01-off-ar');

  // Turn it on: download + signature checks + hidden start.
  const t1 = Date.now();
  const enable = win.evaluate(() => window.blazma.magnitudeEnable(true));
  await sleep(4000);
  await shot('mag-02-installing-ar');
  const en = await enable;
  log('enable', `${Math.round((Date.now() - t1) / 1000)}s`, en.ok ? `version ${en.result.version} state ${en.result.state} port ${en.result.port}` : JSON.stringify(en.error));
  log('processes', magProcs());
  if (!en.ok) return;

  // The model list (Magnitude assesses this computer first).
  let st = null;
  for (let i = 0; i < 120; i++) {
    const r = await win.evaluate(() => window.blazma.magnitudeStatus());
    st = r.ok ? r.result : null;
    if (st && !st.initializing && st.models.length) break;
    await sleep(2000);
  }
  log('recommended', st.recommendedId, 'freeDisk GB', (st.freeDisk / 1024 ** 3).toFixed(0), 'freeRam MB', st.freeRamMB);
  for (const m of st.models) log('  model', m.id, m.name, `${(m.sizeBytes / 1e9).toFixed(1)}GB`, m.speed, m.downloaded ? 'downloaded' : m.state);
  await page(win, 'models');
  await page(win, 'engines');
  await shot('mag-03-on-ar');

  const target = (want && st.models.find((m) => m.id.includes(want))) || st.models.find((m) => m.id === st.recommendedId);
  if (!target) return log('no model matching', want);
  result.model = target.id;
  if (!target.downloaded) {
    if (st.freeDisk < target.sizeBytes + 5 * 1024 ** 3) return log('not enough disk');
    // Downloads of other models left from an earlier run: cancelled.
    for (const m of st.models.filter((x) => x.id !== target.id && x.progress && !x.downloaded)) {
      log('cancel leftover', m.id, JSON.stringify(await win.evaluate((id) => window.blazma.magnitudeCancel(id), m.id)).slice(0, 160));
    }
    // Cancel test: start, cancel after a few percent, check it stopped, then start again.
    log('pull (for cancel)', JSON.stringify(await win.evaluate((id) => window.blazma.magnitudePull(id), target.id)).slice(0, 160));
    for (let i = 0; i < 60; i++) {
      await sleep(2000);
      const r = await win.evaluate(() => window.blazma.magnitudeStatus());
      const m = r.ok && r.result.models.find((x) => x.id === target.id);
      if (m && m.progress && m.progress.done > m.progress.total * 0.03) break;
    }
    log('cancel', JSON.stringify(await win.evaluate((id) => window.blazma.magnitudeCancel(id), target.id)).slice(0, 200));
    await sleep(4000);
    const rc = await win.evaluate(() => window.blazma.magnitudeStatus());
    const mc = rc.ok && rc.result.models.find((x) => x.id === target.id);
    log('after cancel', mc ? `${mc.state} ${JSON.stringify(mc.progress)} downloaded=${mc.downloaded}` : 'not listed');
    await page(win, 'engines');
    await shot('mag-03b-cancelled-ar');
    const pull = await win.evaluate((id) => window.blazma.magnitudePull(id), target.id);
    log('pull', JSON.stringify(pull).slice(0, 200));
    let shotTaken = false;
    for (let i = 0; i < 900; i++) {
      await sleep(2000);
      const r = await win.evaluate(() => window.blazma.magnitudeStatus());
      const m = r.ok && r.result.models.find((x) => x.id === target.id);
      if (m && m.progress && !shotTaken && m.progress.done > m.progress.total * 0.2) {
        await win.evaluate(() => { const d = document.querySelector('.mag-adv'); if (d && !d.open) d.querySelector('summary').click(); });
        await sleep(1700);
        await shot('mag-04-downloading-ar');
        shotTaken = true;
      }
      if (m && m.downloaded) break;
      if (i % 15 === 0 && m) log('  progress', JSON.stringify(m.progress), m.state);
    }
  }
  const after = await win.evaluate(() => window.blazma.magnitudeStatus());
  const got = after.result.models.find((x) => x.id === target.id);
  log('downloaded', got && got.downloaded);
  if (!got || !got.downloaded) return;

  if (!(await waitRam(minRam, log))) {
    log(`NO INFERENCE: free RAM ${freeRamGb().toFixed(1)} GB <= ${minRam} GB`);
    await shot('mag-05-downloaded-ar');
    return;
  }

  // Use it: the chat now goes through Magnitude.
  await win.evaluate((id) => window.blazma.magnitudeUse(id), target.id);
  const s1 = await waitState(win, (s) => s.modelId === `ext:magnitude:${target.id}` && ['ready', 'error'].includes(s.phase) || (s.notice && s.notice.code === 'magnitude-fallback'), 600000);
  log('use', s1.phase, s1.modelId, JSON.stringify(s1.engine), s1.notice ? JSON.stringify(s1.notice).slice(0, 300) : '');
  if (s1.phase !== 'ready' || s1.modelId !== `ext:magnitude:${target.id}`) return;
  log('GPU used,free', gpu(), 'processes', magProcs(), 'free RAM GB', freeRamGb().toFixed(1));

  await streamSpeed(win, 'Hi');
  result.magnitude = await streamSpeed(win, 'اكتب فقرة قصيرة عن النخيل في ليبيا.');
  log('magnitude speed', JSON.stringify(result.magnitude));

  // A message in the chat page, streamed into the conversation.
  await page(win, 'chat');
  await win.click('#btn-new-chat').catch(() => {});
  await sleep(800);
  await win.fill('#chat-input', 'عرّف بنفسك في ثلاث جمل، ثم اذكر فائدة واحدة للنخيل.');
  await win.click('#btn-send');
  await sleep(2500);
  await shot('mag-06-chat-streaming-ar');
  const reply = await lastReply(win);
  log('chat reply', JSON.stringify(reply));
  await shot('mag-07-chat-answer-ar');
  await page(win, 'engines');
  await win.evaluate(() => { const d = document.querySelector('.mag-adv'); if (d && !d.open) d.querySelector('summary').click(); });
  await sleep(600);
  await win.evaluate(() => [...document.querySelectorAll('.mag-line button')].find((b) => /تحديث|Refresh/.test(b.textContent))?.click());
  await sleep(1200);
  await shot('mag-08-engines-active-ar');

  // English.
  await setLang(win, 'en');
  await page(win, 'engines');
  await win.evaluate(() => { const d = document.querySelector('.mag-adv'); if (d && !d.open) d.querySelector('summary').click(); });
  await sleep(800);
  await shot('mag-09-engines-en');
  await page(win, 'chat');
  await win.click('#btn-new-chat').catch(() => {});
  await sleep(600);
  await win.fill('#chat-input', 'In two sentences: what is a date palm?');
  await win.click('#btn-send');
  log('chat reply en', JSON.stringify(await lastReply(win)));
  await shot('mag-10-chat-en');
  await setLang(win, 'ar');

  // Fallback: a model Magnitude does not have -> back to the usual engine with a notice.
  await win.evaluate(() => window.blazma.startSetup('ext:magnitude:hf:nobody/missing/none.gguf'));
  const s2 = await waitState(win, (s) => s.notice && s.notice.code === 'magnitude-fallback' && s.phase === 'ready', 300000);
  log('fallback', s2.phase, s2.modelId, JSON.stringify(s2.notice).slice(0, 200));
  if (!result.builtin && s2.phase === 'ready' && freeRamGb() > minRam) {
    await streamSpeed(win, 'Hi');
    result.builtin = await streamSpeed(win, 'اكتب فقرة قصيرة عن النخيل في ليبيا.');
    log('builtin speed (after fallback)', JSON.stringify(result.builtin), 'GPU used,free', gpu());
  }
  await page(win, 'chat');
  await sleep(800);
  await shot('mag-11-fallback-ar');
  log('after fallback processes', magProcs() || '(none)');
  log('RESULT', JSON.stringify(result));
};
