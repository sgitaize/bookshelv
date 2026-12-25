<script lang="ts">
  import { api, ago, type NotificationItem } from '../lib/api.ts';
  import { notifications, toastError } from '../lib/state.svelte.ts';
  import { t, fmtDate, type Key } from '../lib/i18n.svelte.ts';
  import Avatar from '../components/Avatar.svelte';
  import Cover from '../components/Cover.svelte';
  import Icon from '../components/Icon.svelte';
  import { pending, net, writes } from '../lib/offline.svelte.ts';
  import Loading from '../components/Loading.svelte';
  import { CHANGELOG, itemsOf, news } from '../lib/changelog.svelte.ts';

  // beim ersten Mal aufgeklappt und hervorgehoben, danach nur noch eine Zeile
  const [latest, ...older] = CHANGELOG;
  const fresh = news.unread;
  news.markSeen();

  let items = $state<NotificationItem[] | null>(null);

  $effect(() => {
    api.get<{ items: NotificationItem[]; unread: number }>('/notifications')
      .then(async r => {
        items = r.items;
        // Öffnen der Seite = gelesen (die Einträge bleiben hervorgehoben, bis man wiederkommt)
        if (r.unread) notifications.unread = (await api.post<{ unread: number }>('/notifications/read')).unread;
      })
      .catch(toastError);
  });

  const href = (n: NotificationItem) =>
    n.type === 'report_new' ? '/admin' : n.type === 'import_done' ? '/imports' : n.type === 'list_shared' ? `/lists/${n.refId}` : n.type.startsWith('friend') && !n.actor?.id ? `/people/remote/${n.refId}` : n.type === 'invite_accepted' || n.type.startsWith('friend') ? `/people/${n.actor?.id}` : n.type === 'loan_request' ? '/loans?tab=requests' : n.type.startsWith('buddy') ? `/reads/${n.refId}` : n.type === 'author_new' ? (n.book ? `/book/${n.book.id}` : n.release?.isbn13 ? `/add?tab=search&q=${n.release.isbn13}` : '/authors') : n.type === 'loan_declined' && n.book ? `/book/${n.book.id}` : n.type === 'loan_new' ? '/loans?tab=borrowed' : n.type.startsWith('loan') ? '/loans' : n.type === 'wish_available' && n.book ? `/book/${n.book.id}` : n.book ? `/book/${n.book.id}` : '/';
  const text = (n: NotificationItem) => t(`notif.${n.type}` as Key, { name: n.actor?.displayName ?? '–', title: n.book?.title ?? n.list?.name ?? n.release?.title ?? n.title ?? '' });
</script>

<section class="stack">
  <h1>{t('notif.title')}</h1>
  {#if pending.items.length}
    <a class="card item todo" href="/add">
      <span class="ico"><Icon name="scan" size={20} /></span>
      <div class="body">
        <p>{t('notif.pendingScans', { n: pending.items.length })}</p>
        <span class="muted small">{net.online ? t('notif.pendingScansGo') : t('notif.pendingScansOffline')}</span>
      </div>
    </a>
  {/if}
  {#if writes.items.length}
    <div class="card item todo">
      <span class="ico"><Icon name="activity" size={20} /></span>
      <div class="body">
        <p>{t('notif.queuedWrites', { n: writes.items.length })}</p>
        <span class="muted small">{t('notif.queuedWritesInfo')}</span>
      </div>
    </div>
  {/if}
  <details class="card news" class:new={fresh} open={fresh}>
    <summary><span class="ico"><Icon name="sparkle" size={20} /></span><span class="body"><strong>{t('news.title', { v: latest.version })}</strong><span class="muted small">{fmtDate(latest.date)}</span></span><Icon name="chevron" size={18} /></summary>
    <ul>{#each itemsOf(latest) as x}<li>{x}</li>{/each}</ul>
    <details class="older">
      <summary>{t('news.older')} <Icon name="chevron" size={14} /></summary>
      {#each older as r (r.version)}
        <h3>{r.version} <span class="muted small">{fmtDate(r.date)}</span></h3>
        <ul>{#each itemsOf(r) as x}<li>{x}</li>{/each}</ul>
      {/each}
    </details>
  </details>
  {#if items === null}
    <Loading />
  {:else if !items.length}
    <p class="empty">{t('notif.none')}</p>
  {:else}
    <div class="list">
      {#each items as n (n.id)}
        <a class="card item" class:new={!n.read} href={href(n)}>
          <Avatar name={n.actor?.displayName ?? '?'} url={n.actor?.avatarUrl} size={40} />
          <div class="body">
            <p>{text(n)}</p>
            <span class="muted small">{ago(n.createdAt)}</span>
          </div>
          {#if n.book}<Cover url={n.book.coverUrl} title={n.book.title} size="sm" />{/if}
        </a>
      {/each}
    </div>
  {/if}
</section>

<style>
  section { max-width: 720px; margin: 0 auto; }
  .list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.5rem; }
  .item { display: flex; gap: 0.8rem; align-items: center; padding: 0.8rem; color: var(--text); }
  .item:hover { text-decoration: none; border-color: var(--surface-3); }
  .item.new { border-color: var(--accent); background: var(--accent-soft); }
  .body { flex: 1; min-width: 0; }
  .body p { margin: 0 0 0.1rem; }
  .item :global(.cover.sm) { width: 40px; }
  .news { padding: 0; }
  .news.new { border-color: var(--accent); }
  summary { display: flex; align-items: center; gap: 0.8rem; padding: 0.8rem; min-height: 44px; cursor: pointer; list-style: none; }
  summary::-webkit-details-marker { display: none; }
  summary .body { display: grid; }
  summary > :global(svg:last-child) { flex: none; transition: transform 0.15s; }
  details[open] > summary > :global(svg:last-child) { transform: rotate(90deg); }
  .news ul { margin: 0; padding: 0 1rem 0.9rem 2rem; display: grid; gap: 0.35rem; }
  .older { border-top: 1px solid var(--surface-3); }
  .older summary { gap: 0.3rem; color: var(--muted); }
  .older h3 { margin: 0 0 0.4rem; padding: 0 0.8rem; font-size: 1rem; }
  .todo { border-color: var(--accent); }
  .ico { width: 40px; height: 40px; flex: none; display: grid; place-items: center; border-radius: 999px; background: var(--surface-2); color: var(--accent); }
</style>
