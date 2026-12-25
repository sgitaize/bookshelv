// Konto, Admin und die übrigen Funktionen, die sonst kein Test erfolgreich benutzt: Passwort, Konto löschen, sperren,
// Avatar, Buchdaten/Liste/Leserunde ändern, Kommentare, Shops, Genres. Startet eine eigene Instanz (dist/server.js).
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
let ok = 0, fail = 0;
const check = (n, c, x = '') => { c ? ok++ : (fail++, console.log('✗', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = 3991, base = `http://localhost:${PORT}/api`, PW = 'geheim1234';
// Katalog-Ersatz: liefert zu jeder ISBN einen MARC-Datensatz mit Genres
const CAT = 3985;
http.createServer((req, res) => res.writeHead(200).end(decodeURIComponent(req.url).includes('MARC21')
  ? '<record><datafield tag="655" ind1=" " ind2="7"><subfield code="a">Fantastische Literatur</subfield></datafield></record>' : '')).listen(CAT).unref();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-account-'));
fs.copyFileSync(process.env.SERVER_JS ? path.resolve(import.meta.dirname, process.env.SERVER_JS) : path.join(root, 'dist/server.js'), path.join(dir, 'server.js'));
const [node, ...args] = (process.env.SERVER_NODE ?? 'node').split(' ');
const srv = spawn(node, [...args, 'server.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env, PORT, BOOKSHELV_CATALOG_PROXY: `http://localhost:${CAT}`, BOOKSHELV_INSECURE_COOKIES: '1', BOOKSHELV_NO_BACKFILL: '1', NODE_NO_WARNINGS: '1' } });
process.on('exit', () => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
for (let i = 0; i < 100; i++) { try { await fetch(base + '/status'); break; } catch { await sleep(100); } }

let n = 1;
function client() {
  let cookie = ''; const ip = `203.0.113.${n++}`;
  return async (method, url, body) => {
    const json = method !== 'GET';
    const res = await fetch(base + url, { method, headers: { ...(json ? { 'content-type': 'application/json' } : {}), 'x-today': new Date().toISOString().slice(0, 10), 'x-forwarded-for': ip, cookie }, body: json ? JSON.stringify(body ?? {}) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const buf = Buffer.from(await res.arrayBuffer()); let data = buf; try { data = JSON.parse(buf); } catch {}
    return { status: res.status, data, type: res.headers.get('content-type') };
  };
}
const admin = client(), anna = client(), ben = client(), carl = client();
await admin('POST', '/setup', { token: fs.readFileSync(path.join(dir, 'data/setup-token.txt'), 'utf8').trim(), username: 'admin', password: PW });
await admin('PATCH', '/admin/instance', { openRegistration: true });
const db = new DatabaseSync(path.join(dir, 'data/bookshelv.db'));
const get = (sql, ...a) => db.prepare(sql).get(...a);

// ---------- Einladung prüfen und benutzen ----------
const inv = (await admin('POST', '/invites', { note: 'für Anna' })).data;
check('invite valid', (await anna('GET', `/invites/check/${inv.token}`)).data.valid === true);
check('invite names the inviter', (await anna('GET', `/invites/check/${inv.token}`)).data.invitedBy === 'admin');
check('unknown invite', (await anna('GET', '/invites/check/gibtsnicht')).data.valid === false);
check('register by invite', (await anna('POST', '/register', { username: 'anna', password: PW, token: inv.token })).status === 200);
check('invite used up', (await ben('GET', `/invites/check/${inv.token}`)).data.valid === false && (await ben('POST', '/register', { username: 'ben', password: PW, token: inv.token })).status === 403);
for (const [c, u] of [[ben, 'ben'], [carl, 'carl']]) check(`register ${u}`, (await c('POST', '/register', { username: u, password: PW })).status === 200);
const id = Object.fromEntries(db.prepare('SELECT id, username FROM users').all().map(r => [r.username, r.id]));
await anna('POST', `/users/${id.ben}/friend`); await ben('POST', `/users/${id.anna}/friend`);

// ---------- Buchdaten ändern ----------
const mk = async (c, title, extra = {}) => (await c('POST', '/books', { title, authors: ['Autor'], pages: 200, ...extra })).data.id;
const book = await mk(anna, 'Tippfeler');
await anna('PUT', `/books/${book}/reading`, { progress: 100 });
const upd = (await anna('PATCH', `/books/${book}`, { title: 'Tippfehler', authors: ['Erste', 'Zweite'], publisher: 'Verlag', year: 1999, pages: 400 })).data;
check('book edited', upd.title === 'Tippfehler' && upd.authors.join() === 'Erste,Zweite' && upd.year === 1999 && upd.pages === 400 && upd.publisher === 'Verlag', JSON.stringify(upd));
check('page progress stays on the same page', get('SELECT progress FROM user_books WHERE book_id = ?', book).progress === 100);
check('partial edit keeps the rest', await anna('PATCH', `/books/${book}`, { year: 2001 }).then(r => r.data.title === 'Tippfehler' && r.data.pages === 400 && r.data.year === 2001));
check('empty title refused', (await anna('PATCH', `/books/${book}`, { title: ' ' })).status === 400);
check('others may not edit', (await ben('PATCH', `/books/${book}`, { title: 'X' })).status === 403);
check('admin may edit', (await admin('PATCH', `/books/${book}`, { subtitle: 'Untertitel' })).data.subtitle === 'Untertitel');

// ---------- Abgleich für die App-Suche ----------
const isbn = '9783453317178';
const withIsbn = await mk(anna, 'Mit Nummer', { isbn });
db.prepare('UPDATE books SET isbn13 = ? WHERE id = ?').run(isbn, withIsbn);
await anna('POST', '/copies', { bookId: withIsbn, format: 'print', binding: 'hardcover' });
const known = (await anna('POST', '/catalog/known', { q: 'nummer', hits: [{ isbn13: isbn }, { isbn13: '9783257236965' }, { isbn13: 'quatsch' }] })).data;
check('known books by title', known.known.some(x => (x.book?.id ?? x.id ?? x.bookId) === withIsbn), JSON.stringify(known).slice(0, 200));
check('catalogue hits matched', Object.keys(known.matches).length === 2 && JSON.stringify(known.matches[isbn]) !== JSON.stringify(known.matches['9783257236965']), JSON.stringify(known.matches).slice(0, 300));

// ---------- Liste und Leserunde ändern ----------
const list = (await anna('POST', '/lists', { name: 'Alt', visibility: 'instance', bookId: book })).data.id;
await anna('PATCH', `/lists/${list}`, { name: 'Neu', description: 'Text' });
let l = (await anna('GET', `/lists/${list}`)).data;
check('list renamed, visibility kept', l.name === 'Neu' && l.description === 'Text' && l.visibility === 'instance', JSON.stringify(l).slice(0, 200));
check('friend sees the list', (await ben('GET', `/lists/${list}`)).status === 200);
await anna('PATCH', `/lists/${list}`, { visibility: 'private' });
check('list now private', (await ben('GET', `/lists/${list}`)).status === 404 && get('SELECT name FROM lists WHERE id = ?', list).name === 'Neu');
const read = (await anna('POST', '/reads', { bookId: book, memberIds: [id.ben], note: 'alt', endsAt: '2027-01-31' })).data.id;
await ben('POST', `/reads/${read}/accept`);
await anna('PATCH', `/reads/${read}`, { note: 'neu' });
check('group read: note changed, end kept', JSON.stringify(get('SELECT note, ends_at FROM buddy_reads WHERE id = ?', read)) === '{"note":"neu","ends_at":"2027-01-31"}');
await anna('PATCH', `/reads/${read}`, { endsAt: null });
check('group read: end removed', get('SELECT ends_at FROM buddy_reads WHERE id = ?', read).ends_at === null);
check('group read: members may not edit', (await ben('PATCH', `/reads/${read}`, { note: 'x' })).status === 404);

// ---------- Bewertungen einer Person, Kommentare ----------
const rev = async (c, b, visibility) => c('PUT', `/books/${b}/review`, { rating: 4, text: visibility, visibility });
await rev(anna, book, 'instance'); await rev(anna, withIsbn, 'private');
const texts = async c => (await c('GET', `/users/${id.anna}/reviews`)).data.map(r => r.text).sort().join();
check('own reviews: all', await texts(anna) === 'instance,private');
check('friend: only shared ones', await texts(ben) === 'instance');
check('stranger: none', await texts(carl) === '');
const rid = get("SELECT id FROM reviews WHERE text = 'instance'").id;
const comment = async c => { await c('POST', `/reviews/${rid}/comments`, { text: 'Hallo' }); return get('SELECT MAX(id) AS id FROM comments').id; };
let cm = await comment(ben);
check('author deletes own comment', (await ben('DELETE', `/comments/${cm}`)).status === 200 && !get('SELECT 1 FROM comments WHERE id = ?', cm));
cm = await comment(ben);
check('stranger may not delete', (await carl('DELETE', `/comments/${cm}`)).status === 403);
check('review owner deletes comment', (await anna('DELETE', `/comments/${cm}`)).status === 200);
cm = await comment(ben);
check('admin deletes comment', (await admin('DELETE', `/comments/${cm}`)).status === 200);

// ---------- Avatar ----------
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const av = (await anna('POST', '/me/avatar', { image: PNG })).data.avatarUrl;
const img = await ben('GET', av.replace('/api', ''));
check('avatar delivered', img.status === 200 && img.type === 'image/png' && img.data.length > 60, `${img.status} ${img.type}`);
check('fake image refused', (await anna('POST', '/me/avatar', { image: 'data:image/png;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64') })).status === 400);
check('admin removes avatar', (await admin('DELETE', `/admin/users/${id.anna}/avatar`)).status === 200 && (await anna('GET', '/me')).data.avatarUrl === null && (await ben('GET', av.replace('/api', ''))).status === 404);

// ---------- Shops, Genres ----------
const store = (await anna('POST', '/stores', { name: 'Buchladen' })).data.id;
const cp = (await anna('POST', '/copies', { bookId: book, format: 'print', binding: 'hardcover', storeId: store })).data.id;
check('admin deletes shop, copy stays', (await admin('DELETE', `/admin/stores/${store}`)).status === 200 && get('SELECT store_id FROM copies WHERE id = ?', cp).store_id === null);
check('unknown shop', (await admin('DELETE', '/admin/stores/999')).status === 404);
const genres = await admin('POST', '/admin/refresh-genres');
check('refresh genres', genres.status === 200 && genres.data.books === 1, JSON.stringify(genres.data));
check('genres loaded', genres.data.updated === 1 && JSON.parse(get('SELECT subjects FROM books WHERE id = ?', withIsbn).subjects)[0] === 'Fantastische Literatur', JSON.stringify(genres.data));
check('genres stay when nothing new', (await admin('POST', '/admin/refresh-genres')).data.updated === 0);

// ---------- Passwort ----------
check('wrong current password', (await anna('POST', '/me/password', { current: 'falsch', password: 'ganzneu123' })).status === 403);
check('too short', (await anna('POST', '/me/password', { current: PW, password: 'kurz' })).status === 400);
check('password changed, still signed in', (await anna('POST', '/me/password', { current: PW, password: 'ganzneu123' })).status === 200 && (await anna('GET', '/me')).status === 200);
check('old password dead, new one works', (await client()('POST', '/login', { username: 'anna', password: PW })).status === 401 && (await client()('POST', '/login', { username: 'anna', password: 'ganzneu123' })).status === 200);

// ---------- Admin: sperren, ernennen, Passwort zurücksetzen ----------
check('lock account ends session', (await admin('PATCH', `/admin/users/${id.ben}`, { disabled: true })).status === 200 && (await ben('GET', '/me')).status === 401);
check('locked: no login', (await ben('POST', '/login', { username: 'ben', password: PW })).status === 401);
await admin('PATCH', `/admin/users/${id.ben}`, { disabled: false });
check('unlocked again', (await ben('POST', '/login', { username: 'ben', password: PW })).status === 200);
check('not oneself', (await admin('PATCH', `/admin/users/${id.admin}`, { isAdmin: false })).status === 400 && (await admin('DELETE', `/admin/users/${id.admin}`)).status === 400);
check('unknown account', (await admin('PATCH', '/admin/users/9999', { disabled: true })).status === 404);
const temp = (await admin('POST', `/admin/users/${id.ben}/reset-password`)).data.password;
check('reset ends session', (await ben('GET', '/me')).status === 401);
check('reset password works', (await ben('POST', '/login', { username: 'ben', password: temp })).status === 200);
check('make admin', (await admin('PATCH', `/admin/users/${id.ben}`, { isAdmin: true })).status === 200 && (await ben('GET', '/admin/users')).status === 200);
await admin('PATCH', `/admin/users/${id.ben}`, { isAdmin: false });
check('no longer admin', (await ben('GET', '/admin/users')).status === 403);

// ---------- Konto löschen: eigenes ist weg, fremdes bleibt ----------
await anna('POST', `/copies/${cp}/loans`, { borrowerId: id.ben });
const benCopy = (await ben('POST', '/copies', { bookId: book, format: 'print', binding: 'paperback' })).data.id;
await ben('POST', `/copies/${benCopy}/loans`, { borrowerId: id.anna });
await comment(anna); await anna('POST', '/me/avatar', { image: PNG });
check('delete needs the password', (await anna('DELETE', '/me', { password: PW })).status === 403);
check('only admin cannot leave', (await admin('DELETE', '/me', { password: PW })).status === 409);
check('account deleted', (await anna('DELETE', '/me', { password: 'ganzneu123' })).status === 200 && (await anna('GET', '/me')).status === 401);
const left = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().flatMap(t => db.prepare(`PRAGMA table_info(${t.name})`).all()
  .filter(c => ['user_id', 'owner_id', 'lender_id', 'borrower_id', 'friend_id', 'from_id', 'to_id', 'requester_id', 'blocked_id', 'reporter_id'].includes(c.name))
  .filter(c => get(`SELECT 1 FROM ${t.name} WHERE ${c.name} = ?`, id.anna)).map(c => `${t.name}.${c.name}`));
check('nothing of the account left', !left.length, left.join());
check('avatar file gone', !fs.readdirSync(path.join(dir, 'data/avatars')).length);
check('shared book stays for others', (await ben('GET', `/books/${book}`)).status === 200 && !!get('SELECT 1 FROM copies WHERE id = ?', benCopy));
check('open loan to the deleted person stays, without the name', JSON.stringify(get('SELECT borrower_id, borrower_name FROM loans WHERE copy_id = ?', benCopy)) === '{"borrower_id":null,"borrower_name":"–"}');
check('database consistent', !db.prepare('PRAGMA foreign_key_check').all().length);
check('admin deletes account', (await admin('DELETE', `/admin/users/${id.carl}`)).status === 200 && (await carl('GET', '/me')).status === 401);

console.log(`Konto/Admin-Test: ${ok} ok, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
