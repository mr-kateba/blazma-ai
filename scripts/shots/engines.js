// Engines page backend: list, switch llama.cpp builds (Vulkan, then back),
// and Ollama through a stand-in server on 11434 (records what it receives).
const http = require('node:http');

async function waitReady(win, ms = 240000, kind = null) {
  const t = Date.now();
  await new Promise((r) => setTimeout(r, 1500));
  while (Date.now() - t < ms) {
    const s = await win.evaluate(() => window.blazma.getSetupState());
    if (s.phase === 'ready' && (!kind || (s.engine && s.engine.kind === kind))) return s;
    if (s.phase === 'error') return s;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return win.evaluate(() => window.blazma.getSetupState());
}

async function speed(win) {
  return win.evaluate(async () => {
    const c = await window.blazma.getConnection();
    const r = await fetch(`http://127.0.0.1:${c.port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}` }, body: JSON.stringify({ messages: [{ role: 'user', content: 'اكتب فقرة قصيرة عن النخيل' }], max_tokens: 120, chat_template_kwargs: { enable_thinking: false } }) });
    const j = await r.json();
    return { tps: j.timings ? Math.round(j.timings.predicted_per_second) : null, text: j.choices ? j.choices[0].message.content.slice(0, 60) : JSON.stringify(j).slice(0, 200) };
  });
}

module.exports = async ({ win, log }) => {
  const list = await win.evaluate(() => window.blazma.enginesList());
  log('list', JSON.stringify(list.ok ? { ...list.result, builds: list.result.builds.map((b) => `${b.id}:${b.installed ? 'inst' : '-'}:${b.size ? Math.round(b.size / 1048576) + 'MB' : 'n/a'}`) } : list));
  log('cuda', JSON.stringify(await speed(win)));

  if (!process.env.SKIP_VULKAN) {
    const vk = await win.evaluate(() => window.blazma.enginesUse('vulkan'));
    log('use vulkan', JSON.stringify(vk).slice(0, 300));
    let s = vk.ok ? await waitReady(win, 240000, 'vulkan') : await win.evaluate(() => window.blazma.getSetupState());
    log('after vulkan', s.phase, JSON.stringify(s.engine), s.error ? JSON.stringify(s.error) : '');
    if (s.phase === 'ready') log('speed now', JSON.stringify(await speed(win)));
    log('back to cuda', JSON.stringify(await win.evaluate(() => window.blazma.enginesUse('cuda'))));
    s = await waitReady(win, 240000, 'cuda');
    log('cuda state', s.phase, JSON.stringify(s.engine));
    log('remove vulkan', JSON.stringify(await win.evaluate(() => window.blazma.enginesRemove('vulkan'))));
  }

  // A stand-in Ollama: lists two models and answers with a short stream.
  const seen = [];
  const fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ data: [{ id: 'qwen3:8b' }, { id: 'nomic-embed-text' }, { id: 'gemma3:12b' }] }));
      }
      seen.push(JSON.parse(body || '{}'));
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'مرحبا من ' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'أولاما' } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => fake.listen(11434, '127.0.0.1', r));
  try {
    log('use ollama', JSON.stringify(await win.evaluate(() => window.blazma.enginesUse('ollama'))));
    const s = await waitReady(win, 20000, 'ollama');
    log('ollama state', s.phase, s.modelId, JSON.stringify(s.engine), s.models.filter((m) => m.external).map((m) => m.name).join(','));
    const out = await win.evaluate(async () => {
      const c = await window.blazma.getConnection();
      const r = await fetch(`http://127.0.0.1:${c.port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}` }, body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'hi' }], chat_template_kwargs: { enable_thinking: false } }) });
      return { status: r.status, text: await r.text() };
    });
    log('ollama reply', out.status, out.text.replace(/\s+/g, ' ').slice(0, 200));
    log('ollama got', JSON.stringify(seen.map((b) => ({ model: b.model, kw: 'chat_template_kwargs' in b }))));
  } finally {
    fake.close();
  }
  log('back to built-in', JSON.stringify(await win.evaluate(() => window.blazma.enginesUse('cuda'))));
  const s = await waitReady(win, 240000, 'cuda');
  log('final', s.phase, s.modelId, JSON.stringify(s.engine));
};
