<script lang="ts">
  // Buchcover mit leichtem 3D-Buchrücken; ohne Bild wird ein farbiges Cover aus dem Titel erzeugt
  import { avoid } from '../lib/state.svelte.ts';
  import Icon from './Icon.svelte';

  let { url, title, authors = [], size = 'md' }: {
    url: string | null; title: string; authors?: string[]; size?: 'sm' | 'md' | 'lg';
  } = $props();

  let failed = $state(false);
  // Inhaltshinweis, den ich meiden will → Cover verdeckt (aufdecken auf der Buchseite)
  const hidden = $derived(!!url && avoid.covers.includes(url) && !avoid.revealed.includes(url));

  const hue = $derived([...title].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7));
  // lange Wörter („Wunschbuch“, „Schatten“) kleiner setzen, damit sie nicht mitten im Wort brechen
  // ab 15 Zeichen wird getrennt statt weiter verkleinert – sonst ist „Buddenbrooks“ nicht mehr lesbar
  const longest = $derived(Math.max(6, ...title.split(/[\s-]+/).map(w => w.length)));
  const fit = $derived(Math.round(155 / (Math.min(14, longest) * (title.length > 60 ? 1.2 : 1))));
</script>

<div class="cover {size}" style="--hue: {hue}">
  {#if url && !failed}
    <img src={url} alt="" loading="lazy" decoding="async" class:hidden onerror={() => (failed = true)} />
    {#if hidden}<span class="veil"><Icon name="shield" size={size === 'sm' ? 16 : 26} /></span>{/if}
  {:else}
    <div class="generated">
      <span class="t" class:split={longest > 14} style="--fit: {fit}cqi">{title}</span>
      {#if authors.length}<span class="a">{authors[0]}</span>{/if}
    </div>
  {/if}
</div>

<style>
  .cover {
    position: relative;
    aspect-ratio: 2 / 3;
    border-radius: 3px 6px 6px 3px;
    overflow: hidden;
    background: var(--surface-3);
    box-shadow: var(--cover-shadow);
  }
  /* Buchrücken-Glanz links */
  .cover::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, rgb(0 0 0 / 0.18) 0, rgb(255 255 255 / 0.15) 2.5%, rgb(0 0 0 / 0.05) 5%, transparent 9%);
    pointer-events: none;
  }
  .sm { width: 56px; flex-shrink: 0; }
  .md { width: 100%; }
  .lg { width: min(220px, 55vw); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
  img.hidden { filter: blur(14px) saturate(0.4); transform: scale(1.15); }
  .veil { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; background: rgb(0 0 0 / 0.35); }
  .generated {
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 14% 12% 12% 16%;
    background: linear-gradient(160deg, hsl(var(--hue) 35% 42%), hsl(calc(var(--hue) + 30) 40% 28%));
    color: hsl(var(--hue) 40% 92%);
  }
  .t { font-weight: 600; font-size: 0.95em; line-height: 1.15; overflow-wrap: anywhere; hyphens: manual; }
  .t.split { hyphens: auto; }
  /* längstes Wort passt in die Breite (Zeichen ~0,6 em) */
  .t { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 7; line-clamp: 7; overflow: hidden; }
  .generated { container-type: inline-size; }
  .generated .t { font-size: min(0.95em, var(--fit)); }
  .a { font-size: min(0.7em, 9cqi); opacity: 0.8; }
  .sm .generated { padding: 10%; }
  .sm .a { display: none; }
  .sm .generated .t { font-size: min(0.5rem, var(--fit)); }
  .lg .generated .t { font-size: min(1.4rem, var(--fit)); }
</style>
