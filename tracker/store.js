// Tanpa database: identitas disimpan di token bertanda tangan milik perangkat.
const { createHmac, timingSafeEqual } = require('node:crypto');
const users = new Map();
const TRAIL = 100, TTL = 30 * 60e3, DAY = 86400e3;

const mac = (data, secret) => {
  if (!secret) throw new Error('SECRET belum diisi');
  return createHmac('sha256', secret).update(data).digest('base64url');
};
const sign = (obj, secret) => {
  const data = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return data + '.' + mac(data, secret);
};
const verify = (token, secret) => {
  const [data, sig = ''] = String(token || '').split('.');
  const a = Buffer.from(sig), b = Buffer.from(mac(data, secret));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const obj = JSON.parse(Buffer.from(data, 'base64url'));
  return obj.exp > Date.now() ? obj : null;
};

// USERS = "budi:password1,siti:password2"
const accounts = (list) => new Map(String(list || '').split(/[,\n]+/).map((x) => x.trim()).filter((x) => x.includes(':'))
  .map((x) => [x.slice(0, x.indexOf(':')).toLowerCase(), x.slice(x.indexOf(':') + 1)]));
exports.accounts = accounts;
exports.join = (name, password, secret) =>
  ({ token: sign({ id: name, name, v: mac(password, secret), exp: Date.now() + 90 * DAY }, secret) });
exports.adminToken = (secret) => sign({ admin: true, exp: Date.now() + 30 * DAY }, secret);
exports.isAdmin = (token, secret) => verify(token, secret)?.admin === true;
// User dibuat ulang dari token, jadi restart server tidak meminta login lagi
// Akun dihapus atau password diganti = token langsung tidak berlaku
exports.auth = (token, secret, list) => {
  const t = verify(token, secret);
  const password = t?.id && accounts(list).get(t.id);
  if (!password || t.v !== mac(password, secret)) return null;
  return users.get(t.id) || { id: t.id, name: t.name, seen: Date.now(), pos: null, trail: [] };
};
exports.move = (u, pos) => {
  u.pos = pos; u.seen = Date.now(); users.set(u.id, u);
  const last = u.trail.at(-1);
  if (!last || Math.abs(last[0] - pos.lat) + Math.abs(last[1] - pos.lng) > 0.00005) {
    u.trail.push([pos.lat, pos.lng]);
    if (u.trail.length > TRAIL) u.trail.shift();
  }
};
exports.remove = (u) => users.delete(u.id);
exports.list = () => {
  for (const u of users.values()) if (Date.now() - u.seen > TTL) users.delete(u.id);
  return [...users.values()].map(({ seen, ...u }) => ({ ...u, age: Date.now() - seen }));
};
