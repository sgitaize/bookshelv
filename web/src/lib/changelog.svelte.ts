/**
 * „Neu in dieser Version“ bei der Glocke. Neueste Version oben; je Punkt ein kurzer Satz in beiden Sprachen.
 * Gelesen wird je Gerät gemerkt. Wer sich erst nach dem Erscheinen anmeldet, bekommt keinen Hinweis.
 */
import { i18n, type Lang } from './i18n.svelte.ts';
import { session } from './state.svelte.ts';

export type Release = { version: string; date: string; items: Record<Lang, string[]> };

export const CHANGELOG: Release[] = [
  {
    version: '1.2.0', date: '2026-12-25',
    items: {
      de: [
        'Neues Menü: Start, Regal, Hinzufügen, Lesen, Freunde',
        'Startseite beginnt mit deinem aktuellen Buch',
        'Falscher Tipp? Lesestatus lässt sich rückgängig machen',
        'Überall zwischen Cover und Liste wechseln',
        'Reihen: viel besser erkannt, mit fehlenden Bänden',
        'Sicherer, und viele Fehler behoben'
      ],
      en: [
        'New menu: Home, Shelf, Add, Reading, Friends',
        'Home starts with your current book',
        'Mistaken tap? Undo a reading status change',
        'Switch between covers and list everywhere',
        'Series: recognised far better, with missing volumes',
        'More secure, with many fixes'
      ]
    }
  },
  {
    version: '1.1.2', date: '2026-10-28',
    items: {
      de: [
        'Fertig gelesen? Das Bewerten-Fenster geht jetzt sofort auf',
        'Schnellere Buchsuche: erste Treffer sofort, mehr Treffer und Cover (u. a. Google Books, K10plus)',
        'Bücher per ISBN werden sofort angelegt, Cover und Details kommen nach',
        'Klarere Meldung, wenn ein Katalog gerade nicht erreichbar ist',
        'Favoriten-Regal, einfachere Listen-Auswahl, Massenbearbeitung im Regal, besserer Booky-Import'
      ],
      en: [
        'Finished a book? The rating sheet now opens right away',
        'Faster book search: first results instantly, more results and covers (incl. Google Books, K10plus)',
        'Books added by ISBN appear immediately, cover and details follow',
        'Clearer message when a catalogue is temporarily unavailable',
        'Favourites shelf, easier list picker, bulk edit on the shelf, better Booky import'
      ]
    }
  },
  {
    version: '1.1.0', date: '2026-10-20',
    items: {
      de: [
        '„Was lese ich als Nächstes?“ – zieht ein zufälliges ungelesenes Buch von deinem Stapel',
        'Erneut gelesen: ein Buch noch einmal eintragen, mit Datum und eigener Bewertung',
        'Jahres-Leseziel nach Büchern und/oder Seiten',
        'Inhaltshinweise je Buch – auf Wunsch werden Cover ausgeblendet',
        'Statistik nach Jahr, Quartal, Monat oder eigenem Zeitraum'
      ],
      en: [
        '"What should I read next?" – picks a random unread book from your pile',
        'Re-reads: log a book again, with dates and a rating per reading',
        'Yearly reading goal in books and/or pages',
        'Content notes per book – covers can be hidden if you want to avoid a topic',
        'Stats by year, quarter, month or a custom range'
      ]
    }
  }
];

const KEY = 'bookshelv-news';
const latest = CHANGELOG[0];
const load = () => { try { return localStorage.getItem(KEY); } catch { return latest.version; /* privater Modus: nicht jedes Mal melden */ } };

class News {
  seen = $state(load());
  /** Gibt es etwas Neues, das diese Person auf diesem Gerät noch nicht gesehen hat? */
  get unread() { return !!session.me && this.seen !== latest.version && session.me.createdAt.slice(0, 10) < latest.date; }
  markSeen() {
    this.seen = latest.version;
    try { localStorage.setItem(KEY, latest.version); } catch { /* egal */ }
  }
}
export const news = new News();
export const itemsOf = (r: Release) => r.items[i18n.lang];
