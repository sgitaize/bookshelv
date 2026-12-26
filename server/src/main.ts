import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { app } from './app.ts';
import { config } from './config.ts';
import { ensureSetupToken } from './routes/auth.ts';
import { purgeExpiredSessions, localUser } from './auth.ts';
import { prunePreviews } from './catalog.ts';
import { deliver, setSetting } from './federation.ts';
import { db } from './db.ts';
import { fetchCover, deleteCoverFile } from './catalog.ts';
import { kickImports } from './routes/extras.ts';
import { refreshSeries } from './seriesjob.ts';
import { checkAuthors } from './routes/authors.ts';
import { snapshot } from './snapshot.ts';

/**
 * Betrieb ohne Admin-Login (z. B. Shared Hosting ohne Shell-Werkzeuge): data/apply-settings.json, etwa
 * {"open_registration": "1", "max_users": "200"}, wird beim Start übernommen und danach gelöscht.
 * Nur diese Schlüssel; wer an den Datenordner kommt, kann ohnehin alles.
 */
const applyFile = path.join(config.dataDir, 'apply-settings.json');
if (fs.existsSync(applyFile)) {
  try {
    const wanted = JSON.parse(fs.readFileSync(applyFile, 'utf8')) as Record<string, unknown>;
    for (const key of ['open_registration', 'max_users'])
      if (typeof wanted[key] === 'string' && /^\d{1,6}$/.test(wanted[key] as string)) setSetting(key, wanted[key] as string);
    console.log('apply-settings.json übernommen');
  } catch (e) { console.error('apply-settings.json', e); }
  fs.rmSync(applyFile, { force: true });
}

// Lokal-Modus (App): die eine Person gleich anlegen, keine Ersteinrichtung, keine Föderation
if (config.local) localUser();
else ensureSetupToken();
purgeExpiredSessions();
prunePreviews();
setInterval(() => { purgeExpiredSessions(); prunePreviews(); }, 6 * 3600_000).unref();
// Föderation: Warteschlange regelmäßig abarbeiten
if (!config.local) setInterval(() => { deliver().catch(() => {}); }, 60_000).unref();
// Importe im Hintergrund: nach einem Neustart weitermachen, und zur Sicherheit jede Minute anstoßen
kickImports();
setInterval(kickImports, 60_000).unref();
// Datenbank-Kopie fürs externe Backup: beim Start (falls älter als 1 h) und stündlich
snapshot(3600_000);
setInterval(() => snapshot(), 3600_000).unref();

/**
 * Einmalig (je Version des Flags): Bücher ohne Cover erneut versuchen – früher wurde nur unter der ISBN gesucht,
 * inzwischen auch am Open-Library-Werk. Läuft im Hintergrund, nacheinander, damit die Dienste nicht überlastet werden.
 */
async function repairMissingCovers() {
  const flag = 'covers_repaired_v1';
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(flag)) return;
  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, datetime('now'))").run(flag);
  const books = db.prepare('SELECT id, isbn13 FROM books WHERE cover IS NULL AND isbn13 IS NOT NULL LIMIT 500').all() as { id: number; isbn13: string }[];
  for (const b of books) {
    const name = await fetchCover({ isbn: b.isbn13 }).catch(() => null);
    if (name && !db.prepare('UPDATE books SET cover = ? WHERE id = ? AND cover IS NULL').run(name, b.id).changes) deleteCoverFile(name);
  }
}
setTimeout(() => { repairMissingCovers().catch(e => console.error('Cover-Nachladen:', e)); }, 5000).unref();

// Neuerscheinungen gefolgter Autor*innen: kurz nach dem Start und alle 6 Stunden (je Person höchstens täglich)
if (!process.env.BOOKSHELV_NO_BACKFILL) {
  setTimeout(() => { checkAuthors().catch(() => {}); }, 60_000).unref();
  setInterval(() => { checkAuthors().catch(() => {}); }, 6 * 3600_000).unref();
}
// Reihen: Bücher prüfen, bei denen der Katalog beim Anlegen nicht geantwortet hat (und einmal den ganzen Bestand)
if (!process.env.BOOKSHELV_NO_BACKFILL) {
  const run = () => { refreshSeries().catch(e => console.error('Reihen-Nachladen:', e)); };
  setTimeout(run, Number(process.env.BOOKSHELV_SERIES_DELAY_MS) || 15000).unref();
  setInterval(run, 30 * 60_000).unref();
}

export const server = http.createServer(getRequestListener(app.fetch));

// Unter Plesk/Passenger wird nicht auf einen Port gehört, sondern auf den von Passenger vergebenen Socket
declare const PhusionPassenger: unknown;
const passenger = typeof PhusionPassenger !== 'undefined';
const started = () => {
  console.log(`bookshelv ${config.version} läuft ${passenger ? 'unter Passenger' : `auf http://localhost:${config.port}`} (Node ${process.version}, Daten: ${config.dataDir})`);
};
if (passenger) server.listen('passenger', started);
else server.listen(config.port, config.host, started);
