// Versi Cloudflare: satu Durable Object memegang semua data di memori.
import { DurableObject } from 'cloudflare:workers';
import store from './store.js';

const reply = (status, data, headers = {}) => new Response(data ? JSON.stringify(data) : null,
  { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

export class Tracker extends DurableObject {
  fails = new Map();

  check(req, given, expected) {
    if (!expected) throw new Error('Secret belum diisi');
    const ip = req.headers.get('cf-connecting-ip') || 'lokal';
    let f = this.fails.get(ip);
    if (!f || Date.now() > f.until) f = { n: 0, until: Date.now() + 600e3 };
    if (f.n >= 10) throw 429;
    if (given === expected) return;
    f.n++; this.fails.set(ip, f); throw 401;
  }

  async body(req) {
    if (!req.headers.get('content-type')?.startsWith('application/json')) throw 415;
    const raw = await req.text();
    if (raw.length > 2000) throw 413;
    try { return JSON.parse(raw) || {}; } catch { throw 400; }
  }

  async fetch(req) {
    try {
      const route = `${req.method} ${new URL(req.url).pathname}`;
      const user = () => store.auth(req.headers.get('authorization')?.slice(7), this.env.SECRET, this.env.USERS);

      if (route === 'POST /api/admin/login') {
        this.check(req, (await this.body(req)).password, this.env.ADMIN_PASSWORD);
        const sid = store.adminToken(this.env.SECRET);
        return reply(204, null, { 'Set-Cookie': `sid=${sid}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000` });
      }
      if (route === 'GET /api/admin/users') {
        const sid = /(?:^|; )sid=([\w.-]+)/.exec(req.headers.get('cookie') || '')?.[1];
        if (!store.isAdmin(sid, this.env.SECRET)) throw 401;
        return reply(200, store.list());
      }
      if (route === 'POST /api/join') {
        const { username, password, consent } = await this.body(req);
        const name = String(username || '').trim().toLowerCase();
        const expected = store.accounts(this.env.USERS).get(name);
        this.check(req, String(password), expected || this.env.SECRET);
        if (!expected || consent !== true) throw 400;
        const s = store.join(name, expected, this.env.SECRET);
        return reply(201, s);
      }
      if (route === 'POST /api/location') {
        const u = user();
        if (!u) throw 401;
        const { lat, lng, acc } = await this.body(req);
        if (![lat, lng, acc].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw 400;
        store.move(u, { lat, lng, acc });
        return reply(204);
      }
      if (route === 'DELETE /api/location') {
        const u = user();
        if (u) store.remove(u);
        return reply(204);
      }
      throw 404;
    } catch (e) {
      if (typeof e !== 'number') console.error(e);
      return reply(typeof e === 'number' ? e : 500, { error: true });
    }
  }
}

export default {
  fetch: (req, env) => env.APP.get(env.APP.idFromName('utama')).fetch(req),
};
