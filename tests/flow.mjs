// Ein Buch einmal durch die ganze App, nur über die Oberfläche: eintragen, lesen, verleihen, bewerten, auf eine Liste, archivieren.
// Das Buch, die Person und die Liste haben absichtlich sehr lange Namen – das Überlauf-Audit danach läuft über dieselben Daten.
// Läuft gegen die Testinstanz auf 3999 (Chromium nötig), nach ui.mjs.
import puppeteer from 'puppeteer-core';
const base = process.env.BASE ?? 'http://localhost:3999';
let ok = 0, fail = 0;
const check = (n, c, x = '') => { c ? ok++ : (fail++, console.log('✗', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/chromium'), args: ['--no-sandbox'], headless: 'new' });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto(base + '/', { waitUntil: 'networkidle0' });
const api = (method, url, body) => page.evaluate(async (m, u, b) => (await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json(), method, url, body);
await api('POST', '/login', { username: process.env.FLOW_USER ?? 'simon', password: 'geheim1234' });

const TITLE = 'Der Donaudampfschifffahrtsgesellschaftskapitän und seine Erinnerungen an die Donaumonarchie';
const PERSON = 'Annegret-Friederike Schulze-Hohenschönhausen';
const LIST = 'Winterabende auf dem Sofa mit Tee und sehr viel Zeit';
const go = async u => { await page.goto(base + u, { waitUntil: 'networkidle0' }); await sleep(150); };
/** sichtbares Element (im offenen Dialog, falls einer offen ist) nach Text antippen */
const tap = async (text, sel = 'button, a, label') => {
  const hit = await page.waitForFunction((text, sel) => {
    const root = [...document.querySelectorAll('[role=dialog]')].at(-1) ?? document;
    return [...root.querySelectorAll(sel)].find(e => e.offsetParent && !e.disabled && e.textContent.replace(/\s+/g, ' ').trim().startsWith(text));
  }, { timeout: 5000 }, text, sel).catch(() => null);
  if (!hit) { check(`Knopf „${text}“ gefunden`, false, page.url()); return; }
  await hit.evaluate(e => e.click());
  await sleep(450);
};
const fill = async (label, value) => {
  const el = await page.evaluateHandle(label => {
    const root = [...document.querySelectorAll('[role=dialog]')].at(-1) ?? document;
    return [...root.querySelectorAll('label')].find(l => l.textContent.trim().startsWith(label))?.querySelector('input, textarea, select');
  }, label);
  await el.asElement().evaluate((e, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, value);
};
const text = () => page.evaluate(() => document.body.innerText);
const dialogs = () => page.$$eval('[role=dialog]', d => d.length);

// 1. von Hand eintragen
await go('/add?tab=manual');
await fill('Titel', TITLE); await fill('Autor', 'Maximilian Oberhuber-Niederwieser, Anna-Katharina Schmidt-Rottluff'); await fill('Seiten', '1024');
await tap('Weiter');
await tap(await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button.primary, button.primary')].filter(b => b.offsetParent).at(-1)?.textContent.trim()));
await sleep(600);
const shelf = await api('GET', '/copies');
const mine = (Array.isArray(shelf) ? shelf : shelf.items ?? []).find(c => c.book.title === TITLE);
check('von Hand eingetragenes Buch steht im Regal', !!mine, JSON.stringify(shelf).slice(0, 200));
const id = mine?.book.id;

// 2. Lesestatus, Rückgängig, Fortschritt
await go('/book/' + id);
await tap('Am Lesen', '.reading .segmented button');
check('Status „am Lesen“', (await api('GET', '/books/' + id)).reading.status === 'reading');
await tap('Rückgängig');
await sleep(400);
check('Rückgängig stellt den alten Status her', (await api('GET', '/books/' + id)).reading.status === 'unread');
await tap('Am Lesen', '.reading .segmented button');
await page.$eval('.reading .bar', b => b.click()); await sleep(400);
await tap('Prozent');
await page.$eval('[role=dialog] input[type=number]', i => { i.value = '50'; i.dispatchEvent(new Event('input', { bubbles: true })); });
await tap('Seite');
check('50 % von 1.024 Seiten → Seite 512', await page.$eval('[role=dialog] input[type=number]', i => i.value) === '512');
await tap('Speichern');
check('Buchseite zeigt den Fortschritt', (await text()).includes('50 % · Seite 512 von 1.024'));

// 3. verleihen und zurückbekommen
await tap('Verleihen');
const other = await page.$$eval('[role=dialog] select option', o => o.at(-1)?.value).catch(() => null);
if (other) await page.select('[role=dialog] select', other);
await sleep(200);
await page.$$eval('[role=dialog] input:not([type=date])', (l, v) => { const i = l[0]; i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, PERSON);
await tap('Verleihen', 'button.primary');
await page.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 5000 }).catch(() => {}); // Speichern + Laden darf dauern
check('Dialog zu, Buch verliehen', await dialogs() === 0 && (await text()).includes('Verliehen an ' + PERSON), (await text()).match(/Verliehen an.*/)?.[0]);
await go('/loans');
check('Verleih-Seite nennt Buch und Person', (await text()).includes(TITLE) && (await text()).includes(PERSON));
await go('/library?filter=lent');
check('Regal gefiltert auf „verliehen“', (await text()).includes(TITLE));

// 4. Filter und Suche bleiben beim Zurückgehen
await go('/library');
await page.type('input[placeholder^="Titel oder Autor"]', 'Donaudampf'); await sleep(700);
const found = await page.$$eval('main a[href^="/book/"]', a => a.length);
await page.$eval('main a[href^="/book/"]', a => a.click()); await sleep(600);
await page.goBack(); await sleep(900);
check('Suche im Regal bleibt nach dem Zurückgehen', found === 1 && await page.$$eval('main a[href^="/book/"]', a => a.length) === 1 && page.url().includes('q=Donaudampf'), page.url());

// 5. fertig gelesen → bewerten
await go('/book/' + id);
await tap('Gelesen', '.reading .segmented button');
check('Bewerten-Fenster geht auf', await dialogs() === 1);
await page.$$eval('[role=dialog] .star, [role=dialog] [role=slider], [role=dialog] .stars button', s => s.at(-1)?.click());
await fill('Deine Meinung', 'Zäher Anfang, großartiges Ende. '.repeat(8));
await tap('Speichern');
check('Bewertung erscheint auf der Buchseite', (await text()).includes('Zäher Anfang'));

// 6. Leseliste
await api('POST', '/lists', { name: LIST, bookId: id });
await go('/lists');
check('Leseliste sichtbar', (await text()).includes(LIST));

// 7. Ladefehler zeigt Grund und lässt sich wiederholen
await page.setRequestInterception(true);
let broken = true;
const intercept = r => (broken && r.url().endsWith('/api/lists') ? r.respond({ status: 500, contentType: 'application/json', body: '{"error":"Datenbank antwortet nicht"}' }) : r.continue());
page.on('request', intercept);
await go('/lists');
check('Ladefehler nennt den Grund', await page.$eval('[role=alert]', e => e.innerText).then(t => t.includes('Datenbank antwortet nicht'), () => false));
broken = false;
await tap('Erneut versuchen');
await sleep(600);
check('nach „Erneut versuchen“ ist die Seite da', (await text()).includes(LIST));
page.off('request', intercept);
await page.setRequestInterception(false);

// 8. Dateiname und Frist mit Überlänge für das Überlauf-Audit (Benachrichtigungen)
await api('POST', '/imports/jobs', { source: 'Goodreads', filename: 'goodreads_library_export_sicherung_2026-12-25_endgueltig.csv', items: [{ title: TITLE + ' II', authors: ['M. Oberhuber'], status: 'want' }], options: { copies: 'none', reviews: true, wishlist: true } });
const y = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
const loan = (await api('GET', '/loans')).lent.find(l => l.book.id === id);
await api('PATCH', '/loans/' + loan?.id, { dueAt: y });
await sleep(800);
await go('/notifications');
check('bald fälliger Verleih wird gemeldet', (await text()).includes(TITLE) && /bald fällig/.test(await text()), (await text()).slice(0, 300));

check('keine Fehler im Browser', !errors.length, errors.join(' | '));
await browser.close();
console.log(`Kernablauf: ${ok} ok, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
