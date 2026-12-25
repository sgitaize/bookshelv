/**
 * Alle Tabellen, die auf ein Buch zeigen (ohne Benachrichtigungen) – mit Zusatzbedingung, falls nicht jede Zeile zählt.
 * Löschen eines Buchs nimmt diese Zeilen mit (ON DELETE CASCADE), deshalb vorher bookUnusedSql prüfen.
 * Neue Tabelle mit Bezug auf books? Hier ergänzen – tests/safety.mjs achtet darauf.
 */
export const BOOK_REFS: Record<string, string> = {
  copies: '',
  // leere Zeile (alles zurückgesetzt) hält kein Buch fest
  user_books: "AND (status != 'unread' OR favorite = 1 OR top_rank IS NOT NULL OR progress IS NOT NULL OR started_at IS NOT NULL OR finished_at IS NOT NULL)",
  reviews: '',
  wishlist: '',
  list_items: '',
  buddy_reads: '',
  rereads: '',
  content_notes: '',
  user_book_lang: ''
};

/** SQL-Bedingung: niemand nutzt das Buch in Spalte col */
export const bookUnusedSql = (col: string) =>
  Object.entries(BOOK_REFS).map(([t, extra]) => `NOT EXISTS (SELECT 1 FROM ${t} WHERE book_id = ${col} ${extra})`).join(' AND ');
