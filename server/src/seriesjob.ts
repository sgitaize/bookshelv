/**
 * Reihen nachträglich prüfen. Beim Import vieler Bücher drosselt die DNB (429): das Buch wird angelegt, die Reihenangabe
 * fehlt aber. Solange `series_checked` leer ist, wird hier nachgesehen – langsam, nacheinander, beim nächsten Lauf weiter.
 * Von Hand gesetzte Reihen (`manual`) und Namen, die in keinem Katalog stehen, bleiben unangetastet.
 */
import { db } from './db.ts';
import { chooseSeries, dnbMarc, editionSeries, k10Marc, olSeries } from './catalog.ts';
import { isPartTitle, isPublisherSeries, parseSeriesLabel, seriesKey, seriesWithSameStart, titlePrefix } from './series.ts';
import { canonicalSeries, siblingSeries, type BookRow } from './routes/books.ts';

/** auch „Infinity falling“ und „Infinity-Reihe“ */
const sameSeries = (a: string, b: string) => { const x = seriesKey(a), y = seriesKey(b); return x === y || x.startsWith(y + ' ') || y.startsWith(x + ' '); };

type Row = BookRow & { series_checked: string | null };
const fold = (s: string) => s.toLocaleLowerCase('de');
const authorsOf = (b: { authors: string }) => JSON.parse(b.authors) as string[];

function save(b: Row, now: Partial<Row>) {
  const keys = (Object.keys(now) as (keyof Row)[]).filter(k => now[k] !== b[k]);
  // nur, was seit dem Lesen niemand geändert hat
  if (keys.length) db.prepare(`UPDATE books SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ? AND series IS ? AND title = ? AND series_checked IS ?`)
    .run(...keys.map(k => now[k] as string | number | null), b.id, b.series, b.title, b.series_checked);
}

/** Ein Buch prüfen; false = kein Katalog hat geantwortet, später noch einmal */
async function check(b: Row): Promise<boolean> {
  const marc = b.isbn13 ? await dnbMarc(b.isbn13).catch(() => null) ?? await k10Marc(b.isbn13).catch(() => null) : null;
  if (b.isbn13 && !marc) return false;
  const ol = b.isbn13 && marc?.series?.index == null ? await olSeries(b.isbn13).catch(() => null) : null;
  const now: Partial<Row> = { series_checked: new Date().toISOString() };
  let title = isPartTitle(b.title) && marc?.part ? marc.part : b.title;
  let authors = authorsOf(b);
  // Rollenreste aus kaputten DNB-Einträgen („Alice Verfasser] Doublier“) und fehlende Autor*innen mehrbändiger Werke
  const broken = (a: string) => a.match(/\s*([^\s\[\]]+)\]\s*/)?.[1];
  const writers = authors.filter(a => !broken(a) || broken(a) === 'Verfasser');
  if (authors.some(broken)) authors = (writers.length ? writers : authors).map(a => a.replace(/\s*[^\s\[\]]+\]\s*/, ' ').trim());
  if (!authors.length && marc?.authors.length) authors = marc.authors;
  // stammt der gespeicherte Name aus einem Katalog, darf er ersetzt werden – sonst hat ihn jemand eingetragen
  const auto = !b.series || [...(marc?.rawSeries ?? []), ...(ol ? [ol.raw, parseSeriesLabel(ol.raw)?.name ?? ''] : [])].some(n => fold(n) === fold(b.series!)) || isPublisherSeries(b.series) || / -- /.test(b.series);
  const found = chooseSeries(title, b.subtitle, marc?.series, ol?.series);
  if (found.series?.index == null && authors[0]) {
    const other = await editionSeries(found.title, authors[0],
      (db.prepare(`SELECT title FROM books WHERE id != ? AND json_extract(authors, '$[0]') = ?`).all(b.id, authors[0]) as { title: string }[]).map(r => r.title));
    if (other === undefined) return false;
    if (other && (!found.series || sameSeries(found.series.name, other.name))) {
      // englische Ausgabe, deutscher Reihenname: lieber der Name, unter dem die anderen Bände schon stehen
      const names = (db.prepare(`SELECT DISTINCT series FROM books WHERE series IS NOT NULL AND id != ? AND json_extract(authors, '$[0]') = ?`).all(b.id, authors[0]) as { series: string }[]).map(r => r.series);
      found.series = { name: found.series?.name ?? seriesWithSameStart(found.title, names) ?? other.name, index: other.index };
    }
  }
  if (auto) {
    title = found.title;
    now.series = canonicalSeries(found.series?.name, authors);
    now.series_index = found.series?.index ?? null;
  } else if (b.series_index == null && found.series && seriesKey(found.series.name) === seriesKey(b.series!)) now.series_index = found.series.index;
  now.title = title;
  now.authors = JSON.stringify(authors);
  save(b, now);
  return true;
}

