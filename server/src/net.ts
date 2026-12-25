/** Adressen: wer fragt an (für die Bremsen), und wohin darf der Server selbst anfragen (Schutz vor SSRF) */
import dns from 'node:dns/promises';
import net from 'node:net';
import type { Context } from 'hono';

const V4: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]
];
const blocked = new net.BlockList();
for (const [a, n] of V4) blocked.addSubnet(a, n, 'ipv4');
// ::/96 deckt ::1 und :: ab, 64:ff9b::/96 (NAT64) und 2002::/16 (6to4) können interne IPv4-Adressen enthalten
for (const [a, n] of [['::', 96], ['64:ff9b::', 96], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as [string, number][]) blocked.addSubnet(a, n, 'ipv6');

/** Loopback, privates Netz, Link-Local, Multicast … (auch als ::ffff:a.b.c.d); was keine Adresse ist, gilt als intern */
export function isPrivateAddress(ip: string): boolean {
  const addr = ip.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const mapped = addr.match(/^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i);
  if (mapped) {
    const v4 = mapped[1] ?? [parseInt(mapped[2], 16), parseInt(mapped[3], 16)].map(n => `${n >> 8}.${n & 255}`).join('.');
    return isPrivateAddress(v4);
  }
  const family = net.isIP(addr);
  return !family || blocked.check(addr, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Adresse der anfragenden Person: der letzte öffentliche Eintrag in X-Forwarded-For. Weiter links kann jede*r
 * hineinschreiben, was er will – Proxys hängen die echte Adresse hinten an.
 */
export function clientIp(c: Context): string {
  const list = (c.req.header('x-forwarded-for') ?? '').split(',').map(s => s.trim()).filter(s => net.isIP(s));
  return list.findLast(ip => !isPrivateAddress(ip)) ?? list.at(-1) ?? 'local';
}

/**
 * Zeigt die URL ins öffentliche Netz? Für Adressen, die Fremde vorgeben (Kopplungsanfrage) oder die frei wählbar sind (ntfy).
 * BOOKSHELV_ALLOW_PRIVATE_HOSTS=1: Instanzen im selben Heimnetz koppeln.
 */
export async function isPublicUrl(url: string): Promise<boolean> {
  if (process.env.BOOKSHELV_ALLOW_PRIVATE_HOSTS === '1' || process.env.BOOKSHELV_FED_ALLOW_HTTP === '1' || process.env.BOOKSHELV_PUSH_ALLOW_HTTP === '1') return true;
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) return !isPrivateAddress(host);
    const found = await dns.lookup(host, { all: true });
    return found.length > 0 && found.every(a => !isPrivateAddress(a.address));
  } catch { return false; }
}
