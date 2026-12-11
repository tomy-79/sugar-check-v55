// Server lokal Sugar Check! + Proxy Gulu AI (Gemini) — tanpa perlu npm install (butuh Node.js 18+)
// Cara jalanin:
// 1. Duplikat .env.example menjadi .env lalu isi GEMINI_API_KEY=...
// 2. Jalankan di terminal VS Code: node server.js
// 3. Buka browser: http://localhost:8000

const http = require('http');
const fs = require('fs');
const path = require('path');
const { GULU_SYSTEM_INSTRUCTION, detectGuluLinkTopic } = require('./gulu-config.js');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}
loadEnvFile();

const PORT = Number(process.env.PORT || 8000);
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

function pickLinkTopic(query = '', replyText = '') {
  return detectGuluLinkTopic(query, replyText);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1e6) reject(new Error('Payload terlalu besar'));
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = reqUrl.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      service: 'Sugar Check! Local Gulu AI Proxy',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      model: GEMINI_MODEL
    });
  }

    if (pathname === '/api/sheets-sync' && req.method === 'POST') {
    try {
      const { tab, payload } = await readJsonBody(req);
      if (!tab || !payload) {
        return sendJson(res, 400, { ok: false, error: 'tab dan payload wajib diisi' });
      }
      const logDir = path.join(__dirname, 'sheet-sync');
      if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
      const logFile = path.join(logDir, 'synced_records.jsonl');
      fs.appendFileSync(logFile, JSON.stringify({ timestamp: new Date().toISOString(), tab, payload }) + '\n', 'utf8');

      const webhookUrl = process.env.GOOGLE_SHEETS_WEBHOOK_URL || '';
      if (webhookUrl) {
        const forwardRes = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tab, payload })
        });
        const forwardJson = await forwardRes.json().catch(() => ({}));
        return sendJson(res, 200, { ok: true, mode: 'google-sheets-webhook', tab, forwardJson });
      }
      return sendJson(res, 200, { ok: true, mode: 'local-jsonl', tab });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: String(err.message || err) });
    }
  }

  if (pathname === '/api/gulu' && req.method === 'POST') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return sendJson(res, 503, { error: 'GEMINI_API_KEY belum diisi di file .env' });
    }
    try {
      const { query, context, history } = await readJsonBody(req);
      if (!query || typeof query !== 'string') {
        return sendJson(res, 400, { error: 'Query kosong' });
      }

      const contents = [];
      if (Array.isArray(history)) {
        history.slice(-6).forEach(turn => {
          if (turn && turn.text) {
            contents.push({
              role: turn.role === 'model' ? 'model' : 'user',
              parts: [{ text: String(turn.text).slice(0, 700) }]
            });
          }
        });
      }

      const userPayload = `Konteks Pengguna & Data Sugar Check! (gunakan angka ini secara akurat, jangan mengarang):
${JSON.stringify(context || {}, null, 2)}

Pertanyaan pengguna saat ini:
${query}`;

      contents.push({ role: 'user', parts: [{ text: userPayload }] });

      const candidateModels = [GEMINI_MODEL, 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'].filter((v, i, a) => v && a.indexOf(v) === i);
      let geminiRes = null;
      let usedModel = GEMINI_MODEL;
      for (const mName of candidateModels) {
        usedModel = mName;
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        geminiRes = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: GULU_SYSTEM_INSTRUCTION }] },
            contents,
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: 1400
            }
          })
        });

        if (geminiRes.ok) break;
        if (geminiRes.status !== 404 && geminiRes.status !== 429 && geminiRes.status < 500) break;
      }
      if (!geminiRes || !geminiRes.ok) {
        const detail = geminiRes ? await geminiRes.text() : 'No response';
        return sendJson(res, 502, { error: 'Gemini API error', detail: String(detail).slice(0, 300) });
      }

      const data = await geminiRes.json();
      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
      if (!text) return sendJson(res, 502, { error: 'Respons Gemini kosong' });

      return sendJson(res, 200, {
        text,
        linkTopic: pickLinkTopic(query, text),
        model: usedModel
      });
    } catch (err) {
      return sendJson(res, 500, { error: 'Gagal memproses Gulu AI', detail: String(err.message || err) });
    }
  }

  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.normalize(filePath).replace(/^(\.\.[\/\\])+/, '');
  const fullPath = path.join(__dirname, filePath);

  if (!fullPath.startsWith(__dirname) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404 Not Found');
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, () => {
  const status = process.env.GEMINI_API_KEY ? 'TERHUBUNG (API Key ditemukan)' : 'BELUM ADA API KEY (.env belum diisi)';
  console.log(`Sugar Check! + Gulu AI berjalan di http://localhost:${PORT}`);
  console.log(`Status Gemini API: ${status} | Model: ${GEMINI_MODEL}`);
});
