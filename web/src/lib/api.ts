import { t, i18n, fmtDate } from './i18n.svelte.ts';
import { publicOrigin } from './app.svelte.ts';
import { today } from './day.ts';
import { net, isNetworkError, QUEUEABLE, QueuedError, queueWrite, cacheGet, cachedGet } from './offline.svelte.ts';

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: unknown) {
    super(message);
  }
}

/**
 * Offline: GETs fallen auf die zuletzt geladene Antwort zurück, Lesestand/Bewertung werden vorgemerkt (QueuedError).
 * Alles andere wirft wie gehabt den Netzfehler.
 */
async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  try {
    const data = await send<T>(method, url, body);
    // Antwort bekommen = wieder online (das Browser-Ereignis „online“ kommt nicht, wenn nur der App-Host kurz weg war)
    net.online = true;
    if (method === 'GET' && !url.startsWith('/notifications') && !url.startsWith('/status')) cacheGet(`/api${url}`, data);
    return data;
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    net.online = false;
    if (method === 'GET') {
      const hit = await cachedGet<T>(`/api${url}`);
      if (hit !== undefined) return hit;
    }
    if (method === 'PUT' && QUEUEABLE.test(url)) {
      queueWrite(url, (body ?? {}) as Record<string, unknown>);
      throw new QueuedError(t('offline.queued'));
    }
    throw e;
  }
}

