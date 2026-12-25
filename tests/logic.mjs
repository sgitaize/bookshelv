// Logikfehler aus der zweiten Prüfrunde: Zweitlektüren, Tage, Reihen, Leserunden, Verleih, Verlauf, Suche, Export/Import.
// Startet eine eigene Instanz (dist/server.js). Auch einzeln: node tests/logic.mjs (nach npm run build)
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
const PORT = 3993, CAT = 3986;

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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-logic-'));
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
  const call = async (method, url, body, headers = {}) => {
    const json = method !== 'GET';
    const res = await fetch(`http://localhost:${PORT}/api${url}`, { method, headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), 'x-today': new Date().toISOString().slice(0, 10), cookie, ...headers }, body: json ? J(body ?? {}) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
  call.cookie = () => cookie;
  return call;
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


const get = async (c, url, h) => (await c('GET', url, undefined, h)).data;
const utc = Date.parse(new Date().toISOString().slice(0, 10));
const day = d => new Date(utc + d * 86400_000).toISOString().slice(0, 10);
const copyOf = async (c, bookId, extra = {}) => (await c('POST', '/copies', { bookId, format: 'print', readStatus: 'unread', ...extra })).data.id;

// ---------- „Heute“ ist der Tag der Person ----------
{
  const b = await mk(anna, 'Nachts fertig');
  const r = (await anna('PUT', `/books/${b}/reading`, { status: 'read' }, { 'x-today': day(-1) })).data;
  check('finished uses the day of the person', r.finishedAt === day(-1), J(r));
  await anna('PUT', `/books/${b}/reading`, { status: 'unread' });
  check('implausible day ignored', (await anna('PUT', `/books/${b}/reading`, { status: 'read' }, { 'x-today': '2001-01-01' })).data.finishedAt >= day(-1));
  check('invalid calendar day rejected', (await anna('PUT', `/books/${b}/reading`, { finishedAt: '2025-02-31' })).status === 400);
}

// ---------- Statuswechsel und Rückgängig ----------
{
  const b = (await anna('POST', '/books', { title: 'Verklickt', authors: ['X'], pages: 300 })).data.id;
  const old = (await anna('PUT', `/books/${b}/reading`, { status: 'read', startedAt: '2024-01-01', finishedAt: '2024-02-01' })).data;
  check('reading again starts at zero', (await anna('PUT', `/books/${b}/reading`, { status: 'reading' })).data.progress === null);
  await anna('PUT', `/books/${b}/reading`, { status: 'unread' });
  const back = (await anna('PUT', `/books/${b}/reading`, { status: old.status, progress: old.progress, startedAt: old.startedAt, finishedAt: old.finishedAt })).data;
  check('undo restores everything', J(back) === J(old), J(back));
  check('end before stored start rejected', (await anna('PUT', `/books/${b}/reading`, { finishedAt: '2020-01-01' })).status === 400);
}

// ---------- Prozent bleibt Prozent, wenn die Seitenzahl dazukommt ----------
{
  const b = await mk(anna, 'Ohne Seiten');
  await anna('PUT', `/books/${b}/reading`, { progress: 40 });
  await anna('PATCH', `/books/${b}`, { pages: 400 });
  check('40 % becomes page 160', (await get(anna, `/books/${b}`)).reading.progress === 160);
}

// ---------- Zweitlektüre: Fortschritt, Startseite, Leserunde, Verlauf, Statistik ----------
{
  const b = (await anna('POST', '/books', { title: 'Runde', authors: ['X'], pages: 100 })).data.id;
  await anna('PUT', `/books/${b}/reading`, { status: 'read', finishedAt: '2020-01-01' });
  const rr = (await anna('POST', `/books/${b}/rereads`, {})).data[0].id;
  await ben('PUT', `/books/${b}/reading`, { progress: 33 });
  check('only friends can be invited', (await get(anna, `/reads/${(await anna('POST', '/reads', { bookId: b, memberIds: [id.eve] })).data.id}`)).members.length === 1);
  const read = (await anna('POST', '/reads', { bookId: b, memberIds: [id.ben] })).data.id;
  const before = await get(ben, `/reads/${read}`);
  check('invited sees no progress', before.invited && before.members.every(m => !m.position), J(before.members));
  await ben('POST', `/reads/${read}/accept`);
  await ben('POST', `/reads/${read}/posts`, { text: 'SPOILER', page: 95 });
  check('rereading keeps spoiler protection', (await get(anna, `/reads/${read}`)).posts[0].locked === true);
  check('home shows reread', (await get(anna, '/home')).reading.some(x => x.rereadId === rr));
  await anna('PATCH', `/rereads/${rr}`, { progress: 50 });
  check('reread progress on home', (await get(anna, '/home')).reading.find(x => x.rereadId === rr).progress === 50);
  check('last page finishes reread', !!(await anna('PATCH', `/rereads/${rr}`, { progress: 100 })).data[0].finishedAt);
  const ev = (await get(anna, `/history?book=${b}`)).events;
  check('history knows reread', ev.some(e => e.type === 'finished' && e.again) && ev.some(e => e.type === 'finished' && !e.again), J(ev));
  await ben('DELETE', `/reads/${read}/members/${id.ben}`);
  check('declined invitation leaves no trace', !(await get(ben, '/notifications')).items.some(x => x.type === 'buddy_invite' && x.refId === read));
}

// ---------- Reihen zählen Bände, nicht Ausgaben ----------
{
  const [a, a2, c] = [await mk(anna, 'Band Eins'), await mk(anna, 'Band Eins (TB)'), await mk(anna, 'Band Drei')];
  for (const [b, index] of [[a, 1], [a2, 1], [c, 3]]) await anna('PUT', `/books/${b}/series`, { name: 'Reihe', index });
  await anna('PUT', `/books/${a}/reading`, { status: 'read' });
  const s = await get(anna, '/series?name=Reihe');
  check('volumes counted once', s.total === 2 && s.read === 1 && J(s.missing) === '[2]' && s.next?.title === 'Band Drei', J({ t: s.total, r: s.read, m: s.missing, n: s.next?.title }));
}

// ---------- Verborgenes Regal verrät keine Zahlen ----------
{
  await ben('PATCH', '/me', { shelfVisible: false });
  const p = await get(anna, `/users/${id.ben}/profile`);
  check('hidden shelf hides counts', p.counts === null && p.averageRating === null);
  await ben('PATCH', '/me', { shelfVisible: true });
}

// ---------- Verleih ----------
{
  const b = await mk(anna, 'Leihbuch'), c = await copyOf(anna, b);
  const loan = (await anna('POST', `/copies/${c}/loans`, { borrowerName: 'Oma', lentAt: '', dueAt: day(1) })).data.id;
  const due = async () => (await get(anna, '/notifications')).items.filter(x => x.type === 'loan_due' && x.book?.id === b).length;
  check('reminder for due loan', await due() === 1);
  await anna('PATCH', `/loans/${loan}`, { dueAt: day(30) });
  check('new due date removes reminder', await due() === 0);
  check('names suggested', (await get(anna, '/loans')).names.includes('Oma'));
  const gone = await mk(anna, 'Weg'), gc = await copyOf(anna, gone);
  const rq = (await ben('POST', `/copies/${gc}/requests`, {})).data.id;
  await anna('DELETE', `/copies/${gc}`, { mode: 'archive', reason: 'sold' });
  check('request on removed copy closed', !(await get(anna, '/loan-requests')).incoming.some(r => r.id === rq) && (await anna('POST', `/loan-requests/${rq}/accept`, {})).status === 409);
}

// ---------- Suche mit Umlauten ----------
{
  await copyOf(anna, await mk(anna, 'Übers Meer'));
  check('umlauts in search', (await get(anna, `/me/books?q=${encodeURIComponent('übers')}`)).length === 1);
}

// ---------- Verlauf und Feed lassen sich vollständig blättern ----------
{
  const ins = db.prepare("INSERT INTO books (title, authors) VALUES (?, '[]')"), cp = db.prepare("INSERT INTO copies (book_id, owner_id, format, created_at) VALUES (?, ?, 'print', '2022-01-01 10:00:00')");
  db.exec('BEGIN');
  for (let i = 0; i < 450; i++) cp.run(Number(ins.run('M' + i).lastInsertRowid), id.eve);
  db.exec('COMMIT');
  let seen = 0, off = 0, total = 0;
  while (off !== null) { const r = await get(eve, `/history?offset=${off}`); seen += r.events.length; total = r.total; off = r.next; }
  check('history complete', seen === total && total >= 450, `${seen}/${total}`);
  const books = new Set();
  let q2 = '';
  for (let i = 0; i < 100 && q2 !== null; i++) { const r = await get(eve, `/feed?scope=me${q2 && `&before=${encodeURIComponent(q2)}`}`); r.items.forEach(x => books.add(x.book.id)); q2 = r.next; }
  check('feed complete despite same timestamps', books.size >= 450, String(books.size));
}

// ---------- Export und wieder einlesen ----------
{
  const { parseCsv, convert, decodeText } = await import('../web/src/lib/importers.ts');
  const b = await mk(anna, 'Zweimal');
  await anna('PUT', `/books/${b}/reading`, { status: 'read', startedAt: '2023-01-01', finishedAt: '2023-01-10' });
  await anna('POST', `/books/${b}/rereads`, { startedAt: '2024-01-01', finishedAt: '2024-01-10' });
  await copyOf(anna, b, { readStatus: 'read' }); await copyOf(anna, b, { format: 'ebook', readStatus: 'read' });
  await anna('PUT', `/books/${b}/review`, { rating: 4.5, moods: ['dark'], pace: 'fast', visibility: 'private' });
  for (const f of ['simple', 'storygraph']) {
    const res = await fetch(`http://localhost:${PORT}/api/me/export.csv?format=${f}`, { headers: { cookie: anna.cookie() } });
    const it = convert(parseCsv(decodeText(await res.arrayBuffer()))).items.find(x => x.title === 'Zweimal');
    check(`${f}: periods and moods survive`, it?.finishedAt === '2023-01-10' && it.app?.rereads?.[0]?.finishedAt === '2024-01-10' && it.app.moods[0] === 'dark', J(it));
  }
  check('Excel file without UTF-8', decodeText(new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]).buffer) === 'Müller');
}

// ---------- Letzter aktiver Admin, Datenauskunft ----------
{
  await admin('PATCH', `/admin/users/${id.mia}`, { isAdmin: true }); await admin('PATCH', `/admin/users/${id.mia}`, { disabled: true });
  check('last active admin stays', (await admin('DELETE', '/me', { password: 'geheim1234' })).status === 409);
  const x = await get(anna, '/me/export');
  check('data export complete', ['friends', 'loanRequests', 'groupReads', 'followedAuthors', 'imports', 'sessions'].every(k => k in x));
}

console.log(`Logik-Test: ${ok} ok, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
