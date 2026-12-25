// Sicherheit: jede Route ohne Anmeldung und mit fremdem Konto, Anmelde-Bremsen, Größengrenzen, SSRF, Köpfe, Pfade.
// Startet eine eigene Instanz (dist/server.js). Auch einzeln: node tests/security.mjs (nach npm run build)
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
let ok = 0, fail = 0;
const check = (n, c, x = '') => { c ? ok++ : (fail++, console.log('✗', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = 3993, base = `http://localhost:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-security-'));
fs.copyFileSync(process.env.SERVER_JS ? path.resolve(import.meta.dirname, process.env.SERVER_JS) : path.join(root, 'dist/server.js'), path.join(dir, 'server.js'));
fs.cpSync(path.join(root, 'dist/public'), path.join(dir, 'public'), { recursive: true });
fs.mkdirSync(path.join(dir, 'public-geheim')); fs.writeFileSync(path.join(dir, 'public-geheim/x.txt'), 'GEHEIM');
const log = path.join(dir, 'log');
const [node, ...nodeArgs] = (process.env.SERVER_NODE ?? 'node').split(' ');
const srv = spawn(node, [...nodeArgs, 'server.js'], { cwd: dir, stdio: ['ignore', fs.openSync(log, 'w'), fs.openSync(log, 'a')],
  env: { ...process.env, PORT, BOOKSHELV_CATALOG_PROXY: 'http://127.0.0.1:9', BOOKSHELV_INSECURE_COOKIES: '1', BOOKSHELV_NO_BACKFILL: '1', NODE_NO_WARNINGS: '1', BOOKSHELV_PUBLIC_URL: 'https://books.example.org', BOOKSHELV_PUSH_ALLOW_HTTP: '', BOOKSHELV_FED_ALLOW_HTTP: '' } });
process.on('exit', () => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/status'); break; } catch { await sleep(100); } }

function client(ip) {
  let cookie = '';
  const f = async (method, url, body, headers = {}) => {
    const json = method !== 'GET';
    // bei zu großen Anfragen legt der Server auf, bevor alles gesendet ist
    const res = await fetch(base + '/api' + url, { method, headers: { ...(json ? { 'content-type': 'application/json' } : {}), 'x-today': new Date().toISOString().slice(0, 10), ...(ip ? { 'x-forwarded-for': ip } : {}), cookie, ...headers }, body: json ? (typeof body === 'string' ? body : JSON.stringify(body ?? {})) : undefined }).catch(e => ({ status: `abgelehnt (${e.cause?.code})`, headers: new Headers(), text: async () => '' }));
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await res.text(); let data = text; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, headers: res.headers, setCookie: sc };
  };
  f.cookie = () => cookie;
  return f;
}
const PW = 'geheim1234';
const admin = client('203.0.113.1'), anna = client('203.0.113.2'), eve = client('203.0.113.3'), anon = client('203.0.113.4');
const setup = await admin('POST', '/setup', { token: fs.readFileSync(path.join(dir, 'data/setup-token.txt'), 'utf8').trim(), username: 'admin', password: PW });
check('session cookie: httponly, samesite', /HttpOnly/i.test(setup.setCookie) && /SameSite=Lax/i.test(setup.setCookie), setup.setCookie);
await admin('PATCH', '/admin/instance', { openRegistration: true });
check('register anna', (await anna('POST', '/register', { username: 'anna', password: PW })).status === 200);
check('register eve', (await eve('POST', '/register', { username: 'eve', password: PW })).status === 200);
const db = new DatabaseSync(path.join(dir, 'data/bookshelv.db'));

// ---------- Annas Daten: alles privat bzw. nur für sie ----------
const SECRET = 'STRENGGEHEIM';
const book = (await anna('POST', '/books', { title: 'Privates Buch', authors: ['X'], pages: 100 })).data;
const copy = (await anna('POST', '/copies', { bookId: book.id, format: 'print', binding: 'hardcover', notes: SECRET })).data.id;
const copy2 = (await anna('POST', '/copies', { bookId: book.id, format: 'ebook', notes: SECRET })).data.id;
await anna('PATCH', '/me', { shelfVisible: false });
await anna('PUT', `/books/${book.id}/reading`, { progress: 77 });
await anna('PUT', `/books/${book.id}/review`, { rating: 1, text: SECRET, visibility: 'private' });
const list = (await anna('POST', '/lists', { name: SECRET, visibility: 'private', bookId: book.id })).data.id;
const loan = (await anna('POST', `/copies/${copy}/loans`, { borrowerName: SECRET })).data.id;
const read = (await anna('POST', '/reads', { bookId: book.id, memberIds: [], note: SECRET })).data.id;
await anna('POST', `/reads/${read}/posts`, { text: SECRET, percent: 5 });
await anna('PUT', `/books/${book.id}/wishlist`, { note: SECRET });
await anna('POST', `/books/${book.id}/rereads`, {});
const job = (await anna('POST', '/imports/jobs', { source: 'csv', filename: SECRET, items: [{ title: 'Importbuch', authors: ['Y'], status: 'want' }], options: {} })).data.id;
await anna('POST', '/invites', { note: SECRET });
for (let i = 0; i < 50 && db.prepare('SELECT status FROM imports WHERE id = ?').get(job)?.status === 'running'; i++) await sleep(100);
const one = sql => db.prepare(sql).get()?.id ?? 1;
const ids = { copies: copy, books: book.id, lists: list, loans: loan, reads: read, imports: job, users: one("SELECT id FROM users WHERE username = 'anna'"),
  reviews: one('SELECT id FROM reviews'), rereads: one('SELECT id FROM rereads'), invites: one('SELECT id FROM invites') };
check('test data complete', Object.values(ids).every(Number.isInteger) && copy2 > 0 && list > 0 && read > 0 && loan > 0, JSON.stringify(ids));

// ---------- Alle Routen aus dem Quelltext ----------
const routes = [];
for (const f of fs.readdirSync(path.join(root, 'server/src/routes'))) {
  const src = fs.readFileSync(path.join(root, 'server/src/routes', f), 'utf8');
  for (const m of src.matchAll(/(\w+)Routes\.(get|post|put|patch|delete)\('([^']+)'/g)) routes.push([m[2].toUpperCase(), (m[1] === 'admin' ? '/admin' : '') + m[3]]);
}
check('routes found', routes.length > 150, routes.length);
const url = p => p.replace(/\/:(\w+)/g, (m, name, at) => '/' + (name === 'token' || name === 'kind' ? 'x' : ids[p.slice(0, at).split('/').filter(Boolean).at(-1)] ?? 1));
const PUBLIC = new Set(['GET /status', 'GET /legal', 'POST /setup', 'POST /login', 'POST /logout', 'POST /register', 'GET /invites/check/:token', 'GET /content-notes/tags', 'GET /fed/info', 'POST /fed/inbox', 'POST /fed/lookup', 'POST /fed/shelf']);
const snapshot = () => JSON.stringify(['copies', 'user_books', 'reviews', 'lists', 'list_items', 'list_members', 'loans', 'buddy_reads', 'buddy_members', 'buddy_posts', 'wishlist', 'rereads', 'imports', 'invites', 'users', 'settings', 'reading_goals']
  .map(t => db.prepare(`SELECT * FROM ${t}`).all()));

let before = snapshot();
for (const [m, p] of routes) {
  if (PUBLIC.has(`${m} ${p}`)) continue;
  const r = await anon(m, url(p));
  check(`anonymous: ${m} ${p}`, r.status === 401, r.status + ' ' + JSON.stringify(r.data).slice(0, 100));
}
check('anonymous changed nothing', snapshot() === before);

// Mit fremdem Konto: nichts von Anna sehen, nichts von ihr ändern, kein Admin-Bereich
const annas = () => JSON.stringify([db.prepare('SELECT * FROM copies WHERE owner_id = ?').all(ids.users), db.prepare('SELECT * FROM user_books WHERE user_id = ?').all(ids.users),
  ...['reviews', 'lists', 'wishlist', 'rereads', 'imports', 'buddy_posts'].map(t => db.prepare(`SELECT * FROM ${t} WHERE user_id = ?`).all(ids.users)),
  db.prepare('SELECT * FROM loans WHERE lender_id = ?').all(ids.users), db.prepare('SELECT * FROM list_items WHERE list_id = ?').all(list), db.prepare('SELECT * FROM list_members WHERE list_id = ?').all(list),
  db.prepare('SELECT * FROM buddy_reads WHERE owner_id = ?').all(ids.users), db.prepare('SELECT * FROM buddy_members WHERE read_id = ?').all(read), db.prepare('SELECT * FROM invites WHERE created_by = ?').all(ids.users),
  db.prepare("SELECT id, username, display_name, pw_hash, is_admin, disabled, prefs, avatar, shelf_visible FROM users WHERE username = 'anna'").all()]);
before = annas();
const skip = new Set(['POST /logout', 'DELETE /me', 'POST /setup', 'POST /register', 'POST /login', 'POST /me/password']);
const bodyFor = p => ({ bookId: book.id, bookIds: [book.id], copyIds: [copy], ids: [copy, 1], text: 'x', name: 'x', note: 'x', userId: ids.users, memberIds: [ids.users], borrowerName: 'x', status: 'read', rating: 5, visibility: 'instance', percent: 50, removed: true, reason: 'other' });
for (const [m, p] of routes) {
  if (skip.has(`${m} ${p}`) || p.startsWith('/fed/')) continue;
  const r = await eve(m, url(p), bodyFor(p));
  if (p.startsWith('/admin') || p.startsWith('/push')) check(`not admin: ${m} ${p}`, r.status === 403, r.status);
  check(`no private data: ${m} ${p}`, !JSON.stringify(r.data).includes(SECRET), r.status);
  check(`no server error: ${m} ${p}`, r.status < 500 || r.status === 502, r.status + ' ' + JSON.stringify(r.data).slice(0, 100));
  const now = annas();
  check(`foreign data untouched: ${m} ${p}`, now === before, r.status);
  before = now;
}

// ---------- Unsinnige Eingaben: nie ein Serverfehler ----------
const junk = ['null', '[]', '"x"', '{', '{"username":{"a":1},"password":[1],"title":{},"authors":"x","bookId":"1 OR 1=1","ids":"x","items":{},"text":5,"name":[],"rating":"NaN","progress":1e99,"year":"x","date":"2026-02-31","startedAt":"x"}'];
for (const [m, p] of routes) if (m !== 'GET' && !skip.has(`${m} ${p}`) && !p.startsWith('/push')) for (const j of junk) {
  const r = await anna(m, url(p).replace(/\/\d+(?=\/|$)/g, m === 'DELETE' ? '/999999' : '$&'), j);
  check(`junk: ${m} ${p} ${j.slice(0, 12)}`, r.status < 500 || r.status === 502, r.status);
}
for (const q of ["' OR 1=1 --", '%', '"; DROP TABLE users; --', '\u0000', '../../etc/passwd']) for (const p of ['/books/search?q=', '/copies?q=', '/history?q=', '/users?q=', '/series?name=', '/history?from='])
  { const r = await anna('GET', p + encodeURIComponent(q)); check(`query ${p}${q.slice(0, 8)}`, r.status < 500, r.status); }

// ---------- Anmeldung ----------
const hash = u => db.prepare('SELECT pw_hash FROM users WHERE username = ?').get(u).pw_hash;
const oldHash = pw => { const s = crypto.randomBytes(16); return `scrypt$32768$8$1$${s.toString('base64')}$${crypto.scryptSync(pw, s, 32, { N: 32768, r: 8, p: 1, maxmem: 64 << 20 }).toString('base64')}`; };
db.prepare('UPDATE users SET pw_hash = ? WHERE username = ?').run(oldHash(PW), 'anna');
check('old hash still works', (await client('203.0.113.20')('POST', '/login', { username: 'anna', password: PW })).status === 200);
check('old hash renewed on login', hash('anna').startsWith('scrypt$32768$8$3$'), hash('anna').slice(0, 20));
check('renewed hash works', (await client('203.0.113.20')('POST', '/login', { username: 'anna', password: PW })).status === 200);
const time = async username => { const t = []; for (let i = 0; i < 4; i++) { const s = performance.now(); await client(`203.0.113.${30 + i}`)('POST', '/login', { username, password: 'falsch123' }); t.push(performance.now() - s); } return Math.min(...t); };
const known = await time('anna'), unknown = await time('gibtsnicht');
check('unknown name takes as long as a known one', unknown > known * 0.5, `${known.toFixed(0)} / ${unknown.toFixed(0)} ms`);
// gefälschter erster Eintrag in X-Forwarded-For umgeht die Bremse nicht
let codes = [];
for (let i = 0; i < 7; i++) codes.push((await client(`198.51.100.${i}, 203.0.113.50`)('POST', '/login', { username: 'eve', password: 'falsch123' })).status);
check('forged address does not bypass the brake', codes.at(-1) === 429 && codes[0] === 401, codes.join());
codes = await Promise.all(Array.from({ length: 56 }, (_, i) => client('203.0.113.60')('POST', '/login', { username: `spray${i}`, password: PW }).then(r => r.status)));
check('password spraying from one address is stopped', codes.filter(c => c === 429).length === 6, codes.filter(c => c === 429).length);
codes = [];
for (let i = 0; i < 7; i++) codes.push((await eve('POST', '/me/password', { current: 'falsch', password: 'neuespasswort' }, { 'x-forwarded-for': '203.0.113.70' })).status);
check('guessing the current password is stopped', codes[0] === 403 && codes.at(-1) === 429, codes.join());
await sleep(10);
const evil = client('203.0.113.80'); await evil('POST', '/login', { username: 'admin', password: PW });
const second = client('203.0.113.81'); await second('POST', '/login', { username: 'admin', password: PW });
check('password change ends other sessions', (await evil('POST', '/me/password', { current: PW, password: 'ganzneu1234' })).status === 200 && (await second('GET', '/me')).status === 401 && (await evil('GET', '/me')).status === 200);
check('sessions are stored hashed', !db.prepare('SELECT id FROM sessions').all().some(s => evil.cookie().includes(s.id)));
db.prepare("UPDATE users SET disabled = 1 WHERE username = 'eve'").run();
check('disabled account: session dead', (await eve('GET', '/me')).status === 401);
db.prepare("UPDATE users SET disabled = 0 WHERE username = 'eve'").run();
await admin('POST', '/login', { username: 'admin', password: 'ganzneu1234' });
await admin('PATCH', '/admin/instance', { openRegistration: false });
check('closed registration', (await client('203.0.113.82')('POST', '/register', { username: 'neuling', password: PW })).status === 403);

// ---------- Fremde Seiten, Größe, Pfade, Köpfe ----------
const cross = await fetch(base + '/api/me/avatar', { method: 'DELETE', headers: { cookie: anna.cookie(), origin: 'https://evil.example', 'content-type': 'text/plain' } });
check('csrf: foreign origin refused', cross.status === 403, cross.status);
check('no CORS headers', !(await fetch(base + '/api/status', { headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin'));
const tooBig = s => s === 413 || String(s).startsWith('abgelehnt');
check('login body limited', tooBig((await anon('POST', '/login', { username: 'x', password: 'x'.repeat(100_000) })).status) && (await anon('GET', '/status')).status === 200);
check('anonymous body limited everywhere', tooBig((await anon('POST', '/imports/jobs', { x: 'x'.repeat(100_000) })).status) && (await anon('GET', '/status')).status === 200);
check('fed body limited', tooBig((await anon('POST', '/fed/inbox', { x: 'x'.repeat(300_000) })).status) && (await anon('GET', '/status')).status === 200);
check('normal body limited', tooBig((await anna('POST', '/books', { title: 'x'.repeat(5_000_000) })).status) && (await anon('GET', '/status')).status === 200);
check('large import allowed', (await anna('POST', '/imports/jobs', { source: 'csv', items: [], pad: 'x'.repeat(6_000_000) })).status < 413);
const chunked = await new Promise(res => { const r = http.request({ port: PORT, host: 'localhost', path: '/api/login', method: 'POST', headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' } }, x => { x.resume(); res(x.statusCode); }); r.on('error', () => res('abgebrochen')); r.write('{"username":"' + 'x'.repeat(200_000)); r.end('"}'); });
check('limit also without content-length', chunked === 413 || chunked === 'abgebrochen', chunked);
const raw = p => new Promise((res, rej) => http.get({ port: PORT, host: 'localhost', path: p }, r => { let d = ''; r.on('data', x => (d += x)); r.on('end', () => res({ status: r.statusCode, d })); }).on('error', rej));
for (const p of ['/../data/bookshelv.db', '/..%2fdata/bookshelv.db', '/%2e%2e/%2e%2e/data/bookshelv.db', '/..%2fpublic-geheim/x.txt', '/../public-geheim/x.txt', '/covers/..%2fbookshelv.db', '/covers/%2e%2e%2f%2e%2e%2fserver.js', '/avatars/..%2fbookshelv.db', '/assets/%00', '/%'])
  { const r = await raw(p); check(`path ${p}`, r.status < 500 && !r.d.includes('SQLite format') && !r.d.includes('GEHEIM') && !r.d.includes('node:sqlite'), r.status); }
const h = (await fetch(base + '/')).headers;
check('security headers', /frame-ancestors 'none'/.test(h.get('content-security-policy')) && !/script-src[^;]*unsafe-inline/.test(h.get('content-security-policy')) && h.get('x-content-type-options') === 'nosniff');

// ---------- SSRF: der Server fragt keine internen Adressen an ----------
let hits = 0;
const inner = http.createServer((q, r) => { hits++; r.end('{}'); }).listen(3992);
for (const o of ['https://127.0.0.1:3992', 'https://localhost:3992', 'https://[::1]:3992', 'https://[::ffff:127.0.0.1]:3992', 'https://10.0.0.1', 'https://169.254.169.254', 'http://127.0.0.1:3992']) {
  const s = performance.now(), r = await anon('POST', '/fed/inbox', { type: 'LinkRequest' }, { 'x-bs-origin': o });
  check(`link request from ${o}`, [400, 401].includes(r.status) && performance.now() - s < 2000, r.status);
}
let tcp = 0; inner.on('connection', () => tcp++);
await anon('POST', '/fed/inbox', { type: 'LinkRequest' }, { 'x-bs-origin': 'https://localhost:3992' });
await anna('POST', '/imports/jobs', { source: 'csv', items: [{ title: 'Z', authors: ['Z'] }], options: {} }, { 'x-forwarded-host': 'localhost:3992', 'x-forwarded-proto': 'http' });
await sleep(1500);
check('no request to an internal address', hits === 0 && tcp === 0, `${hits}/${tcp}`);
inner.close();
check('unknown sender refused', (await anon('POST', '/fed/lookup', { username: 'anna' }, { 'x-bs-origin': 'https://fremd.example' })).status === 403);

const crash = fs.readFileSync(log, 'utf8').split('\n').filter(l => /Error/.test(l) && !/gestört|Katalog|ECONNREFUSED|fetch failed/.test(l));
check('no errors in server log', !crash.length, crash.slice(0, 5).join(' | '));
console.log(`Sicherheits-Test: ${ok} ok, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
