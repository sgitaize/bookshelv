import { db } from './db.ts';
import { isBlocked } from './friends.ts';
import { pushTo } from './push.ts';
import { plusDays, today } from './day.ts';

/**
 * In-App-Benachrichtigungen (es gibt keine E-Mail-Adressen).
 * Typen: loan_new (dir wurde etwas verliehen), loan_returned (Rückgabe), comment (Kommentar auf deine Review), comment_reply (jemand kommentiert dort, wo du auch kommentiert hast),
 *        invite_accepted (deine Einladung wurde angenommen),
 *        import_done (Hintergrund-Import fertig, Dateiname in actor_label, ref_id = imports.id),
 *        loan_due / loan_overdue (Erinnerung an beide Seiten, je Verleih einmal), wish_available (jemand hat ein Buch von deiner Wunschliste),
 *        list_shared (du wurdest zu einer gemeinsamen Liste hinzugefügt, ref_id = lists.id),
 *        loan_request (jemand möchte ein Exemplar von dir leihen), loan_declined (deine Anfrage wurde abgelehnt); ref_id = loan_requests.id
 *        buddy_invite (du wurdest zu einer Leserunde eingeladen), buddy_post (neuer Beitrag, den du schon lesen darfst); ref_id = buddy_reads.id
 *        friend_request (Freundschaftsanfrage an dich), friend_accepted (deine Anfrage wurde angenommen)
 *        author_new (Neuerscheinung einer Autor*in, der du folgst; actor_label = Autor*in, ref_id = author_releases.id)
 *        report_new (nur Admins: neue Meldung, ref_id = reports.id)
 * Neue Meldungen (report_new) gehen an Admins zusätzlich als Push (Web Push, ntfy, Pushover, Telegram – push.ts/channels.ts).
 */
export type NotificationType = 'loan_new' | 'loan_returned' | 'comment' | 'comment_reply' | 'invite_accepted' | 'loan_due' | 'loan_overdue' | 'wish_available' | 'import_done' | 'list_shared' | 'loan_request' | 'loan_declined' | 'buddy_invite' | 'buddy_post' | 'author_new' | 'friend_request' | 'friend_accepted' | 'report_new';

export function notify(userId: number | null | undefined, type: NotificationType, actorId: number, bookId: number | null = null, refId: number | null = null) {
  if (!userId || userId === actorId) return;
  // Blockierte erreichen einen nicht (Meldungen an Admins gehen immer durch)
  if (type !== 'report_new' && isBlocked(userId, actorId)) return;
  db.prepare('INSERT INTO notifications (user_id, type, actor_id, book_id, ref_id) VALUES (?, ?, ?, ?, ?)').run(userId, type, actorId, bookId, refId);
  if (type === 'report_new') void pushTo(userId);
  // nicht endlos wachsen lassen: pro Nutzer die letzten 200 behalten
  db.prepare(`DELETE FROM notifications WHERE user_id = ? AND id NOT IN (SELECT id FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 200)`).run(userId, userId);
}

/** Auslöser ist eine Person auf einer gekoppelten Instanz (kein lokales Konto) – Name wird mitgespeichert */
export function notifyRemote(userId: number, type: NotificationType, label: string, bookId: number | null = null, refId: number | null = null) {
  db.prepare('INSERT INTO notifications (user_id, type, actor_label, book_id, ref_id) VALUES (?, ?, ?, ?, ?)').run(userId, type, label, bookId, refId);
}

/**
 * Verleih-Erinnerungen: fällig in ≤ 2 Tagen bzw. überfällig. Wird beim Abfragen der Glocke erzeugt (kein Cron nötig),
 * je Verleih, Person und Art nur einmal. ref_id = loans.id, bei Leihgaben von gekoppelten Instanzen -remote_loans.id;
 * hat die andere Seite kein Konto hier, steht ihr Name in actor_label.
 */
export function loanReminders(userId: number) {
  const loans = db.prepare(`
    SELECT * FROM (
      SELECT l.id AS ref, CASE WHEN l.lender_id = :u THEN l.borrower_id ELSE l.lender_id END AS actor,
             CASE WHEN l.lender_id = :u AND l.borrower_id IS NULL THEN COALESCE(ra.display_name, l.borrower_name) END AS label, l.due_at, c.book_id
      FROM loans l JOIN copies c ON c.id = l.copy_id LEFT JOIN remote_actors ra ON ra.id = l.borrower_remote_id
      WHERE l.returned_at IS NULL AND (l.lender_id = :u OR l.borrower_id = :u)
      UNION ALL
      SELECT -rl.id, NULL, ra.display_name, rl.due_at, b.id
      FROM remote_loans rl JOIN remote_actors ra ON ra.id = rl.lender_actor_id LEFT JOIN books b ON b.isbn13 = rl.isbn13
      WHERE rl.returned_at IS NULL AND rl.borrower_id = :u
    ) WHERE due_at IS NOT NULL AND due_at <= :soon
  `).all({ u: userId, soon: plusDays(today(), 2) }) as { ref: number; actor: number | null; label: string | null; due_at: string; book_id: number | null }[];
  const exists = db.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND type = ? AND ref_id = ?');
  const ins = db.prepare('INSERT INTO notifications (user_id, type, actor_id, actor_label, book_id, ref_id) VALUES (?, ?, ?, ?, ?, ?)');
  for (const l of loans) {
    const kind: NotificationType = l.due_at < today() ? 'loan_overdue' : 'loan_due';
    if (!exists.get(userId, kind, l.ref)) ins.run(userId, kind, l.actor, l.label, l.book_id, l.ref);
  }
}
/** Frist geändert oder Verleih gelöscht: alte Erinnerungen weg, damit zur neuen Frist wieder eine kommt */
export const resetReminders = (ref: number) => db.prepare("DELETE FROM notifications WHERE type IN ('loan_due', 'loan_overdue') AND ref_id = ?").run(ref);

/** Neues Exemplar im Freundeskreis → befreundete Personen benachrichtigen, die das Buch auf der Wunschliste haben (nur bei sichtbarem Regal) */
export function wishAvailable(ownerId: number, bookId: number) {
  const owner = db.prepare('SELECT shelf_visible FROM users WHERE id = ?').get(ownerId) as { shelf_visible: number } | undefined;
  if (!owner?.shelf_visible) return;
  for (const w of db.prepare('SELECT w.user_id FROM wishlist w JOIN friends f ON f.user_id = ? AND f.friend_id = w.user_id WHERE w.book_id = ?').all(ownerId, bookId) as { user_id: number }[])
    notify(w.user_id, 'wish_available', ownerId, bookId);
}
