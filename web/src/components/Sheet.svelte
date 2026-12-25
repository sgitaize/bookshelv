<script lang="ts">
  import type { Snippet } from 'svelte';
  import { fly, fade } from 'svelte/transition';
  import Icon from './Icon.svelte';
  import { t } from '../lib/i18n.svelte.ts';

  // Bottom-Sheet auf dem Handy, zentrierter Dialog auf dem Desktop
  let { open, onclose, children, title }: { open: boolean; onclose: () => void; children: Snippet; title?: string } = $props();

  let el = $state<HTMLElement | null>(null);

  function onkey(e: KeyboardEvent) {
    // liegt ein Dialog über einem anderen, gehört die Taste nur dem obersten
    if (!open || !el || [...document.querySelectorAll('.sheet')].at(-1) !== el) return;
    if (e.key === 'Escape') return onclose();
    if (e.key !== 'Tab') return;
    const all = [...el.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex="0"]')]
      .filter(x => x.tabIndex >= 0 && !(x as HTMLButtonElement).disabled && x.offsetParent);
    const first = all[0], last = all.at(-1);
    if (!first || !last) return;
    if (!el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /** Beim Öffnen springt der Fokus in den Dialog, beim Schließen zurück zum auslösenden Knopf */
  function focusIn(node: HTMLElement) {
    const from = document.activeElement as HTMLElement | null;
    if (!node.contains(from)) node.focus({ preventScroll: true });
    return { destroy: () => { if (from?.isConnected) from.focus({ preventScroll: true }); } };
  }
</script>

<svelte:window onkeydown={onkey} />

{#if open}
  <div class="backdrop" transition:fade={{ duration: 150 }} onclick={onclose} role="presentation"></div>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabindex="-1" bind:this={el} use:focusIn transition:fly={{ y: 400, duration: 260, opacity: 1 }}>
    <div class="head">
      {#if title}<h2>{title}</h2>{/if}
      <button class="icon ghost" onclick={onclose} aria-label={t('common.close')}><Icon name="x" /></button>
    </div>
    <div class="body">{@render children()}</div>
  </div>
{/if}

<style>
  .backdrop { position: fixed; inset: 0; background: rgb(0 0 0 / 0.55); backdrop-filter: blur(3px); z-index: 50; }
  .sheet {
    position: fixed;
    z-index: 51;
    left: 0; right: 0; bottom: 0;
    max-height: 92dvh;
    overflow: auto;
    overscroll-behavior: contain;
    outline: none;
    text-align: left;
    background: var(--surface);
    border-radius: 22px 22px 0 0;
    border: 1px solid var(--line);
    padding: 0.6rem 1.2rem calc(1.4rem + env(safe-area-inset-bottom));
    box-shadow: 0 -10px 40px rgb(0 0 0 / 0.4);
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; position: sticky; top: 0; background: var(--surface); padding-top: 0.4rem; z-index: 1; }
  .head h2 { margin: 0; }
  .head::before {
    content: ''; position: absolute; left: 50%; top: 0; translate: -50% 0;
    width: 38px; height: 4px; border-radius: 4px; background: var(--surface-3);
  }
  .body { padding-top: 0.6rem; }
  @media (min-width: 720px) {
    .sheet {
      left: 50%; right: auto; bottom: auto; top: 50%;
      translate: -50% -50%;
      width: min(560px, 92vw);
      border-radius: 20px;
    }
    .head::before { display: none; }
  }
</style>
