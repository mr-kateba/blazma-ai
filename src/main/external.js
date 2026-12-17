'use strict';

// Ollama and LM Studio as engines: the app talks to them through a small
// proxy on its own port, so every page keeps calling
// http://127.0.0.1:<port>/v1/... with its key, exactly as with llama-server.
// The proxy adds the chosen model's name (both servers need it) and the
// headers the app's page needs (CORS for app://blazma).

const http = require('node:http');
const crypto = require('node:crypto');

const SERVERS = {
  ollama: { name: 'Ollama', base: 'http://127.0.0.1:11434', download: 'https://ollama.com/download/windows' },
  lmstudio: { name: 'LM Studio', base: 'http://127.0.0.1:1234', download: 'https://lmstudio.ai/download' },
  // Built in (magnitude.js): the app downloads and runs it on a free port of
  // its own, so the address is set when it starts. Its OpenAI API lives under
  // /inference/v1.
  magnitude: { name: 'Magnitude', base: null, prefix: '/inference', builtin: true },
};

function request(url, { method = 'GET', body = null, timeoutMs = 4000 } = {}) {
  return new Promise((resolve) => {
    const req = http.request(url, { method, timeout: timeoutMs, headers: body ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (text += d));
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        resolve({ ok: res.statusCode < 400, status: res.statusCode, json });
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve({ ok: false, status: 0, json: null }));
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

// Is the server running, and which models does it have.
async function probe(kind) {
  const s = SERVERS[kind];
  if (!s) return { running: false, models: [] };
  const r = await request(`${s.base}/v1/models`);
  if (!r.ok || !r.json) return { running: false, models: [] };
  const models = (Array.isArray(r.json.data) ? r.json.data : [])
    .map((m) => String(m.id || ''))
    .filter((id) => id && !/embed/i.test(id))
    .sort();
  return { running: true, models };
}

// Adds llama.cpp-style "timings" (tokens and tokens per second) to an
// OpenAI stream, so the chat shows the speed for Magnitude too. Tokens are
// counted per streamed piece until the server's own count (usage) arrives.
function withTimings(up, res) {
  let buf = '';
  let first = 0;
  let n = 0;
  const timings = () => {
    const secs = first ? (Date.now() - first) / 1000 : 0;
    return { predicted_n: n, predicted_per_second: secs > 0.05 ? n / secs : 0 };
  };
  up.setEncoding('utf8');
  up.on('data', (text) => {
    buf += text;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      const data = /^data: ?(.*)$/.exec(line.replace(/\r$/, ''));
      if (!data || data[1] === '[DONE]') {
        if (data) res.write(`data: ${JSON.stringify({ choices: [], timings: timings() })}\n\n`);
        res.write(`${line}\n`);
        continue;
      }
      try {
        const chunk = JSON.parse(data[1]);
        const d = chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
        if (d && (d.content || d.reasoning_content || d.reasoning)) {
          if (!first) first = Date.now();
          else n += 1;
          if (d.reasoning && !d.reasoning_content) d.reasoning_content = d.reasoning;
          chunk.timings = timings();
        }
        if (chunk.usage && chunk.usage.completion_tokens) n = Math.max(1, chunk.usage.completion_tokens - 1);
        res.write(`data: ${JSON.stringify(chunk)}\n`);
      } catch {
        res.write(`${line}\n`);
      }
    }
  });
  up.on('end', () => {
    if (buf) res.write(buf);
    res.end();
  });
  up.on('error', () => res.end());
}

class ExternalProxy {
  constructor() {
    this.server = null;
    this.port = null;
    this.apiKey = null;
    this.kind = null;
    this.model = null;
  }

  async start({ kind, model, port, base = null }) {
    await this.stop();
    const target = base ? { ...SERVERS[kind], base } : SERVERS[kind];
    if (!target || !target.base) throw new Error(`unknown engine ${kind}`);
    this.kind = kind;
    this.model = model;
    this.port = port;
    this.apiKey = crypto.randomBytes(24).toString('base64url');
    this.server = http.createServer((req, res) => this.handle(req, res, target));
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(port, '127.0.0.1', resolve);
    });
  }

  handle(req, res, target) {
    const cors = {
      'Access-Control-Allow-Origin': 'app://blazma',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return res.end();
    }
    if (req.url === '/health') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      return res.end('{"status":"ok"}');
    }
    if (req.headers.authorization !== `Bearer ${this.apiKey}`) {
      res.writeHead(401, { ...cors, 'Content-Type': 'application/json' });
      return res.end('{"error":{"message":"Invalid API Key","code":401}}');
    }
    if (!/^\/v1\//.test(req.url || '')) {
      res.writeHead(404, cors);
      return res.end();
    }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = Buffer.concat(chunks);
      if (body.length) {
        try {
          const json = JSON.parse(body.toString('utf8'));
          json.model = this.model;
          // llama.cpp-only fields; the others reject or ignore them.
          const thinking = json.chat_template_kwargs && json.chat_template_kwargs.enable_thinking;
          delete json.chat_template_kwargs;
          delete json.timings_per_token;
          delete json.reasoning_format;
          delete json.id_slot;
          if (target.prefix) {
            // Magnitude: thinking off is reasoning effort "none"; ask for the
            // token count at the end of a stream (for the speed shown).
            if (thinking === false) json.reasoning_effort = 'none';
            if (json.stream) json.stream_options = { include_usage: true };
          }
          body = Buffer.from(JSON.stringify(json));
        } catch {
          /* not JSON: passed on as it is */
        }
      }
      const out = http.request(
        `${target.base}${target.prefix || ''}${req.url}`,
        { method: req.method, headers: { 'Content-Type': 'application/json', 'Content-Length': body.length } },
        (up) => {
          res.writeHead(up.statusCode || 502, { ...cors, 'Content-Type': up.headers['content-type'] || 'application/json', 'Cache-Control': 'no-cache' });
          if (target.prefix && /event-stream/.test(up.headers['content-type'] || '')) withTimings(up, res);
          else up.pipe(res);
        },
      );
      out.on('error', (err) => {
        if (!res.headersSent) res.writeHead(502, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: `${target.name}: ${err.message}`, code: 502 } }));
      });
      res.on('close', () => out.destroy());
      out.end(body);
    });
  }

  async stop() {
    if (!this.server) return;
    const s = this.server;
    this.server = null;
    const closed = new Promise((resolve) => s.close(() => resolve()));
    s.closeAllConnections?.();
    await closed;
  }
}

module.exports = { SERVERS, probe, ExternalProxy };
