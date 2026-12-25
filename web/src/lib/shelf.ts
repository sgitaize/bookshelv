import type { ShelfItem } from './api.ts';

/**
 * Passt dieses Exemplar zum Filter? Nur Filter, die einzelne Exemplare betreffen – Lesestand, Favorit und Sprache
 * gelten für das ganze Buch. Sammelaktionen treffen damit nur die Exemplare, die der Filter zeigt.
 */
export function copyMatches(it: Pick<ShelfItem, 'format' | 'lent' | 'sprayedEdges' | 'unsure'>, filter: string): boolean {
  switch (filter) {
    case 'print': case 'ebook': case 'audio': return it.format === filter;
    case 'lent': return it.lent;
    case 'edges': return it.sprayedEdges;
    case 'unsure': return !!it.unsure;
    default: return true;
  }
}
