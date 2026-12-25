<script lang="ts">
  import { fly } from 'svelte/transition';
  import { router } from './lib/router.svelte.ts';
  import { session, loadSession, loadInstance, toasts, toast, dropToast, pollNotifications, isLocal } from './lib/state.svelte.ts';
  import { api } from './lib/api.ts';
  import Nav from './components/Nav.svelte';
  import SectionTabs from './components/SectionTabs.svelte';
  import Reading from './routes/Reading.svelte';
  import Goals from './routes/Goals.svelte';
  import Auth from './routes/Auth.svelte';
  import Shelf from './routes/Shelf.svelte';
  import Home from './routes/Home.svelte';
  import Profile from './routes/Profile.svelte';
  import Add from './routes/Add.svelte';
  import Book from './routes/Book.svelte';
  import People from './routes/People.svelte';
  import RemotePerson from './routes/RemotePerson.svelte';
  import Settings from './routes/Settings.svelte';
  import Admin from './routes/Admin.svelte';
  import Loans from './routes/Loans.svelte';
  import History from './routes/History.svelte';
  import Notifications from './routes/Notifications.svelte';
  import Legal from './routes/Legal.svelte';
  import ReportSheet from './components/ReportSheet.svelte';
  const LEGAL = ['/legal', '/privacy', '/imprint'];
  import Feed from './routes/Feed.svelte';
  import Wishlist from './routes/Wishlist.svelte';
  import Import from './routes/Import.svelte';
  import Lists from './routes/Lists.svelte';
  import Imports from './routes/Imports.svelte';
  import ListView from './routes/ListView.svelte';
  import Reads from './routes/Reads.svelte';
  import SeriesView from './routes/SeriesView.svelte';
  import Authors from './routes/Authors.svelte';
  import ShareStats from './routes/ShareStats.svelte';
  import ReadView from './routes/ReadView.svelte';
  import Stats from './routes/Stats.svelte';
  import Wrapup from './routes/Wrapup.svelte';
  import { t, i18n } from './lib/i18n.svelte.ts';
  import { net, writes, flushWrites } from './lib/offline.svelte.ts';
  import { app, onAppEvent, incoming, post, openAppPanel } from './lib/app.svelte.ts';
  import Icon from './components/Icon.svelte';
  import { syncNow } from './lib/prefetch.svelte.ts';

  // App: Ereignisse der nativen Seite (zurück im Vordergrund, geteilte Datei, Sprung zu einer Seite)
  onAppEvent(ev => {
    if (ev.type === 'refresh') refreshAfterResume();
    else if (ev.type === 'navigate') router.go(ev.path);
    else if (ev.type === 'file') { incoming.file = { name: ev.name, text: ev.text }; router.go('/import'); }
  });
  // Zurück im Vordergrund: der App-Host kann ein paar Augenblicke brauchen, bis seine Ports wieder antworten →
  // ein paar Mal kurz nachfassen, statt beim ersten Fehlschlag offline stehen zu bleiben
  async function refreshAfterResume() {
    for (let i = 0; i < 6; i++) {
      try { await loadSession(); } catch { /* gleich nochmal */ }
      if (net.online) { sync(); syncNow(); return; }
      await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
  }
  // Konto in der App: eigenen Stand für unterwegs vorhalten
  $effect(() => { if (session.me && net.online && app.info?.mode === 'remote') syncNow(); });
  // der App mitteilen, ob jemand angemeldet ist (Startbildschirm, Konto-Anzeige) und welche Sprache gilt
  $effect(() => { if (app.info && session.me !== undefined) post('session', { user: session.me ? { name: session.me.displayName, username: session.me.username } : null, lang: i18n.lang }); });

  loadSession().catch(() => (session.me = null));
  loadInstance();

  // Glocke aktuell halten: bei jedem Seitenwechsel (gedrosselt) und jede Minute
  $effect(() => { router.path; if (session.me && net.online) pollNotifications(); });
  // wieder online → Konto und Daten frisch laden
  let wasOffline = false;
  $effect(() => {
    if (!net.online) wasOffline = true;
    else if (wasOffline) { wasOffline = false; loadSession().then(sync).catch(() => {}); }
  });
  // offline vorgemerkte Änderungen nachreichen (auch beim Start, falls die App offline geschlossen wurde)
  let syncing = false;
  async function sync() {
    if (!session.me || !net.online || !writes.items.length || syncing) return;
    syncing = true;
    const r = await flushWrites(api.sendPut).finally(() => (syncing = false));
    if (r.ok) toast(t('offline.synced', { n: r.ok }));
    if (r.failed) toast(t('offline.syncFailed', { n: r.failed }), 'error');
  }
  $effect(() => { if (session.me) sync(); });
  $effect(() => {
    // sync: was der Server beim letzten Mal nicht annehmen konnte (Neustart, Störung), erneut versuchen
    const id = setInterval(() => { pollNotifications(true); sync(); }, 60_000);
    return () => clearInterval(id);
  });

  const invite = $derived(router.match('/invite/:token'));
  const book = $derived(router.match('/book/:id'));
  const person = $derived(router.match('/people/:id'));
  const remotePerson = $derived(router.match('/people/remote/:id'));
  const personShelf = $derived(router.match('/people/:id/shelf'));
  const personWish = $derived(router.match('/people/:id/wishlist'));
  const listView = $derived(router.match('/lists/:id'));
  const readView = $derived(router.match('/reads/:id'));
</script>

{#if session.me === undefined}
  <div class="boot"><div class="spinner"></div></div>
{:else if session.me === null && LEGAL.includes(router.path)}
  <main class="bare"><Legal /></main>
{:else if session.me === null}
  {#if invite}
    <Auth mode="register" inviteToken={invite.token} />
  {:else if router.path === '/signup'}
    <Auth mode="register" />
  {:else if session.needsSetup}
    <Auth mode="setup" />
  {:else}
    <Auth mode="login" />
  {/if}
{:else}
  <Nav />
  {#if !net.online}<div class="offbar" role="status">{t('offline.bar')}{#if writes.items.length}{' '}{t('offline.barQueued', { n: writes.items.length })}{/if} <a href="/add">{t('offline.barScan')}</a></div>{/if}
  <main>
    <SectionTabs />
    {#key `${router.path}?${router.query}#${router.visit}`}
      <div in:fly={{ y: 8, duration: 180 }}>
        {#if isLocal() && (router.path.startsWith('/people') || router.path.startsWith('/reads') || router.path === '/admin')}
          <!-- App ohne Konto: Freund*innen, Leserunden und Verwaltung gibt es erst mit einer Instanz -->
          <div class="empty">
            <h2>{t('appx.needsAccount')}</h2>
            <p>{t('appx.needsAccountText')}</p>
            <button class="primary" onclick={() => openAppPanel('connect')}><Icon name="users" size={16} /> {t('appx.connect')}</button>
          </div>
        {:else if router.path === '/'}<Home />
        {:else if router.path === '/library'}<Shelf />
        {:else if router.path === '/me'}<Profile />
        {:else if router.path === '/reading'}<Reading />
        {:else if router.path === '/goal'}<Goals />
        {:else if router.path === '/add'}<Add />
        {:else if book}<Book id={Number(book.id)} />
        {:else if router.path === '/people'}<People />
        {:else if remotePerson}<RemotePerson id={Number(remotePerson.id)} />
        {:else if person}<Profile userId={Number(person.id)} />
        {:else if personShelf}<Shelf userId={Number(personShelf.id)} />
        {:else if router.path === '/loans'}<Loans />
        {:else if router.path === '/history'}<History />
        {:else if router.path === '/notifications'}<Notifications />
        {:else if router.path === '/feed'}<Feed />
        {:else if router.path === '/wishlist'}<Wishlist />
        {:else if personWish}<Wishlist userId={Number(personWish.id)} />
        {:else if router.path === '/import'}<Import />
        {:else if router.path === '/lists'}<Lists />
        {:else if router.path === '/imports'}<Imports />
        {:else if listView}<ListView id={Number(listView.id)} />
        {:else if router.path === '/reads'}<Reads />
        {:else if router.path === '/series'}<SeriesView />
        {:else if router.path === '/authors'}<Authors />
        {:else if router.path === '/share'}<ShareStats />
        {:else if readView}{#key readView.id}<ReadView id={Number(readView.id)} />{/key}
        {:else if router.path === '/stats'}<Stats />
        {:else if router.path === '/wrapup'}<Wrapup />
        {:else if router.path === '/settings'}<Settings />
        {:else if LEGAL.includes(router.path)}<Legal />
        {:else if router.path === '/admin' && session.me.isAdmin}<Admin />
        {:else if invite}
          <div class="empty"><h2>{t('app.alreadyIn')}</h2><p>{t('app.passInvite')}</p><a class="btn" href="/">{t('app.toShelf')}</a></div>
        {:else}
          <div class="empty"><h2>{t('app.notFound')}</h2><a class="btn" href="/">{t('app.toShelf')}</a></div>
        {/if}
      </div>
    {/key}
  </main>
  {#if !isLocal()}<ReportSheet />{/if}
{/if}

<div class="toasts" aria-live="polite">
  {#each toasts as t (t.id)}
    <div class="toast {t.kind}" transition:fly={{ y: 20, duration: 200 }}>
      <span>{t.text}</span>
      {#if t.action}<button onclick={() => { t.action!.run(); dropToast(t.id); }}>{t.action.label}</button>{/if}
    </div>
  {/each}
</div>

<style>
  .boot { min-height: 100dvh; display: grid; place-items: center; }
  .offbar { position: sticky; top: 0; z-index: 30; padding: 0.45rem 1rem; text-align: center; font-size: 0.85rem; background: var(--star); color: #1a1408; }
  .offbar a { color: inherit; text-decoration: underline; font-weight: 600; }
  main {
    max-width: var(--content-w);
    margin: 0 auto;
    padding: 1.2rem 1.2rem calc(var(--nav-h) + 2.5rem + var(--nav-bottom));
  }
  /* ohne Kopfleiste (abgemeldet): Abstand zur Dynamic Island selbst halten */
  main.bare { padding-top: calc(1.2rem + env(safe-area-inset-top)); }
  @media (min-width: 1000px) { main { padding: 1.6rem 2rem 3rem; } }
  .toasts {
    position: fixed; z-index: 100; left: 50%; translate: -50% 0;
    bottom: calc(var(--nav-h) + 6px + var(--nav-bottom));
    display: grid; gap: 0.5rem; width: min(420px, 92vw); pointer-events: none;
  }
  @media (min-width: 1000px) { .toasts { bottom: 24px; } }
  .toast {
    padding: 0.75rem 1.1rem; border-radius: 12px; font-weight: 550;
    background: var(--text); color: var(--bg); box-shadow: var(--shadow); text-align: center;
  }
  /* über einem offenen Dialog oben, sonst läge der Hinweis auf dessen Knöpfen */
  :global(body:has(.sheet)) .toasts { bottom: auto; top: calc(12px + env(safe-area-inset-top)); }
  .toast:has(button) { display: flex; align-items: center; justify-content: space-between; gap: 0.8rem; text-align: left; pointer-events: auto; }
  .toast button { flex: none; padding: 0.4em 0.8em; background: transparent; color: inherit; border-color: currentColor; font-weight: 600; }
  .toast.error { background: var(--danger); color: #fff; }
</style>