async function send<T>(method: string, url: string, body?: unknown): Promise<T> {
  // Schreibende Anfragen immer als JSON – sonst lehnt der CSRF-Schutz sie ab (z. B. DELETE ohne Inhalt)
  const json = method !== 'GET';
  const res = await fetch(`/api${url}`, {
    method,
    headers: { 'x-lang': i18n.lang, 'x-today': today(), ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(body ?? {}) : undefined,
    credentials: 'same-origin'
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? t('common.error', { n: res.status }), data);
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body: unknown = {}) => request<T>('POST', url, body),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
  del: <T>(url: string, body?: unknown) => request<T>('DELETE', url, body),
  /** ohne Offline-Logik (Abgleich der Warteschlange) */
  sendPut: (url: string, body: unknown) => send('PUT', url, body)
};

// ---------- Typen ----------

/** local: App im Lokal-Modus (eine Person, nichts Soziales) */
export type Me = { local?: boolean; id: number; username: string; displayName: string; isAdmin: boolean; shelfVisible: boolean; createdAt: string; avatarUrl: string | null; prefs: import('./theme.ts').Prefs };

export type Book = {
  id: number; isbn13: string | null; title: string; subtitle: string | null; authors: string[];
  publisher: string | null; year: number | null; pages: number | null; language: string | null; subjects: string[]; coverUrl: string | null;
  series?: string | null; seriesIndex?: number | null;
};

export type SeriesBook = BookBrief & { index: number | null; status: ReadStatus; owned: boolean; friends: number };
export type Series = { name: string; books: SeriesBook[]; next: SeriesBook | null; missing: number[]; total: number; read: number; owned: number };
export type MySeries = { name: string; missing: number[]; total: number; read: number; owned: number; next: SeriesBook | null; covers: { id: number; title: string; coverUrl: string | null; status: ReadStatus }[] };
export const seriesHref = (name: string) => `/series?name=${encodeURIComponent(name)}`;

export type Format = 'print' | 'ebook' | 'audio';
export type Binding = 'paperback' | 'hardcover';
export type ReadStatus = 'unread' | 'reading' | 'read' | 'dnf';

export type CopyValues = { format: Format; binding: Binding | null; sprayedEdges: boolean; readStatus: ReadStatus; notes: string; storeId: number | null; finishedAt?: string; durationMin?: number | null; ownerUnsure?: boolean };
export const emptyCopy = (): CopyValues => ({ format: 'print', binding: null, sprayedEdges: false, readStatus: 'unread', notes: '', storeId: null });
export type Store = { id: number; name: string };

export type BookBrief = Pick<Book, 'id' | 'title' | 'subtitle' | 'authors' | 'year' | 'pages' | 'coverUrl'>;

export type ShelfItem = {
  id: number; format: Format; binding: Binding | null; sprayedEdges: boolean; readStatus: ReadStatus;
  progress: number | null; favorite: boolean; createdAt: string; lent: boolean;
  store?: string | null; storeId?: number | null;
  removedAt?: string | null; removedReason?: RemoveReason | null;
  /** Besitz unklar (nur im eigenen Regal), Sprache: eigene oder erkannte (ISO-639-1, „unknown“) */
  unsure?: boolean; language?: string;
  book: BookBrief;
};

export type RemoveReason = 'sold' | 'given_away' | 'lost' | 'other';
export type ArchivedCopy = { id: number; format: Format; binding: Binding | null; removedAt: string; removedReason: RemoveReason | null };

export type Reading = { status: ReadStatus; progress: number | null; startedAt: string | null; finishedAt: string | null; favorite: boolean };
/** weitere Lektüre (die erste ist Reading); ohne finishedAt = liest gerade wieder */
export type Reread = { id: number; startedAt: string | null; finishedAt: string | null; rating: number | null; progress?: number | null };
/** rereadId: läuft gerade zum wiederholten Mal, Fortschritt gehört zu dieser Lektüre */
export type ReadingItem = { book: BookBrief; status: ReadStatus; progress: number | null; startedAt: string | null; finishedAt: string | null; rereadId?: number | null };

export type Home = {
  reading: ReadingItem[]; recentlyRead: ReadingItem[]; toRead: ShelfItem[]; toReadCount: number; recentlyAdded: ShelfItem[];
  counts: { books: number; read: number; readThisYear: number };
  goal: Goal | null;
};
/** Leseziel eines Jahres; expected = Soll-Stand heute (nur laufendes Jahr) */
export type Goal = { year: number; books: number | null; pages: number | null; done: { books: number; pages: number }; expected: { books: number | null; pages: number | null } | null };

export type Visibility = 'private' | 'instance' | 'federated';
/** feste Schlagworte für Inhaltshinweise (wie server/src/routes/contentnotes.ts) */
export const NOTE_TAGS = ['violence', 'sexual_violence', 'abuse', 'child_abuse', 'domestic_violence', 'death', 'suicide', 'self_harm',
  'eating_disorder', 'drugs', 'alcohol', 'mental_illness', 'grief', 'terminal_illness', 'pregnancy_loss', 'war', 'torture', 'gore',
  'animal_harm', 'racism', 'queerphobia', 'misogyny', 'bullying', 'kidnapping', 'sexual_content'] as const;
export type ContentNotes = {
  tags: { tag: string; n: number; mine: boolean }[]; people: number;
  notes: { user: { id: number; displayName: string; avatarUrl: string | null }; text: string; updatedAt: string; mine: boolean }[];
  mine: { tags: string[]; note: string | null } | null; avoided: string[];
};
export type ReviewComment = { id: number; text: string; createdAt: string; user: { id: number; displayName: string; avatarUrl: string | null }; canDelete: boolean };
export const MOODS = ['adventurous', 'challenging', 'dark', 'emotional', 'funny', 'hopeful', 'informative', 'inspiring',
  'lighthearted', 'mysterious', 'reflective', 'relaxing', 'romantic', 'sad', 'tense'] as const;
export type Mood = (typeof MOODS)[number];
export const PACES = ['slow', 'medium', 'fast'] as const;
export type Pace = (typeof PACES)[number];

export type Review = {
  id: number; bookId: number; rating: number | null; text: string | null; visibility: Visibility; spoiler: boolean;
  moods: Mood[]; pace: Pace | null;
  createdAt: string; updatedAt: string; mine: boolean; user: { id: number; displayName: string; username: string; avatarUrl: string | null };
  comments: ReviewComment[];
};
export type RemoteReview = { id: number; rating: number | null; text: string | null; spoiler: boolean; createdAt: string; updatedAt: string; user: { displayName: string; handle: string; instance: string | null } };
export type BookReviews = { average: number | null; count: number; reviews: Review[]; remote: RemoteReview[] };
export type RecentReview = Review & { book: BookBrief; commentCount: number };

// Getter, damit die Texte beim Sprachwechsel neu ausgewertet werden
export const visibilityLabel = {
  get private() { return t('vis.private'); },
  get instance() { return t('vis.instance'); },
  get federated() { return t('vis.federated'); }
} satisfies Record<Visibility, string>;

/** 3.5 → "3,5" */
export const fmtRating = (r: number) => r.toLocaleString(i18n.locale, { maximumFractionDigits: 2 });

/** SQLite-Zeitstempel (UTC ohne Zone) → relative deutsche Angabe */
export function ago(ts: string): string {
  // nur ein Tag, keine Uhrzeit (Lesedaten)
  if (ts.length === 10) {
    const n = Math.round((Date.parse(today()) - Date.parse(ts)) / 86400_000);
    return n === 0 ? t('ago.today') : n === 1 ? t('ago.yesterday') : n > 1 && n < 7 ? t('ago.days', { n }) : fmtDate(ts);
  }
  const d = new Date(ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z');
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return t('ago.now');
  if (s < 3600) return t('ago.min', { n: Math.floor(s / 60) });
  if (s < 86400) return t('ago.h', { n: Math.floor(s / 3600) });
  if (s < 7 * 86400) { const n = Math.floor(s / 86400); return n === 1 ? t('ago.yesterday') : t('ago.days', { n }); }
  return d.toLocaleDateString(i18n.locale);
}

export type Relation = 'self' | 'friend' | 'outgoing' | 'incoming' | 'none';
export type Profile = {
  id: number; username: string; displayName: string; createdAt: string; shelfVisible: boolean; avatarUrl: string | null;
  relation: Relation; friend: boolean; blocked?: boolean;
  /** null: nicht befreundet, nur Profilkarte */
  counts: { books: number; read: number; readThisYear: number; reviews: number } | null;
  averageRating: number | null;
  top: BookBrief[]; favorites: BookBrief[]; reading: BookBrief[]; wishlistCount: number;
};

export type CopyLoan = { id: number | null; borrowerId: number | null; borrowerName: string | null; lentAt: string; dueAt: string | null; note: string | null };

export type Copy = {
  id: number; format: Format; binding: Binding | null; sprayedEdges: boolean; readStatus: ReadStatus;
  notes: string | null; createdAt: string; ownerId: number; ownerName: string; mine: boolean;
  store: string | null; storeId: number | null;
  loan: CopyLoan | null;
  /** meine offene Leihanfrage an dieses Exemplar */
  requestId?: number | null;
  durationMin?: number | null;
  ownerUnsure?: boolean;
};

export type Loan = {
  id: number; copyId: number | null; remoteLoanId?: number; lentAt: string; dueAt: string | null; returnedAt: string | null; overdue: boolean; note: string | null;
  lender: { id: number | null; displayName: string }; borrower: { id: number | null; displayName: string } | null; mine: boolean;
  copy: { format: Format; binding: Binding | null }; book: Omit<BookBrief, 'id'> & { id: number | null };
};
export type LoanRequest = {
  id: number; copyId: number; message: string | null; status: 'pending' | 'accepted' | 'declined' | 'cancelled'; createdAt: string; decidedAt: string | null;
  loanId: number | null; lentOut: boolean; owner: { id: number; displayName: string }; requester: { id: number; displayName: string };
  copy: { format: Format; binding: Binding | null }; book: BookBrief;
};
export type Loans = { lent: Loan[]; borrowed: Loan[]; history: Loan[]; requests: { incoming: LoanRequest[]; outgoing: LoanRequest[] }; names?: string[] };

export type NotificationItem = {
  id: number; type: 'loan_new' | 'loan_returned' | 'comment' | 'comment_reply' | 'invite_accepted' | 'loan_due' | 'loan_overdue' | 'wish_available' | 'import_done' | 'list_shared' | 'loan_request' | 'loan_declined' | 'buddy_invite' | 'buddy_post' | 'author_new' | 'friend_request' | 'friend_accepted' | 'report_new'; refId: number | null; createdAt: string; read: boolean;
  actor: { id: number | null; displayName: string; avatarUrl: string | null } | null; book: BookBrief | null; list: { id: number; name: string } | null;
  release?: { title: string; isbn13: string | null } | null;
  /** Titel ohne Katalogeintrag (Leihgabe von einer anderen Instanz) */
  title?: string | null;
};

export type AuthorRelease = { id: number; title: string; isbn13: string | null; year: number; firstSeen: string; upcoming: boolean; bookId: number | null; coverUrl: string | null };
export type AuthorsPage = { follows: { name: string; checkedAt: string | null; releases: AuthorRelease[] }[]; suggestions: { name: string; n: number }[] };
export type FeedItem = {
  type: 'added' | 'started' | 'finished' | 'dnf' | 'reviewed' | 'listed'; ts: string; rating: number | null; reviewId: number | null; text: string | null; spoiler: boolean;
  list: { id: number; name: string } | null; format: Format | null; again?: boolean;
  user: { id: number; displayName: string; avatarUrl: string | null }; book: BookBrief;
};

export type HistoryType = 'added' | 'removed' | 'started' | 'finished' | 'dnf' | 'reviewed' | 'lent' | 'got_back' | 'borrowed' | 'gave_back';
export const HISTORY_TYPES: HistoryType[] = ['added', 'started', 'finished', 'dnf', 'reviewed', 'lent', 'got_back', 'borrowed', 'gave_back', 'removed'];
export const LOAN_TYPES: HistoryType[] = ['lent', 'got_back', 'borrowed', 'gave_back'];
export type HistoryEvent = { type: HistoryType; date: string; person: string | null; rating: number | null; dueAt: string | null; reason?: RemoveReason | null; again?: boolean; book: BookBrief };

export type SearchHit = {
  isbn13: string | null; title: string; subtitle: string | null; authors: string[]; publisher: string | null;
  year: number | null; bookId: number | null; coverUrl: string | null;
  /** wer im Freundeskreis das Buch hat */
  owners?: { id: number; displayName: string }[];
};

/**
 * Katalogsuche in zwei Stufen: `fast=1` kommt mit der ersten Quelle, die etwas findet (meist DNB, ~0,5 s),
 * die vollständige Antwort (mit Open Library) ersetzt sie. Beide teilen sich auf dem Server dieselben Abfragen.
 */
export async function catalogSearch(q: string, show: (hits: SearchHit[]) => void): Promise<void> {
  const url = `/catalog/search?q=${encodeURIComponent(q)}`;
  let done = false;
  const fast = api.get<SearchHit[]>(url + '&fast=1').then(r => { if (!done) show(r); }, () => {});
  try { const r = await api.get<SearchHit[]>(url); done = true; show(r); }
  catch (e) { await fast; throw e; }
}

export type Invite = { id: number; token: string; note: string | null; createdAt: string; expiresAt: string; usedAt: string | null; usedBy: string | null; createdBy?: string };

// Getter: Texte folgen der aktuellen Sprache
export const labels = {
  get format(): Record<Format, string> { return { print: t('format.print'), ebook: t('format.ebook'), audio: t('format.audio') }; },
  get binding(): Record<Binding, string> { return { paperback: t('binding.paperback'), hardcover: t('binding.hardcover') }; },
  get read(): Record<ReadStatus, string> { return { unread: t('read.unread'), reading: t('read.reading'), read: t('read.read'), dnf: t('read.dnf') }; }
};

/** Fortschritt in Prozent; ohne bekannte Seitenzahl wird der Fortschritt selbst als Prozentwert gespeichert */
export const percent = (progress: number | null, pages: number | null) =>
  progress ? Math.min(100, Math.round((progress / (pages || 100)) * 100)) : 0;

export const inviteUrl = (token: string) => `${publicOrigin()}/invite/${token}`;

export type StatGroup<N extends string = string> = { name: N; n: number; ids: number[] };
export type Stats = {
  years: string[]; months?: string[]; year: string | null; period?: string | null; order?: number[]; user: { displayName: string; username: string }; goal?: Goal | null;
  totals: { books: number; pages: number; minutes?: number; avgPages: number | null; avgRating: number | null; avgDays: number | null; rated: number; rereads?: number; withMood: number; dnf: number; undated?: number };
  perMonth: { month: number; books: number; pages: number; ids: number[]; mood: number | null }[]; perYear: StatGroup[];
  ratings: { rating: number; n: number; ids: number[] }[]; genres: StatGroup[]; authors: StatGroup[];
  formats: StatGroup<'print' | 'ebook' | 'audio' | 'none'>[]; languages: StatGroup[]; pageBuckets: StatGroup[];
  moods: StatGroup<Mood>[]; paces: StatGroup<Pace>[]; books: Record<number, BookBrief>;
  library?: { languages: (StatGroup & { read: number })[] };
  highlights: { first: BookBrief | null; last: BookBrief | null; longest: BookBrief | null; shortest: BookBrief | null; fiveStars: BookBrief[]; top?: BookBrief | null; topRating?: number | null };
};

export type ListVisibility = 'private' | 'instance';
export type ReadingListSummary = { id: number; name: string; description: string | null; visibility: ListVisibility; updatedAt: string; count: number; preview: BookBrief[];
  shared: boolean; owner: { id: number; displayName: string } | null };
export type ListMember = { id: number; displayName: string; username: string; avatarUrl: string | null; relation?: Relation };

export type BuddyMember = { id: number; displayName: string; avatarUrl: string | null; owner: boolean; invited?: boolean; position: number };
export type BuddyRead = {
  id: number; note: string | null; endsAt: string | null; createdAt: string; mine: boolean; book: BookBrief;
  members: BuddyMember[]; myPosition: number; posts?: number; unseen?: number; invited?: boolean;
};
export type BuddyPost = {
  id: number; position: number; page: number | null; createdAt: string; locked: boolean; text: string | null; mine: boolean;
  user: { id: number; displayName: string; avatarUrl: string | null };
};
export type ReadingList = {
  id: number; name: string; description: string | null; visibility: ListVisibility; createdAt: string; updatedAt: string; mine: boolean;
  canEdit: boolean; owner: { id: number; displayName: string; username: string; avatarUrl: string | null }; members: ListMember[];
  items: { note: string | null; addedAt: string; myStatus: ReadStatus; book: BookBrief; addedBy: { id: number; displayName: string } | null }[];
};
