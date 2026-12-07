'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { cleanRows } = require('./src/clean');
const { summarize } = require('./src/metrics');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');

// Load and clean once at startup.
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'service-usage.json'), 'utf8'));
const { rows, issues } = cleanRows(raw);
const serviceNames = [...new Set(rows.map((r) => r.service))].sort();
console.log(`Loaded ${raw.length} rows, kept ${rows.length}, ${issues.length} data issues noted.`);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });

  if (url.pathname === '/api/summary') {
    const p = url.searchParams;
    const from = p.get('from') || undefined;
    const to = p.get('to') || undefined;
    if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) return json(res, 400, { error: 'from/to must be YYYY-MM-DD' });
    if (from && to && from > to) return json(res, 400, { error: '"from" is after "to"' });
    const services = (p.get('service') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return json(res, 200, { ...summarize(rows, { services, q: (p.get('q') || '').trim(), from, to }), allServices: serviceNames });
  }
  if (url.pathname === '/api/data-quality') {
    return json(res, 200, { received: raw.length, kept: rows.length, issues });
  }

  // static files
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Morning page: http://localhost:${PORT}`));
}
module.exports = server;
