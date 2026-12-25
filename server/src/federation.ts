/**
 * Föderation – Kern: Instanz-Identität (Ed25519), signierte Nachrichten, Zustellwarteschlange.
 *
 * Protokoll: POST <andere Instanz>/api/fed/inbox mit JSON-Body und den Headern
 *   x-bs-origin    URL der sendenden Instanz (z. B. https://books.example.org)
 *   x-bs-date      Zeitpunkt (ISO), max. 5 Minuten Abweichung
 *   x-bs-signature base64(Ed25519-Signatur über "<date>\n<sha256(body)>")
 * Angenommen wird nur von gekoppelten Instanzen (Ausnahme: die Kopplungsanfrage selbst).
 */
import { HTTPException } from 'hono/http-exception';
import crypto from 'node:crypto';
import { db } from './db.ts';
import { config } from './config.ts';
import { isPublicUrl } from './net.ts';

// ---------- Einstellungen / eigene Identität ----------

export function setting(key: string): string | null {
  return (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
}
export function setSetting(key: string, value: string) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** Schlüsselpaar beim ersten Bedarf erzeugen und in der DB ablegen */
function keys() {
  let priv = setting('fed_private_key');
  let pub = setting('fed_public_key');
  if (!priv || !pub) {
    const kp = crypto.generateKeyPairSync('ed25519');
    priv = kp.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    pub = kp.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    setSetting('fed_private_key', priv);
    setSetting('fed_public_key', pub);
  }
  return { priv, pub };
}
export const publicKey = () => keys().pub;

/**
 * Eigene öffentliche URL: BOOKSHELV_PUBLIC_URL, sonst beim ersten Admin-Aufruf aus Host/Proto gemerkt.
 * Ohne bekannte URL kann nicht föderiert werden.
 */
export function selfUrl(): string | null {
  return process.env.BOOKSHELV_PUBLIC_URL?.replace(/\/$/, '') ?? setting('public_url');
}
export function rememberSelfUrl(url: string) {
  if (!process.env.BOOKSHELV_PUBLIC_URL && !setting('public_url')) setSetting('public_url', url.replace(/\/$/, ''));
}
export const instanceName = () => setting('instance_name') ?? 'bookshelv';

/** Nur https (http nur zum lokalen Testen per BOOKSHELV_FED_ALLOW_HTTP=1), keine Pfade/Credentials */
export function normalizeUrl(input: string): string | null {
  try {
    const u = new URL(input.trim().includes('://') ? input.trim() : `https://${input.trim()}`);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && process.env.BOOKSHELV_FED_ALLOW_HTTP === '1')) return null;
    if (u.username || u.password) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

// ---------- Signaturen ----------

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function signedHeaders(body: string): Record<string, string> {
  const date = new Date().toISOString();
  const sig = crypto.sign(null, Buffer.from(`${date}\n${sha256(body)}`), keys().priv).toString('base64');
  return { 'content-type': 'application/json', 'x-bs-origin': selfUrl() ?? '', 'x-bs-date': date, 'x-bs-signature': sig, 'user-agent': config.userAgent };
}

export function verify(body: string, date: string | undefined, signature: string | undefined, pem: string): boolean {
  if (!date || !signature) return false;
  const t = Date.parse(date);
  if (!Number.isFinite(t) || Math.abs(Date.now() - t) > 5 * 60_000) return false;
  try {
    return crypto.verify(null, Buffer.from(`${date}\n${sha256(body)}`), pem, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

// ---------- Versand ----------

export type Instance = { id: number; url: string; name: string | null; public_key: string; status: string };

/** Direkt senden (für Kopplung/Nachschlagen, wo eine Antwort gebraucht wird) */
export async function sendNow(url: string, path: string, payload: unknown): Promise<{ ok: boolean; status: number; data: unknown }> {
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(`${url}${path}`, { method: 'POST', headers: signedHeaders(body), body, signal: AbortSignal.timeout(10_000), redirect: 'error' });
    let data: unknown = null;
    try { data = await res.json(); } catch { /* leer */ }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

/** Antwort höchstens so groß lesen – die Gegenstelle ist fremd */
async function limitedJson(res: Response, max = 256 * 1024): Promise<unknown> {
  if (Number(res.headers.get('content-length')) > max) throw new Error('zu groß');
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (res.body) for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += chunk.length) > max) throw new Error('zu groß');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** Info-Dokument einer anderen Instanz abrufen; untrusted: die Adresse kommt von außen, nicht von einem Admin */
export async function fetchInfo(url: string, untrusted = false): Promise<{ name: string; publicKey: string; url: string } | null> {
  try {
    if (untrusted && !await isPublicUrl(url)) return null;
    const res = await fetch(`${url}/api/fed/info`, { signal: AbortSignal.timeout(10_000), redirect: 'error', headers: { 'user-agent': config.userAgent } });
    if (!res.ok) return null;
    const j = await limitedJson(res) as { software?: string; name?: string; publicKey?: string; url?: string };
    if (j.software !== 'bookshelv' || typeof j.publicKey !== 'string') return null;
    return { name: String(j.name ?? url).slice(0, 80), publicKey: j.publicKey, url: normalizeUrl(String(j.url ?? url)) ?? url };
  } catch {
    return null;
  }
}

/** An eine oder alle gekoppelten Instanzen einreihen; Zustellung asynchron mit Wiederholung */
export function enqueue(payload: unknown, instanceId?: number) {
  const targets = instanceId
    ? [instanceId]
    : (db.prepare(`SELECT id FROM instances WHERE status = 'linked'`).all() as { id: number }[]).map(r => r.id);
  const body = JSON.stringify(payload);
  for (const id of targets) db.prepare('INSERT INTO outbox (instance_id, body) VALUES (?, ?)').run(id, body);
  if (targets.length) setImmediate(() => { deliver().catch(() => {}); });
}

let delivering = false;
// Wartezeiten nach Fehlversuchen: 1 min, 5 min, 30 min, 2 h, 6 h, dann alle 12 h – nach 3 Tagen aufgeben
const BACKOFF_MIN = [1, 5, 30, 120, 360, 720];

/** Worum es in einer Nachricht geht – Nachrichten zum selben Gegenstand müssen in der richtigen Reihenfolge ankommen */
function subjectOf(body: string): string {
  try {
    const m = JSON.parse(body) as Record<string, any>;
    if (m.type === 'Review' || m.type === 'ReviewDelete') return `review ${m.review?.id ?? m.id}`;
    if (m.type === 'LoanOffer' || m.type === 'LoanDelete') return `loan ${m.loan?.id ?? m.id}`;
    if (m.type === 'LoanReturn') return m.loanOf === 'sender' ? `loan ${m.id}` : `borrowed ${m.id}`;
    if (/^Friend/.test(m.type)) return `friend ${m.from?.id} ${m.to?.username}`;
  } catch { /* unten */ }
  return '';
}

export async function deliver() {
  if (delivering || !selfUrl()) return;
  delivering = true;
  try {
    const queue = db.prepare(`
      SELECT o.id, o.instance_id, o.body, o.attempts, o.created_at, i.url, o.next_at <= datetime('now') AS due
      FROM outbox o JOIN instances i ON i.id = o.instance_id WHERE i.status = 'linked' ORDER BY o.id LIMIT 2000
    `).all() as { id: number; instance_id: number; body: string; attempts: number; created_at: string; url: string; due: number }[];
    // was noch auf einen neuen Versuch wartet, hält spätere Nachrichten zum selben Gegenstand zurück:
    // sonst käme die Löschung vor der Bewertung an und die gelöschte Bewertung stünde dort wieder
    const waiting = new Set<string>(), down = new Set<number>();
    let sent = 0;
    for (const m of queue) {
      if (sent >= 50) break;
      const subject = subjectOf(m.body), key = `${m.instance_id} ${subject}`;
      if (!m.due || down.has(m.instance_id) || (subject && waiting.has(key))) { waiting.add(key); continue; }
      sent++;
      let ok = false;
      try {
        const res = await fetch(`${m.url}/api/fed/inbox`, { method: 'POST', headers: signedHeaders(m.body), body: m.body, signal: AbortSignal.timeout(10_000), redirect: 'error' });
        // 4xx (außer 429) = dauerhaft abgelehnt → nicht endlos wiederholen
        ok = res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429);
      } catch { down.add(m.instance_id); /* nicht erreichbar → in diesem Durchgang nichts weiter dorthin */ }
      const age = Date.now() - Date.parse(m.created_at.replace(' ', 'T') + 'Z');
      if (ok || age > 3 * 86400_000) db.prepare('DELETE FROM outbox WHERE id = ?').run(m.id);
      else {
        waiting.add(key);
        const wait = BACKOFF_MIN[Math.min(m.attempts, BACKOFF_MIN.length - 1)];
        db.prepare(`UPDATE outbox SET attempts = attempts + 1, next_at = datetime('now', ?) WHERE id = ?`).run(`+${wait} minutes`, m.id);
      }
    }
  } finally {
    delivering = false;
  }
}

/** Unter Passenger schlafen Prozesse – daher Timer UND Anstoß bei eingehenden Anfragen */
let lastKick = 0;
export function kickDelivery() {
  if (Date.now() - lastKick < 20_000) return;
  lastKick = Date.now();
  setImmediate(() => { deliver().catch(() => {}); });
}

// ---------- Entfernte Personen ----------

export function upsertActor(instanceId: number, a: { id: number; username: string; displayName: string }): number {
  if (!Number.isInteger(a?.id) || typeof a.username !== 'string') throw new HTTPException(400, { message: 'Absender fehlt' });
  db.prepare(`
    INSERT INTO remote_actors (instance_id, remote_id, username, display_name) VALUES (?, ?, ?, ?)
    ON CONFLICT (instance_id, remote_id) DO UPDATE SET username = excluded.username, display_name = excluded.display_name, updated_at = datetime('now')
  `).run(instanceId, a.id, String(a.username).slice(0, 32), String(a.displayName).slice(0, 60));
  return (db.prepare('SELECT id FROM remote_actors WHERE instance_id = ? AND remote_id = ?').get(instanceId, a.id) as { id: number }).id;
}

/** "@anna@books.example.org" → Handle-Teile */
export function parseHandle(h: string): { username: string; host: string } | null {
  const m = h.trim().match(/^@?([a-zA-Z0-9._-]{3,32})@([a-z0-9.-]+(?::\d+)?)$/i);
  return m ? { username: m[1], host: m[2].toLowerCase() } : null;
}

export const handleOf = (username: string, instanceUrl: string) => `@${username}@${new URL(instanceUrl).host}`;

/** "@anna@host" bei der gekoppelten Instanz nachschlagen → remote_actors-ID; Fehler als HTTP-Meldung */
export async function resolveHandle(handle: string): Promise<{ actorId: number; inst: Instance }> {
  const h = parseHandle(handle);
  if (!h) throw new HTTPException(400, { message: 'Ungültige Adresse – Format @name@instanz' });
  const inst = (db.prepare(`SELECT * FROM instances WHERE status = 'linked'`).all() as Instance[]).find(i => new URL(i.url).host === h.host);
  if (!inst) throw new HTTPException(400, { message: 'Diese Instanz ist nicht gekoppelt' });
  const res = await sendNow(inst.url, '/api/fed/lookup', { username: h.username });
  if (!res.ok) throw new HTTPException(404, { message: 'Konto nicht gefunden' });
  return { actorId: upsertActor(inst.id, res.data as { id: number; username: string; displayName: string }), inst };
}
