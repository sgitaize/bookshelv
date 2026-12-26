// Was flow.mjs nicht anfasst, ebenfalls nur über die Oberfläche: Ersteinrichtung, Registrierung, Einstellungen, Buchdaten, Reihe,
// Wunschliste, Import/Export, Ziele, Listen, Freundschaft, Leserunde, Leihanfrage, Melden, Archiv, Mehrfachauswahl, Admin, Konto löschen.
// Startet eine eigene Instanz (dist/server.js) – Chromium nötig.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
let ok = 0, fail = 0;
const check = (n, c, x = '') => { c ? ok++ : (fail++, console.log('✗', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = 3990, CAT = 3984, base = `http://localhost:${PORT}`, PW = 'geheim1234';
http.createServer((req, res) => res.writeHead(200).end('')).listen(CAT).unref();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-flow2-'));
fs.copyFileSync(path.join(root, 'dist/server.js'), path.join(dir, 'server.js'));
fs.copyFileSync(path.join(root, 'dist/package.json'), path.join(dir, 'package.json'));
fs.cpSync(path.join(root, 'dist/public'), path.join(dir, 'public'), { recursive: true });
const srv = spawn('node', ['server.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env, PORT, BOOKSHELV_CATALOG_PROXY: `http://localhost:${CAT}`, BOOKSHELV_INSECURE_COOKIES: '1', BOOKSHELV_NO_BACKFILL: '1', NODE_NO_WARNINGS: '1' } });
process.on('exit', () => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/status'); break; } catch { await sleep(100); } }

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/chromium'), args: ['--no-sandbox', '--lang=de-DE'], headless: 'new' });
const errors = [];
/** Eine Person mit eigenem Browser; alle Handgriffe hängen an ihrer Seite */
async function person() {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', e => errors.push(`${page.url()}: ${e.message}`));
  page.on('dialog', d => d.accept());
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => { try { localStorage.getItem('bookshelv-lang') ?? localStorage.setItem('bookshelv-lang', 'de'); } catch {} });
  const me = {
    page,
    go: async u => { await page.goto(base + u, { waitUntil: 'networkidle0' }); await sleep(200); },
    text: () => page.evaluate(() => document.body.innerText),
    api: (method, url, body) => page.evaluate(async (m, u, b) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } }, method, url, body),
    /** sichtbares, bedienbares Element nach Beschriftung (Text oder aria-label) antippen */
    tap: async (label, sel = 'button, a, label', within = '') => {
      const hit = await page.waitForFunction((label, sel, within) => {
        const root = [...document.querySelectorAll('[role=dialog]')].at(-1) ?? (within ? document.querySelector(within) : document);
        const name = e => (e.getAttribute('aria-label') ?? e.textContent).replace(/\s+/g, ' ').trim();
        const all = [...(root?.querySelectorAll(sel) ?? [])].filter(e => e.offsetParent && !e.disabled);
        return all.find(e => name(e) === label) ?? all.find(e => name(e).startsWith(label));
      }, { timeout: 4000 }, label, sel, within).catch(() => null);
      if (!hit) { check(`Knopf „${label}“ gefunden`, false, page.url()); return false; }
      await hit.evaluate(e => e.click());
      await sleep(500);
      return true;
    },
    fill: async (label, value) => {
      const done = await page.evaluate((label, v) => {
        const root = [...document.querySelectorAll('[role=dialog]')].at(-1) ?? document;
        const fits = s => s?.replace(/\s+/g, ' ').trim().startsWith(label);
        const el = [...root.querySelectorAll('label')].filter(l => l.offsetParent).find(l => fits(l.textContent))?.querySelector('input, textarea, select')
          ?? [...root.querySelectorAll('input, textarea, select')].find(e => e.offsetParent && (fits(e.placeholder) || fits(e.getAttribute('aria-label') ?? '')));
        if (!el) return false;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }, label, value);
      if (!done) check(`Feld „${label}“ gefunden`, false, page.url());
      await sleep(60);
    },
    upload: async file => { await (await page.$('input[type=file]')).uploadFile(file); await sleep(700); }
  };
  return me;
}
const simon = await person(), lena = await person();
const today = new Date().toISOString().slice(0, 10), year = new Date().getFullYear();

// ---------- Ersteinrichtung, Anmelden, Registrieren ----------
await simon.go('/');
await simon.fill('Setup-Token', fs.readFileSync(path.join(dir, 'data/setup-token.txt'), 'utf8').trim());
await simon.fill('Anmeldename', 'simon'); await simon.fill('Passwort', PW); await simon.fill('Passwort wiederholen', PW);
await simon.tap('Admin anlegen'); await sleep(600);
const sid = (await simon.api('GET', '/me')).id;
check('Ersteinrichtung meldet an', !!sid);
await simon.go('/settings'); await simon.tap('Abmelden'); await sleep(500);
check('abgemeldet', !(await simon.api('GET', '/me')).id);
await simon.go('/');
await simon.fill('Anmeldename', 'simon'); await simon.fill('Passwort', 'falsch123'); await simon.tap('Anmelden', 'button[type=submit]');
check('falsches Passwort wird abgelehnt', !(await simon.api('GET', '/me')).id);
await simon.fill('Passwort', PW); await simon.tap('Anmelden', 'button[type=submit]'); await sleep(500);
check('Anmelden klappt', (await simon.api('GET', '/me')).id === sid);
{
  // iOS-App: Passwortauswahl des Systems (Brücke nachgestellt) meldet an
  const p = await person();
  await p.page.evaluateOnNewDocument(() => {
    window.sent = [];
    window.bookshelvApp = { platform: 'ios', mode: 'remote', instance: location.origin, version: '1.2.0', scanner: false, passwords: true };
    window.webkit = { messageHandlers: { bookshelv: { postMessage: m => window.sent.push(m) } } };
  });
  await p.go('/');
  const asked = () => p.page.evaluate(() => window.sent.filter(m => m.a === 'password').map(m => m.quiet).join());
  check('App: Anmeldeseite fragt nach gespeichertem Passwort', await asked() === 'true', await asked());
  await p.tap('Gespeichertes Passwort verwenden');
  check('App: Schlüssel öffnet die Auswahl', await asked() === 'true,false', await asked());
  await p.page.evaluate(pw => window.bookshelvNative.dispatch({ type: 'password', username: 'simon', password: pw }), PW); await sleep(800);
  check('App: gewähltes Passwort meldet an', (await p.api('GET', '/me')).id === sid);
  await p.page.close();
}

await simon.go('/settings?s=invites');
await simon.tap('Link erstellen');
const token = (await simon.api('GET', '/invites'))[0]?.token;
check('Einladung erstellt', !!token);
await lena.go('/invite/' + token);
check('Einladung nennt, wer einlädt', (await lena.text()).includes('simon hat dich eingeladen'), (await lena.text()).slice(0, 200));
await lena.fill('Anmeldename', 'lena'); await lena.fill('Anzeigename', 'Lena'); await lena.fill('Passwort', PW); await lena.fill('Passwort wiederholen', PW);
await lena.tap('Konto erstellen', 'button[type=submit]'); await sleep(600);
const lid = (await lena.api('GET', '/me')).id;
check('Registrieren über die Einladung', !!lid);

// ---------- Freundschaft ----------
await lena.go('/people/' + sid);
check('Einladung macht euch zu Freund*innen', (await lena.text()).includes('Freundschaft beenden'));
await lena.tap('Freundschaft beenden'); await lena.tap('Freundschaft anfragen');
await simon.go('/people/' + lid); await simon.tap('Annehmen');
check('Freundschaft angefragt und angenommen', (await simon.text()).includes('Freundschaft beenden'), (await simon.text()).slice(0, 200));

// ---------- Einstellungen ----------
await simon.go('/settings?s=profile'); await simon.fill('Anzeigename', 'Simon G.'); await simon.tap('Speichern');
check('Anzeigename geändert', (await simon.api('GET', '/me')).displayName === 'Simon G.');
await simon.go('/settings?s=appearance'); await simon.tap('Wald');
check('Farbthema gemerkt', (await simon.api('GET', '/me')).prefs.theme === 'forest');
await simon.tap('English');
check('Oberfläche wechselt auf Englisch', (await simon.text()).includes('Appearance'));
await simon.page.reload({ waitUntil: 'networkidle0' });
check('Sprache bleibt nach dem Neuladen', (await simon.text()).includes('Appearance'));
await simon.tap('Deutsch');
check('und zurück auf Deutsch', (await simon.text()).includes('Darstellung'));
await simon.tap('Gewalt');
check('gemiedener Inhaltshinweis gemerkt', JSON.stringify(await simon.api('GET', '/me')).includes('violence'));
await lena.go('/settings?s=privacy'); await lena.tap('Andere dürfen mein Regal sehen');
check('Regal lässt sich verbergen', (await lena.api('GET', '/me')).shelfVisible === false);
await lena.tap('Andere dürfen mein Regal sehen');
check('und wieder zeigen', (await lena.api('GET', '/me')).shelfVisible === true);
const NEW = 'nochgeheimer1';
await simon.go('/settings?s=account');
await simon.fill('Aktuelles Passwort', PW); await simon.fill('Neues Passwort', NEW); await simon.fill('Wiederholen', 'vertippt123'); await simon.tap('Passwort ändern');
check('vertippte Wiederholung wird gemeldet', (await simon.text()).includes('stimmen nicht überein'));
await simon.fill('Wiederholen', NEW); await simon.tap('Passwort ändern'); await sleep(700);
await simon.api('POST', '/logout'); 
check('neues Passwort gilt', (await simon.api('POST', '/login', { username: 'simon', password: PW })).error && (await simon.api('POST', '/login', { username: 'simon', password: NEW })).ok !== false && (await simon.api('GET', '/me')).id === sid);

// ---------- Import und Export ----------
const csv = path.join(dir, 'goodreads.csv');
fs.writeFileSync(csv, 'Book Id,Title,Author,ISBN,ISBN13,My Rating,Number of Pages,Date Read,Date Added,Bookshelves,Exclusive Shelf,My Review,Owned Copies\n'
  + `1,"Der erste Band (Musterreihe, #1)",Erika Muster,,,4,300,${year}/02/10,${year}/01/01,,read,Schön erzählt,1\n`
  + `2,Der zweite Band,Erika Muster,,,0,320,,${year}/01/02,,to-read,,0\n`
  + `3,"Ein Titel, mit Komma",Karl Beispiel,,,5,210,${year}/03/05,${year}/01/03,,read,,1\n`);
await simon.go('/import'); await simon.upload(csv);
check('Import-Vorschau zählt', (await simon.text()).includes('3 Bücher aus Goodreads'), (await simon.text()).slice(0, 400));
await simon.tap('Alle', 'button'); await simon.tap('Import starten');
await simon.page.waitForFunction(() => document.body.innerText.includes('Import abgeschlossen'), { timeout: 30000 }).catch(() => check('Import wird fertig', false));
const copies = async p => { const r = await p.api('GET', '/copies'); return Array.isArray(r) ? r : r.items; };
let shelf = await copies(simon);
const bookId = t => shelf.find(c => c.book.title === t)?.book.id;
check('gelesene Bücher im Regal, „will ich lesen“ nicht', shelf.length === 2 && !!bookId('Ein Titel, mit Komma'), shelf.map(c => c.book.title).join(' | '));
const wished = await simon.api('GET', '/wishlist');
const b2 = (wished.items ?? wished).find(w => w.book.title === 'Der zweite Band')?.book.id;
check('„will ich lesen“ steht auf der Wunschliste', !!b2, JSON.stringify(wished).slice(0, 200));
const b1 = bookId('Der erste Band'), b3 = bookId('Ein Titel, mit Komma');
await simon.go('/book/' + b1);
check('Bewertung und Rezension übernommen', (await simon.text()).includes('Schön erzählt'));
for (const f of ['goodreads', 'storygraph', 'simple']) check(`Export ${f}`, String(await simon.api('GET', '/me/export.csv?format=' + f)).includes('Der erste Band'));
await simon.go('/settings?s=data');
check('Export-Knöpfe sind da', await simon.page.$$eval('a[download]', a => a.length) === 4);
check('Sicherung enthält alles', JSON.stringify(await simon.api('GET', '/me/export')).includes('Schön erzählt'));

// ---------- Buchseite: Daten, Reihe, Wunschliste, Favorit, Zweitlektüre, Hinweise, Exemplar ----------
await simon.go('/book/' + b2);
await simon.tap('Ins Regal', 'button'); await simon.tap('Speichern');
await simon.tap('Bearbeiten', 'button', '.bookacts'); await simon.fill('Untertitel', 'Es geht weiter'); await simon.fill('Seiten', '333'); await simon.tap('Speichern');
const bk = (await simon.api('GET', '/books/' + b2)).book;
check('Buchdaten bearbeitet', bk.subtitle === 'Es geht weiter' && bk.pages === 333, JSON.stringify(bk).slice(0, 200));
check('Reihe und Seiten kommen aus der Importdatei', await simon.api('GET', '/books/' + b1).then(d => d.book.series === 'Musterreihe' && d.book.pages === 300), JSON.stringify((await simon.api('GET', '/books/' + b1)).book));
for (const [b, i] of [[b2, '2']]) { await simon.go('/book/' + b); await simon.tap('Reihe angeben'); await simon.fill('Name der Reihe', 'Musterreihe'); await simon.fill('Band', i); await simon.tap('Speichern'); }
check('Reihe eingetragen', (await simon.text()).includes('Musterreihe'));
await simon.go('/series');
check('Meine Reihen zählt gelesene Bände', (await simon.text()).includes('Musterreihe') && (await simon.text()).includes('1 von 2 Bänden gelesen'), (await simon.text()).slice(0, 400));
await simon.go('/book/' + b3); await simon.tap('Als Favorit markieren');
check('Favorit gesetzt', (await simon.api('GET', '/books/' + b3)).reading.favorite === true || (await simon.api('GET', '/books/' + b3)).reading.favorite === 1);
await simon.tap('Noch einmal gelesen'); await simon.page.$$eval('[role=dialog] input[type=date]', (l, d) => l.forEach(i => { i.value = d; i.dispatchEvent(new Event('input', { bubbles: true })); }), today); await simon.tap('Speichern');
check('Zweitlektüre eingetragen', (await simon.text()).includes('2. Mal'));
await simon.tap('Hinweis ergänzen'); await simon.tap('Tod'); await simon.tap('Speichern');
check('Inhaltshinweis steht auf der Buchseite', (await simon.text()).includes('Meine Hinweise'));
await simon.tap('Bearbeiten', 'button.icon');
await simon.tap('Hardcover'); await simon.fill('Notiz', 'signiert'); await simon.tap('Speichern');
check('Exemplar geändert', (await copies(simon)).find(c => c.book.id === b3).binding === 'hardcover');
await simon.tap('Weiteres'); await simon.tap('E-Book'); await simon.tap('Speichern');
check('zweites Exemplar als E-Book', JSON.stringify((await simon.api('GET', '/books/' + b3)).copies ?? '').includes('ebook') || (await simon.text()).includes('E-Book'));
const wish = (await simon.api('POST', '/books', { title: 'Nur ein Wunsch', authors: ['Erika Muster'], pages: 100 })).id;
await simon.go('/book/' + wish); await simon.tap('Wunschliste');
await simon.go('/wishlist');
check('steht auf der Wunschliste', (await simon.text()).includes('Nur ein Wunsch'));
await simon.tap('Von der Wunschliste nehmen');
check('und wieder herunter', !JSON.stringify(await simon.api('GET', '/wishlist')).includes('Nur ein Wunsch'));

// ---------- Leseziel, Top 5, Autor*innen, Statistik ----------
await simon.go('/goal'); await simon.tap(`Leseziel für ${year} setzen`); await simon.fill('Bücher', '12'); await simon.tap('Speichern');
check('Leseziel mit Stand', (await simon.text()).includes('von 12 Büchern'), (await simon.text()).slice(0, 300));
await simon.go('/me'); await simon.tap('Top 5');
await simon.page.waitForSelector('[role=dialog]', { timeout: 3000 }).catch(() => {});
await simon.page.$$eval('[role=dialog] button.hit', l => l[0]?.click()); await sleep(300);
await simon.tap('Speichern');
check('Top 5 gespeichert', !await simon.page.$('[role=dialog]') && (await simon.api('GET', '/me/top')).length === 1, JSON.stringify(await simon.api('GET', '/me/top')).slice(0, 200));
await simon.go('/authors'); await simon.fill('Name, z. B.', 'Juli Zeh'); await simon.tap('Folgen', 'form button');
check('Autor*in gefolgt', (await simon.text()).includes('Juli Zeh'));
await simon.tap('Nicht mehr folgen');
check('und nicht mehr', !JSON.stringify((await simon.api('GET', '/authors')).followed ?? '').includes('Juli Zeh'));
await simon.go('/stats');
check('Statistik zeigt gelesene Bücher', /\b3\b/.test(await simon.text()) && !/undefined|NaN/.test(await simon.text()));
for (const u of ['/wrapup', '/share', '/history', '/feed', '/reading', '/imports', '/legal', '/notifications']) { await simon.go(u); const t = await simon.text(); check(`${u} ohne Platzhalter`, t.length > 60 && !/undefined|NaN|\[object|\{[a-z]+\}/.test(t), t.slice(0, 200)); }

// ---------- „Neu in dieser Version“ bei der Glocke ----------
const bell = () => simon.page.$eval('.bell', b => Number(b.innerText.trim() || 0));
const newsOpen = () => simon.page.$eval('details.news', d => d.open);
await simon.go('/settings'); const fresh0 = await bell();
await simon.page.evaluate(() => localStorage.removeItem('bookshelv-news'));
await simon.go('/settings');
check('neues Konto: kein Hinweis auf alte Neuerungen', await bell() === fresh0);
const bodyMe = JSON.stringify({ ...await simon.api('GET', '/me'), createdAt: '2026-01-01 10:00:00' });
const older = r => (r.url().endsWith('/api/me') && r.method() === 'GET' ? r.respond({ status: 200, contentType: 'application/json', body: bodyMe }) : r.continue());
await simon.page.setRequestInterception(true);
simon.page.on('request', older);
await simon.go('/settings');
check('bestehendes Konto: Glocke zählt die Neuerung', await bell() === fresh0 + 1, `${fresh0} → ${await bell()}`);
await simon.go('/notifications');
check('Neuerungen aufgeklappt, Glocke wieder ruhig', await newsOpen() && (await simon.text()).includes('Neu in Version') && await bell() === fresh0);
await simon.page.screenshot({ path: process.env.NEWS_SHOT ?? path.join(dir, 'news.png') });
await simon.go('/notifications');
check('beim nächsten Mal zugeklappt', !await newsOpen());
simon.page.off('request', older); await simon.page.setRequestInterception(false);

// ---------- Leseliste: anlegen, füllen, sortieren, bearbeiten, teilen, löschen ----------
await simon.go('/lists'); await simon.tap('Neue Liste'); await simon.fill('Name', 'Sommer'); await simon.tap('Anlegen', 'button.primary'); await sleep(400);
const list = (await simon.api('GET', '/lists')).find?.(l => l.name === 'Sommer') ?? (await simon.api('GET', '/lists')).mine?.find(l => l.name === 'Sommer');
check('Liste angelegt', !!list);
for (const b of [b1, b3]) { await simon.go('/book/' + b); await simon.tap('Leseliste', 'button'); await simon.tap('Sommer', 'label'); }
await simon.go('/lists/' + list?.id);
const order = async () => (await simon.api('GET', '/lists/' + list?.id)).items.map(i => i.book.id).join();
check('Bücher auf der Liste', await order() === `${b1},${b3}`, await order());
await simon.tap('Liste', 'button'); await simon.tap('Nach unten');
check('Reihenfolge geändert', await order() === `${b3},${b1}`, await order());
await simon.tap('Bearbeiten'); await simon.fill('Name', 'Hochsommer'); await simon.tap('Nur ich'); await simon.tap('Speichern');
const l2 = await simon.api('GET', '/lists/' + list?.id);
check('Liste umbenannt und privat', l2.name === 'Hochsommer' && l2.visibility === 'private');
check('private Liste für andere zu', !!(await lena.api('GET', '/lists/' + list?.id)).error);
await simon.tap('Gemeinsam bearbeiten'); await simon.page.select('[role=dialog] select', String(lid)); await simon.tap('Hinzufügen');
await lena.go('/lists/' + list?.id);
check('Mitglied sieht die Liste', (await lena.text()).includes('Hochsommer'));
await lena.tap('Entfernen');
check('Mitglied darf Bücher entfernen', (await order()).split(',').length === 1);

// ---------- Leihanfrage, Leserunde, Melden und Blockieren ----------
await lena.go('/book/' + b1); await lena.tap('Ausleihen anfragen'); await lena.fill('Nachricht', 'bitte!'); await lena.tap('Anfrage senden');
await simon.go('/loans'); await simon.tap('Anfragen'); await simon.tap('Annehmen'); await simon.tap('Verleihen');
await lena.go('/loans'); await lena.tap('Geliehen');
check('Leihanfrage → bei Lena unter „Geliehen“', (await lena.text()).includes('Der erste Band'));
await lena.tap('Zurückgegeben');
check('Rückgabe beendet den Verleih', (await simon.api('GET', '/loans')).lent.filter(l => !l.returnedAt).length === 0);
await simon.go('/book/' + b2); await simon.tap('Leserunde starten'); await simon.page.$$eval('[role=dialog] .person input', l => l[0]?.click()); await sleep(200); await simon.tap('Mit 1 Person starten'); await sleep(500);
const read = Number(simon.page.url().match(/reads\/(\d+)/)?.[1]) || (await simon.api('GET', '/reads'))[0]?.id;
check('Leserunde angelegt', !!read, simon.page.url());
await lena.go('/reads/' + read); await lena.tap('Mitlesen');
await lena.page.type('textarea', 'Guter Anfang!'); await lena.tap('Posten');
await simon.go('/reads/' + read);
check('Beitrag kommt an', (await simon.text()).includes('Guter Anfang!'));
await simon.go('/people/' + lid); await simon.tap('Profil melden'); await simon.tap('Meldung senden'); await simon.tap('Lena blockieren'); await sleep(400);
check('Melden und blockieren', JSON.stringify(await simon.api('GET', '/me/blocks')).includes('"Lena"') && JSON.stringify(await simon.api('GET', '/admin/reports')).includes('Lena'));
await simon.go('/settings?s=privacy'); await simon.tap('Nicht mehr blockieren');
check('Blockade aufgehoben', !JSON.stringify(await simon.api('GET', '/me/blocks')).includes('"Lena"'));

// ---------- Mehrfachauswahl, Archiv ----------
await simon.go('/library'); await simon.tap('Auswählen'); await simon.tap('Alle', 'button', '.bulkbar'); 
await simon.page.$$eval('button', b => b.filter(x => x.offsetParent && !x.disabled && x.textContent.trim() === 'Gelesen').at(-1)?.click()); await sleep(900);
shelf = await copies(simon);
check('Auswahl als gelesen markiert', (await simon.api('GET', '/books/' + b2)).reading.status === 'read', (await simon.api('GET', '/books/' + b2)).reading.status);
await simon.go('/book/' + b2); await simon.tap('Aus dem Regal entfernen'); await simon.tap('Verkauft'); await simon.tap('Archivieren');
check('archiviert', !(await copies(simon)).some(c => c.book.id === b2));
await simon.go('/book/' + b2); await simon.tap('Zurück ins Regal');
check('aus dem Archiv zurück', (await copies(simon)).some(c => c.book.id === b2));

// ---------- Suche ohne Treffer ----------
await simon.go('/add?tab=search'); await simon.page.type('input[type=search]', 'xyzgibtesnicht'); await simon.page.keyboard.press('Enter'); await sleep(1200);
await simon.page.waitForFunction(() => document.body.innerText.includes('Keine Treffer'), { timeout: 15000 }).catch(() => {});
check('Suche ohne Treffer bietet Handeingabe', (await simon.text()).includes('Keine Treffer') && await simon.tap('Manuell erfassen'));

// ---------- Cover- und Listenansicht: überall derselbe Umschalter, die Wahl bleibt je Bereich ----------
await simon.api('PUT', `/books/${b2}/wishlist`, {});
await simon.api('PUT', `/books/${b2}/series`, { name: 'Ansichtsreihe', index: 2 });
for (const [name, url] of [['Regal', '/library'], ['Wunschliste', '/wishlist'], ['Leseliste', `/lists/${list?.id}`], ['Reihe', '/series?name=Ansichtsreihe'], ['Lesen', '/reading']]) {
  await simon.go(url);
  const look = () => simon.page.evaluate(() => {
    const seg = document.querySelector('main .views'), on = seg?.querySelector('[aria-pressed=true]')?.getAttribute('aria-label');
    const r = seg?.getBoundingClientRect();
    return { on, right: r ? innerWidth - r.right < 60 : false, names: [...(seg?.querySelectorAll('button') ?? [])].map(b => b.getAttribute('aria-label')).slice(0, 2).join(),
      rows: !!document.querySelector('main .rows, main .items, main .vols'), covers: !!document.querySelector('main .covers, main ol.grid'), wide: document.documentElement.scrollWidth > innerWidth };
  });
  const press = async v => { await simon.page.$eval(`main .views [aria-label="${v}"]`, b => b.click()).catch(() => {}); await sleep(200); return look(); };
  let v = await press('Liste');
  check(`${name}: Liste`, v.on === 'Liste' && v.rows && !v.wide && v.names === 'Cover,Liste', JSON.stringify(v));
  v = await press('Cover');
  check(`${name}: Cover`, v.on === 'Cover' && v.covers && !v.rows && !v.wide, JSON.stringify(v));
  v = await press('Liste'); await simon.go(url); v = await look();
  check(`${name}: Wahl bleibt nach dem Neuladen`, v.on === 'Liste' && v.rows, JSON.stringify(v));
}
await simon.go('/library'); await simon.tap('Auswählen');
await simon.page.$eval('main .rows a', a => a.click()); await sleep(200);
check('Auswählen geht auch in der Liste', (await simon.page.$$('main .rows .picked')).length === 1 && simon.page.url().includes('/library'));
await simon.go('/wishlist'); await simon.tap('Von der Wunschliste nehmen');
check('Wunsch aus der Liste entfernen', !JSON.stringify(await simon.api('GET', '/wishlist')).includes('Der zweite Band'));

// ---------- Import rückgängig ----------
await simon.go('/imports'); await simon.tap('Import rückgängig machen'); await sleep(600);
check('Import rückgängig', (await simon.text()).includes('rückgängig'));

// ---------- Admin ----------
await simon.go('/admin');
await simon.page.$$eval('button', b => b.find(x => x.textContent.trim() === 'Sperren')?.click()); await sleep(500);
check('gesperrtes Konto ist sofort draußen', !(await lena.api('GET', '/me')).id);
check('und kommt nicht mehr hinein', !!(await lena.api('POST', '/login', { username: 'lena', password: PW })).error);
await simon.tap('Entsperren'); 
await simon.page.$$eval('button', b => b.filter(x => x.textContent.trim() === 'Passwort zurücksetzen').at(-1)?.click()); await sleep(700);
const fresh = await simon.page.$eval('.pwbox code', d => d.innerText).catch(() => '');
const tmp = fresh.trim();
await lena.api('POST', '/login', { username: 'lena', password: tmp });
check('Einmal-Passwort aus dem Fenster gilt', (await lena.api('GET', '/me')).id === lid, fresh);

// ---------- Konto löschen ----------
await lena.go('/settings?s=account');
await lena.page.$$eval('details', d => d.forEach(x => (x.open = true)));
await lena.fill('Passwort zur Bestätigung', 'falsch'); await lena.tap('Endgültig löschen');
check('Löschen braucht das richtige Passwort', (await lena.api('GET', '/me')).id === lid);
await lena.fill('Passwort zur Bestätigung', tmp); await lena.tap('Endgültig löschen'); await sleep(700);
check('Konto gelöscht', !(await lena.api('GET', '/me')).id && !JSON.stringify(await simon.api('GET', '/admin/users')).includes('"lena"'));

check('keine Fehler im Browser', !errors.length, errors.join(' | '));
await browser.close();
console.log(`Bedienung: ${ok} ok, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
