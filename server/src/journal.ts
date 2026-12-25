/**
 * Import-Journal: Vor jeder Änderung durch einen Import wird der bisherige Zustand der Zeile gemerkt
 * (nur beim ersten Mal je Import). Rückgängig spielt die Einträge rückwärts ab: neue Zeilen löschen,
 * geänderte zurücksetzen. Bücher im Katalog werden nur gelöscht, wenn niemand sonst sie nutzt.
 */
import { db, tx } from './db.ts';
import { deleteCoverFile } from './catalog.ts';
import { bookUnusedSql } from './bookrefs.ts';

// Tabellen und ihre Schlüsselspalten – nur diese darf das Journal anfassen
const KEYS = {
  books: ['id'],
  copies: ['id'],
  user_books: ['user_id', 'book_id'],
  reviews: ['id'],
  wishlist: ['user_id', 'book_id'],
  lists: ['id'],
  list_items: ['list_id', 'book_id'],
  // Zusammenführen aus der App (Lokal-Bibliothek → Konto)
  loans: ['id'],
  user_book_lang: ['user_id', 'book_id'],
  author_follows: ['user_id', 'author'],
  rereads: ['id'],
  content_notes: ['user_id', 'book_id'],
  reading_goals: ['user_id', 'year']
} as const;
export type Tbl = keyof typeof KEYS;
type Key = Record<string, number | string>;

const where = (tbl: Tbl) => KEYS[tbl].map(k => `${k} = :${k}`).join(' AND ');
const keyOf = (tbl: Tbl, key: Key) => JSON.stringify(Object.fromEntries(KEYS[tbl].map(k => [k, key[k]])));

/** Zustand vor einer Änderung merken (bestehende Zeile) – vor UPDATE/DELETE aufrufen */
export function before(importId: number | null, tbl: Tbl, key: Key) {
  if (!importId) return;
  const row = db.prepare(`SELECT * FROM ${tbl} WHERE ${where(tbl)}`).get(key);
  db.prepare('INSERT OR IGNORE INTO import_changes (import_id, tbl, key, before) VALUES (?, ?, ?, ?)')
    .run(importId, tbl, keyOf(tbl, key), row ? JSON.stringify(row) : null);
}

/** Neu angelegte Zeile merken – nach dem INSERT aufrufen */
export function created(importId: number | null, tbl: Tbl, key: Key) {
  if (!importId) return;
  db.prepare('INSERT OR IGNORE INTO import_changes (import_id, tbl, key, before) VALUES (?, ?, ?, NULL)').run(importId, tbl, keyOf(tbl, key));
}

/** Zusammenfassung je Import: was wurde neu angelegt, was geändert */
export function summary(importId: number) {
  const rows = db.prepare(`SELECT tbl, before IS NULL AS isNew, COUNT(*) AS n FROM import_changes WHERE import_id = ? GROUP BY tbl, isNew`).all(importId) as { tbl: Tbl; isNew: number; n: number }[];
  const out: Record<string, { added: number; changed: number }> = {};
  for (const r of rows) {
    out[r.tbl] ??= { added: 0, changed: 0 };
    out[r.tbl][r.isNew ? 'added' : 'changed'] += r.n;
  }
  return out;
}

/** Läuft dieser Import noch bzw. gilt er noch? (abgebrochen oder rückgängig gemacht → nichts mehr schreiben) */
export const active = (importId: number | null) =>
  !importId || !!db.prepare("SELECT 1 FROM imports WHERE id = ? AND undone_at IS NULL AND status != 'cancelled'").get(importId);

/** Vom Import angelegtes Buch wieder entfernen, sofern es niemand nutzt; false = bleibt stehen */
export function dropBook(id: number): boolean {
  const b = db.prepare(`SELECT cover FROM books WHERE id = ? AND ${bookUnusedSql('books.id')}`).get(id) as { cover: string | null } | undefined;
  if (!b) return false;
  db.prepare('DELETE FROM books WHERE id = ?').run(id);
  deleteCoverFile(b.cover);
  return true;
}
/** Buch, das ein inzwischen abgebrochener Import eben noch angelegt hat */
export function dropLateBook(importId: number, id: number) {
  const gone = db.prepare("DELETE FROM import_changes WHERE import_id = ? AND tbl = 'books' AND key = ? AND before IS NULL").run(importId, keyOf('books', { id })).changes;
  if (gone) dropBook(id);
}

/** Wem gehört die Zeile? IDs werden nach dem Löschen neu vergeben – fremde Zeilen darf Rückgängig nie anfassen */
const ownerOf = (row: Record<string, unknown>) => row.user_id ?? row.owner_id ?? row.lender_id;

