/**
 * Cover- oder Listenansicht: ein Umschalter für alle Seiten, auf denen Bücher stehen (components/ViewSwitch.svelte).
 * Die Wahl gilt je Bereich und bleibt auf dem Gerät gespeichert.
 */
import type { Key } from './i18n.svelte.ts';

export type View = 'grid' | 'list' | 'table';
export const VIEW_LABEL: Record<View, Key> = { grid: 'list.viewGrid', list: 'list.viewList', table: 'list.viewTable' };

// Voreinstellung = so sah der Bereich bisher aus
const DEFAULTS = { shelf: 'grid', wishlist: 'list', lists: 'list', series: 'list', authors: 'grid', reading: 'grid' } as const satisfies Record<string, View>;
export type Place = keyof typeof DEFAULTS;

// Leselisten hatten den Umschalter zuerst; ihr Schlüssel bleibt, damit die alte Wahl weiter gilt
const keyOf = (p: Place) => (p === 'lists' ? 'bookshelv-list-view' : `bookshelv-view-${p}`);
const read = (p: Place): View => {
  const v = localStorage.getItem(keyOf(p));
  return v === 'grid' || v === 'list' || (v === 'table' && p === 'lists') ? v : DEFAULTS[p];
};

export const views = $state(Object.fromEntries(Object.keys(DEFAULTS).map(p => [p, read(p as Place)])) as Record<Place, View>);

export function setView(p: Place, v: View) {
  views[p] = v;
  try { localStorage.setItem(keyOf(p), v); } catch { /* Speicher voll */ }
}
