<script lang="ts">
  import Icon from './Icon.svelte';
  import { router } from '../lib/router.svelte.ts';
  import { notifications, isLocal, session } from '../lib/state.svelte.ts';
  import { pending, writes } from '../lib/offline.svelte.ts';
  import { news } from '../lib/changelog.svelte.ts';
  import Avatar from './Avatar.svelte';
  import { sectionOf } from './SectionTabs.svelte';
  // Glocke zählt ungelesene Benachrichtigungen plus Offline-Scans, die noch auf dem Gerät warten, plus „Neu in dieser Version“
  const badge = $derived(notifications.unread + pending.items.length + writes.items.length + (news.unread ? 1 : 0));
  import { t } from '../lib/i18n.svelte.ts';

  const section = $derived(sectionOf(router.path));
  const items = $derived([
    { href: '/', icon: 'home', label: t('nav.home'), active: router.path === '/' },
    { href: '/library', icon: 'library', label: t('nav.library'), active: section === 'shelf' },
    { href: '/add', icon: 'plus', label: t('nav.add'), active: router.path === '/add' },
    { href: '/reading', icon: 'book', label: t('nav.reading'), active: section === 'reading' },
    // Lokal (App ohne Konto) gibt es keine Freund*innen
    ...(isLocal() ? [] : [{ href: '/feed', icon: 'users', label: t('nav.friends'), active: section === 'friends' }])
  ]);
  const mine = $derived(['/me', '/settings', '/admin', '/authors', '/import', '/imports'].includes(router.path));

  let q = $state('');
  function search(e: SubmitEvent) {
    e.preventDefault();
    router.go(`/add?tab=search&q=${encodeURIComponent(q)}`);
    q = '';
  }
</script>

<header class="top">
  <a href="/" class="brand" aria-label="bookshelv">
    <img src="/icon.svg" alt="" width="30" height="30" /><span>bookshelv</span>
  </a>
  <form class="search" onsubmit={search} role="search">
    <input bind:value={q} type="search" placeholder={t('nav.search')} aria-label={t('nav.searchAria')} />
    <a href="/add?tab=scan" class="scan" aria-label={t('nav.scan')}><Icon name="scan" size={22} /></a>
  </form>
  <a href="/notifications" class="bell" class:active={router.path === '/notifications'} aria-label={t('notif.bell', { n: badge })}>
    <Icon name="bell" size={22} />
    {#if badge}<span class="badge">{badge > 9 ? '9+' : badge}</span>{/if}
  </a>
  <a href="/me" class="me" class:active={mine} aria-label={t('nav.profile')} title={t('nav.profile')}>
    <Avatar name={session.me?.displayName || 'b'} url={session.me?.avatarUrl} size={32} />
  </a>
  <nav class="desktop" aria-label={t('nav.main')}>
    {#each items as it}
      <a href={it.href} class:active={it.active} aria-current={it.active ? 'true' : undefined}><Icon name={it.icon} size={18} />{it.label}</a>
    {/each}
  </nav>
</header>

<nav class="tabbar" aria-label={t('nav.main')}>
  {#each items as it}
    <a href={it.href} class:active={it.active} aria-current={it.active ? 'true' : undefined}>
      <Icon name={it.icon} size={22} /><span>{it.label}</span>
    </a>
  {/each}
</nav>

<style>
  .top {
    position: sticky; top: 0; z-index: 30;
    display: flex; align-items: center; gap: 1rem;
    padding: calc(0.7rem + env(safe-area-inset-top)) 1.2rem 0.7rem;
    background: color-mix(in srgb, var(--bg) 92%, transparent);
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--line);
  }
  .brand { display: none; align-items: center; gap: 0.5rem; font-weight: 600; font-size: 1.15rem; color: var(--text); }
  .brand img { border-radius: 8px; }
  .brand:hover { text-decoration: none; }
  .search { flex: 1; position: relative; display: flex; align-items: center; max-width: 520px; }
  /* iPad hochkant: Glocke und Profil stehen rechts am Rand, nicht mitten in der Leiste */
  @media (max-width: 999px) { .search { max-width: none; } }
  .search input { padding-right: 3rem; border-radius: 10px; }
  .scan { position: absolute; right: 0.6rem; color: var(--text); display: grid; place-items: center; padding: 0.2rem; }
  .bell { position: relative; color: var(--text); display: grid; place-items: center; padding: 0.4rem; border-radius: 999px; }
  .bell:hover { background: var(--surface-2); text-decoration: none; }
  .bell.active { color: var(--accent); }
  .me { display: grid; place-items: center; min-width: 40px; min-height: 40px; margin-left: -0.5rem; border-radius: 50%; }
  .me.active :global(.avatar) { outline: 2px solid var(--accent); outline-offset: 2px; }
  .badge {
    position: absolute; top: 0; right: 0; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px;
    background: var(--danger); color: #fff; font-size: 0.68rem; font-weight: 700; display: grid; place-items: center;
  }
  .desktop { display: none; gap: 0.2rem; margin-left: auto; }
  .desktop a {
    display: flex; align-items: center; gap: 0.45em;
    padding: 0.5em 0.85em; border-radius: 999px; color: var(--muted); font-weight: 500; font-size: 0.92rem;
  }
  .desktop a:hover { color: var(--text); background: var(--surface-2); text-decoration: none; }
  .desktop a.active { color: var(--accent); background: var(--accent-soft); }

  /* schwebende Glas-Tabbar */
  .tabbar {
    position: fixed; z-index: 40;
    left: 16px; right: 16px; bottom: var(--nav-bottom);
    max-width: 520px; margin: 0 auto;
    height: 62px;
    display: flex; justify-content: space-around; align-items: center;
    padding: 0 6px;
    border-radius: 20px;
    background: color-mix(in srgb, var(--surface) 94%, transparent);
    backdrop-filter: blur(20px) saturate(1.6);
    -webkit-backdrop-filter: blur(20px) saturate(1.6);
    border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.12);
  }
  .tabbar a {
    display: grid; place-items: center;
    flex: 1 1 0; min-width: 0; height: 52px; border-radius: 16px; align-content: center; gap: 2px;
    color: var(--muted);
    transition: background 0.2s, color 0.2s;
  }
  .tabbar span { font-size: 0.68rem; line-height: 1.2; white-space: nowrap; }
  @media (max-width: 360px) { .tabbar { padding: 0 2px; } .tabbar span { font-size: 0.6rem; letter-spacing: -0.03em; } }
  .tabbar a:hover { text-decoration: none; }
  .tabbar a.active { color: var(--accent); font-weight: 600; }

  /* Desktop-Navigation erst ab 1000px – iPad hochkant bekommt die Tabbar (passt besser zu Touch) */
  @media (min-width: 1000px) {
    .bell { order: 3; }
    .me { order: 4; }
    .brand { display: flex; }
    .desktop { display: flex; }
    .tabbar { display: none; }
  }
  @media (min-width: 1000px) and (max-width: 1180px) {
    .desktop a { padding: 0.5em 0.6em; }
  }
</style>
