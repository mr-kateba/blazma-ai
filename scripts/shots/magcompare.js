// Same model file (Qwen3.5 4B UD-Q4_K_XL, the one Magnitude downloaded) on
// the usual engine (llama.cpp, as a local model) and on Magnitude: tokens/s
// and graphics-card memory for each. Needs a custom-models.json entry
// "local-qwen35-4b-mag" pointing at Magnitude's copy (test data only).
const { execFileSync } = require('node:child_process');
const os = require('node:os');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const vram = () => {
  try {
    return execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader'], { windowsHide: true }).toString().trim();
  } catch {
    return 'n/a';
  }
};

async function waitReady(win, id, ms = 600000) {
  const t = Date.now();
  for (;;) {
    const s = await win.evaluate(() => window.blazma.getSetupState());
    if ((s.modelId === id && s.phase === 'ready') || Date.now() - t > ms) return s;
    await sleep(1000);
  }
}

async function speed(win) {
  return win.evaluate(async () => {
    const c = await window.blazma.getConnection();
    const one = async (p, max) => {
      const r = await fetch(`http://127.0.0.1:${c.port}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}` },
        body: JSON.stringify({ stream: true, timings_per_token: true, max_tokens: max, temperature: 0, messages: [{ role: 'user', content: p }], chat_template_kwargs: { enable_thinking: false } }),
      });
      let t = null;
      for (const line of (await r.text()).split('\n')) {
        const m = /^data: (.*)$/.exec(line.trim());
        if (!m || m[1] === '[DONE]') continue;
        try {
          const j = JSON.parse(m[1]);
          if (j.timings) t = j.timings;
        } catch {}
      }
      return t ? { tps: Math.round(t.predicted_per_second * 10) / 10, n: t.predicted_n } : null;
    };
    await one('Hi', 16);
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await one('Write about 250 words on date palms in Libya.', 300));
    return runs;
  });
}

module.exports = async ({ win, log }) => {
  log('free RAM GB', (os.freemem() / 1024 ** 3).toFixed(1), 'VRAM used before', vram());
  const local = 'local-qwen35-4b-mag';
  await win.evaluate((id) => window.blazma.startSetup(id), local);
  const s1 = await waitReady(win, local);
  log('llama.cpp', s1.phase, JSON.stringify(s1.engine));
  if (s1.phase === 'ready') log('llama.cpp speed', JSON.stringify(await speed(win)), 'VRAM used', vram(), 'free RAM GB', (os.freemem() / 1024 ** 3).toFixed(1));

  const st = await win.evaluate(() => window.blazma.magnitudeStatus());
  const m = st.ok && st.result.models.find((x) => x.downloaded && /Qwen3\.5-4B/.test(x.id));
  if (!m) return log('no Magnitude model');
  await win.evaluate((id) => window.blazma.magnitudeUse(id), m.id);
  const s2 = await waitReady(win, `ext:magnitude:${m.id}`);
  log('magnitude', s2.phase);
  if (s2.phase === 'ready') log('magnitude speed', JSON.stringify(await speed(win)), 'VRAM used', vram(), 'free RAM GB', (os.freemem() / 1024 ** 3).toFixed(1));
  await win.evaluate(() => window.blazma.startSetup('qwen3.5-0.8b'));
  await waitReady(win, 'qwen3.5-0.8b', 120000);
};
