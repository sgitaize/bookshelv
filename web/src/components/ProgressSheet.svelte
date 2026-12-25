<script lang="ts">
  import { QueuedError } from '../lib/offline.svelte.ts';
  import { api, percent, type BookBrief, type Reading, type Reread, type ReadStatus } from '../lib/api.ts';
  import { toast, toastError } from '../lib/state.svelte.ts';
  import { today } from '../lib/day.ts';
  import Sheet from './Sheet.svelte';
  import Cover from './Cover.svelte';
  import { t } from '../lib/i18n.svelte.ts';

  // Fortschritt eintragen: Seite oder Prozent, oder direkt "fertig" (onfinished → danach bewerten)
  let { item, onclose, onsaved, onfinished }: {
    /** rereadId: Fortschritt gehört zu einer weiteren Lektüre */
    item: { book: BookBrief; progress: number | null; status: ReadStatus; rereadId?: number | null } | null;
    onclose: () => void; onsaved: () => void; onfinished?: (book: BookBrief) => void;
  } = $props();

  let mode = $state<'pages' | 'percent'>('pages');
  let value = $state('');
  let busy = $state(false);

  $effect(() => {
    if (!item) return;
    mode = item.book.pages ? 'pages' : 'percent';
    value = item.progress ? String(item.progress) : '';
  });

  /** Umschalten rechnet den eingetragenen Wert um – 120 Seiten sind nicht 120 % */
  function setMode(m: typeof mode) {
    const pages = item?.book.pages, n = Number(value);
    if (m === mode) return;
    if (pages && value !== '' && !isNaN(n)) value = String(m === 'percent' ? Math.min(100, Math.round((n / pages) * 100)) : Math.min(pages, Math.round((n / 100) * pages)));
    mode = m;
  }

  async function save(status?: ReadStatus) {
    if (!item) return;
    const book = item.book;
    let finished = status === 'read' && item.status !== 'read';
    busy = true;
    try {
      const n = Number(value);
      // Prozent ohne bekannte Seitenzahl: als Seiten von 100 speichern
      const progress = status ? undefined : mode === 'percent' && item.book.pages ? Math.round((n / 100) * item.book.pages) : n;
      if (item.rereadId) {
        const list = await api.patch<Reread[]>(`/rereads/${item.rereadId}`, status ? { finishedAt: today() } : { progress });
        finished = !!list.find(r => r.id === item!.rereadId)?.finishedAt;
      } else {
        const r = await api.put<Reading>(`/books/${item.book.id}/reading`, status ? { status } : { progress });
        finished = r.status === 'read' && item.status !== 'read';
      }
      const rate = finished && !item.rereadId;
      toast(finished ? t('progress.finished', { title: item.book.title }) : t('progress.saved'));
      onsaved();
      onclose();
      if (rate) onfinished?.(book);
    } catch (e) {
      toastError(e);
      if (e instanceof QueuedError) { onclose(); if (finished) onfinished?.(book); }
    } finally { busy = false; }
  }
</script>

<Sheet open={!!item} {onclose} title={t('progress.title')}>
  {#if item}
    <div class="head">
      <Cover url={item.book.coverUrl} title={item.book.title} size="sm" />
      <div>
        <strong>{item.book.title}</strong>
        <p class="muted small">{item.book.pages ? t('progress.pages', { n: item.book.pages }) : ''}{t('progress.pctRead', { n: percent(item.progress, item.book.pages) })}</p>
      </div>
    </div>
    <form class="stack" onsubmit={e => { e.preventDefault(); save(); }}>
      {#if item.book.pages}
        <div class="segmented">
          <button type="button" class:active={mode === 'pages'} onclick={() => setMode('pages')}>{t('progress.page')}</button>
          <button type="button" class:active={mode === 'percent'} onclick={() => setMode('percent')}>{t('progress.percent')}</button>
        </div>
      {/if}
      <label class="field">
        <span>{mode === 'pages' ? t('progress.onPage', { n: item.book.pages ?? 0 }) : t('progress.pctLabel')}</span>
        <!-- svelte-ignore a11y_autofocus -->
        <input bind:value inputmode="numeric" type="number" min="0" max={mode === 'pages' ? item.book.pages : 100} required autofocus />
      </label>
      <div class="row">
        <button class="primary grow" disabled={busy}>{t('common.save')}</button>
        <button type="button" class="dark" onclick={() => save('read')} disabled={busy}>{t('progress.done')}</button>
      </div>
    </form>
  {/if}
</Sheet>

<style>
  .head { display: flex; gap: 0.9rem; align-items: center; margin-bottom: 1rem; }
  .head p { margin: 0; }
  .grow { flex: 1; }
  .segmented { align-self: start; }
</style>
