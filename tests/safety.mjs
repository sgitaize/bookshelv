// Datenverlust und Privates: Aufräumen, Import-Rückgängig, private Bewertungen, Blockieren, Login-Bremse, App-Übernahme,
// Sammel-Löschen und Offline-Abgleich. Startet eine eigene Instanz (dist/server.js) mit eigenem, langsamem Katalog-Ersatz.
// Auch einzeln: node tests/safety.mjs (nach npm run build)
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
const J = JSON.stringify;
const PORT = 3994, CAT = 3987;

// Katalog-Ersatz: kennt jede ISBN, antwortet aber erst nach slow ms
let slow = 0;
const catalog = http.createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').searchParams.get('url') ?? '');
  if (slow) await sleep(slow);
  const isbn = url.startsWith('https://services.dnb.de/') && !url.includes('MARC21') && url.match(/num=(\d{13})/)?.[1];
  if (isbn) return res.writeHead(200).end(`<record><dc:title>Katalogbuch ${isbn} / X</dc:title><dc:creator>Muster, Max [Verfasser]</dc:creator><dc:date>2020</dc:date><dc:identifier>${isbn}</dc:identifier></record>`);
  if (url.includes('//openlibrary.org/')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  res.writeHead(url.includes('covers.') ? 404 : 200).end('');
}).listen(CAT, '127.0.0.1');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-safety-'));
fs.copyFileSync(path.join(root, 'dist/server.js'), path.join(dir, 'server.js'));
fs.copyFileSync(path.join(root, 'dist/package.json'), path.join(dir, 'package.json'));
fs.cpSync(path.join(root, 'dist/public'), path.join(dir, 'public'), { recursive: true });
const server = spawn('node', ['server.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env, PORT: String(PORT), BOOKSHELV_CATALOG_PROXY: `http://localhost:${CAT}`, BOOKSHELV_INSECURE_COOKIES: '1', BOOKSHELV_NO_BACKFILL: '1', NODE_NO_WARNINGS: '1' } });
process.on('exit', () => { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
for (let i = 0; i < 100; i++) { try { await fetch(`http://localhost:${PORT}/api/status`); break; } catch { await sleep(100); } }

const db = new DatabaseSync(path.join(dir, 'data/bookshelv.db'));
db.exec('PRAGMA busy_timeout = 5000');
const q = (sql, ...a) => db.prepare(sql).all(...a);
const n = (sql, ...a) => Number(q(`SELECT COUNT(*) AS n FROM ${sql}`, ...a)[0].n);

function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const json = method !== 'GET';
    const res = await fetch(`http://localhost:${PORT}/api${url}`, { method, headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), 'x-today': new Date().toISOString().slice(0, 10), cookie, ...headers }, body: json ? J(body ?? {}) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
}
const admin = client(), anna = client(), ben = client(), eve = client(), mia = client();
await admin('POST', '/setup', { token: fs.readFileSync(path.join(dir, 'data/setup-token.txt'), 'utf8').trim(), username: 'admin', password: 'geheim1234' });
await admin('PATCH', '/admin/instance', { openRegistration: true, maxUsers: 0 });
let ip = 1;
for (const [c, username] of [[anna, 'anna'], [ben, 'ben'], [eve, 'eve'], [mia, 'mia']]) await c('POST', '/register', { username, password: 'geheim1234' }, { 'x-forwarded-for': `203.0.113.${ip++}` });
const id = Object.fromEntries(q('SELECT id, username FROM users').map(r => [r.username, r.id]));
await anna('POST', `/users/${id.ben}/friend`);
await ben('POST', `/users/${id.anna}/friend`);

const mk = async (c, title) => (await c('POST', '/books', { title, authors: ['Autor X'] })).data.id;
const item = (title, extra = {}) => ({ title, authors: ['Autor X'], ...extra });
const start = async (c, items, options = {}, extra = {}) => (await c('POST', '/imports/jobs', { source: 'csv', items, options, ...extra })).data.id;
const done = async (c, job) => { for (let i = 0; i < 100; i++) { const j = (await c('GET', `/imports/${job}`)).data; if (j.status !== 'running') return j; await sleep(50); } };
const undo = (c, job) => c('POST', `/imports/${job}/undo`);

// ---------- Private Bewertungen in der Statistik ----------
{
  const secret = await mk(anna, 'Privat bewertet'), open = await mk(anna, 'Offen bewertet');
  for (const b of [secret, open]) await anna('PUT', `/books/${b}/reading`, { status: 'read', finishedAt: '2025-05-01' });
  await anna('PUT', `/books/${secret}/review`, { rating: 1.5, visibility: 'private', moods: ['sad'], pace: 'slow', text: 'geheim' });
  await anna('PUT', `/books/${open}/review`, { rating: 4, visibility: 'instance', moods: ['funny'], pace: 'fast' });
  await anna('POST', `/books/${secret}/rereads`, { startedAt: '2025-06-01', finishedAt: '2025-06-09', rating: 5 });
  const theirs = (await ben('GET', `/users/${id.anna}/stats?period=2025`)).data;
  check('friend stats hide private rating', theirs.totals.rated === 1 && theirs.totals.avgRating === 4 && theirs.ratings.every(r => !r.ids.includes(secret)), J(theirs.ratings.filter(r => r.n)));
  check('friend stats hide private moods/pace', J(theirs.moods.map(m => m.name)) === '["funny"]' && J(theirs.paces.map(m => m.name)) === '["fast"]', J([theirs.moods, theirs.paces]));
  check('friend stats still count the books', theirs.totals.books === 3 && theirs.highlights.topRating === 4, J(theirs.totals));
  const own = (await anna('GET', '/stats?period=2025')).data;
  check('own stats keep private rating', own.totals.rated === 3 && own.moods.length === 2, J(own.totals));
  check('own profile stats keep private rating', (await anna('GET', `/users/${id.anna}/stats?period=2025`)).data.totals.rated === 3);
}

// ---------- Rückgängig: nur zurücksetzen, was der Import geändert hat ----------
{
  const b = await mk(anna, 'Mit Kommentaren');
  await anna('PUT', `/books/${b}/review`, { text: 'mein Text', visibility: 'instance' });
  const review = q('SELECT id FROM reviews WHERE book_id = ?', b)[0].id;
  await ben('POST', `/reviews/${review}/comments`, { text: 'Kommentar' });
  let job = await start(anna, [item('Mit Kommentaren', { rating: 4 })], { conflict: 'mine' });
  await done(anna, job);
  check('import added rating', q('SELECT rating FROM reviews WHERE id = ?', review)[0].rating === 4);
  await undo(anna, job);
  check('undo resets rating', q('SELECT rating FROM reviews WHERE id = ?', review)[0]?.rating === null);
  check('undo keeps comments', n('comments WHERE review_id = ?', review) === 1);

  // inzwischen steht ein anderes Buch auf dem Top-5-Platz
  const old = await mk(anna, 'Top alt'), next = await mk(anna, 'Top neu');
  await anna('PUT', `/books/${old}/reading`, { status: 'reading' });
  await anna('PUT', '/me/top', { bookIds: [old] });
  job = await start(anna, [item('Top alt', { status: 'read', finishedAt: '2024-03-03' })], { conflict: 'theirs' });
  await done(anna, job);
  await anna('PUT', `/books/${next}/reading`, { status: 'read', startedAt: '2025-01-01', finishedAt: '2025-01-09' });
  await anna('PUT', '/me/top', { bookIds: [next] });
  await undo(anna, job);
  const ub = b => q('SELECT status, finished_at, top_rank FROM user_books WHERE user_id = ? AND book_id = ?', id.anna, b)[0];
  check('undo keeps reading of new top book', ub(next)?.status === 'read' && ub(next).finished_at === '2025-01-09' && ub(next).top_rank === 1, J(ub(next)));
  check('undo restores old reading without rank', ub(old)?.status === 'reading' && ub(old).top_rank === null, J(ub(old)));

  // Bewertung nach dem Import gelöscht und neu geschrieben → die neue bleibt, der Rest wird trotzdem zurückgenommen
  const r = await mk(anna, 'Neu bewertet');
  await anna('PUT', `/books/${r}/review`, { text: 'alt', visibility: 'instance' });
  job = await start(anna, [item('Neu bewertet', { rating: 3 }), item('Mitgebracht', { owned: true })], { conflict: 'mine' });
  await done(anna, job);
  await anna('DELETE', `/books/${r}/review`);
  await ben('PUT', `/books/${r}/review`, { rating: 2, visibility: 'instance' }); // belegt die frei gewordene ID
  await anna('PUT', `/books/${r}/review`, { text: 'neu', visibility: 'instance' });
  const u = await undo(anna, job);
  check('undo keeps newer review', u.status === 200 && q('SELECT text FROM reviews WHERE book_id = ? AND user_id = ?', r, id.anna)[0]?.text === 'neu', J(u));
  check('undo leaves other person\'s review alone', q('SELECT rating FROM reviews WHERE book_id = ? AND user_id = ?', r, id.ben)[0]?.rating === 2);
  check('undo still reverts the rest', !(await anna('GET', '/copies')).data.some(c => c.book.title === 'Mitgebracht'));

  // vom Import angelegtes Buch, zu dem jemand eine Leserunde gestartet hat; Liste mit später ergänztem Buch
  job = await start(anna, [item('Rundenbuch', { owned: true, lists: ['Aus dem Import'] })]);
  await done(anna, job);
  const rb = q("SELECT id FROM books WHERE title = 'Rundenbuch'")[0].id;
  await ben('POST', '/reads', { bookId: rb, memberIds: [id.anna] });
  const list = q("SELECT id FROM lists WHERE name = 'Aus dem Import'")[0].id;
  await anna('PUT', `/lists/${list}/books/${next}`, {});
  await undo(anna, job);
  check('undo keeps buddy read of others', n('buddy_reads WHERE book_id = ?', rb) === 1);
  check('undo keeps list with own additions', J((await anna('GET', `/lists/${list}`)).data?.items?.map(i => i.book.id)) === J([next]));
}

// ---------- Rückgängig, während der Import noch läuft ----------
{
  const isbn = i => { const b = `97834422${1000 + i}`; return b + (10 - [...b].reduce((a, d, k) => a + d * (k % 2 ? 3 : 1), 0) % 10) % 10; };
  const before = { books: n('books'), copies: n('copies') };
  slow = 400;
  const job = await start(ben, Array.from({ length: 8 }, (_, i) => ({ isbn: isbn(i), title: `Lauf ${i}`, authors: ['Max Muster'], status: 'read', owned: true, finishedAt: '2025-02-02' })));
  for (let i = 0; i < 100 && n('copies') === before.copies; i++) await sleep(50);
  check('undo while running accepted', (await undo(ben, job)).status === 200);
  await sleep(2500);
  slow = 0;
  check('nothing written after undo', n('copies') === before.copies && n("user_books WHERE user_id = ? AND status = 'read'", id.ben) === 0, `${before.copies} → ${n('copies')}`);
  check('no catalog leftovers after undo', n('books') === before.books, `${before.books} → ${n('books')}`);
  const again = await start(ben, [item('Danach', { owned: true })]);
  check('next import works', (await done(ben, again)).ok === 1);
}

// ---------- Aufräumen ----------
{
  const read = await mk(ben, 'Geliehen gelesen'), wish = await mk(ben, 'Wunsch'), listed = await mk(ben, 'Nur in Liste'), round = await mk(ben, 'Nur Leserunde'),
    noted = await mk(ben, 'Nur Hinweis'), unused = await mk(ben, 'Niemand nutzt es'), fresh = await mk(ben, 'Gerade erfasst');
  await ben('PUT', `/books/${read}/reading`, { status: 'read', finishedAt: '2024-07-07' });
  await ben('PUT', `/books/${wish}/wishlist`, {});
  await ben('POST', '/lists', { name: 'Bens Liste', bookId: listed });
  await ben('POST', '/reads', { bookId: round, memberIds: [id.anna] });
  db.prepare("INSERT INTO content_notes (user_id, book_id, tags, note) VALUES (?, ?, '[]', 'x')").run(id.ben, noted);
  db.prepare("UPDATE books SET created_at = datetime('now', '-1 day') WHERE id != ?").run(fresh);
  const count = () => J(['user_books', 'wishlist', 'list_items', 'buddy_reads', 'content_notes', 'reviews', 'copies'].map(t => n(t)));
  const was = count();
  check('cleanup ok', (await admin('POST', '/admin/cleanup')).status === 200);
  check('cleanup keeps everything in use', count() === was, `${was} → ${count()}`);
  check('cleanup removes unused book', !n('books WHERE id = ?', unused));
  check('cleanup keeps book just added', n('books WHERE id = ?', fresh) === 1);
  // jede Tabelle, die auf Bücher zeigt, muss in der Prüfung vorkommen (Benachrichtigungen dürfen mit weg)
  const { BOOK_REFS } = await import('../server/src/bookrefs.ts');
  const refs = q("SELECT name FROM sqlite_master WHERE type = 'table'").map(t => t.name).filter(t => t !== 'notifications' && q(`PRAGMA foreign_key_list(${t})`).some(f => f.table === 'books'));
  check('usage check covers all tables', refs.every(t => t in BOOK_REFS), J(refs));
}

// ---------- Blockieren ----------
{
  const eb = await mk(eve, 'Eves Buch');
  const copy = (await eve('POST', '/copies', { bookId: eb, format: 'print' })).data.id;
  const list = (await eve('POST', '/lists', { name: 'Eves Liste', visibility: 'private' })).data.id;
  await eve('POST', `/users/${id.anna}/friend`); await anna('POST', `/users/${id.eve}/friend`);
  await eve('POST', `/users/${id.ben}/friend`); await ben('POST', `/users/${id.eve}/friend`);
  check('add member before block', (await eve('POST', `/lists/${list}/members`, { userId: id.anna })).status === 200);
  check('request before block', (await anna('POST', `/copies/${copy}/requests`, { message: 'bitte' })).status === 200);
  await anna('POST', `/users/${id.eve}/block`);
  check('block ends shared list', !(await anna('GET', '/lists')).data.some(l => l.id === list));
  check('block withdraws open request', (await eve('GET', '/loan-requests')).data.incoming.length === 0);
  check('blocked cannot add to list', (await eve('POST', `/lists/${list}/members`, { userId: id.anna })).status === 404);
  check('blocked cannot lend', (await eve('POST', `/copies/${copy}/loans`, { borrowerId: id.anna, note: 'hallo' })).status === 404);
  check('no loan shown', (await anna('GET', '/loans')).data.borrowed.length === 0);
  check('others still work', (await eve('POST', `/lists/${list}/members`, { userId: id.ben })).status === 200 && (await eve('POST', `/copies/${copy}/loans`, { borrowerId: id.ben })).status === 200);
}

// ---------- App-Bibliothek ins Konto ----------
{
  const [a, b, c] = [await mk(anna, 'Liste A'), await mk(anna, 'Liste B'), await mk(anna, 'Liste C')];
  const list = (await anna('POST', '/lists', { name: 'Sortiert' })).data.id;
  for (const x of [a, b, c]) await anna('PUT', `/lists/${list}/books/${x}`, { note: `Notiz ${x}` });
  await anna('PUT', `/lists/${list}/order`, { bookIds: [c, a, b] });
  await anna('PUT', '/goals/2026', { books: 20, pages: 5000 });
  await anna('PUT', '/goals/2025', { books: 9 });
  await mia('PUT', '/goals/2025', { books: 3 });
  const ex = (await anna('GET', '/me/export.json')).data;
  // Exportreihenfolge bewusst verdrehen und auf mehrere Pakete verteilen
  const items = [...ex.items].reverse();
  const extra = { source: 'bookshelv-app', follows: ex.follows, goals: ex.goals };
  const job = await start(mia, items, { copies: 'none', conflict: 'ask' }, extra);
  await done(mia, job);
  const merged = (await mia('GET', '/lists')).data.find(l => l.name === 'Sortiert');
  const got = async l => J((await mia('GET', `/lists/${l}`)).data.items.map(i => [i.book.id, i.note]));
  const want = J([c, a, b].map(x => [x, `Notiz ${x}`]));
  check('list order and notes merged', await got(merged.id) === want, await got(merged.id));
  const goal = async y => (await mia('GET', `/goals/${y}`)).data;
  check('goal merged', (await goal(2026))?.books === 20 && (await goal(2026)).pages === 5000);
  check('own goal kept', (await goal(2025))?.books === 3);
  // vorhandene Liste mit eigenem Buch: eigenes zuerst, dann die übernommenen in ihrer Reihenfolge
  await undo(mia, job);
  check('undo removes goal, keeps own', await goal(2026) === null && (await goal(2025))?.books === 3);
  const mine = (await mia('POST', '/lists', { name: 'Sortiert', bookId: await mk(mia, 'Mias Buch') })).data.id;
  await done(mia, await start(mia, items, { copies: 'none', conflict: 'ask' }, extra));
  const ids = JSON.parse(await got(mine)).map(x => x[0]);
  check('merged after own entries', ids.length === 4 && J(ids.slice(1)) === J([c, a, b]), J(ids));
}

// ---------- Login-Bremse ----------
{
  const tally = codes => J(codes.reduce((o, c) => ({ ...o, [c]: (o[c] ?? 0) + 1 }), {}));
  const x = client();
  const parallel = await Promise.all(Array.from({ length: 40 }, () => x('POST', '/login', { username: 'ben', password: 'falsch' }, { 'x-forwarded-for': '198.51.100.7' }).then(r => r.status)));
  check('parallel attempts throttled', parallel.filter(s => s === 401).length === 5, tally(parallel));
  const spoofed = [];
  for (let i = 0; i < 40; i++) spoofed.push((await x('POST', '/login', { username: 'eve', password: 'falsch' }, { 'x-forwarded-for': `198.51.100.${i}` })).status);
  check('changing addresses throttled per account', spoofed.filter(s => s === 401).length === 30, tally(spoofed));
  const good = [];
  for (let i = 0; i < 12; i++) good.push((await client()('POST', '/login', { username: 'mia', password: 'geheim1234' }, { 'x-forwarded-for': '198.51.100.200' })).status);
  check('correct logins never throttled', good.every(s => s === 200), tally(good));
}

// ---------- Sammelaktionen in der Bibliothek: nur die gefilterten Exemplare ----------
{
  const { copyMatches } = await import('../web/src/lib/shelf.ts');
  const print = { format: 'print', lent: true, sprayedEdges: true, unsure: false }, ebook = { format: 'ebook', lent: false, sprayedEdges: false, unsure: true };
  const hit = f => [print, ebook].filter(c => copyMatches(c, f)).map(c => c.format).join();
  check('bulk hits only filtered copies', hit('ebook') === 'ebook' && hit('print') === 'print' && hit('lent') === 'print' && hit('edges') === 'print' && hit('unsure') === 'ebook');
  check('bulk hits all copies without copy filter', ['all', 'read', 'favorite', 'lang:de'].every(f => hit(f) === 'print,ebook'));
}

// ---------- Offline vorgemerkte Änderungen ----------
{
  const store = {};
  Object.assign(globalThis, { $state: v => v, addEventListener: () => {}, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } } });
  const off = await import('../web/src/lib/offline.svelte.ts');
  const run = async answers => {
    off.pending.userId = 1; off.writes.items = [];
    Object.keys(answers).forEach(k => off.queueWrite(k, { status: 'read' }));
    const sent = [];
    const r = await off.flushWrites(async url => { sent.push(url); const a = answers[url]; if (a === 'net') throw new TypeError('fetch'); if (a !== 200) throw Object.assign(new Error('x'), { status: a }); });
    return { ...r, sent: sent.length, left: off.writes.items.map(w => w.url).join() };
  };
  let r = await run({ a: 502, b: 200, c: 429 });
  check('server error keeps change', r.left === 'a,c' && r.ok === 1 && r.failed === 0 && JSON.parse(store['bookshelv-writes-1']).length === 2, J(r));
  r = await run({ a: 401, b: 200 });
  check('signed out keeps all', r.left === 'a,b' && r.failed === 0, J(r));
  r = await run({ a: 404, b: 200 });
  check('rejected change dropped and counted', r.left === '' && r.failed === 1 && r.ok === 1, J(r));
  r = await run({ a: 'net', b: 200 });
  check('no network keeps all', r.left === 'a,b' && r.sent === 1, J(r));
}

console.log(`Sicherheitsnetz-Test: ${ok} ok, ${fail} fehlgeschlagen`);
catalog.close(); catalog.closeAllConnections();
process.exit(fail ? 1 : 0);
