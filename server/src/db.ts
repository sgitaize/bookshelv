import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';

fs.mkdirSync(path.join(config.dataDir, 'covers'), { recursive: true });

export const db = new DatabaseSync(path.join(config.dataDir, 'bookshelv.db'));
// WAL + busy_timeout: Passenger kann mehrere Prozesse starten, die gleichzeitig auf die Datei zugreifen
const PRAGMAS = 'PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;';
db.exec(PRAGMAS);

/** Schema-Migrationen; Index + 1 = PRAGMA user_version nach Ausführung. Nur anhängen, nie ändern. */
const migrations: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    pw_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    disabled INTEGER NOT NULL DEFAULT 0,
    shelf_visible INTEGER NOT NULL DEFAULT 1,
    invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  );
  CREATE TABLE invites (
    id INTEGER PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    used_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    used_at TEXT
  );
  CREATE TABLE books (
    id INTEGER PRIMARY KEY,
    isbn13 TEXT UNIQUE,
    title TEXT NOT NULL,
    subtitle TEXT,
    authors TEXT NOT NULL DEFAULT '[]',
    publisher TEXT,
    year INTEGER,
    pages INTEGER,
    language TEXT,
    subjects TEXT NOT NULL DEFAULT '[]',
    cover TEXT,
    source TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE copies (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    format TEXT NOT NULL CHECK (format IN ('print', 'ebook')),
    binding TEXT CHECK (binding IN ('paperback', 'hardcover')),
    sprayed_edges INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX copies_owner ON copies(owner_id);
  CREATE INDEX copies_book ON copies(book_id);
  -- Lesestand pro Person und Buch – unabhängig davon, ob man das Buch besitzt oder geliehen hat
  CREATE TABLE user_books (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'reading', 'read', 'dnf')),
    progress INTEGER,
    started_at TEXT,
    finished_at TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, book_id)
  );
  CREATE TABLE reviews (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating REAL CHECK (rating BETWEEN 0.5 AND 5 AND rating * 2 = CAST(rating * 2 AS INTEGER)),
    text TEXT,
    visibility TEXT NOT NULL DEFAULT 'instance' CHECK (visibility IN ('private', 'instance', 'federated')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (book_id, user_id)
  );
  CREATE TABLE comments (
    id INTEGER PRIMARY KEY,
    review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE loans (
    id INTEGER PRIMARY KEY,
    copy_id INTEGER NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
    lender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    borrower_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    borrower_name TEXT,
    lent_at TEXT NOT NULL DEFAULT (date('now')),
    due_at TEXT,
    returned_at TEXT,
    note TEXT
  );
  CREATE INDEX loans_copy ON loans(copy_id);
  CREATE INDEX loans_borrower ON loans(borrower_id);
  `,
  // 2: Spoiler-Markierung für Reviews, Indizes für Feed/Kommentare
  `
  ALTER TABLE reviews ADD COLUMN spoiler INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX reviews_book ON reviews(book_id);
  CREATE INDEX reviews_updated ON reviews(updated_at);
  CREATE INDEX comments_review ON comments(review_id);
  `,
  // 3: Exemplare nur noch als entfernt markieren, damit Verleih- und Buch-Historie erhalten bleiben
  `
  ALTER TABLE copies ADD COLUMN removed_at TEXT;
  ALTER TABLE copies ADD COLUMN removed_reason TEXT CHECK (removed_reason IN ('sold', 'given_away', 'lost', 'other'));
  CREATE INDEX loans_lender ON loans(lender_id);
  -- E-Book-Shops/Plattformen: gemeinsame Liste, Nutzer können neue anlegen
  CREATE TABLE stores (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  INSERT INTO stores (name) VALUES ('tolino'), ('Hugendubel'), ('Thalia'), ('Kindle (Amazon)'), ('Apple Books'),
    ('Google Play Books'), ('Kobo'), ('Weltbild'), ('ebook.de'), ('Onleihe'), ('Bücher.de');
  ALTER TABLE copies ADD COLUMN store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL;
  `,
  // 4: Profilbilder und In-App-Benachrichtigungen
  `
  ALTER TABLE users ADD COLUMN avatar TEXT;
  CREATE TABLE notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    actor_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER REFERENCES books(id) ON DELETE CASCADE,
    ref_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    read_at TEXT
  );
  CREATE INDEX notifications_user ON notifications(user_id, read_at);
  CREATE INDEX user_books_finished ON user_books(finished_at);
  `,
  // 5: Föderation – gekoppelte Instanzen, entfernte Personen, föderierte Reviews und Verleihe, Zustellwarteschlange
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE instances (
    id INTEGER PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    name TEXT,
    public_key TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending_out', 'pending_in', 'linked')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    linked_at TEXT
  );
  CREATE TABLE remote_actors (
    id INTEGER PRIMARY KEY,
    instance_id INTEGER NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
    remote_id INTEGER NOT NULL,
    username TEXT NOT NULL,
    display_name TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (instance_id, remote_id)
  );
  CREATE TABLE remote_reviews (
    id INTEGER PRIMARY KEY,
    instance_id INTEGER NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
    remote_id INTEGER NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES remote_actors(id) ON DELETE CASCADE,
    isbn13 TEXT NOT NULL,
    rating REAL,
    text TEXT,
    spoiler INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (instance_id, remote_id)
  );
  CREATE INDEX remote_reviews_isbn ON remote_reviews(isbn13);
  CREATE TABLE remote_loans (
    id INTEGER PRIMARY KEY,
    instance_id INTEGER NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
    remote_id INTEGER NOT NULL,
    lender_actor_id INTEGER NOT NULL REFERENCES remote_actors(id) ON DELETE CASCADE,
    borrower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    isbn13 TEXT,
    title TEXT NOT NULL,
    authors TEXT NOT NULL DEFAULT '[]',
    lent_at TEXT NOT NULL,
    due_at TEXT,
    returned_at TEXT,
    note TEXT,
    UNIQUE (instance_id, remote_id)
  );
  ALTER TABLE loans ADD COLUMN borrower_remote_id INTEGER REFERENCES remote_actors(id) ON DELETE SET NULL;
  ALTER TABLE notifications ADD COLUMN actor_label TEXT;
  CREATE TABLE outbox (
    id INTEGER PRIMARY KEY,
    instance_id INTEGER NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 6: Wunschliste
  `
  CREATE TABLE wishlist (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, book_id)
  );
  `,
  // 7: Top 5 im Profil, Leselisten (wie Playlists), Merkmal für den Aktivitätsfeed
  `
  ALTER TABLE user_books ADD COLUMN top_rank INTEGER CHECK (top_rank BETWEEN 1 AND 5);
  CREATE UNIQUE INDEX user_books_top ON user_books(user_id, top_rank) WHERE top_rank IS NOT NULL;
  CREATE TABLE lists (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    visibility TEXT NOT NULL DEFAULT 'instance' CHECK (visibility IN ('private', 'instance')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX lists_user ON lists(user_id);
  CREATE TABLE list_items (
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    note TEXT,
    added_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (list_id, book_id)
  );
  CREATE INDEX list_items_book ON list_items(book_id);
  CREATE INDEX copies_created ON copies(created_at);
  `,
  // 8: Darstellung pro Konto (Farbthema, Schrift) als JSON
  `
  ALTER TABLE users ADD COLUMN prefs TEXT NOT NULL DEFAULT '{}';
  `,
  // 9: Importe mit Journal, damit jeder Import rückgängig gemacht werden kann
  `
  CREATE TABLE imports (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    filename TEXT,
    total INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    undone_at TEXT
  );
  CREATE INDEX imports_user ON imports(user_id);
  -- je geänderter Zeile der Zustand vor dem Import (before NULL = Zeile gab es vorher nicht)
  CREATE TABLE import_changes (
    id INTEGER PRIMARY KEY,
    import_id INTEGER NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
    tbl TEXT NOT NULL,
    key TEXT NOT NULL,
    before TEXT,
    UNIQUE (import_id, tbl, key)
  );
  -- quiet = aus einem Import ohne bekanntes Datum: nicht im Feed (sonst stünde dort „heute hinzugefügt/bewertet“)
  ALTER TABLE copies ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE reviews ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE list_items ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;
  `,
  // 10: Stimmungen + Tempo an Bewertungen (StoryGraph-Vorbild, für Statistik und Stimmungskurve)
  `
  ALTER TABLE reviews ADD COLUMN moods TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE reviews ADD COLUMN pace TEXT;
  `,
  // 11: Import als Hintergrund-Job auf dem Server (App darf geschlossen werden); alte Importe gelten als fertig
  `
  ALTER TABLE imports ADD COLUMN status TEXT NOT NULL DEFAULT 'done';
  ALTER TABLE imports ADD COLUMN options TEXT;
  ALTER TABLE imports ADD COLUMN queue TEXT;
  ALTER TABLE imports ADD COLUMN done INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE imports ADD COLUMN results TEXT;
  ALTER TABLE imports ADD COLUMN finished_at TEXT;
  `,
  // 12: Gemeinsame Leselisten – Mitglieder dürfen Bücher hinzufügen, entfernen und sortieren; wer ein Buch hinzugefügt hat, steht am Eintrag
  `
  CREATE TABLE list_members (
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (list_id, user_id)
  );
  CREATE INDEX list_members_user ON list_members(user_id);
  ALTER TABLE list_items ADD COLUMN added_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
  `,
  // 13: Leihanfragen – jemand bittet um ein Exemplar aus einem sichtbaren Regal; Annehmen legt den Verleih an
  `
  CREATE TABLE loan_requests (
    id INTEGER PRIMARY KEY,
    copy_id INTEGER NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
    requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT,
    loan_id INTEGER REFERENCES loans(id) ON DELETE SET NULL
  );
  CREATE UNIQUE INDEX loan_requests_open ON loan_requests(copy_id, requester_id) WHERE status = 'pending';
  CREATE INDEX loan_requests_requester ON loan_requests(requester_id);
  `,
  // 14: Leserunden (gemeinsam lesen): ein Buch, mehrere Personen, Beiträge mit Position (%) – Spoilerschutz nach Lesefortschritt
  `
  CREATE TABLE buddy_reads (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    note TEXT,
    ends_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE buddy_members (
    read_id INTEGER NOT NULL REFERENCES buddy_reads(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    seen_at TEXT,
    PRIMARY KEY (read_id, user_id)
  );
  CREATE INDEX buddy_members_user ON buddy_members(user_id);
  CREATE TABLE buddy_posts (
    id INTEGER PRIMARY KEY,
    read_id INTEGER NOT NULL REFERENCES buddy_reads(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 100),
    page INTEGER,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX buddy_posts_read ON buddy_posts(read_id, position);
  `,
  // 15: Reihen/Bände (aus DNB MARC21 490/830 oder von Hand); series_index REAL für Bände wie 2.5
  `
  ALTER TABLE books ADD COLUMN series TEXT;
  ALTER TABLE books ADD COLUMN series_index REAL;
  CREATE INDEX books_series ON books(series, series_index);
  `,
  // 16: Autor*innen folgen + Neuerscheinungen (DNB). is_new = 0: Neuauflage/Ausgabe eines älteren Titels (nur gemerkt, nie gemeldet)
  `
  CREATE TABLE author_follows (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    author TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, author)
  );
  CREATE INDEX author_follows_author ON author_follows(author);
  CREATE TABLE author_checks (author TEXT PRIMARY KEY, checked_at TEXT, seeded INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE author_releases (
    id INTEGER PRIMARY KEY,
    author TEXT NOT NULL,
    norm_title TEXT NOT NULL,
    title TEXT NOT NULL,
    isbn13 TEXT,
    year INTEGER,
    is_new INTEGER NOT NULL DEFAULT 0,
    first_seen TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (author, norm_title)
  );
  `,
  // 17: Hörbücher – format 'audio' + Länge in Minuten. CHECK lässt sich nur per Neuaufbau ändern (SQLite-12-Schritte-Verfahren);
  // migrate() schaltet dafür die Fremdschlüssel aus, sonst würde DROP TABLE die Verleihe/Anfragen per CASCADE löschen
  `
  CREATE TABLE copies_new (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    format TEXT NOT NULL CHECK (format IN ('print', 'ebook', 'audio')),
    binding TEXT CHECK (binding IN ('paperback', 'hardcover')),
    sprayed_edges INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    removed_at TEXT,
    removed_reason TEXT CHECK (removed_reason IN ('sold', 'given_away', 'lost', 'other')),
    store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
    quiet INTEGER NOT NULL DEFAULT 0,
    duration_min INTEGER
  );
  INSERT INTO copies_new (id, book_id, owner_id, format, binding, sprayed_edges, notes, created_at, removed_at, removed_reason, store_id, quiet)
    SELECT id, book_id, owner_id, format, binding, sprayed_edges, notes, created_at, removed_at, removed_reason, store_id, quiet FROM copies;
  DROP TABLE copies;
  ALTER TABLE copies_new RENAME TO copies;
  CREATE INDEX copies_owner ON copies(owner_id);
  CREATE INDEX copies_book ON copies(book_id);
  CREATE INDEX copies_created ON copies(created_at);
  INSERT INTO stores (name) SELECT n FROM (SELECT 'Audible' AS n UNION ALL SELECT 'BookBeat' UNION ALL SELECT 'Spotify' UNION ALL SELECT 'Nextory' UNION ALL SELECT 'Hörbuch-CD')
    WHERE NOT EXISTS (SELECT 1 FROM stores s WHERE lower(s.name) = lower(n));
  `,
  // 18: Sprache je Person und Buch (überschreibt die erkannte), Besitz unklar je Exemplar (z. B. nach Import ungeprüft)
  `
  CREATE TABLE user_book_lang (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    language TEXT NOT NULL,
    PRIMARY KEY (user_id, book_id)
  );
  ALTER TABLE copies ADD COLUMN owner_unsure INTEGER NOT NULL DEFAULT 0;
  `,
  // 19: Freundschaften (je Paar zwei Zeilen, damit Abfragen nur eine Richtung brauchen) + Anfragen.
  // Bisher sah jede Person alle → beim Umstieg sind alle bestehenden Konten miteinander befreundet.
  `
  CREATE TABLE friends (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, friend_id)
  );
  CREATE INDEX friends_friend ON friends(friend_id);
  CREATE TABLE friend_requests (
    id INTEGER PRIMARY KEY,
    from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (from_id, to_id)
  );
  CREATE INDEX friend_requests_to ON friend_requests(to_id);
  INSERT INTO friends (user_id, friend_id) SELECT a.id, b.id FROM users a JOIN users b ON a.id != b.id;
  `,
  // 20: Freundschaften mit Personen auf gekoppelten Instanzen (Zustand je lokalem Konto + entfernter Person)
  `
  CREATE TABLE remote_friends (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_id INTEGER NOT NULL REFERENCES remote_actors(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('friend', 'outgoing', 'incoming')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, actor_id)
  );
  CREATE INDEX remote_friends_actor ON remote_friends(actor_id);
  `,
  // 21: Mehrfach gelesen – jede weitere Lektüre mit eigenem Zeitraum und optionaler Bewertung (die erste steht weiter in user_books)
  `
  CREATE TABLE rereads (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    started_at TEXT,
    finished_at TEXT,
    rating REAL CHECK (rating BETWEEN 0.5 AND 5 AND rating * 2 = CAST(rating * 2 AS INTEGER)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX rereads_user_book ON rereads(user_id, book_id);
  CREATE INDEX rereads_finished ON rereads(user_id, finished_at);
  `,
  // 22: Leseziel je Jahr (Bücher und/oder Seiten)
  `
  CREATE TABLE reading_goals (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    books INTEGER CHECK (books > 0),
    pages INTEGER CHECK (pages > 0),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, year)
  );
  `,
  // 23: Inhaltshinweise je Person und Buch (feste Schlagworte + freier Text), für alle auf der Instanz sichtbar
  `
  CREATE TABLE content_notes (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    tags TEXT NOT NULL DEFAULT '[]',
    note TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, book_id)
  );
  CREATE INDEX content_notes_book ON content_notes(book_id);
  `,
  // 24: Melden und Blockieren (App-Store-Richtlinie 1.2), Web-Push-Abos je Gerät
  `
  CREATE TABLE reports (
    id INTEGER PRIMARY KEY,
    reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    target_type TEXT NOT NULL CHECK (target_type IN ('review', 'comment', 'user', 'post')),
    target_id INTEGER NOT NULL,
    target_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (reason IN ('spam', 'offensive', 'harassment', 'spoiler', 'other')),
    note TEXT,
    excerpt TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT,
    resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    resolution TEXT CHECK (resolution IN ('dismissed', 'removed', 'disabled'))
  );
  CREATE INDEX reports_open ON reports(resolved_at, created_at);
  CREATE TABLE blocks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, blocked_id)
  );
  CREATE INDEX blocks_blocked ON blocks(blocked_id);
  CREATE TABLE push_subscriptions (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_ok TEXT
  );
  CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);
  `,
  // 25: Push über andere Apps (ntfy, Pushover, Telegram) – je Person und Dienst ein Ziel; Telegram „pending:<code>“ bis zur Kopplung
  `
  CREATE TABLE push_channels (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('ntfy', 'pushover', 'telegram')),
    target TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT 'de',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_sent INTEGER,
    last_ok TEXT,
    PRIMARY KEY (user_id, kind)
  );
  `,
  // 26: Fortschritt beim erneuten Lesen, Leserunden als Einladung (Bestand gilt als angenommen); Aufräumen:
  // Anfragen auf längst entfernte Exemplare schließen, „Hardcover, Softcover“ (Warengruppe der DNB) ist kein Genre
  `
  ALTER TABLE rereads ADD COLUMN progress INTEGER;
  ALTER TABLE buddy_members ADD COLUMN accepted INTEGER NOT NULL DEFAULT 1;
  UPDATE loan_requests SET status = 'declined', decided_at = datetime('now')
    WHERE status = 'pending' AND copy_id IN (SELECT id FROM copies WHERE removed_at IS NOT NULL);
  UPDATE books SET subjects = (SELECT json_group_array(value) FROM json_each(books.subjects) WHERE value != 'Hardcover, Softcover')
    WHERE subjects LIKE '%Hardcover, Softcover%';
  `,
  // 27: wann die Reihe geprüft wurde: NULL = noch nicht (Katalog war nicht erreichbar), 'manual' = von Hand gesetzt, sonst Zeitpunkt
  `
  ALTER TABLE books ADD COLUMN series_checked TEXT;
  `
];

function migrate() {
  // Fremdschlüssel aus (geht nur außerhalb einer Transaktion): Tabellen-Neuaufbau (Migration 17) darf nichts kaskadieren
  db.exec('PRAGMA foreign_keys = OFF');
  // IMMEDIATE sperrt sofort, damit parallel startende Prozesse nicht doppelt migrieren
  db.exec('BEGIN IMMEDIATE');
  let ran = false;
  try {
    const current = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    for (let v = current; v < migrations.length; v++) { db.exec(migrations[v]); ran = true; }
    // nie zurückstufen: läuft ein älterer Stand gegen eine neuere DB, bleibt die Version stehen
    if (current < migrations.length) db.exec(`PRAGMA user_version = ${migrations.length}`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    db.exec('PRAGMA foreign_keys = ON');
    throw e;
  }
  db.exec('PRAGMA foreign_keys = ON');
  if (ran) {
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length) console.error('Migration: Fremdschlüssel verletzt', JSON.stringify(broken.slice(0, 20)));
  }
}
migrate();

/**
 * Nur App (Wiederherstellung aus der iCloud-Sicherung): Datei schließen, `replace` tauscht sie aus,
 * danach wieder öffnen und auf den aktuellen Stand migrieren. Der Shim (mobile/sqlite.ts) kann das, node:sqlite nicht.
 */
export function swapDatabase(replace: () => void) {
  const d = db as unknown as { detach?: () => void; attach?: () => void };
  if (!d.detach || !d.attach) throw new Error('swapDatabase: nur im App-Bundle');
  d.detach();
  try { replace(); } finally {
    d.attach();
    db.exec(PRAGMAS);
    migrate();
  }
}

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Kleinschreibung auch für Umlaute und Akzente – SQLite kennt bei lower() nur ASCII („Über“ bliebe sonst unauffindbar) */
const UPPER = 'ÄÖÜÀÁÂÇÈÉÊÍÎÑÓÔØÅÆŠŽ';
export const lowerSql = (col: string) => [...UPPER].reduce((sql, ch) => `replace(${sql}, '${ch}', '${ch.toLowerCase()}')`, `lower(${col})`);

/** Weitere Lektüren, die gelten: Steht das Buch wieder auf „ungelesen“, zählen sie nirgends mit (bleiben aber gespeichert) */
export const REREADS = `(SELECT x.* FROM rereads x JOIN user_books xu ON xu.user_id = x.user_id AND xu.book_id = x.book_id WHERE xu.status != 'unread')`;
