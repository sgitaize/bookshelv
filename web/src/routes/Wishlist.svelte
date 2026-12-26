<script lang="ts">
  import { api, type BookBrief } from '../lib/api.ts';
  import { session, toastError } from '../lib/state.svelte.ts';
  import { t, tn, fmtDate } from '../lib/i18n.svelte.ts';
  import BookItems from '../components/BookItems.svelte';
  import ViewSwitch from '../components/ViewSwitch.svelte';
  import { views } from '../lib/view.svelte.ts';
  import Icon from '../components/Icon.svelte';
  import ListSheet from '../components/ListSheet.svelte';
  import Loading from '../components/Loading.svelte';

  // ohne userId: eigene Wunschliste; sonst die eines Freundes (Geschenkideen)
  let { userId }: { userId?: number } = $props();
  type Wish = { note: string | null; addedAt: string; book: BookBrief };
  let items = $state<Wish[] | null>(null);
  let ownerName = $state('');
  // Wunschbuch direkt in eine Leseliste legen
  let listFor = $state<number | null>(null);
  const own = $derived(!userId || userId === session.me?.id);
  const view = $derived(views.wishlist === 'grid' ? 'grid' as const : 'list' as const);

  $effect(() => {
    items = null;
    api.get<Wish[]>(own ? '/wishlist' : `/users/${userId}/wishlist`).then(r => (items = r)).catch(toastError);
    if (!own) api.get<{ displayName: string }>(`/users/${userId}/profile`).then(p => (ownerName = p.displayName)).catch(() => {});
  });

  async function remove(w: Wish) {
    try {
      await api.del(`/books/${w.book.id}/wishlist`);
      items = items!.filter(x => x !== w);
    } catch (e) { toastError(e); }
  }
</script>

<section class="stack">
  <h1>{own ? t('wish.title') : t('wish.of', { name: ownerName })}</h1>
  {#if own}<p class="muted">{t('wish.info')}</p>{/if}
  {#if items?.length}<div class="spread"><span class="muted">{tn('n.books', items.length)}</span><ViewSwitch place="wishlist" /></div>{/if}
  {#if items === null}
    <Loading />
  {:else if !items.length}
    <div class="empty">
      <p>{own ? t('wish.empty') : t('wish.emptyOther')}</p>
      {#if own}<a class="btn primary" href="/add?tab=search"><Icon name="search" size={16} /> {t('add.title')}</a>{/if}
    </div>
  {:else}
    <BookItems {items} view={view} book={w => w.book} key={w => w.book.id} href={w => `/book/${w.book.id}`} actions={own ? acts : undefined}>
      {#snippet meta(w)}{#if w.note}<span class="note">{w.note}</span>{/if}{#if view === 'list'}{t('wish.since', { d: fmtDate(w.addedAt) })}{/if}{/snippet}
    </BookItems>
  {/if}
</section>

{#snippet acts(w: Wish)}
  <button class="icon ghost" onclick={() => (listFor = w.book.id)} aria-label={t('wish.toList')} title={t('wish.toList')}><Icon name="list" size={18} /></button>
  <button class="icon ghost" onclick={() => remove(w)} aria-label={t('wish.remove')} title={t('wish.remove')}><Icon name="x" size={18} /></button>
{/snippet}

<ListSheet bookId={listFor ?? 0} open={listFor !== null} onclose={() => (listFor = null)} />

<style>
  .note { display: block; color: var(--text); }
</style>
