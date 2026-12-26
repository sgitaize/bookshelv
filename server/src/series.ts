/**
 * Reihen erkennen und vereinheitlichen – reine Funktionen ohne Netz und Datenbank.
 *
 * Kataloge schreiben dieselbe Reihe je Ausgabe anders („Die Luna-Chroniken“, „Luna-Chroniken“, „Wild Hearts“,
 * „Wild-Hearts-Reihe“) und führen Verlagsreihen („Reihe Hanser“, „Rowohlt Rotfuchs“) im selben Feld.
 */
import { lettersOnly } from './util.ts';

export type SeriesInfo = { name: string; index: number | null };

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7,
  eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  erster: 1, zweiter: 2, dritter: 3, vierter: 4, fünfter: 5
};
const WORDS = Object.keys(NUMBER_WORDS).join('|');
const NUM = `\\d+(?:[.,]\\d+)?|${WORDS}`;
const VOL = 'band|bd\\.?|teil|buch|vol\\.?|volume|book|part|nr\\.?|no\\.?';

/** „Band 3“, „2. Teil“, „[1]“, „Volume Three“ → Zahl; Bestellnummern von Verlagsreihen („dtv 21412“) → null */
export function volumeNumber(raw: string | null | undefined): number | null {
  const m = raw?.toLowerCase().match(new RegExp(`(\\d+(?:[.,]\\d+)?)|\\b(${WORDS})\\b`));
  // „Band 1-3“ ist ein Sammelband
  if (!m || /\d\s*[-–]\s*\d/.test(raw!)) return null;
  const n = m[1] ? Number(m[1].replace(',', '.')) : NUMBER_WORDS[m[2]];
  return n <= 60 ? n : null;
}

// ohne ICU (App) kein normalize('NFD') und kein \p{…}
const PLAIN: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd' };
for (const [to, from] of Object.entries({ a: 'äàáâãåā', c: 'çćč', e: 'èéêëēęě', g: 'ğ', i: 'ìíîïīı', n: 'ñńň', o: 'öòóôõōő', r: 'ř', s: 'śšş', t: 'ť', u: 'üùúûūůű', y: 'ýÿ', z: 'źżž' }))
  for (const ch of from) PLAIN[ch] = to;

