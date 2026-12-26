<script lang="ts" generics="T">
  // Bücher als Cover-Raster oder als Liste – gemeinsame Darstellung für Regal, Wünsche, Reihen, Autor*innen, Lesen
  import type { Snippet } from 'svelte';
  import Cover from './Cover.svelte';

  type Brief = { title: string; authors: string[]; coverUrl: string | null };
  let { items, view, book, key, href, badges, meta, actions, authors = true, picked, onpick }: {
    items: T[]; view: 'grid' | 'list'; book: (it: T) => Brief; key: (it: T, i: number) => string | number; href: (it: T) => string | null;
    /** liegt auf dem Cover (Raster) bzw. unter der Autor*in (Liste) */
    badges?: Snippet<[T]>;
    meta?: Snippet<[T]>; actions?: Snippet<[T]>; authors?: boolean;
    /** Auswahlmodus: markiert ja/nein; Tippen wählt aus statt zu öffnen */
    picked?: (it: T) => boolean; onpick?: (it: T) => void;
  } = $props();
  const click = (e: MouseEvent, it: T) => { if (onpick) { e.preventDefault(); onpick(it); } };
</script>

{#if view === 'grid'}
  <div class="covers">
    {#each items as it, i (key(it, i))}
      {@const b = book(it)}
      {@const h = href(it)}
      <div class="tile" class:picked={!!onpick && picked?.(it)}>
        <svelte:element this={h ? 'a' : 'div'} class="link" href={h} role={h ? undefined : 'group'} onclick={(e: MouseEvent) => click(e, it)}>
          <span class="cv"><Cover url={b.coverUrl} title={b.title} authors={b.authors} />{@render badges?.(it)}</span>
          <span class="t">{b.title}</span>
          {#if authors && b.authors.length}<span class="a muted">{b.authors.join(', ')}</span>{/if}
          {#if meta}<span class="m muted">{@render meta(it)}</span>{/if}
        </svelte:element>
        {#if actions}<div class="acts">{@render actions(it)}</div>{/if}
      </div>
    {/each}
  </div>
{:else}
  <div class="rows">
    {#each items as it, i (key(it, i))}
      {@const b = book(it)}
      {@const h = href(it)}
      <div class="card row1" class:picked={!!onpick && picked?.(it)}>
        <svelte:element this={h ? 'a' : 'div'} class="link" href={h} role={h ? undefined : 'group'} onclick={(e: MouseEvent) => click(e, it)}>
          <Cover url={b.coverUrl} title={b.title} authors={b.authors} size="sm" />
          <span class="body">
            <strong>{b.title}</strong>
            {#if authors && b.authors.length}<span class="muted small">{b.authors.join(', ')}</span>{/if}
            {#if meta}<span class="muted small">{@render meta(it)}</span>{/if}
            {#if badges}<span class="marks">{@render badges(it)}</span>{/if}
          </span>
        </svelte:element>
        {#if actions}<div class="acts">{@render actions(it)}</div>{/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .link { color: var(--text); min-width: 0; }
  .link:hover { text-decoration: none; }
  .covers { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 1.3rem 0.85rem; }
  @media (min-width: 760px) { .covers { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 2rem 1.5rem; } }
  .tile { min-width: 0; display: flex; flex-direction: column; }
  .tile .link { display: block; flex: 1; }
  .cv { display: block; position: relative; transition: transform 0.25s cubic-bezier(.2,.8,.3,1.2); }
  a.link:hover .cv { transform: translateY(-4px); }
  .t { font-weight: 600; font-size: 0.86rem; margin-top: 0.6rem; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; hyphens: auto; }
  .a { display: block; font-size: 0.8rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .m { display: block; font-size: 0.78rem; line-height: 1.3; margin-top: 0.1rem; overflow-wrap: anywhere; }
  .tile .acts { display: flex; margin-top: 0.2rem; margin-left: -0.4rem; }
  .tile.picked .cv { transform: scale(0.94); outline: 3px solid var(--accent); outline-offset: 2px; border-radius: 6px; }

  .rows { display: grid; gap: 0.6rem; grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)); }
  .row1 { display: flex; align-items: center; gap: 0.5rem; padding: 0.7rem 0.8rem; min-width: 0; }
  .row1 .link { display: flex; align-items: center; gap: 0.9rem; flex: 1; }
  .body { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.1rem; }
  .body strong { font-weight: 600; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; hyphens: auto; }
  .body .small { overflow-wrap: anywhere; }
  .marks { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; margin-top: 0.15rem; }
  .marks:not(:has(*)) { display: none; }
  .row1 .acts { display: flex; flex-direction: column; gap: 0.2rem; flex: none; }
  .row1.picked { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
</style>
