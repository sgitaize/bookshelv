<script lang="ts">
  // Lesen → Aktuell: was läuft, was als Nächstes kommt, was zuletzt fertig wurde
  import { api, type BookBrief, type Home } from '../lib/api.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import { toastError } from '../lib/state.svelte.ts';
  import BookItems from '../components/BookItems.svelte';
  import ViewSwitch from '../components/ViewSwitch.svelte';
  import { views } from '../lib/view.svelte.ts';
  import Icon from '../components/Icon.svelte';
  import Loading from '../components/Loading.svelte';
  import NextSheet from '../components/NextSheet.svelte';
  import ReadingNow from '../components/ReadingNow.svelte';

  let home = $state<Home | null>(null);
  let nextOpen = $state(false);
  const load = () => api.get<Home>('/home').then(r => { home = r; }).catch(toastError);
  $effect(() => { load(); });
</script>

<section class="stack">
  <h1>{t('reading.title')}</h1>
  {#if !home}
    <Loading />
  {:else}
    <div>
      {#if !home.reading.length}<p class="empty">{t('reading.none')}</p>{/if}
      <ReadingNow items={home.reading} onchange={load} />
    </div>
    {#if home.toRead.length}
      <div>
        <div class="section-head">
          <h2>{t('home.toRead', { n: home.toReadCount })}</h2>
          <ViewSwitch place="reading" />
          <a href="/library?filter=unread" aria-label={t('home.allUnread')}><Icon name="arrow" /></a>
        </div>
        {@render books(home.toRead)}
        <button class="small ghost" onclick={() => (nextOpen = true)}><Icon name="sparkle" size={16} /> {t('next.title')}</button>
      </div>
    {/if}
    {#if home.recentlyRead.length}
      <div>
        <div class="section-head">
          <h2>{t('home.recentlyRead')}</h2>
          {#if !home.toRead.length}<ViewSwitch place="reading" />{/if}
          <a href="/library?filter=read" aria-label={t('home.allRead')}><Icon name="arrow" /></a>
        </div>
        {@render books(home.recentlyRead)}
      </div>
    {/if}
  {/if}
</section>

{#snippet books(items: { book: BookBrief }[])}
  <div class:covers={views.reading !== 'list'}>
    <BookItems {items} view={views.reading === 'list' ? 'list' : 'grid'} book={it => it.book} key={it => it.book.id} href={it => `/book/${it.book.id}`} />
  </div>
{/snippet}
<NextSheet open={nextOpen} onclose={() => (nextOpen = false)} />

<style>
  .stack { gap: 1.6rem; }
  /* Cover: je Abschnitt eine seitlich scrollbare Reihe */
  .covers { overflow-x: auto; padding: 0.3rem 0 0.8rem; scrollbar-width: none; }
  .covers :global(.covers) { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: 92px; gap: 0.9rem; }
  @media (min-width: 760px) { .covers :global(.covers) { grid-auto-columns: 120px; } }
</style>
