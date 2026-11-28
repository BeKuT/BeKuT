// Сервер копии сайта 85squadron (railway-copy).
// "/" — главная страница из 85squadron.win (со её верхней панелью),
// остальные файлы/маршруты — копия проекта 85squadron.up.railway.app.
// API: сначала снимки .win из captures/api, иначе прокси к railway.
// Запуск: node server.mjs (PORT=8766)
import http from 'http';
import https from 'https';
import fs from 'fs';
import path from 'path';
import url from 'url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url));
const CAPTURES = path.join(ROOT, 'captures', 'api');
const UPSTREAM = 'https://85squadron.up.railway.app';
const PORT = Number(process.env.PORT || 8766);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8', '.wrpl': 'application/octet-stream'
};

function capName(p) {
  return p.replace(/^\//, '').replace(/[/?&=${}.]+/g, '_').replace(/_+/g, '_').replace(/^_/, '');
}
function readCapture(route) {
  const base = path.join(CAPTURES, capName(route));
  if (!fs.existsSync(base + '.body')) return null;
  let status = 200;
  try { if (fs.existsSync(base + '.meta.json')) status = JSON.parse(fs.readFileSync(base + '.meta.json', 'utf8')).status; } catch {}
  return { status, body: fs.readFileSync(base + '.body') };
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function send(res, status, body, type, extra = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
  res.end(body);
}

const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailers', 'transfer-encoding', 'upgrade', 'host', 'content-length']);

function proxy(req, res) {
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k.toLowerCase())) headers[k] = v;
  const upReq = https.request(UPSTREAM + req.url, { method: req.method, headers }, upRes => {
    const rh = {};
    for (const [k, v] of Object.entries(upRes.headers)) if (!HOP.has(k.toLowerCase())) rh[k] = Array.isArray(v) ? v.join(', ') : v;
    res.writeHead(upRes.statusCode || 502, rh);
    upRes.pipe(res);
  });
  upReq.on('error', e => { try { send(res, 502, JSON.stringify({ error: 'upstream', detail: String(e) }), MIME['.json']); } catch {} });
  req.pipe(upReq);
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(u.pathname);

  // заглушка входа для главной из .win
  if (pathname === '/login' || pathname === '/login/callback') {
    res.writeHead(302, { location: '/', 'set-cookie': 'sid=demo; Path=/; Max-Age=86400; SameSite=Lax', 'cache-control': 'no-store' });
    return res.end();
  }
  if (pathname === '/logout') {
    res.writeHead(302, { location: '/', 'set-cookie': 'sid=; Path=/; Max-Age=0', 'cache-control': 'no-store' });
    return res.end();
  }

  // API: снимки .win (для главной), иначе прокси к railway
  if (pathname.startsWith('/api/')) {
    const authed = ['/api/me', '/api/guilds'];
    if (authed.includes(pathname) && !cookies(req).sid) return send(res, 401, '{"error":"auth"}', MIME['.json']);
    const cap = readCapture(pathname);
    if (cap) return send(res, cap.status, cap.body, MIME['.json']);
    return proxy(req, res);
  }
  if (pathname.startsWith('/auth/')) return proxy(req, res);

  // страницы .win для iframe (без её шапки)
  const WIN_ROUTES = ['/win-home', '/win-home/', '/me', '/panel', '/bot', '/economy', '/shop', '/games'];
  const isWinHome = pathname === '/' && u.searchParams.has('win');
  if (isWinHome || WIN_ROUTES.includes(pathname)) {
    return send(res, 200, fs.readFileSync(path.join(ROOT, 'win-index.html')), MIME['.html']);
  }

  // статика
  const PAGE_ROUTES = {
    '/members': 'members.html', '/dashboard': 'dashboard.html', '/lineups': 'lineups.html',
    '/permissions': 'members.html'
  };
  let rel = pathname === '/' ? '/index.html' : pathname;
  let file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) return send(res, 403, 'forbidden', MIME['.txt']);
  if (!fs.existsSync(file) && PAGE_ROUTES[pathname]) file = path.join(ROOT, PAGE_ROUTES[pathname]);
  else if (!fs.existsSync(file) && fs.existsSync(file + '.html')) file = file + '.html';
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  send(res, 200, fs.readFileSync(file), MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
});

server.listen(PORT, () => console.log(`railway-copy -> http://localhost:${PORT}`));