/**
 * Zeile auf den Stand vor dem Import setzen. Bewusst kein INSERT OR REPLACE: Das löscht die Zeile zuerst und nimmt
 * alles mit, was daran hängt (Kommentare), sowie andere Zeilen mit demselben eindeutigen Wert (Top-5-Platz).
 */
function restore(tbl: Tbl, key: Key, row: Record<string, string | number | null>, exists: boolean) {
  if (tbl === 'user_books' && row.top_rank !== null
    && db.prepare('SELECT 1 FROM user_books WHERE user_id = ? AND top_rank = ? AND book_id != ?').get(row.user_id, row.top_rank, row.book_id)) row = { ...row, top_rank: null };
  const cols = Object.keys(row);
  if (exists) {
    const set = cols.filter(c => !(KEYS[tbl] as readonly string[]).includes(c));
    db.prepare(`UPDATE ${tbl} SET ${set.map(c => `${c} = :${c}`).join(', ')} WHERE ${where(tbl)}`).run({ ...row, ...key });
  } else db.prepare(`INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${cols.map(c => ':' + c).join(', ')})`).run(row);
}

/** Import rückgängig machen; gibt zurück, was übersprungen werden musste (z. B. inzwischen verliehene Exemplare) */
export function undo(importId: number): { reverted: number; skipped: number; reviewBooks: Array<{ bookId: number; userId: number; prevId: number | null }> } {
  const changes = db.prepare('SELECT * FROM import_changes WHERE import_id = ? ORDER BY id DESC').all(importId) as
    { id: number; tbl: Tbl; key: string; before: string | null }[];
  let reverted = 0, skipped = 0;
  const reviewBooks: Array<{ bookId: number; userId: number; prevId: number | null }> = [];
  const books: number[] = [];
  const me = (db.prepare('SELECT user_id FROM imports WHERE id = ?').get(importId) as { user_id: number } | undefined)?.user_id;
  tx(() => {
    for (const ch of changes) {
      if (!(ch.tbl in KEYS)) continue;
      const key = JSON.parse(ch.key) as Key;
      if (ch.tbl === 'books') { if (!ch.before) books.push(Number(key.id)); continue; } // am Ende, wenn nichts mehr darauf zeigt
      const cur = db.prepare(`SELECT * FROM ${ch.tbl} WHERE ${where(ch.tbl)}`).get(key) as Record<string, unknown> | undefined;
      if (cur && ownerOf(cur) !== undefined && ownerOf(cur) !== me) { skipped++; continue; } // ID inzwischen neu vergeben
      if (ch.tbl === 'copies' && db.prepare('SELECT 1 FROM loans WHERE copy_id = ?').get(key.id)) { skipped++; continue; } // Verleih-Historie nicht zerstören
      // vom Import angelegte Liste, in der inzwischen anderes steht oder andere mitmachen
      if (ch.tbl === 'lists' && !ch.before && db.prepare('SELECT 1 FROM list_items WHERE list_id = :id UNION ALL SELECT 1 FROM list_members WHERE list_id = :id').get({ id: key.id })) { skipped++; continue; }
      if (!ch.before) {
        if (cur) db.prepare(`DELETE FROM ${ch.tbl} WHERE ${where(ch.tbl)}`).run(key);
      } else {
        // passt der alte Stand nicht mehr (z. B. neue Bewertung geschrieben), bleibt der neue – der Rest geht weiter
        db.exec('SAVEPOINT row');
        try { restore(ch.tbl, key, JSON.parse(ch.before), !!cur); db.exec('RELEASE row'); }
        catch { db.exec('ROLLBACK TO row'); db.exec('RELEASE row'); skipped++; continue; }
      }
      if (ch.tbl === 'reviews') {
        const r = (ch.before ? JSON.parse(ch.before) : cur) as { book_id: number; user_id: number; visibility: string } | undefined;
        if (r) reviewBooks.push({ bookId: r.book_id, userId: r.user_id, prevId: cur && (cur as { visibility: string }).visibility === 'federated' ? Number(key.id) : null });
      }
      reverted++;
    }
    // vom Import angelegte Katalogeinträge entfernen, sofern niemand sie (mehr) nutzt
    for (const id of books) {
      if (dropBook(id)) reverted++; else skipped++;
    }
    db.prepare("UPDATE imports SET undone_at = datetime('now') WHERE id = ?").run(importId);
  });
  return { reverted, skipped, reviewBooks };
}
