import fs from 'node:fs';
import path from 'node:path';
import { HTTPException } from 'hono/http-exception';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { config } from './config.ts';
import { loadUser } from './auth.ts';
import { coverPath } from './catalog.ts';
import { authRoutes } from './routes/auth.ts';
import { bookRoutes } from './routes/books.ts';
import { readingRoutes } from './routes/reading.ts';
import { reviewRoutes } from './routes/reviews.ts';
import { loanRoutes } from './routes/loans.ts';
import { historyRoutes } from './routes/history.ts';
import { socialRoutes } from './routes/social.ts';
import { federationRoutes } from './routes/federation.ts';
import { extraRoutes } from './routes/extras.ts';
import { statsRoutes } from './routes/stats.ts';
import { listRoutes } from './routes/lists.ts';
import { readRoutes } from './routes/reads.ts';
import { authorRoutes } from './routes/authors.ts';
import { exportRoutes } from './routes/export.ts';
import { adminRoutes } from './routes/admin.ts';
import { friendRoutes } from './routes/friends.ts';
import { rereadRoutes } from './routes/rereads.ts';
import { contentNoteRoutes } from './routes/contentnotes.ts';
import { moderationRoutes } from './routes/moderation.ts';
import { channelRoutes } from './routes/channels.ts';
import { router } from './util.ts';
import { translate } from './i18n.ts';
import { localGuard } from './local.ts';
import { withToday } from './day.ts';

export const app = router();

app.use(secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    connectSrc: ["'self'"],
    workerSrc: ["'self'", 'blob:'],
    frameAncestors: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"]
  },
  permissionsPolicy: { camera: ['self'], microphone: [], geolocation: [] },
  crossOriginEmbedderPolicy: false
}));
app.use('/api/*', csrf());
app.use('/api/*', loadUser);
/**
 * Größte Anfrage: ohne Anmeldung klein, mit Anmeldung so viel, wie Bilder brauchen; Importe bringen ganze Bibliotheken
 * samt Covern mit. Ohne Grenze könnte jede*r den Speicher füllen (nicht jede Instanz hat einen Proxy davor, der begrenzt).
 */
const MB = 1024 * 1024;
const limitTo = (maxSize: number) => bodyLimit({ maxSize, onError: c => c.json({ error: translate('Zu groß', c.req.header('x-lang')) }, 413) });
const small = limitTo(64 * 1024), fed = limitTo(256 * 1024), normal = limitTo(4 * MB), large = limitTo(64 * MB);
app.use('/api/*', (c, next) => {
  const p = c.req.path;
  if (/^\/api\/(login|register|setup|logout)$/.test(p)) return small(c, next);
  if (p.startsWith('/api/fed/')) return fed(c, next);
  return c.get('user') && p.startsWith('/api/imports') ? large(c, next) : c.get('user') ? normal(c, next) : small(c, next);
});
app.use('/api/*', withToday);
app.use('/api/*', localGuard);

app.route('/api', authRoutes);
app.route('/api', bookRoutes);
app.route('/api', readingRoutes);
app.route('/api', reviewRoutes);
app.route('/api', loanRoutes);
app.route('/api', historyRoutes);
app.route('/api', socialRoutes);
app.route('/api', federationRoutes);
app.route('/api', extraRoutes);
app.route('/api', statsRoutes);
app.route('/api', listRoutes);
app.route('/api', readRoutes);
app.route('/api', authorRoutes);
app.route('/api', exportRoutes);
app.route('/api', friendRoutes);
app.route('/api', rereadRoutes);
app.route('/api', contentNoteRoutes);
app.route('/api', moderationRoutes);
app.route('/api', channelRoutes);
app.route('/api/admin', adminRoutes);
app.all('/api/*', c => c.json({ error: translate('Unbekannter Endpunkt', c.req.header('x-lang')) }, 404));

app.onError((err, c) => {
  const lang = c.req.header('x-lang');
  if (err instanceof HTTPException) return c.json({ error: translate(err.message, lang) }, err.status);
  console.error(err);
  return c.json({ error: translate('Interner Fehler', lang) }, 500);
});

// ---------- Apps ----------

/**
 * Passwort-AutoFill in der iOS-App (webcredentials): verknüpft gespeicherte Zugangsdaten dieser Instanz mit der App.
 * Standard ist die offizielle App; eigene Builds über BOOKSHELV_APPLE_APP_IDS (TEAMID.bundle.id, Komma-getrennt).
 */
const appleAppIds = (process.env.BOOKSHELV_APPLE_APP_IDS ?? 'V7GQKCH73F.de.sgitaize.bookshelv').split(',').map(s => s.trim()).filter(Boolean);
app.get('/.well-known/apple-app-site-association', c => c.json({ webcredentials: { apps: appleAppIds } }));

/**
 * Dasselbe für Android (Digital Asset Links): Passwort-AutoFill der Android-App für diese Instanz.
 * Standard ist der Release-Schlüssel der Download-APK; bei Google Play kommt der Schlüssel von Play App Signing dazu
 * (Play Console → App-Integrität). Eigene Builds/Schlüssel: BOOKSHELV_ANDROID_CERTS (SHA-256, Komma-getrennt),
 * Paketname: BOOKSHELV_ANDROID_PACKAGE.
 */
const androidPackage = process.env.BOOKSHELV_ANDROID_PACKAGE ?? 'de.sgitaize.bookshelv';
const androidCerts = (process.env.BOOKSHELV_ANDROID_CERTS ?? '62:9F:3E:BD:C6:4E:C0:02:85:F7:6A:22:A3:B7:C1:FA:3E:8A:50:35:3F:46:18:A8:98:56:90:96:77:EC:22:C9')
  .split(',').map(s => s.trim().toUpperCase()).filter(s => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
app.get('/.well-known/assetlinks.json', c => c.json(androidCerts.length ? [{
  relation: ['delegate_permission/common.get_login_creds'],
  target: { namespace: 'android_app', package_name: androidPackage, sha256_cert_fingerprints: androidCerts }
}] : []));

// ---------- Cover & Frontend ----------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain'
};

function sendFile(file: string, cache: string) {
  return new Response(fs.readFileSync(file), {
    headers: { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': cache }
  });
}

app.get('/covers/:name', c => {
  const file = coverPath(c.req.param('name'));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return c.body(null, 404);
  // Dateinamen enthalten einen Zufallsanteil → dürfen ewig gecacht werden
  return sendFile(file, 'public, max-age=31536000, immutable');
});

app.get('*', c => {
  let wanted: string;
  try { wanted = decodeURIComponent(c.req.path); } catch { return c.text('Bad Request', 400); }
  const rel = path.normalize(wanted).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(config.publicDir, rel);
  if (!wanted.includes('\0') && file.startsWith(config.publicDir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    const immutable = rel.startsWith('/assets/');
    return sendFile(file, immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  }
  // SPA: alle anderen Pfade liefern die App, der Client-Router übernimmt
  const index = path.join(config.publicDir, 'index.html');
  if (fs.existsSync(index)) return sendFile(index, 'no-cache');
  return c.text('bookshelv: Frontend nicht gebaut (npm run build)', 503);
});
