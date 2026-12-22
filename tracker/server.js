const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { timingSafeEqual, createHash } = require('node:crypto');
const store = require('./store');

const { PORT = 3000, ADMIN_PASSWORD, USERS, TRUST_PROXY } = process.env;
if (!ADMIN_PASSWORD || !USERS || !process.env.SECRET) throw new Error('Isi ADMIN_PASSWORD, USERS, SECRET');

const fails = new Map();    // ip -> { n, until }
const hash = (s) => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));
const pages = { '/': 'index.html', '/admin': 'admin.html' };

function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(data === undefined ? '' : JSON.stringify(data));
}
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw 415;
  let raw = '';
  for await (const c of req) { raw += c; if (raw.length > 2000) throw 413; }
  try { return JSON.parse(raw) || {}; } catch { throw 400; }
}
// Batasi tebakan password/kode: 10 kali gagal = blokir 10 menit
function check(req, given, expected) {
  const ip = (TRUST_PROXY === '1' && req.headers['cf-connecting-ip']) || req.socket.remoteAddress;
  let f = fails.get(ip);
  if (!f || Date.now() > f.until) f = { n: 0, until: Date.now() + 600e3 };
  if (f.n >= 10) throw 429;
  if (same(given, expected)) return;
  f.n++; fails.set(ip, f); throw 401;
}
const isAdmin = (req) => {
  const sid = /(?:^|; )sid=([\w.-]+)/.exec(req.headers.cookie || '')?.[1];
  return store.isAdmin(sid, process.env.SECRET);
};

const routes = {
  'POST /api/admin/login': async (req, res) => {
    check(req, (await body(req)).password, ADMIN_PASSWORD);
    const sid = store.adminToken(process.env.SECRET);
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    send(res, 204, undefined, { 'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}` });
  },
  'GET /api/admin/users': (req, res) => {
    if (!isAdmin(req)) throw 401;
    send(res, 200, store.list());
  },
  'POST /api/join': async (req, res) => {
    const { username, password, consent } = await body(req);
        const name = String(username || '').trim().toLowerCase();
        const expected = store.accounts(process.env.USERS).get(name);
        check(req, String(password), expected || process.env.SECRET);
        if (!expected || consent !== true) throw 400;
        const s = store.join(name, expected, process.env.SECRET);
    send(res, 201, s);
  },
  'POST /api/location': async (req, res) => {
    const u = store.auth(req.headers.authorization?.slice(7), process.env.SECRET, process.env.USERS);
    if (!u) throw 401;
    const { lat, lng, acc } = await body(req);
    if (![lat, lng, acc].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw 400;
    store.move(u, { lat, lng, acc });
    send(res, 204);
  },
  'DELETE /api/location': (req, res) => {
    const u = store.auth(req.headers.authorization?.slice(7), process.env.SECRET, process.env.USERS);
    if (u) store.remove(u);
    send(res, 204);
  },
};

http.createServer(async (req, res) => {
  try {
    const url = req.url.split('?')[0];
    const route = routes[`${req.method} ${url}`];
    if (route) return await route(req, res);
    if (req.method !== 'GET' || !Object.hasOwn(pages, url)) throw 404;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(path.join(__dirname, 'public', pages[url])).pipe(res);
  } catch (e) {
    if (typeof e !== 'number') console.error(e);
    send(res, typeof e === 'number' ? e : 500, { error: true });
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}  |  admin: /admin`));
