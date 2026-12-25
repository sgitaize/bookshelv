import fs from 'node:fs';
import path from 'node:path';
import { HTTPException } from 'hono/http-exception';
import { db } from '../db.ts';
import { bookUnusedSql } from '../bookrefs.ts';
import { config } from '../config.ts';
import { requireAdmin, hashPassword, randomToken } from '../auth.ts';
import { deleteCoverFile, prunePreviews, dnbGenres } from '../catalog.ts';
import { router, body, int, idParam, notFound } from '../util.ts';
import { anonymizeBorrower } from './loans.ts';
import { purgeAvatar } from './social.ts';
import { retractFederatedReviews } from './reviews.ts';
import { retractRemoteFriends } from './friends.ts';
import { setting, setSetting } from '../federation.ts';

export const adminRoutes = router();

const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;

adminRoutes.get('/stats', c => {
  requireAdmin(c);
  const dbFile = path.join(config.dataDir, 'bookshelv.db');
  const coverBytes = fs.readdirSync(path.join(config.dataDir, 'covers'), { recursive: true, withFileTypes: true })
    .filter(e => e.isFile()).reduce((a, e) => a + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
  return c.json({
    users: count('SELECT COUNT(*) AS n FROM users'),
    books: count('SELECT COUNT(*) AS n FROM books'),
    copies: count('SELECT COUNT(*) AS n FROM copies WHERE removed_at IS NULL'),
    reviews: count('SELECT COUNT(*) AS n FROM reviews'),
    openLoans: count('SELECT COUNT(*) AS n FROM loans WHERE returned_at IS NULL'),
    orphanBooks: count('SELECT COUNT(*) AS n FROM books b WHERE NOT EXISTS (SELECT 1 FROM copies WHERE book_id = b.id) AND NOT EXISTS (SELECT 1 FROM reviews WHERE book_id = b.id)'),
    dbBytes: fs.statSync(dbFile).size,
    coverBytes,
    version: config.version,
    node: process.version
  });
});

adminRoutes.get('/users', c => {
  requireAdmin(c);
  return c.json(db.prepare(`
    SELECT u.id, u.username, u.display_name AS displayName, u.is_admin AS isAdmin, u.disabled, u.created_at AS createdAt, u.avatar IS NOT NULL AS hasAvatar,
           inv.display_name AS invitedBy,
           (SELECT COUNT(*) FROM copies WHERE owner_id = u.id AND removed_at IS NULL) AS copies,
           (SELECT MAX(created_at) FROM sessions WHERE user_id = u.id) AS lastLogin
    FROM users u LEFT JOIN users inv ON inv.id = u.invited_by ORDER BY u.id
  `).all().map(r => ({ ...r, isAdmin: !!r.isAdmin, disabled: !!r.disabled, hasAvatar: !!r.hasAvatar })));
});

adminRoutes.patch('/users/:id', async c => {
  const me = requireAdmin(c);
  const id = idParam(c);
  const b = await body(c);
  if (id === me.id && (b.isAdmin === false || b.disabled === true))
    throw new HTTPException(400, { message: 'Du kannst dich nicht selbst entmachten oder sperren' });
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw notFound('Konto');
  if (typeof b.isAdmin === 'boolean') db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(b.isAdmin ? 1 : 0, id);
  if (typeof b.disabled === 'boolean') {
    db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(b.disabled ? 1 : 0, id);
    if (b.disabled) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }
  return c.json({ ok: true });
});

/** Ohne E-Mail gibt es kein "Passwort vergessen" – der Admin setzt ein Einmal-Passwort und gibt es weiter */
adminRoutes.post('/users/:id/reset-password', async c => {
  requireAdmin(c);
  const id = idParam(c);
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw notFound('Konto');
  const password = randomToken(9);
  db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(await hashPassword(password), id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  return c.json({ password });
});

adminRoutes.delete('/users/:id', c => {
  const me = requireAdmin(c);
  const id = idParam(c);
  if (id === me.id) throw new HTTPException(400, { message: 'Eigenes Konto bitte über die Einstellungen löschen' });
  anonymizeBorrower(id);
  purgeAvatar(id);
  retractFederatedReviews(id);
  retractRemoteFriends(id);
  if (!db.prepare('DELETE FROM users WHERE id = ?').run(id).changes) throw notFound('Konto');
  return c.json({ ok: true });
});

adminRoutes.get('/invites', c => {
  requireAdmin(c);
  return c.json(db.prepare(`
    SELECT i.id, i.token, i.note, i.created_at AS createdAt, i.expires_at AS expiresAt, i.used_at AS usedAt,
           cr.display_name AS createdBy, us.display_name AS usedBy
    FROM invites i JOIN users cr ON cr.id = i.created_by LEFT JOIN users us ON us.id = i.used_by
    ORDER BY i.id DESC LIMIT 200
  `).all());
});

adminRoutes.delete('/stores/:id', c => {
  requireAdmin(c);
  if (!db.prepare('DELETE FROM stores WHERE id = ?').run(idParam(c)).changes) throw notFound('Eintrag');
  return c.json({ ok: true });
});

/** Aufräumen: Katalogeinträge, die niemand nutzt (frisch angelegte bleiben – da ist vielleicht gerade jemand dran), abgelaufene Einladungen, alte Vorschaubilder */
adminRoutes.post('/cleanup', c => {
  requireAdmin(c);
  const orphans = db.prepare(`
    SELECT id, cover FROM books b WHERE b.created_at < datetime('now', '-1 hour') AND ${bookUnusedSql('b.id')}
  `).all() as { id: number; cover: string | null }[];
  for (const o of orphans) {
    db.prepare('DELETE FROM books WHERE id = ?').run(o.id);
    deleteCoverFile(o.cover);
  }
  const invites = db.prepare('DELETE FROM invites WHERE used_by IS NULL AND expires_at <= ?').run(new Date().toISOString()).changes;
  prunePreviews(0);
  db.exec('VACUUM');
  return c.json({ books: orphans.length, invites: Number(invites) });
});

/** Genres für vorhandene Bücher aus dem DNB-MARC-Datensatz nachladen (nacheinander, um die DNB zu schonen) */
adminRoutes.post('/refresh-genres', async c => {
  requireAdmin(c);
  const books = db.prepare('SELECT id, isbn13, subjects FROM books WHERE isbn13 IS NOT NULL').all() as { id: number; isbn13: string; subjects: string }[];
  let updated = 0;
  for (const b of books) {
    const genres = await dnbGenres(b.isbn13);
    if (!genres.length) continue;
    const old = JSON.parse(b.subjects) as string[];
    const merged = [...new Set([...genres, ...old])].slice(0, 15);
    if (JSON.stringify(merged) !== b.subjects) {
      db.prepare('UPDATE books SET subjects = ? WHERE id = ?').run(JSON.stringify(merged), b.id);
      updated++;
    }
  }
  return c.json({ books: books.length, updated });
});

/**
 * Instanz-Angaben für Impressum + Datenschutz: Angaben der betreibenden Person (liegen nur in der DB, nie im Repo)
 * oder ersatzweise ein Link auf ein eigenes Impressum. Daraus erzeugt die App die Seite /legal.
 */
const OPERATOR_FIELDS = { name: 120, org: 120, street: 120, city: 120, email: 200, phone: 60, website: 300, hoster: 200, authority: 300 } as const;
export type Operator = Partial<Record<keyof typeof OPERATOR_FIELDS, string>>;
export function operator(): Operator {
  try { return JSON.parse(setting('operator') ?? '{}') as Operator; } catch { return {}; }
}
/** Registrierung ohne Einladungslink (z. B. für die App); Standard: aus */
export const openRegistration = () => setting('open_registration') === '1';

/**
 * Höchstzahl der Konten (Schutz für kleines Hosting, z. B. Shared Hosting mit Fair-Use-CPU). Gilt für jede neue
 * Registrierung, auch per Einladung; Admins können sie anheben. Standard 200 bzw. BOOKSHELV_MAX_USERS, 0 = unbegrenzt.
 */
export const maxUsers = () => {
  const v = Number(setting('max_users') ?? process.env.BOOKSHELV_MAX_USERS ?? 200);
  return Number.isInteger(v) && v >= 0 ? v : 200;
};
export const userCount = () => (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
export const instanceFull = () => maxUsers() > 0 && userCount() >= maxUsers();
/** Für die Überwachung (healthchecks.io): ok | nearly (ab 90 %) | full – ohne genaue Zahlen nach außen */
export const capacity = (): 'ok' | 'nearly' | 'full' => {
  const max = maxUsers();
  if (!max) return 'ok';
  const n = userCount();
  return n >= max ? 'full' : n >= Math.ceil(max * 0.9) ? 'nearly' : 'ok';
};

const instanceJson = () => ({ imprintUrl: setting('imprint_url') ?? '', operator: operator(), openRegistration: openRegistration(), maxUsers: maxUsers(), users: userCount() });
adminRoutes.get('/instance', c => { requireAdmin(c); return c.json(instanceJson()); });
adminRoutes.patch('/instance', async c => {
  requireAdmin(c);
  const b = await body(c);
  const url = typeof b.imprintUrl === 'string' ? b.imprintUrl.trim() : '';
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw new HTTPException(400, { message: 'Ungültige Adresse' });
  if (typeof b.imprintUrl === 'string') setSetting('imprint_url', url.slice(0, 300));
  if (typeof b.openRegistration === 'boolean') setSetting('open_registration', b.openRegistration ? '1' : '0');
  if (b.maxUsers !== undefined) setSetting('max_users', String(int(b.maxUsers, 0, 100000) ?? 0));
  if (b.operator && typeof b.operator === 'object') {
    const src = b.operator as Record<string, unknown>;
    const next: Operator = {};
    for (const [k, max] of Object.entries(OPERATOR_FIELDS) as [keyof Operator, number][]) {
      const v = typeof src[k] === 'string' ? (src[k] as string).trim().slice(0, max) : '';
      if (v) next[k] = v;
    }
    if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) throw new HTTPException(400, { message: 'Ungültige E-Mail-Adresse' });
    if (next.website && !/^https?:\/\/[^\s]+$/i.test(next.website)) throw new HTTPException(400, { message: 'Ungültige Adresse' });
    setSetting('operator', JSON.stringify(next));
  }
  return c.json(instanceJson());
});
