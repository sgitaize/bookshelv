/**
 * Kalendertage. „Heute“ ist der Tag der Person, nicht der des Servers: Der Client schickt ihn als `x-today` mit,
 * sonst stünde kurz nach Mitternacht (Server in UTC) noch „gestern“ am gelesenen Buch.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { MiddlewareHandler } from 'hono';

const store = new AsyncLocalStorage<{ day?: string; old: boolean }>();
const DAY = 86400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** echter Kalendertag im Format JJJJ-MM-TT (2026-02-31 gibt es nicht) */
export const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && iso(t) === v;
};

export const today = () => {
  const d = new Date();
  return store.getStore()?.day ?? iso(d.getTime() - d.getTimezoneOffset() * 60_000);
};
export const plusDays = (day: string, n: number) => iso(Date.parse(`${day}T00:00:00Z`) + n * DAY);

/**
 * Apps bis 1.1.2 bringen ihre eigene, ältere Oberfläche mit und schicken kein `x-today`. Was sie nicht verstehen,
 * bekommen sie wie früher (Leserunden ohne „Mitlesen“, kein zweites Mal Lesen auf der Startseite, Verlauf ohne Blättern).
 */
export const oldClient = () => store.getStore()?.old ?? false;
/** Spätester Tag, den man eintragen darf: Alte Apps nennen ihren Tag nicht – bei ihnen kann schon morgen sein */
export const latestDay = () => (oldClient() ? plusDays(today(), 1) : today());

/** Nur glaubwürdige Angaben: Zeitzonen liegen höchstens einen Tag um UTC herum */
export const withToday: MiddlewareHandler = (c, next) => {
  const v = c.req.header('x-today');
  const day = isDay(v) && Math.abs(Date.parse(v) - Date.parse(iso(Date.now()))) <= DAY ? v : undefined;
  return store.run({ day, old: v === undefined }, next);
};
