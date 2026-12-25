<script lang="ts">
  import { api, type Home, type Loans } from '../lib/api.ts';
  import FeedList from '../components/FeedList.svelte';
  import type { FeedItem } from '../lib/api.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import { session, toastError, isLocal } from '../lib/state.svelte.ts';
  import Cover from '../components/Cover.svelte';
  import Icon from '../components/Icon.svelte';
  import { pending } from '../lib/offline.svelte.ts';
  import ReadingNow from '../components/ReadingNow.svelte';
  import NextSheet from '../components/NextSheet.svelte';
  import GoalCard from '../components/GoalCard.svelte';
  import Loading from '../components/Loading.svelte';

  let home = $state<Home | null>(null);
  let nextOpen = $state(false);

  let feed = $state<FeedItem[]>([]);
  let loans = $state<Loans | null>(null);
  const load = () => Promise.all([
    api.get<Home>('/home').then(r => (home = r)),
    api.get<Loans>('/loans').then(r => (loans = r)),
    api.get<{ items: FeedItem[] }>('/feed?limit=6').then(r => (feed = r.items))
  ]).catch(toastError);
  $effect(() => { load(); });

  const greeting = (() => {
    const h = new Date().getHours();
    return h < 11 ? 'home.morning' : h < 18 ? 'home.hello' : 'home.evening';
  })();
</script>

{#if !home}
  <Loading />
{:else}
  <section class="hello">
    <h1>{t(greeting as 'home.hello')}{#if session.me?.displayName}, {session.me.displayName}{/if}</h1>
    {#if pending.items.length}<a class="card pendinghint" href="/add"><Icon name="scan" size={18} /> {t('offline.homeHint', { n: pending.items.length })}</a>{/if}
  </section>

  {#if home.counts.books === 0 && !home.reading.length}
    <div class="empty card">
      <h2>{t('home.welcome')}</h2>
      <p>{t('home.welcomeText')}</p>
      <a href="/add" class="btn primary"><Icon name="scan" size={18} /> {t('shelf.addFirst')}</a>
    </div>
  {/if}

  <section class:none={!home.reading.length}>
    {#if home.reading.length}
      <div class="section-head">
        <h2>{t('home.reading', { n: home.reading.length })}</h2>
        <a href="/reading" aria-label={t('reading.title')}><Icon name="arrow" /></a>
      </div>
    {/if}
    <ReadingNow items={home.reading.slice(0, 3)} onchange={load} />
  </section>

  {#if home.counts.books || home.goal}
    <section class="figures">
    <div class="stats">
      <a href="/library"><b>{home.counts.books}</b><span>{t('home.onShelf')}</span></a>
      <span class="div"></span>
      <a href="/stats"><b>{home.counts.readThisYear}</b><span>{t('home.readYear', { year: new Date().getFullYear() })}</span></a>
      <span class="div"></span>
      <a href="/library?filter=unread"><b>{home.toReadCount}</b><span>{t('home.unread')}</span></a>
    </div>
      <GoalCard year={new Date().getFullYear()} goal={home.goal} compact onchange={g => (home!.goal = g)} />
    </section>
  {/if}

  {#if loans?.lent.some(l => l.overdue)}
    <a class="card overdue" href="/loans">⚠ {t('loan.overdueHome', { n: loans.lent.filter(l => l.overdue).length })}</a>
  {/if}

  {#if home.toRead.length}
    <section>
      <div class="section-head">
        <h2>{t('home.toRead', { n: home.toReadCount })}</h2>
        <a href="/library?filter=unread" aria-label={t('home.allUnread')}><Icon name="arrow" /></a>
      </div>
      <div class="book-row">
        {#each home.toRead as it (it.id)}
          <a href="/book/{it.book.id}" aria-label={it.book.title}><Cover url={it.book.coverUrl} title={it.book.title} authors={it.book.authors} /></a>
        {/each}
      </div>
      <button class="small ghost nextbtn" onclick={() => (nextOpen = true)}><Icon name="sparkle" size={16} /> {t('next.title')}</button>
    </section>
  {/if}

  {#if loans?.borrowed.length}
    <section>
      <div class="section-head">
        <h2>{t('loan.borrowedHome')}</h2>
        <a href="/loans?tab=borrowed" aria-label={t('loan.all')}><Icon name="arrow" /></a>
      </div>
      <div class="book-row">
        {#each loans.borrowed as l (l.id)}
          <a href={l.book.id ? `/book/${l.book.id}` : '/loans?tab=borrowed'} class="borrowed">
            <Cover url={l.book.coverUrl} title={l.book.title} authors={l.book.authors} />
            <span class="from" class:late={l.overdue}>{t('loan.from', { name: l.lender.displayName })}</span>
          </a>
        {/each}
      </div>
    </section>
  {/if}

  {#if feed.length}
    <section>
      <div class="section-head">
        <h2>{t(isLocal() ? 'feed.recent' : 'feed.title')}</h2>
        <a href="/feed" aria-label={t('feed.all')}><Icon name="arrow" /></a>
      </div>
      <FeedList items={feed} />
    </section>
  {/if}

  {#if home.recentlyAdded.length}
    <section>
      <div class="section-head">
        <h2>{t('home.newOnShelf')}</h2>
        <a href="/library" aria-label={t('home.wholeLibrary')}><Icon name="arrow" /></a>
      </div>
      <div class="book-row">
        {#each home.recentlyAdded as it (it.id)}
          <a href="/book/{it.book.id}" aria-label={it.book.title}><Cover url={it.book.coverUrl} title={it.book.title} authors={it.book.authors} /></a>
        {/each}
      </div>
    </section>
  {/if}
{/if}

<NextSheet open={nextOpen} onclose={() => (nextOpen = false)} />

<style>
  .hello { margin-bottom: 1rem; }
  .hello h1 { font-size: 1.35rem; margin: 0; }
  .figures { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.7rem; margin-bottom: 1.4rem; }
  @media (min-width: 700px) { .figures { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; } }
  .stats {
    display: flex; align-items: center; justify-content: space-around;
    border: 1px solid var(--line); border-radius: 8px; padding: 0.9rem 0.5rem; 
  }
  .stats a { display: grid; justify-items: center; color: var(--text); flex: 1; }
  .stats a:hover { text-decoration: none; }
  .stats b { font-size: 1.3rem; font-weight: 600; color: var(--accent); }
  .stats span { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
  .stats .div { width: 1px; align-self: stretch; background: var(--line); flex: none; }
  section { margin-bottom: 1.6rem; }
  section.none { margin: 0; }
  .nextbtn { margin-top: 0.5rem; }
  .overdue { display: block; margin-bottom: 1.4rem; color: var(--danger); font-weight: 600; border-color: color-mix(in srgb, var(--danger) 50%, transparent); }
  .overdue:hover { text-decoration: none; }
  .borrowed { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.35rem; color: var(--text); }
  .borrowed:hover { text-decoration: none; }
  .from { font-size: 0.75rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .from.late { color: var(--danger); font-weight: 600; }
  .pendinghint { display: flex; gap: 0.5rem; align-items: center; padding: 0.7rem 1rem; margin: 0 0 1rem; color: var(--text); border-color: var(--accent); }
</style>
