/**
 * Fehlermeldungen sind im Code deutsch; schickt das Frontend `x-lang: en`, werden sie hier übersetzt.
 * So bleibt der Code lesbar und neue Meldungen fallen ohne Übersetzung einfach auf Deutsch zurück.
 */
const EN: Record<string, string> = {
  'Interner Fehler': 'Internal error',
  'Ungültige ntfy-Adresse (https://ntfy.sh/dein-thema)': 'Invalid ntfy address (https://ntfy.sh/your-topic)',
  'Pushover ist auf dieser Instanz nicht eingerichtet': 'Pushover is not set up on this instance',
  'Ungültiger Pushover-Schlüssel (30 Zeichen)': 'Invalid Pushover key (30 characters)',
  'Telegram ist auf dieser Instanz nicht eingerichtet': 'Telegram is not set up on this instance',
  'Ungültiger Pushover-Token (30 Zeichen)': 'Invalid Pushover token (30 characters)',
  'Ungültiger Telegram-Bot-Token': 'Invalid Telegram bot token',
  'Telegram kennt diesen Bot-Token nicht': 'Telegram does not know this bot token',
  'Ungültiger Zeitraum': 'Invalid period',
  'Eigene Inhalte kannst du nicht melden': 'You cannot report your own content',
  'Zu viele Meldungen – bitte später erneut versuchen': 'Too many reports – please try again later',
  'Nicht möglich': 'Not possible',
  'Unbekannter Push-Dienst': 'Unknown push service',
  'Höchstens 100 Lektüren je Buch': 'At most 100 readings per book',
  'Lektüre nicht gefunden': 'Reading not found',
  'Nur mit Konto auf einer Instanz möglich': 'Only available with an account on an instance',
  'Registrierung nur mit Einladung': 'Sign-up is by invitation only',
  'Diese Instanz nimmt gerade keine neuen Konten auf': 'This instance is not accepting new accounts right now',
  'Zu viele neue Konten von diesem Anschluss – bitte morgen erneut versuchen': 'Too many new accounts from this connection – please try again tomorrow',
  'Gerade melden sich sehr viele an – bitte in einer Stunde erneut versuchen': 'Lots of sign-ups right now – please try again in an hour',
  'Dieser Import wurde schon rückgängig gemacht': 'This import has already been undone',
  'Das Ende liegt vor dem Beginn': 'The end date is before the start date',
  'Datum liegt in der Zukunft': 'The date is in the future',
  'Dieses Exemplar ist nicht mehr in deinem Regal': 'This copy is no longer on your shelf',
  'Name fehlt': 'Name is missing',
  'Höchstens 200 Listen': 'At most 200 lists',
  'Liste ist voll (max. 500 Bücher)': 'List is full (max. 500 books)',
  'Höchstens 5 verschiedene Bücher': 'At most 5 different books',
  'Unbekannter Endpunkt': 'Unknown endpoint',
  'Aktuelles Passwort falsch': 'Current password is wrong',
  'Anmeldename ist schon vergeben': 'This username is already taken',
  'Anmeldename oder Passwort falsch': 'Wrong username or password',
  'Anmeldename: 3–32 Zeichen, nur Buchstaben, Ziffern, . _ -': 'Username: 3–32 characters, only letters, digits, . _ -',
  'Bereits eingerichtet': 'Already set up',
  'Bewertung: 0,5 bis 5 Sterne in halben Schritten': 'Rating: 0.5 to 5 stars in half steps',
  'Datum im Format JJJJ-MM-TT': 'Date must be YYYY-MM-DD',
  'Dieses Regal ist privat': 'This shelf is private',
  'Du bist der einzige Admin – ernenne zuerst einen anderen Admin': 'You are the only admin – make someone else admin first',
  'Du kannst dich nicht selbst entmachten oder sperren': 'You cannot remove your own admin rights or block yourself',
  'Eigenes Konto bitte über die Einstellungen löschen': 'Please delete your own account in the settings',
  'Einladung ungültig oder abgelaufen': 'Invitation invalid or expired',
  'Höchstens 10 offene Einladungen': 'At most 10 open invitations',
  'Kommentar ist leer': 'Comment is empty',
  'Nicht angemeldet': 'Not signed in',
  'Nicht erlaubt': 'Not allowed',
  'Buchdaten ändern dürfen nur, wer das Buch angelegt hat, und Admins': 'Only the creator or an admin may edit book details',
  'Nur für Admins': 'Admins only',
  'ol oder isbn fehlt': 'ol or isbn missing',
  'Passwort falsch': 'Wrong password',
  'Passwort: mindestens 8 Zeichen': 'Password: at least 8 characters',
  'Setup-Token falsch': 'Wrong setup token',
  'Titel fehlt': 'Title is missing',
  'Ungültige Anfrage (JSON erwartet)': 'Invalid request (JSON expected)',
  'Ungültige ID': 'Invalid ID',
  'Ungültige ISBN': 'Invalid ISBN',
  'Ungültige Zahl': 'Invalid number',
  'Ungültiger Text': 'Invalid text',
  'Dieses Exemplar ist schon verliehen': 'This copy is already lent out',
  'An wen? Person auswählen oder Namen eingeben': 'To whom? Pick a person or enter a name',
  'An dich selbst kannst du nicht verleihen': 'You cannot lend a book to yourself',
  'Rückgabe kann nicht vor dem Verleihdatum liegen': 'The return date cannot be before the lending date',
  'Dieses Exemplar ist gerade verliehen – erst als zurückbekommen markieren': 'This copy is currently lent out – mark it as returned first',
  'Bild fehlt oder hat ein ungültiges Format': 'Image is missing or has an invalid format',
  'Bild ist zu groß': 'Image is too large',
  'Ungültige Adresse – Format @name@instanz': 'Invalid address – format @name@instance',
  'Diese Instanz ist nicht gekoppelt': 'This instance is not linked',
  'Ungültige Adresse': 'Invalid address',
  'Ungültige E-Mail-Adresse': 'Invalid email address',
  'Eigene Adresse ist nicht bekannt': 'This instance does not know its own address yet',
  'Das ist diese Instanz': 'That is this instance',
  'Dort läuft keine erreichbare bookshelv-Instanz': 'No reachable bookshelv instance at that address',
  'Die andere Instanz hat die Anfrage abgelehnt': 'The other instance rejected the request',
  'Das Cover ersetzen dürfen nur, wer das Buch angelegt hat, und Admins': 'Only the creator or an admin may replace the cover',
  'Zu viele Fehlversuche – bitte in ein paar Minuten erneut versuchen': 'Too many failed attempts – please try again in a few minutes'
};

const NOUNS: Record<string, string> = {
  Buch: 'Book', Einladung: 'Invitation', Exemplar: 'Copy', Kommentar: 'Comment', Konto: 'Account', Review: 'Review', Eintrag: 'Entry', Verleih: 'Loan', Liste: 'List', Import: 'Import'
};

export function translate(msg: string, lang: string | undefined): string {
  if (lang !== 'en') return msg;
  if (EN[msg]) return EN[msg];
  let m = msg.match(/^(\S+) nicht gefunden$/);
  if (m) return `${NOUNS[m[1]] ?? m[1]} not found`;
  m = msg.match(/^Text zu lang \(max\. (\d+) Zeichen\)$/);
  if (m) return `Text too long (max. ${m[1]} characters)`;
  m = msg.match(/^Erlaubt: (.*)$/);
  if (m) return `Allowed: ${m[1]}`;
  return msg;
}
