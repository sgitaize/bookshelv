// Apps bis 1.1.2 bringen ihre eigene, ältere Oberfläche mit (erkennbar: kein Kopf `x-today`). Der Server muss sie weiter bedienen.
// Startet eine eigene Instanz (dist/server.js).
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
let ok = 0, fail = 0;
const check = (n, c, x = '') => { c ? ok++ : (fail++, console.log('✗', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = 3979, base = `http://localhost:${PORT}/api`, PW = 'geheim1234';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-old-'));
fs.copyFileSync(process.env.SERVER_JS ? path.resolve(import.meta.dirname, process.env.SERVER_JS) : path.join(root, 'dist/server.js'), path.join(dir, 'server.js'));
const [node, ...args] = (process.env.SERVER_NODE ?? 'node').split(' ');
const srv = spawn(node, [...args, 'server.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env, PORT, BOOKSHELV_CATALOG_PROXY: 'http://127.0.0.1:9', BOOKSHELV_INSECURE_COOKIES: '1', BOOKSHELV_NO_BACKFILL: '1', NODE_NO_WARNINGS: '1' } });
process.on('exit', () => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
for (let i = 0; i < 100; i++) { try { await fetch(base + '/status'); break; } catch { await sleep(100); } }

const utc = (n = 0) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let n = 1;
/** old: Anfrage wie aus der alten App, new: mit x-today */
function client() {
  let cookie = ''; const ip = `203.0.113.${n++}`;
  const call = head => async (method, url, body) => {
    const json = method !== 'GET';
    const res = await fetch(base + url, { method, headers: { ...(json ? { 'content-type': 'application/json' } : {}), 'x-forwarded-for': ip, cookie, ...head }, body: json ? JSON.stringify(body ?? {}) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
  return { old: call({}), new: call({ 'x-today': utc() }) };
}
const anna = client(), ben = client(), carl = client();
await anna.new('POST', '/setup', { token: fs.readFileSync(path.join(dir, 'data/setup-token.txt'), 'utf8').trim(), username: 'anna', password: PW });
await anna.new('PATCH', '/admin/instance', { openRegistration: true });
await ben.old('POST', '/register', { username: 'ben', password: PW }); await carl.new('POST', '/register', { username: 'carl', password: PW });
const db = new DatabaseSync(path.join(dir, 'data/bookshelv.db'));
const id = Object.fromEntries(db.prepare('SELECT id, username FROM users').all().map(r => [r.username, r.id]));
for (const [c, u] of [[ben, 'ben'], [carl, 'carl']]) { await anna.new('POST', `/users/${id[u]}/friend`); await c.new('POST', `/users/${id.anna}/friend`); }
const mk = async (c, title) => (await c.new('POST', '/books', { title, authors: ['Autor'], pages: 200 })).data.id;

// ---------- Leserunde: alte App hat kein „Mitlesen“, Öffnen heißt mitmachen ----------
const book = await mk(anna, 'Rundenbuch');
const read = (await anna.new('POST', '/reads', { bookId: book, memberIds: [id.ben, id.carl] })).data.id;
await anna.new('POST', `/reads/${read}/posts`, { text: 'Hallo', page: 0 });
const invited = async who => (await anna.new('GET', `/reads/${read}`)).data.members.find(m => m.id === who).invited;
check('invited until opened', await invited(id.ben) && await invited(id.carl));
check('old app: opening joins and shows posts', (await ben.old('GET', `/reads/${read}`)).data.posts[0].text === 'Hallo' && !await invited(id.ben));
check('new app: still has to accept', (await carl.new('GET', `/reads/${read}`)).data.invited === true && await invited(id.carl));

// ---------- Startseite: erneutes Lesen kennt die alte App nicht (sie würde Fortschritt ins falsche Feld schreiben) ----------
const again = await mk(ben, 'Nochmal');
await ben.new('PUT', `/books/${again}/reading`, { status: 'read', finishedAt: utc(-30) });
await ben.new('POST', `/books/${again}/rereads`, {});
const home = async c => (await c('GET', '/home')).data.reading.map(r => r.book.id);
check('reread only for new apps', (await home(ben.new)).includes(again) && !(await home(ben.old)).includes(again));
await ben.new('PUT', `/books/${again}/reading`, { status: 'reading' });
for (const c of [ben.old, ben.new]) { const ids = (await c('GET', `/users/${id.ben}/profile`)).data?.reading?.map(b => b.id) ?? (await c('GET', `/people/${id.ben}`)).data?.reading?.map(b => b.id) ?? []; check('no book twice on the profile', new Set(ids).size === ids.length && ids.length > 0, JSON.stringify(ids)); }
check('no book twice on the old home', new Set(await home(ben.old)).size === (await home(ben.old)).length);

// ---------- Tag: die alte App nennt ihn nicht, nach Mitternacht ist er dem Server voraus ----------
const late = await mk(ben, 'Nachts fertig');
check('old app may be a day ahead', (await ben.old('PUT', `/books/${late}/reading`, { status: 'read', finishedAt: utc(1) })).status === 200);
check('but not two', (await ben.old('PUT', `/books/${late}/reading`, { status: 'read', finishedAt: utc(2) })).status === 400);
check('new app names its day', (await ben.new('PUT', `/books/${late}/reading`, { status: 'read', finishedAt: utc(1) })).status === 400);

// ---------- Verlauf: die alte App blättert nicht ----------
const many = db.prepare("INSERT INTO books (title, authors, source, created_by) VALUES (?, '[]', 'manual', ?)"), cp = db.prepare("INSERT INTO copies (book_id, owner_id, format) VALUES (?, ?, 'print')");
db.exec('BEGIN'); for (let i = 0; i < 450; i++) cp.run(many.run(`Buch ${i}`, id.carl).lastInsertRowid, id.carl); db.exec('COMMIT');
const hist = async c => (await c('GET', '/history')).data;
check('old app gets the whole history', (await hist(carl.old)).events.length === 450);
check('new app gets pages', await hist(carl.new).then(h => h.events.length === 200 && h.next === 200 && h.total === 450));

// ---------- Glocke: unbekannte Art wird zur bekannten ----------
await anna.new('PUT', `/books/${book}/review`, { rating: 4, text: 'Gut', visibility: 'instance' });
const rv = (await ben.new('GET', `/books/${book}/reviews`)).data.reviews[0].id;
await ben.new('POST', `/reviews/${rv}/comments`, { text: 'eins' }); await anna.new('POST', `/reviews/${rv}/comments`, { text: 'zwei' });
const types = async c => (await c('GET', '/notifications')).data.items.map(i => i.type);
check('comment_reply only for new apps', (await types(ben.new)).includes('comment_reply') && !(await types(ben.old)).includes('comment_reply') && (await types(ben.old)).includes('comment'));

console.log(`Alte-Apps-Test: ${ok} ok, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
