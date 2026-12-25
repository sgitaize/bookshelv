<script lang="ts">
  // „Lese ich gerade“: je Buch eine Zeile mit Cover, Fortschritt und einer Hauptaktion (Startseite, Lesen → Aktuell)
  import { api, percent, type ReadingItem, type BookBrief, type BookReviews, type Review } from '../lib/api.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import Cover from './Cover.svelte';
  import ProgressSheet from './ProgressSheet.svelte';
  import ReviewSheet from './ReviewSheet.svelte';

  let { items, onchange }: { items: ReadingItem[]; onchange: () => void } = $props();

  let editing = $state<ReadingItem | null>(null);
  // nach „Fertig“ direkt bewerten (vorhandene eigene Bewertung vorbelegen)
  let reviewing = $state<{ book: BookBrief; existing: Review | null } | null>(null);
  async function askReview(book: BookBrief) {
    const r = await api.get<BookReviews>(`/books/${book.id}/reviews`).catch(() => null);
    reviewing = { book, existing: r?.reviews.find(x => x.mine) ?? null };
  }
</script>

<!-- bleibt auch ohne Bücher eingebunden: das Bewerten-Fenster öffnet sich, nachdem das letzte Buch fertig ist -->
{#if items.length}<div class="now">
  {#each items as r (`${r.book.id}-${r.rereadId ?? 0}`)}
    {@const pct = percent(r.progress, r.book.pages)}
    <article class="card reading">
      <a class="cv" href="/book/{r.book.id}" aria-label={r.book.title}><Cover url={r.book.coverUrl} title={r.book.title} authors={r.book.authors} /></a>
      <div class="body">
        <a class="title" href="/book/{r.book.id}">{r.book.title}</a>
        {#if r.book.authors.length}<p class="muted small by">{r.book.authors.join(', ')}</p>{/if}
        <p class="small pct">{t('pct', { n: pct })}{#if r.progress && r.book.pages}{' '}· {t('book.pageOf', { p: r.progress, n: r.book.pages })}{/if}</p>
        <span class="track"><span class="fill" style="width: {pct}%"></span></span>
        <button class="bar" onclick={() => (editing = r)}>{t('progress.enter')}</button>
      </div>
    </article>
  {/each}
</div>{/if}

<ProgressSheet item={editing} onclose={() => (editing = null)} onsaved={onchange} onfinished={askReview} />
<ReviewSheet open={!!reviewing} bookId={reviewing?.book.id ?? 0} title={reviewing?.book.title ?? ''} existing={reviewing?.existing ?? null}
  onclose={() => (reviewing = null)} onsaved={onchange} />

<style>
  .now { display: grid; gap: 0.7rem; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); }
  .reading { display: flex; gap: 1rem; padding: 0.9rem; align-items: flex-start; }
  .cv { width: 92px; flex: none; }
  .body { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.35rem; }
  .body p { margin: 0; }
  .title { color: var(--text); font-weight: 600; hyphens: auto; }
  .title, .by { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .pct { margin-top: 0.2rem; }
  .track { display: block; height: 8px; border-radius: 4px; background: var(--surface-3); overflow: hidden; }
  .fill { display: block; height: 100%; background: var(--progress); border-radius: 4px; }
  .bar { justify-self: start; margin-top: 0.3rem; font-size: 0.88rem; padding: 0.45em 0.9em; max-width: 100%; white-space: normal; text-align: center; }
</style>
