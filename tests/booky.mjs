// Iteration 9: Booky-Import, Import rückgängig machen, Lesedaten nachträglich ändern (läuft nach lists.mjs)
import { parseCsv, convert, bookyRows, bookyDefaultPlan, applyBookyPlans } from '../web/src/lib/importers.ts';
const base = 'http://localhost:3999/api';
let ok = 0, fail = 0;
const check = (n, c, x = '') => { c ? ok++ : (fail++, console.log('✗', n, x)); };
let cookie = '';
const req = async (m, u, b) => {
  const r = await fetch(base + u, { method: m, headers: { ...(m !== 'GET' ? { 'Content-Type': 'application/json' } : {}), 'x-today': new Date().toISOString().slice(0, 10), cookie }, body: m !== 'GET' ? JSON.stringify(b ?? {}) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
await req('POST', '/login', { username: 'simon', password: 'geheim1234' });

// echte Booky-Struktur (eine Zeile je Buch und Liste), 2000-01-01 = Datum unbekannt
const csv = 'isbn,title,contributors,list_name,is_default,list_created_at,entry_created_at\n'
  + "9783847901846,Babel,Rebecca F. Kuang,12 für '26,False,2025-12-21 23:56:31,2025-12-22 00:02:26\n"
  + '9783847901846,Babel,Rebecca F. Kuang,finished,True,2025-01-24 15:41:08,2025-10-24 18:00:00\n'
  + '9783847901846,Babel,Rebecca F. Kuang,favorite,True,2025-01-24 15:41:08,2025-10-24 18:01:00\n'
  + '9783462005011,Die Lücken,Shida Bazyar,finished,True,2025-01-24 15:41:08,2000-01-01 01:00:00\n'
  + '9783328604495,Trotzdem zuhause,Tupoka Ogette,wishlist,True,2025-01-24 15:41:08,2026-09-02 20:17:57\n'
  + '9783446284135,Spielen,Karen Köhler,did_not_finish,True,2026-01-29 19:34:18,2026-06-28 23:08:07\n'
  + '9783442763559,DAISY,Melanie Raabe,want_to_read,True,2025-01-24 15:41:08,2026-08-28 07:23:15\n';
const bk = convert(parseCsv(csv));
const by = t => bk.items.find(i => i.title.startsWith(t));
check('booky detected', bk.source === 'booky' && bk.items.length === 5, JSON.stringify(bk));
check('booky read date + fav + list', by('Babel').status === 'read' && by('Babel').finishedAt === '2025-10-24' && by('Babel').favorite && by('Babel').lists[0].name === "12 für '26");
check('booky unknown date', by('Die Lücken').status === 'read' && !by('Die Lücken').finishedAt && by('Die Lücken').dateUnknown);
check('booky wishlist/dnf/want', by('Trotzdem').status === 'want' && by('Spielen').status === 'dnf' && by('DAISY').lists[0].name === 'Will ich lesen');

// Auswahl je Liste (Simon 2026-10-04): Regal schlägt Wunschliste, Gelesenes nie auf die Wunschliste, Leseliste mit exaktem Namen
const csv2 = csv + "9783328604495,Trotzdem zuhause,Tupoka Ogette,Diesen Herbst lese ich …,False,2025-09-01 10:00:00,2025-09-02 10:00:00\n"
  + "9783462005011,Die Lücken,Shida Bazyar,Geburtstag/ Weihnachten,False,2025-09-01 10:00:00,2025-09-02 10:00:00\n"
  + "9783442763559,DAISY,Melanie Raabe,Ungelesene Fachbücher ,False,2025-09-01 10:00:00,2025-09-02 10:00:00\n";
const bk2 = convert(parseCsv(csv2));
const rows2 = bookyRows(bk2.items);
const plans = Object.fromEntries(rows2.map(r => [r.id, bookyDefaultPlan(r)]));
check('plan rows', rows2[0].std === 'want_to_read' && !rows2.some(r => r.std === 'favorite') && rows2.some(r => r.name === 'Ungelesene Fachbücher'), JSON.stringify(rows2));
check('plan defaults', plans['std:want_to_read'].target === 'all' && plans['std:want_to_read'].name === 'Stapel ungelesener Bücher' && plans['std:finished'].target === 'pick'
  && plans['std:wishlist'].target === 'wish' && plans['list:Diesen Herbst lese ich …'].target === 'pick' && plans['list:Geburtstag/ Weihnachten'].target === 'wish');
let a = applyBookyPlans(bk2.items, plans);
const pa = t => a.find(i => i.title.startsWith(t));
check('plan want_to_read owned + list', pa('DAISY').owned && pa('DAISY').lists.some(l => l.name === 'Stapel ungelesener Bücher') && pa('DAISY').lists.some(l => l.name === 'Ungelesene Fachbücher') && !('booky' in pa('DAISY')));
check('plan read not on wishlist', pa('Die Lücken').status === 'read' && !pa('Die Lücken').wishlist && !pa('Die Lücken').owned);
check('plan wish only', pa('Trotzdem').status === 'want' && pa('Trotzdem').wishlist && !pa('Trotzdem').owned);
plans['list:Diesen Herbst lese ich …'].picked = [pa('Trotzdem').isbn];
plans['std:finished'].picked = [by('Babel').isbn]; plans['std:finished'].format = 'ebook';
plans['list:Diesen Herbst lese ich …'].status = 'reading';
plans["list:12 für '26"].list = false;
a = applyBookyPlans(bk2.items, plans);
check('plan shelf beats wishlist', pa('Trotzdem').owned && !pa('Trotzdem').wishlist && pa('Trotzdem').status === 'reading');
check('plan picked read ebook', pa('Babel').owned && pa('Babel').format === 'ebook' && pa('Babel').status === 'read' && !pa('Babel').lists.length && pa('Babel').favorite);
check('plan not picked', !pa('Die Lücken').owned);
// nur ausgewählte Listen (Simon 2026-10-12): Rest der Datei fällt weg, andere Listen zählen nicht
for (const k of Object.keys(plans)) plans[k].include = false;
plans['list:Ungelesene Fachbücher '] ? (plans['list:Ungelesene Fachbücher '].include = true) : (plans['list:Ungelesene Fachbücher'].include = true);
const only = applyBookyPlans(bk2.items, plans, true);
check('only selected lists', only.length === 1 && only[0].title === 'DAISY' && only[0].owned && only[0].lists.length === 1 && only[0].lists[0].name === 'Ungelesene Fachbücher', JSON.stringify(only.map(i => [i.title, i.lists])));
check('only none selected', applyBookyPlans(bk2.items, Object.fromEntries(Object.entries(plans).map(([k, v]) => [k, { ...v, include: false }])), true).length === 0);
check('without only unchanged', applyBookyPlans(bk2.items, plans).length === a.length);

const copiesBefore = (await req('GET', '/copies')).data.length;
const listsBefore = (await req('GET', '/lists')).data.length;
const wishBefore = (await req('GET', '/wishlist')).data.length;
const imp = (await req('POST', '/imports', { source: 'Booky', filename: 'booky.csv', total: bk.items.length })).data.id;
// Babel + Spielen stehen im Regal
const items = bk.items.map(i => ({ ...i, owned: ['Babel', 'Spielen'].includes(i.title) }));
let r = await req('POST', '/import', { items, options: { copies: 'owned', conflict: 'mine' }, importId: imp });
check('booky import ok', r.status === 200 && r.data.results.every(x => x.result === 'ok'), JSON.stringify(r.data));
const res = r.data.results;
const id = t => res.find(x => x.title.startsWith(t))?.bookId;
const babel = (await req('GET', `/books/${id('Babel')}`)).data;
check('read date from booky', babel.reading.status === 'read' && babel.reading.finishedAt === '2025-10-24' && babel.reading.favorite);
const luecken = (await req('GET', `/books/${id('Die L')}`)).data;
check('unknown date stays empty', luecken.reading.status === 'read' && luecken.reading.finishedAt === null, JSON.stringify(luecken.reading));
check('copies only for owned', (await req('GET', '/copies')).data.length === copiesBefore + 2);
const lists = (await req('GET', '/lists')).data;
const l12 = lists.find(x => x.name === "12 für '26");
check('lists created', l12 && lists.some(x => x.name === 'Will ich lesen'));
const l12d = (await req('GET', `/lists/${l12.id}`)).data;
check('list dates from file', l12d.createdAt === '2025-12-21 23:56:31' && l12d.items[0].addedAt === '2025-12-22 00:02:26', JSON.stringify([l12d.createdAt, l12d.items[0]?.addedAt]));
check('wishlist', (await req('GET', '/wishlist')).data.length === wishBefore + 1);
let hist = (await req('GET', '/imports')).data;
check('import history', hist[0].id === imp && hist[0].source === 'Booky' && hist[0].changes.copies.added === 2 && hist[0].changes.list_items.added === 2, JSON.stringify(hist[0]));
check('timeline shows read date', (await req('GET', '/history?types=finished')).data.events.some(e => e.book.id === id('Babel') && e.date === '2025-10-24'));

// Feed zeitlich korrekt: nichts aus dem Import steht als „heute“ drin
const today = new Date().toISOString().slice(0, 10);
const feed = (await req('GET', '/feed?scope=me&limit=100')).data.items;
const imported = new Set(res.map(x => x.bookId));
const fromImport = feed.filter(f => imported.has(f.book.id));
check('feed has imported events in the past', fromImport.some(f => f.type === 'finished' && f.ts.startsWith('2025-10-24')) && fromImport.some(f => f.type === 'added' && f.ts.startsWith('2025-10-24')), JSON.stringify(fromImport.map(f => [f.type, f.ts])));
check('feed has nothing from import dated today', fromImport.every(f => !f.ts.startsWith(today)), JSON.stringify(fromImport.filter(f => f.ts.startsWith(today)).map(f => [f.type, f.book.title])));
// Goodreads-Zeile mit Bewertung, aber ohne Datum: Bewertung still (nicht „heute bewertet“), gelesen ohne Datum
const imp2 = (await req('POST', '/imports', { source: 'Test', total: 1 })).data.id;
r = await req('POST', '/import', { importId: imp2, items: [{ title: 'Ohne Datum gelesen', authors: ['Jemand Testperson'], status: 'read', rating: 4 }], options: { copies: 'all' } });
const nd = r.data.results[0].bookId;
check('read without date stays undated', (await req('GET', `/books/${nd}`)).data.reading.finishedAt === null);
check('undated import not in feed', !(await req('GET', '/feed?scope=me&limit=100')).data.items.some(f => f.book.id === nd));
await req('POST', `/imports/${imp2}/undo`);

// Feedback 2026-10-12: „nur als Liste“, E-Book-Listen, Wunschliste gegen Regal
check('ebook list default', bookyDefaultPlan({ id: 'list:Ungelesene eBooks', name: 'Ungelesene eBooks', count: 3 }).target === 'none'
  && bookyDefaultPlan({ id: 'list:Ungelesene eBooks', name: 'Ungelesene eBooks', count: 3 }).list && bookyDefaultPlan({ id: 'list:x', name: 'E-Books', count: 1 }).format === 'ebook');
const lp = structuredClone(plans);
lp["list:12 für '26"] = { ...lp["list:12 für '26"], target: 'list', name: 'Gemischt' };
lp['std:finished'].picked = [];
const lo = applyBookyPlans(bk2.items, lp);
const lb = lo.find(i => i.title === 'Babel');
check('list only keeps others', lb.status === 'read' && lb.lists.some(l => l.name === 'Gemischt'), JSON.stringify(lb));
lp['std:finished'].target = 'list'; lp['std:finished'].name = 'Gelesen (Booky)';
const lb2 = applyBookyPlans(bk2.items, lp).find(i => i.title === 'Babel');
check('list only: nothing but list', lb2.status === 'unread' && !lb2.owned && !lb2.wishlist && !lb2.favorite && !lb2.finishedAt && lb2.rating == null
  && lb2.lists.map(l => l.name).sort().join('|') === 'Gelesen (Booky)|Gemischt', JSON.stringify(lb2));
const imp3 = (await req('POST', '/imports', { source: 'Booky', total: 3 })).data.id;
r = await req('POST', '/import', { importId: imp3, items: [lb2], options: { copies: 'owned', conflict: 'theirs' } });
const babelNow = (await req('GET', `/books/${id('Babel')}`)).data;
check('list only import keeps status/copy', babelNow.reading.status === 'read' && babelNow.reading.favorite && (await req('GET', '/copies')).data.length === copiesBefore + 2, JSON.stringify(babelNow.reading));
r = await req('POST', '/import', { importId: imp3, items: [{ isbn: by('Babel').isbn, title: 'Babel', status: 'want', wishlist: true }], options: { copies: 'owned' } });
check('wish on shelf skipped', r.data.results[0].onShelf === true && !(await req('GET', '/wishlist')).data.some(w => w.book.id === id('Babel')), JSON.stringify(r.data));
const wishNow = (await req('GET', '/wishlist')).data.length;
r = await req('POST', '/import', { importId: imp3, items: [{ isbn: by('Trotzdem').isbn, title: 'Trotzdem zuhause', status: 'unread', owned: true }], options: { copies: 'owned' } });
check('owned import clears wishlist', r.data.results[0].done.includes('unwished') && (await req('GET', '/wishlist')).data.length === wishNow - 1, JSON.stringify(r.data));
await req('POST', `/imports/${imp3}/undo`);
check('undo restores wishlist', (await req('GET', '/wishlist')).data.length === wishNow);
const jobImp = (await req('POST', '/imports/jobs', { source: 'Booky', filename: 'x.csv', items: [{ isbn: by('Babel').isbn, title: 'Babel', status: 'want', wishlist: true }], options: { copies: 'owned' } })).data;
let jb; for (let i = 0; i < 50; i++) { jb = (await req('GET', `/imports/${jobImp.id}`)).data; if (jb.status !== 'running') break; await new Promise(r => setTimeout(r, 100)); }
check('job lists onShelf', jb.onShelf?.length === 1 && jb.onShelf[0].startsWith('Babel'), JSON.stringify(jb));
await req('POST', `/imports/${jobImp.id}/undo`);

// --- Lesedaten ändern ---
check('fav toggle keeps unknown date', (await req('PUT', `/books/${id('Die L')}/reading`, { favorite: true })).data.finishedAt === null);
r = await req('PUT', `/books/${id('Die L')}/reading`, { finishedAt: '2024-05-01', startedAt: '2024-04-20' });
check('set dates later', r.data.finishedAt === '2024-05-01' && r.data.startedAt === '2024-04-20' && r.data.status === 'read');
check('end before start rejected', (await req('PUT', `/books/${id('Die L')}/reading`, { finishedAt: '2024-04-01', startedAt: '2024-04-20' })).status === 400);
check('future rejected', (await req('PUT', `/books/${id('Die L')}/reading`, { finishedAt: '2999-01-01' })).status === 400);
check('clear date', (await req('PUT', `/books/${id('Die L')}/reading`, { finishedAt: null })).data.finishedAt === null);
// manuell eintragen mit Datum
const man = (await req('POST', '/books', { title: 'Ein Test-Buch zum Datum', authors: ['Testerin'] })).data;
await req('POST', '/copies', { bookId: man.id, format: 'print', readStatus: 'read', finishedAt: '2023-07-14' });
check('copy with read date', (await req('GET', `/books/${man.id}`)).data.reading.finishedAt === '2023-07-14');

// --- Rückgängig ---
r = await req('POST', `/imports/${imp}/undo`);
check('undo ok', r.status === 200 && r.data.reverted > 0, JSON.stringify(r.data));
check('undo removes copies (keeps manual one)', (await req('GET', '/copies')).data.length === copiesBefore + 1);
check('undo removes lists', (await req('GET', '/lists')).data.length === listsBefore);
check('undo removes wishlist', (await req('GET', '/wishlist')).data.length === wishBefore);
const after = await req('GET', `/books/${id('Babel')}`);
check('undo resets reading', after.status === 404 || after.data.reading.status === 'unread', JSON.stringify(after.data?.reading));
check('undo twice rejected', (await req('POST', `/imports/${imp}/undo`)).status === 409);
check('history marks undone', (await req('GET', '/imports')).data[0].undoneAt !== null);
check('import into undone rejected', (await req('POST', '/import', { items: [], importId: imp })).status === 404);
console.log(`Booky/Rückgängig/Datum-Test: ${ok} ok, ${fail} fehlgeschlagen`);
if (fail) process.exitCode = 1;