/** Danach, ohne Netz: Schreibweisen je Reihe zusammenführen und Bücher über ihre Geschwister zuordnen */
export function tidySeries() {
  const rows = db.prepare('SELECT * FROM books').all() as Row[];
  const groups = new Map<string, Row[]>();
  for (const b of rows) if (b.series) for (const a of authorsOf(b).slice(0, 1)) {
    const k = `${a}\u0000${seriesKey(b.series)}`;
    groups.set(k, [...(groups.get(k) ?? []), b]);
  }
  const capitals = (s: string) => [...s].filter(ch => ch !== ch.toLowerCase()).length;
  for (const g of groups.values()) {
    const n = new Map<string, number>();
    // was jemand von Hand geschrieben hat, gewinnt
    for (const b of g) n.set(b.series!, (n.get(b.series!) ?? 0) + (b.series_checked === 'manual' ? 1000 : 1));
    if (n.size < 2) continue;
    const best = [...n].sort((a, b) => b[1] - a[1] || capitals(b[0]) - capitals(a[0]))[0][0];
    for (const b of g) if (b.series !== best && b.series_checked !== 'manual') save(b, { series: best });
  }
  const prefixes = new Map<string, Row[]>();
  for (const b of rows) {
    if (b.series || b.series_checked === 'manual') continue;
    const s = siblingSeries({ id: b.id, title: b.title, subtitle: b.subtitle, authors: authorsOf(b) });
    if (s) save(b, { series: s.name, series_index: s.index });
    else { const p = titlePrefix(b.title), a = authorsOf(b)[0]; if (p && a) prefixes.set(`${a}\u0000${seriesKey(p)}`, [...(prefixes.get(`${a}\u0000${seriesKey(p)}`) ?? []), b]); }
  }
  // „Chosen - Haus aus Asche“ und „Chosen - Träume aus Gold“: zwei verschiedene Bücher mit gleichem Titelanfang sind eine Reihe
  for (const g of prefixes.values()) if (new Set(g.map(b => seriesKey(b.title))).size > 1) for (const b of g) save(b, { series: canonicalSeries(titlePrefix(g[0].title), authorsOf(b)) });
}

// Die DNB drosselt schon bei wenigen Anfragen pro Sekunde (429) und trifft dann auch die normale Buchsuche → gemächlich
const PAUSE = Number(process.env.BOOKSHELV_SERIES_PAUSE_MS) || 3000;

let running = false;
export async function refreshSeries(pauseMs = PAUSE) {
  if (running) return;
  running = true;
  try {
    const books = db.prepare('SELECT * FROM books WHERE series_checked IS NULL ORDER BY id').all() as Row[];
    if (!books.length) return;
    let failed = 0;
    for (const b of books) {
      if (await check(b)) failed = 0;
      // mehrmals hintereinander keine Antwort: gedrosselt oder offline → der nächste Lauf macht weiter
      else if (++failed >= 3) break;
      await new Promise(r => setTimeout(r, failed ? pauseMs * 10 : pauseMs));
    }
    tidySeries();
  } finally { running = false; }
}
