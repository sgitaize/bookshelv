<script lang="ts" module>
  import type { Key } from '../lib/i18n.svelte.ts';
  type Tab = { href: string; label: Key };
  export type Section = 'shelf' | 'reading' | 'friends';
  /** Aufbau der App: jeder Bereich der Hauptnavigation mit seinen Seiten */
  export const SECTIONS: Record<Section, Tab[]> = {
    shelf: [
      { href: '/library', label: 'tab.books' }, { href: '/loans', label: 'tab.loans' }, { href: '/wishlist', label: 'tab.wishes' },
      { href: '/lists', label: 'tab.lists' }, { href: '/series', label: 'tab.series' }
    ],
    reading: [
      { href: '/reading', label: 'tab.current' }, { href: '/stats', label: 'tab.stats' }, { href: '/goal', label: 'tab.goal' },
      { href: '/history', label: 'tab.history' }, { href: '/wrapup', label: 'tab.wrapup' }
    ],
    friends: [
      { href: '/feed', label: 'tab.feed' }, { href: '/people', label: 'tab.people' }, { href: '/reads', label: 'tab.reads' }
    ]
  };
  /** zu welchem Bereich gehört ein Pfad (auch Unterseiten wie /lists/3)? */
  export function sectionOf(path: string): Section | null {
    for (const [s, tabs] of Object.entries(SECTIONS)) if (tabs.some(x => path === x.href || path.startsWith(x.href + '/'))) return s as Section;
    return path === '/share' ? 'reading' : null;
  }
</script>

<script lang="ts">
  import { router } from '../lib/router.svelte.ts';
  import { t } from '../lib/i18n.svelte.ts';

  // nur auf den Hauptseiten eines Bereichs; Unterseiten (eine Liste, eine Leserunde) haben ihren Zurück-Weg
  const tabs = $derived(Object.values(SECTIONS).find(l => l.some(x => x.href === router.path)));
  let bar = $state<HTMLElement>();
  // schmale Geräte: aktiven Reiter ins Bild holen
  $effect(() => {
    const on = bar?.querySelector<HTMLElement>('[aria-current]');
    if (router.path && bar && on) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  });
</script>

{#if tabs}
  <nav class="tabs" bind:this={bar} aria-label={t('nav.section')}>
    {#each tabs as x (x.href)}
      <a href={x.href} aria-current={x.href === router.path ? 'page' : undefined}>{t(x.label)}</a>
    {/each}
  </nav>
{/if}

<style>
  .tabs {
    display: flex; gap: 1.1rem; overflow-x: auto; scrollbar-width: none; position: relative;
    margin: -0.6rem 0 1.4rem; border-bottom: 1px solid var(--line);
  }
  .tabs::-webkit-scrollbar { display: none; }
  .tabs a { flex: none; padding: 0.75rem 0 0.65rem; min-height: 44px; font-size: 0.92rem; color: var(--muted); border-bottom: 2px solid transparent; }
  .tabs a:hover { color: var(--text); text-decoration: none; }
  .tabs a[aria-current] { color: var(--text); font-weight: 600; border-color: var(--accent); }
  @media (max-width: 420px) { .tabs { justify-content: space-between; gap: 0.7rem; } .tabs a { font-size: 0.85rem; } }
</style>
