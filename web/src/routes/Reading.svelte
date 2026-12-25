<script lang="ts">
  // Lesen → Aktuell: was läuft, was als Nächstes kommt, was zuletzt fertig wurde
  import { api, type Home } from '../lib/api.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import { toastError } from '../lib/state.svelte.ts';
  import Cover from '../components/Cover.svelte';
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
          <a href="/library?filter=unread" aria-label={t('home.allUnread')}><Icon name="arrow" /></a>
        </div>
        <div class="book-row">
          {#each home.toRead as it (it.id)}
            <a href="/book/{it.book.id}" aria-label={it.book.title}><Cover url={it.book.coverUrl} title={it.book.title} authors={it.book.authors} /></a>
          {/each}
        </div>
        <button class="small ghost" onclick={() => (nextOpen = true)}><Icon name="sparkle" size={16} /> {t('next.title')}</button>
      </div>
    {/if}
    {#if home.recentlyRead.length}
      <div>
        <div class="section-head">
          <h2>{t('home.recentlyRead')}</h2>
          <a href="/library?filter=read" aria-label={t('home.allRead')}><Icon name="arrow" /></a>
        </div>
        <div class="book-row">
          {#each home.recentlyRead as r (r.book.id)}
            <a href="/book/{r.book.id}" aria-label={r.book.title}><Cover url={r.book.coverUrl} title={r.book.title} authors={r.book.authors} /></a>
          {/each}
        </div>
      </div>
    {/if}
  {/if}
</section>
<NextSheet open={nextOpen} onclose={() => (nextOpen = false)} />

<style>
  .stack { gap: 1.6rem; }
</style>
