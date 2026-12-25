<script lang="ts">
  import { ago, fmtRating, type FeedItem } from '../lib/api.ts';
  import { t, i18n, fmtDate, type Key } from '../lib/i18n.svelte.ts';
  import Avatar from './Avatar.svelte';
  import Cover from './Cover.svelte';
  import Stars from './Stars.svelte';

  // compact: ohne Cover (Buchseite – das Buch ist ja klar)
  let { items, compact = false }: { items: FeedItem[]; compact?: boolean } = $props();
  const verb = (f: FeedItem) => t(`feed.${f.type}${f.again && (f.type === 'started' || f.type === 'finished') ? 'Again' : ''}` as Key, { list: f.list?.name ?? '' });
  /** „vor 3 Tagen · 22.12.2026“, ältere nur mit Datum; genauer Zeitpunkt als Tooltip */
  const when = (ts: string) => { const a = ago(ts), d = fmtDate(ts); return a === d ? d : `${a} · ${d}`; };
  /** Lesedaten sind Tage – die Uhrzeit darin stammt nur vom Eintragen */
  const stamp = (f: FeedItem) => ['started', 'finished', 'dnf'].includes(f.type) ? f.ts.slice(0, 10) : f.ts;
  const exact = (ts: string) => ts.length === 10 ? fmtDate(ts) : new Date(ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z').toLocaleString(i18n.locale, { dateStyle: 'medium', timeStyle: 'short' });
</script>

<div class="feed" class:compact>
  {#each items as f, i (i + f.type + f.ts + f.book.id)}
    <a class="card item" href={f.type === 'listed' && f.list ? `/lists/${f.list.id}` : `/book/${f.book.id}`}>
      {#if !compact}<Cover url={f.book.coverUrl} title={f.book.title} authors={f.book.authors} size="sm" />{/if}
      <div class="body">
        <p class="line"><Avatar name={f.user.displayName} url={f.user.avatarUrl} size={22} /> <strong>{f.user.displayName}</strong> {verb(f)}</p>
        {#if !compact}<p class="title">{f.book.title}</p>{/if}
        {#if f.rating}<p class="rate"><Stars value={f.rating} size={14} /> <b>{fmtRating(f.rating)}/5</b></p>{/if}
        {#if f.text}<p class="snippet muted">{f.text}</p>{:else if f.spoiler}<p class="snippet muted">{t('review.hasSpoiler')}</p>{/if}
        <p class="muted small"><time datetime={stamp(f)} title={exact(stamp(f))}>{when(stamp(f))}</time></p>
      </div>
    </a>
  {/each}
</div>

<style>
  .feed { display: grid; gap: 0.6rem; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); }
  .feed.compact { grid-template-columns: 1fr; gap: 0.4rem; }
  @media (max-width: 400px) { .feed { grid-template-columns: 1fr; } }
  .item { display: flex; gap: 0.9rem; padding: 0.8rem; color: var(--text); align-items: flex-start; }
  .item:hover { text-decoration: none; border-color: var(--surface-3); }
  .body { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.2rem; }
  .body p { margin: 0; }
  .line :global(> :first-child) { display: inline-grid; vertical-align: middle; }
  .line strong { hyphens: manual; }
  .title { font-weight: 600; }
  .rate { display: flex; align-items: center; gap: 0.35rem; font-size: 0.85rem; }
  .snippet { font-size: 0.88rem; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
</style>
