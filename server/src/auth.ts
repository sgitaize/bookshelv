import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { db } from './db.ts';
import { config } from './config.ts';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;
// N=2^15, p=3 (OWASP-Empfehlung): 32 MB pro Hash, bleibt damit auch auf kleinen Servern bezahlbar
const SCRYPT = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const COOKIE = 'bs_session';

export type User = {
  id: number;
  username: string;
  display_name: string;
  is_admin: number;
  shelf_visible: number;
  avatar: string | null;
  prefs: string;
  created_at: string;
};

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(pw, salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [algo, N, r, p, salt, hash] = stored.split('$');
  if (algo !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(pw, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem
  });
  return crypto.timingSafeEqual(expected, actual);
}

/** Hash mit älteren (schwächeren) Einstellungen? Dann beim nächsten Anmelden erneuern */
export const needsRehash = (stored: string) => !stored.startsWith(`scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$`);

let dummy: Promise<string> | null = null;
/** Genauso lange rechnen wie bei einem echten Konto – sonst verrät die Antwortzeit, welche Anmeldenamen es gibt */
export async function wastePasswordCheck(pw: string): Promise<false> {
  await verifyPassword(pw, await (dummy ??= hashPassword(randomToken())));
  return false;
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function validateCredentials(username: unknown, password: unknown): { username: string; password: string } {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9._-]{3,32}$/.test(username))
    throw new HTTPException(400, { message: 'Anmeldename: 3–32 Zeichen, nur Buchstaben, Ziffern, . _ -' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 200)
    throw new HTTPException(400, { message: 'Passwort: mindestens 8 Zeichen' });
  return { username, password };
}

export function startSession(c: Context, userId: number) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + config.sessionDays * 86400_000);
  db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires.toISOString());
  sendCookie(c, token, expires);
}

const sendCookie = (c: Context, token: string, expires: Date) =>
  setCookie(c, COOKIE, token, {
    httpOnly: true, secure: config.secureCookies, sameSite: 'Lax', path: '/', expires
  });

export function endSession(c: Context) {
  const token = getCookie(c, COOKIE);
  if (token) db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
  deleteCookie(c, COOKIE, { path: '/' });
}

/** Hängt den eingeloggten Nutzer (oder null) an den Kontext. */
export const loadUser: MiddlewareHandler = async (c, next) => {
  const token = getCookie(c, COOKIE);
  let user: User | null = null;
  if (config.local) {
    const app = getCookie(c, 'bs_app') ?? c.req.header('x-bookshelv-app') ?? '';
    if (config.appToken && app.length === config.appToken.length && crypto.timingSafeEqual(Buffer.from(app), Buffer.from(config.appToken)))
      user = localUser();
  } else if (token) {
    user = (db.prepare(`
      SELECT u.id, u.username, u.display_name, u.is_admin, u.shelf_visible, u.avatar, u.prefs, u.created_at, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ? AND u.disabled = 0
    `).get(sha256(token), new Date().toISOString()) as (User & { expires_at?: string }) | undefined) ?? null;
    // Wer die App nutzt, bleibt angemeldet: läuft die Sitzung in weniger als der halben Zeit ab, verlängern
    if (user) {
      const { expires_at } = user as { expires_at?: string };
      delete (user as { expires_at?: string }).expires_at;
      if (Date.parse(expires_at!) - Date.now() < config.sessionDays * 43200_000) {
        const expires = new Date(Date.now() + config.sessionDays * 86400_000);
        db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(expires.toISOString(), sha256(token));
        sendCookie(c, token, expires);
      }
    }
  }
  c.set('user', user);
  await next();
};

const USER_COLUMNS = 'id, username, display_name, is_admin, shelf_visible, avatar, prefs, created_at';

/** Lokal-Modus: die eine Person auf dem Gerät (wird beim ersten Start angelegt) */
export function localUser(): User {
  const u = db.prepare(`SELECT ${USER_COLUMNS} FROM users ORDER BY id LIMIT 1`).get() as User | undefined;
  if (u) return u;
  // kein Passwort: Anmeldung gibt es lokal nicht ("!" passt zu keinem scrypt-Hash)
  db.prepare("INSERT INTO users (username, display_name, pw_hash, is_admin) VALUES ('me', ?, '!', 1)").run(process.env.BOOKSHELV_LOCAL_NAME || ''); // ohne Namen: die Oberfläche lässt ihn einfach weg
  return localUser();
}

export function requireUser(c: Context): User {
  const user = c.get('user') as User | null;
  if (!user) throw new HTTPException(401, { message: 'Nicht angemeldet' });
  return user;
}

export function requireAdmin(c: Context): User {
  const user = requireUser(c);
  if (!user.is_admin) throw new HTTPException(403, { message: 'Nur für Admins' });
  return user;
}

/**
 * Einfache Bremse gegen Passwort-Raten (pro Prozess; reicht für einen Freundeskreis): je Adresse und Konto 5 Versuche,
 * je Konto über alle Adressen 30, je Adresse über alle Konten 50 (ein Passwort an vielen Konten probieren), jeweils bis 5 Minuten nach dem letzten Fehlversuch.
 * Gezählt wird vor der Passwortprüfung – sonst rutschen gleichzeitige Versuche durch.
 */
const WINDOW = 5 * 60_000;
const attempts = new Map<string, { count: number; until: number }>();
/** Versuch anmelden; zurück kommt, was bei richtigem Passwort aufzurufen ist */
export function countLoginAttempt(ip: string, username: string): () => void {
  const now = Date.now(), name = username.toLowerCase().slice(0, 64);
  if (attempts.size > 5000) for (const [k, a] of attempts) if (a.until <= now) attempts.delete(k);
  const keys = [[`${ip}|${name}`, 5], [`|${name}`, 30], [`${ip}|`, 50]] as const;
  const cur = keys.map(([k]) => { const a = attempts.get(k); return a && a.until > now ? a.count : 0; });
  if (keys.some(([, max], i) => cur[i] >= max))
    throw new HTTPException(429, { message: 'Zu viele Fehlversuche – bitte in ein paar Minuten erneut versuchen' });
  keys.forEach(([k], i) => attempts.set(k, { count: cur[i] + 1, until: now + WINDOW }));
  return () => {
    attempts.delete(keys[0][0]);
    // je Konto und je Adresse nur den eigenen Versuch zurücknehmen: eine richtige Anmeldung setzt fremdes Raten nicht zurück
    for (const [k] of keys.slice(1)) {
      const a = attempts.get(k);
      if (a && --a.count <= 0) attempts.delete(k);
    }
  };
}

export function purgeExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}