/** Vergleichsform: ohne Artikel vorn, ohne „Reihe/Serie/Saga …“ hinten, ohne Satzzeichen und Akzente */
export function seriesKey(name: string): string {
  const plain = [...name.toLowerCase()].map(ch => PLAIN[ch] ?? ch).join('').replace(/[\u0300-\u036f'’]/g, '');
  const words = lettersOnly(plain).split(' ');
  while (words.length > 1 && /^(der|die|das|the|a|an)$/.test(words[0])) words.shift();
  while (words.length > 1 && /^(reihe|serie|series|saga|zyklus|cycle|trilogie|trilogy|dilogie|dilogy|duologie|duology|tetralogie|pentalogie|quartett|quartet|werke|romane|novels|books?)$/.test(words.at(-1)!)) words.pop();
  return words.join(' ');
}

const PUBLISHER_SERIES = new RegExp('taschenb|\\btb\\b|bibliothek|biblioteca|\\bedition\\b|klassik|classics|\\bverlag|bücher|\\bbooks\\b|paperback|sachbuch|belletristik|\\bwissen\\b'
  + '|readers? club|book club|leicht lesbar|werkausg|schullekt|hobbit presse|rotfuchs|nickelodeon|näher dran|briefe an die kommenden'
  + '|\\b(rororo|dtv|kiwi|reclams?|suhrkamp|insel|fischer|goldmann|heyne|blanvalet|knaur|ullstein|piper|carlsen|penguin|vintage|picador|virago)\\b'
  + '|^reihe\\b|^(gesammelte|sämtliche|ausgewählte|werke|romane|erzählungen)\\b|^(romane|novels|fiction|roman)$', 'i');

/** Verlagsreihe („Reihe Hanser“, „Leykam: Belletristik“) statt einer Reihe von Geschichten? */
export function isPublisherSeries(name: string, publishers: string[] = []): boolean {
  if (PUBLISHER_SERIES.test(name)) return true;
  const low = name.toLowerCase();
  return publishers.some(p => {
    const pub = p.toLowerCase();
    if (!pub) return false;
    if (pub.includes(low) || low.includes(pub)) return true;
    const first = lettersOnly(pub, false).replace(/^(der|die|das|the|verlag) /, '').split(' ')[0];
    return first.length > 3 && ` ${lettersOnly(low, false)} `.includes(` ${first} `);
  });
}

const COLLECTION = /edition(en)?\b|sammlung|sammelwerk|library|masterworks|programmheft|^alle bücher|gesammelt|wissen$|edicija|collection|hörb[uü]ch|^(leben|erzählung|roman|literarisches gold)$/i;

const named = (name: string) => /(reihe|serie|series|saga|trilog(ie|y)|dilog(ie|y)|duolog(ie|y)|chroni(k|ken|cles))\s*["“”«»]?\s*$/i.test(name);

/** Reihenangabe eines Katalogs in Name und Band zerlegen, auch „Band ... der Fallen Grace-Dilogie“ und „Harry Potter #1“ */
export function parseSeriesLabel(raw: string, volume?: string | null): SeriesInfo | null {
  let name = raw.replace(/\s+/g, ' ').trim();
  let index = volumeNumber(volume);
  if (volume && index == null && /\d{2}/.test(volume)) return null; // Bestellnummer
  const front = name.match(new RegExp(`^(?:der |das |the )?(?:(?:${VOL})\\s*(\\.\\.\\.|…|${NUM})|(\\d+)\\.?\\s*(?:${VOL}))\\s+(?:der|des|von|aus der|of the|of|in the)\\s+(.+)$`, 'i'));
  if (front) { name = front[3]; index ??= volumeNumber(front[1] ?? front[2]); }
  else if (volume == null) {
    const back = name.match(new RegExp(`^(.*?)[\\s,;:(–-]*(?:(?:#|\\b(?:${VOL}))\\s*(${NUM})|\\s(\\d+(?:[.,]\\d+)?)|\\((\\d+)\\))\\)?\\s*$`, 'i'));
    if (back?.[1]) {
      const n = back[2] ?? back[3] ?? back[4];
      index = volumeNumber(n);
      if (index == null) return null;
      name = back[1];
    }
  }
  name = name.replace(/[\s,;:(.\-–]+$/, '').replace(/^serie:\s*/i, '').trim();
  if (!name || name.length > 120 || / -- /.test(name)) return null;
  return { name, index };
}

export type SeriesField = { tag: '800' | '830' | '490'; name: string | undefined; volume: string | undefined };

/**
 * Beste Reihe aus den MARC-Feldern: 800 (Reihe einer Person) ist immer eine echte Reihe. 830/490 enthalten auch Verlagsreihen –
 * ohne Bandnummer zählen sie nur, wenn der Name selbst „…-Reihe/-Saga/-Trilogie“ sagt.
 */
export function pickSeries(fields: SeriesField[], publishers: string[]): SeriesInfo | null {
  for (const tag of ['800', '830', '490'] as const) for (const f of fields) {
    if (f.tag !== tag || !f.name) continue;
    const s = parseSeriesLabel(f.name, f.volume);
    if (!s || isPublisherSeries(s.name, tag === '800' ? [] : publishers)) continue;
    if (tag !== '800' && s.index == null && !named(s.name)) continue;
    return s;
  }
  return null;
}

/** Reihe, die im Titel oder Untertitel steht: „X (Y, #1)“, „Heartstopper, Volume 4“, „X: Book Three of the Y Trilogy“, „Y 3: X“ */
export function seriesFromTitle(title: string, subtitle: string | null = null): { title: string; series: SeriesInfo } | null {
  const ok = (name: string, index: number | null, rest: string) => {
    const n = name.replace(/^[\s"„“(]+|[\s,;:"“)]+$/g, '');
    return index != null && seriesKey(n).length > 1 && !isPublisherSeries(n) && rest.trim() ? { title: rest.trim(), series: { name: n, index } } : null;
  };
  let m = title.match(new RegExp(`^(.+?)\\s*\\(([^()]*?[^()\\s,#])[\\s,;]*(?:#|\\b(?:${VOL})|\\s)\\s*(${NUM})\\)\\s*$`, 'i'));
  if (m) return ok(m[2], volumeNumber(m[3]), m[1]);
  const of = new RegExp(`(?:^|[:–(-]\\s*)(?:the |der |das )?(?:(?:${VOL})\\s+(${NUM})|(${NUM})\\.?\\s+(?:${VOL}))\\s+(?:of the|of|in the|der|des|aus der)\\s+([^:()|]+?)\\)?\\s*$`, 'i');
  m = title.match(of);
  if (m?.index) return ok(m[3], volumeNumber(m[1] ?? m[2]), title.slice(0, m.index));
  m = subtitle?.match(of) ?? null;
  if (m) return ok(m[3], volumeNumber(m[1] ?? m[2]), title);
  m = title.match(new RegExp(`^(.+?(?:reihe|serie|saga|trilogie|chroniken|chronicles|series))\\s+(?:(?:${VOL})\\s*)?(\\d+)\\s*[:–-]\\s*([^\\d\\s].*)$`, 'i'));
  if (m) return ok(m[1], volumeNumber(m[2]), m[3]);
  m = title.match(new RegExp(`^(.+?)[\\s,:–-]+(?:volume|vol\\.?|band|bd\\.)\\s*(${NUM})\\s*$`, 'i'));
  if (m) return ok(m[1], volumeNumber(m[2]), title);
  return null;
}

/** Mehrbändiges Werk (MARC 245 $a/$n/$p): der Bandtitel wird Titel, das Gesamtwerk die Reihe */
export function partTitle(work: string | undefined, number: string | undefined, part: string | undefined): { title: string; series: SeriesInfo | null } | null {
  if (!work || !(number || part)) return null;
  const index = volumeNumber(number);
  if (part) return { title: part, series: isPublisherSeries(work) ? null : { name: work, index } };
  // „Kirschroter Sommer. Bd. 1“: der eigentliche Titel steht im Gesamtwerk, einen Reihennamen gibt es nicht
  return named(work) ? { title: index == null ? work : `${work}, Band ${index}`, series: { name: work, index } } : { title: work, series: null };
}

/** „Bd. 2“, „Bd. 1. Seide und Schwert“, „[1.] …“, „[Hauptw.].“ – so nennt die DNB im einfachen Format Teile mehrbändiger Werke */
export const isPartTitle = (title: string) => /^\s*(\[[^\]]{1,12}\]|bd\.|band \d|teil \d)/i.test(title);

export type Sibling = { title: string; author: string | undefined; series: string; index: number | null };

/** Reihe über andere Bücher derselben Person: der Titel beginnt mit (oder ist) dem Namen einer bekannten Reihe */
export function seriesFromSiblings(title: string, author: string | undefined, known: Sibling[]): SeriesInfo | null {
  if (!author) return null;
  const mine = known.filter(k => k.author === author);
  const tk = seriesKey(title);
  const hit = mine.filter(k => { const s = seriesKey(k.series); return s.length > 3 && (tk === s || tk.startsWith(s + ' ')); })
    .sort((a, b) => b.series.length - a.series.length)[0];
  if (!hit) return null;
  const same = mine.filter(k => k.series === hit.series);
  // heißt das Buch wie die Reihe und gibt es schon spätere Bände, ist es Band 1
  const first = tk === seriesKey(hit.series) && !same.some(k => k.index === 1) && same.some(k => (k.index ?? 0) > 1);
  return { name: hit.series, index: first ? 1 : volumeNumber(title.slice(title.length - 14).match(new RegExp(`(?:${VOL})\\s*(${NUM})\\s*$`, 'i'))?.[1]) };
}

/** Haupttitel ohne Zusatz: „Jade War - Magie ist Macht“ → „Jade War“ */
export const mainTitle = (title: string) => title.replace(/\s*[([].*$/, '').split(/\s+[-–|:]\s+|:\s+/)[0].trim() || title;

/**
 * Aus mehreren Ausgaben die Reihe wählen, die am häufigsten mit Band genannt wird; nur Ausgaben mit diesem Titel zählen.
 * `others`: Titel anderer Bücher derselben Person – heißt eins davon wie die Reihe, stützt das eine einzelne Angabe.
 */
export function voteSeries(title: string, author: string, editions: { title: string; series: SeriesInfo; sure: boolean }[], others: string[] = []): SeriesInfo | null {
  const mine = seriesKey(mainTitle(title)), full = seriesKey(title);
  type Vote = { key: string; name: string; index: number; exact: boolean; backed: boolean };
  const votes: Vote[] = [];
  for (const e of editions) {
    const { name, index } = e.series, key = seriesKey(name);
    if (index == null || index < 1 || index > 30 || /graphic novel|hörspiel|kalender/i.test(`${e.title} ${name}`)) continue;
    // Sammlungen, in denen Klassiker nummeriert stehen („Premium Editionen 4“, „Der Club, die Sammlung 8“), und der Name der Person
    if (COLLECTION.test(name) || key === seriesKey(author)) continue;
    const parts = e.title.replace(/\s*\([^)]*\)/g, '').split(/\s+[-–|:]\s+|[:.]\s+/).map(seriesKey).filter(Boolean);
    // heißt die Reihe wie ein Band („Die sechs Kraniche 2: Der Schwur …“), zählt der Rest des Titels
    if (parts.length > 1 && (parts[0] === `${key} ${index}` || parts[0] === key)) parts.shift();
    const rest = parts.filter(p => p !== mine && !p.startsWith(key));
    if (seriesKey(e.title) !== full) {
      if (!parts.includes(mine)) continue;
      // „Legendborn – Der letzte Kampf“ ist nicht „Legendborn – Das geheime Erbe“
      if (full !== mine && rest.length && !rest.some(p => full.includes(p))) continue;
    }
    // eine einzelne Angabe genügt nur, wenn sie zur Person gehört (MARC 800) oder klar nach Reihe klingt
    const backed = e.sure || named(name) || seriesKey(e.title).includes(`${key} ${index}`) || mine === key || others.some(o => seriesKey(o) === key);
    votes.push({ key, name, index, exact: !rest.length || seriesKey(e.title) === full, backed });
  }
  const pool = votes.some(v => v.exact) ? votes.filter(v => v.exact) : votes;
  // nur Ausgaben mit fremdem Zusatz, und die widersprechen sich beim Band
  if (pool.length && !pool[0].exact && pool.some(v => v.key === pool[0].key && v.index !== pool[0].index)) return null;
  const groups = new Map<string, Vote[]>();
  for (const v of pool) groups.set(`${v.key} ${v.index}`, [...(groups.get(`${v.key} ${v.index}`) ?? []), v]);
  const best = [...groups.values()].filter(g => g.length > 1 || g[0].backed).sort((a, b) => b.length - a.length)[0];
  if (!best) return null;
  const names = new Map<string, number>();
  for (const v of best) names.set(v.name, (names.get(v.name) ?? 0) + 1);
  return { name: [...names].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0], index: best[0].index };
}

/** „ein Märchen von der Scheibenwelt“, „ein Roman aus Zamonien“: der Untertitel nennt eine bekannte Reihe derselben Person */
export function seriesFromSubtitle(subtitle: string | null, names: string[]): string | null {
  const text = ` ${seriesKey(subtitle ?? '')} `;
  return names.find(n => { const k = seriesKey(n); return k.length > 5 && (text.includes(` aus ${k} `) || text.includes(` von der ${k} `) || text.includes(` ${k} roman `)); }) ?? null;
}

/** Beginnt der Titel wie eine Reihe derselben Person („A Court of Wings and Ruin“ – „A Court of Thorns and Roses“)? */
export function seriesWithSameStart(title: string, names: string[]): string | null {
  const start = (x: string) => seriesKey(x).split(' ').slice(0, 2).join(' ');
  const t = start(title);
  return t.length > 7 && t.includes(' ') ? names.find(n => start(n) === t) ?? null : null;
}

/** „Diamond Empress - one heist“ → „Diamond Empress“: gemeinsamer Titelanfang vor einem Gedankenstrich */
export const titlePrefix = (title: string) => title.match(/^(.{4,60}?)\s+[-–]\s+\S/)?.[1].trim() ?? null;
