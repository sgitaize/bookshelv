// Reihen aus Katalogen: Namen/Bände lesen, Verlagsreihen aussortieren, Nachholen nach gedrosselter DNB (eigener Server, eigener Katalog)
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { parseSeriesLabel, seriesKey, isPublisherSeries, seriesFromTitle, pickSeries, partTitle, seriesFromSiblings, seriesFromSubtitle, voteSeries, mainTitle } from '../server/src/series.ts';

let ok = 0, fail = 0;
const check = (n, c, x = '') => { c ? ok++ : (fail++, console.log('✗', n, x)); };
const eq = (n, got, want) => check(n, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
const L = (raw, v) => { const s = parseSeriesLabel(raw, v); return s && [s.name, s.index]; };
eq('Name, Band', L('Harry Potter, Band 1'), ['Harry Potter', 1]);
eq('Name #', L('Belladonna #3'), ['Belladonna', 3]);
eq('Name (n)', L('Discworld (3)'), ['Discworld', 3]);
eq('Name, n', L('Six of Crows, 2'), ['Six of Crows', 2]);
eq('ohne Band', L('Throne of Glass'), ['Throne of Glass', null]);
eq('1. Buch', L('Luna-Chroniken', '1. Buch'), ['Luna-Chroniken', 1]);
eq('[Band 3]', L('Amani', '[Band 3]'), ['Amani', 3]);
eq('Band ... der', L('Band ... der Fallen Grace-Dilogie', '2'), ['Fallen Grace-Dilogie', 2]);
eq('Der 2. Teil der', L('Der 2. Teil der Breaking-waves-Serie'), ['Breaking-waves-Serie', 2]);
eq('Sammelband', L('Soho-Love-Reihe', 'Band 1-3'), ['Soho-Love-Reihe', null]);
eq('Bestellnummer', L('dtv', '71652'), null);
eq('Piper -- 6710', L('Piper -- 6710 : Piper Fantasy'), null);
for (const [a, b] of [['Die Luna-Chroniken', 'Luna-Chroniken'], ['Wild Hearts', 'Wild-Hearts-Reihe'], ['A Court of Thorns and Roses Series', 'Court of Thorns and Roses'], ['Känguru', 'Die Känguru-Werke'], ['Throne of Glass', 'Throne of glass']])
  check(`gleich: ${a} = ${b}`, seriesKey(a) === seriesKey(b), `${seriesKey(a)} / ${seriesKey(b)}`);
check('verschieden', seriesKey('Six of Crows') !== seriesKey('Shadow and Bone'));
for (const n of ['Reihe Hanser', 'Rowohlt Rotfuchs', 'Leykam: Belletristik', 'Reclams Universal-Bibliothek', 'Gesammelte Werke', 'Romane', "Serpent's Tail classics"]) check(`Verlagsreihe: ${n}`, isPublisherSeries(n));
for (const n of ['Throne of glass', 'Die Känguru-Werke', 'Die Chroniken der Verbliebenen', 'Academy of dream analysis', 'Fourth Wing']) check(`echte Reihe: ${n}`, !isPublisherSeries(n, ['Carlsen', 'dtv Verlagsgesellschaft']));
check('Verlag im Namen', isPublisherSeries('Loewe Intense', ['Loewe Verlag']));
eq('800 vor 830', pickSeries([{ tag: '830', name: 'dtv', volume: '71652' }, { tag: '800', name: 'Throne of glass', volume: 'Band 2' }], ['dtv']), { name: 'Throne of glass', index: 2 });
eq('490 ohne Band zählt nicht', pickSeries([{ tag: '490', name: 'Downtown' }], []), null);
eq('490 „…-Reihe“ zählt', pickSeries([{ tag: '490', name: 'Die Fletcher-University-Reihe' }], []), { name: 'Die Fletcher-University-Reihe', index: null });
const T = (...a) => { const r = seriesFromTitle(...a); return r && [r.title, r.series.name, r.series.index]; };
eq('(X, #1)', T('Immortal Longings (False Gods, #1)'), ['Immortal Longings', 'False Gods', 1]);
eq('(X 1)', T('Unsteady (Undone 1)'), ['Unsteady', 'Undone', 1]);
eq('Book Three of', T('The Fallen Kingdom: Book Three of the Falconer Trilogy'), ['The Fallen Kingdom', 'Falconer Trilogy', 3]);
eq('Untertitel', T('The Final Strife', 'Book One of The Ending Fire Trilogy'), ['The Final Strife', 'Ending Fire Trilogy', 1]);
eq('X-Chroniken 3: Y', T('Die Luna-Chroniken 3: Wie Sterne so golden'), ['Wie Sterne so golden', 'Die Luna-Chroniken', 3]);
eq('Volume Three', T('Heartstopper Volume Three'), ['Heartstopper Volume Three', 'Heartstopper', 3]);
for (const x of ['1984', 'Fahrenheit 451', 'Fuchs 8', 'Catch-22', 'Barbie (2023)', 'Die Soho-Love-Reihe Band 1-3: Fly & Forget', 'Vier Frauen und ein Mord']) eq(`kein Band: ${x}`, T(x), null);
eq('Teil eines Werks', partTitle('Das Wolkenvolk', 'Bd. 1.', 'Seide und Schwert'), { title: 'Seide und Schwert', series: { name: 'Das Wolkenvolk', index: 1 } });
eq('Teil ohne Titel', partTitle('Kirschroter Sommer', 'Bd. 1', undefined), { title: 'Kirschroter Sommer', series: null });
const HP = [{ title: 'x', author: 'J. K. Rowling', series: 'Harry Potter', index: 2 }];
eq('Geschwister', seriesFromSiblings('Harry Potter und der Feuerkelch', 'J. K. Rowling', HP), { name: 'Harry Potter', index: null });
eq('andere Person', seriesFromSiblings('Harry Potter und ich', 'Max Muster', HP), null);
eq('Band 1 heißt wie die Reihe', seriesFromSiblings('QualityLand', 'M', [{ title: 'y', author: 'M', series: 'QualityLand', index: 2 }]), { name: 'QualityLand', index: 1 });

eq('Untertitel nennt die Reihe', seriesFromSubtitle('ein Märchen von der Scheibenwelt', ['Scheibenwelt']), 'Scheibenwelt');
eq('Werbung im Untertitel nicht', seriesFromSubtitle('Der neue Thriller vom Autor des Bestsellers »QualityLand«', ['QualityLand']), null);
eq('Haupttitel', mainTitle('Jade War - Magie ist Macht'), 'Jade War');
const E = (title, name, index) => ({ title, series: { name, index }, sure: true });
eq('Ausgaben stimmen ab', voteSeries('Good Girl, Bad Blood', 'Autor', [E("A Good Girl's Guide to Murder", 'Guide', 1), E('Good Girl, Bad Blood', 'Guide', 2), E('Good Girl, Bad Blood (Guide 2)', 'Guide', 2)]), { name: 'Guide', index: 2 });
eq('Reihe heißt wie Band 1', voteSeries('Die sechs Kraniche', 'Autor', [E('Der Schwur des Drachen (Die sechs Kraniche 2)', 'Die sechs Kraniche', 2), E('Die sechs Kraniche 2: Der Schwur des Drachen', 'Die sechs Kraniche', 2), E('Die sechs Kraniche', 'Die sechs Kraniche', 1)]), { name: 'Die sechs Kraniche', index: 1 });
eq('Sammlung zählt nicht', voteSeries('Sofies Welt', 'Autor', [E('Sofies Welt', 'Der Club, die Sammlung', 8), E('Sofies Welt', 'Premium Editionen', 3)]), null);
eq('gleicher Anfang, anderer Zusatz', voteSeries('Legendborn – Das geheime Erbe', 'Autor', [E('Legendborn – Der letzte Kampf', 'Legendborn-Reihe', 2)]), null);
eq('eine Ausgabe ohne Personenreihe reicht nicht', voteSeries('Die Straße', 'Autor', [{ ...E('Die Straße', 'Soulmates', 3), sure: false }]), null);
eq('widersprüchliche Zusätze', voteSeries('Die Königin der Schatten', 'Autor', [E('Die Königin der Schatten - verflucht', 'Tearling-Saga', 2), E('Die Königin der Schatten - verbannt', 'Tearling-Saga', 3)]), null);
eq('andere Titel zählen nicht', voteSeries('King of Scars', 'Autor', [E('Rule of Wolves', 'King-of-Scars-Dilogie', 2)]), null);

// --- Server: DNB drosselt beim Anlegen, später nicht mehr ---
const PORT = 3986, CAT = 3987;
const f = (tag, o) => `<datafield tag="${tag}" ind1=" " ind2=" ">${Object.entries(o).map(([k, v]) => `<subfield code="${k}">${v}</subfield>`).join('')}</datafield>`;
const BOOKS = {
  9783423716529: { t: 'Kriegerin im Schatten', a: 'Maas, Sarah', m: f(490, { a: 'dtv', v: '71652' }) + f(800, { t: 'Throne of glass', v: 'Band 2' }) },
  9783423717076: { t: 'Königin der Finsternis', a: 'Maas, Sarah', m: f(490, { a: 'Throne-of-Glass-Reihe', v: '4' }) },
  9783785557419: { t: 'Bd. 1. Seide und Schwert', m: f(100, { a: 'Meyer, Kai' }) + f(245, { a: '&#152;Das&#156; Wolkenvolk', n: 'Bd. 1.', p: 'Seide und Schwert' }) },
  9783499218071: { t: 'Wer die Nachtigall stört', a: 'Lee, Harper', m: f(490, { a: 'Rowohlt Rotfuchs' }) },
  9783551559043: { t: 'Das andere Buch', a: 'Maas, Sarah', m: '' },
  9783551584557: { t: 'Throne of glass - Novellen', a: 'Maas, Sarah', m: '' }
};
let throttled = true;
http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').searchParams.get('url') ?? '');
  if (u.includes('tit=') && u.startsWith('https://services.dnb.de/')) return throttled ? res.writeHead(429).end()
    : res.writeHead(200).end(u.includes('Das andere Buch') ? `<record xmlns="x">${f(245, { a: 'Das andere Buch' })}${f(800, { t: 'Andere Reihe', v: 'Band 2' })}</record>` : '');
  const b = BOOKS[u.match(/num=(\d{13})/)?.[1]];
  if (!u.startsWith('https://services.dnb.de/') || !b) return res.writeHead(404).end();
  if (u.includes('MARC21')) return throttled ? res.writeHead(429).end() : res.writeHead(200).end(`<record>${b.m}</record>`);
  res.writeHead(200).end(`<record><dc:title>${b.t}</dc:title>${b.a ? `<dc:creator>${b.a} Verfasser]</dc:creator>` : ''}</record>`);
}).listen(CAT, '127.0.0.1');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-series-')), dist = path.resolve(import.meta.dirname, '../dist');
fs.copyFileSync(process.env.SERVER_JS ? path.resolve(import.meta.dirname, process.env.SERVER_JS) : path.join(dist, 'server.js'), path.join(dir, 'server.js'));
fs.copyFileSync(path.join(dist, 'package.json'), path.join(dir, 'package.json'));
const [node, ...args] = (process.env.SERVER_NODE ?? 'node').split(' ');
const start = async extra => {
  const p = spawn(node, [...args, 'server.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env, PORT, BOOKSHELV_CATALOG_PROXY: `http://127.0.0.1:${CAT}`, BOOKSHELV_INSECURE_COOKIES: '1', NODE_NO_WARNINGS: '1', ...extra } });
  for (let i = 0; i < 100; i++) { try { await fetch(`http://localhost:${PORT}/api/status`); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  return p;
};
let srv = await start({ BOOKSHELV_NO_BACKFILL: '1' });
try {
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(`http://localhost:${PORT}/api${url}`, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return r.json().catch(() => null);
  };
  await call('POST', '/setup', { token: fs.readFileSync(path.join(dir, 'data/setup-token.txt'), 'utf8').trim(), username: 'anna', displayName: 'Anna', password: 'geheim1234' });
  const ids = {};
  for (const i of Object.keys(BOOKS)) { const b = (await call('POST', '/catalog/isbn', { isbn: i })).book; ids[i] = b.id; await call('POST', '/copies', { bookId: b.id, format: 'print' }); }
  const own = (await call('POST', '/books', { title: 'Eigenes', authors: ['Sarah Maas'] })).id;
  await call('PUT', `/books/${own}/series`, { name: 'Meine Reihe', index: 7 });
  await new Promise(r => setTimeout(r, 300));
  const get = async i => (await call('GET', `/books/${ids[i] ?? i}`)).book;
  check('gedrosselt: noch keine Reihe', (await get('9783423716529')).series === null);
  eq('Rolle ohne öffnende Klammer', (await get('9783423716529')).authors, ['Sarah Maas']);
  srv.kill(); await new Promise(r => srv.once('exit', r));
  throttled = false;
  srv = await start({ BOOKSHELV_SERIES_DELAY_MS: '100', BOOKSHELV_SERIES_PAUSE_MS: '50' });
  for (let i = 0; i < 80 && !(await get('9783551584557')).series; i++) await new Promise(r => setTimeout(r, 100));
  const S = async i => { const b = await get(i); return [b.title, b.series, b.seriesIndex]; };
  eq('nachgeholt', await S('9783423716529'), ['Kriegerin im Schatten', 'Throne of glass', 2]);
  eq('andere Schreibweise, gleiche Reihe', await S('9783423717076'), ['Königin der Finsternis', 'Throne of glass', 4]);
  eq('Teiltitel + Gesamtwerk', await S('9783785557419'), ['Seide und Schwert', 'Das Wolkenvolk', 1]);
  eq('Autor*in des Teils', (await get('9783785557419')).authors, ['Kai Meyer']);
  eq('Verlagsreihe bleibt draußen', await S('9783499218071'), ['Wer die Nachtigall stört', null, null]);
  eq('über Geschwister', await S('9783551584557'), ['Throne of glass - Novellen', 'Throne of glass', null]);
  eq('über eine andere Ausgabe', await S('9783551559043'), ['Das andere Buch', 'Andere Reihe', 2]);
  eq('von Hand gesetzt bleibt', await S(own), ['Eigenes', 'Meine Reihe', 7]);
  const mine = await call('GET', '/me/series');
  eq('Meine Reihen', mine.map(s => [s.name, s.total, s.missing]), [['Andere Reihe', 1, [1]], ['Das Wolkenvolk', 1, []], ['Throne of glass', 3, [1, 3]]]);
  const db = new DatabaseSync(path.join(dir, 'data/bookshelv.db'));
  check('alles geprüft', db.prepare('SELECT COUNT(*) AS n FROM books WHERE series_checked IS NULL').get().n === 0);
  db.close();
} finally { srv.kill(); }
console.log(`Reihen-Erkennung: ${ok} ok, ${fail} fehlgeschlagen`);
fs.rmSync(dir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
