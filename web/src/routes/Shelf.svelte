<script lang="ts">
  import { api, labels, type ShelfItem, type Format, type Binding } from '../lib/api.ts';
  import { session, toast, toastError } from '../lib/state.svelte.ts';
  import { router } from '../lib/router.svelte.ts';
  import { t, tn, i18n, fmtDate, type Key } from '../lib/i18n.svelte.ts';
  import Cover from '../components/Cover.svelte';
  import Icon from '../components/Icon.svelte';
  import RemoveSheet from '../components/RemoveSheet.svelte';
  import Sheet from '../components/Sheet.svelte';
  import LangPicker from '../components/LangPicker.svelte';
  import { langName } from '../lib/lang.ts';
  import { copyMatches } from '../lib/shelf.ts';

  // ohne userId: eigenes Regal; mit userId: Regal eines Freundes (nur lesen)
  let { userId }: { userId?: number } = $props();

  let items = $state<ShelfItem[] | null>(null);
  let ownerName = $state('');
  let q = $state(router.query.get('q') ?? '');
  type Filter = 'all' | 'print' | 'ebook' | 'audio' | 'unread' | 'reading' | 'read' | 'lent' | 'edges' | 'favorite' | 'unsure' | 'archive' | 'sold' | `lang:${string}`;
  let archived = $state<ShelfItem[] | null>(null);
  let filter = $state<Filter>((router.query.get('filter') as Filter) ?? 'all');
  const SORTS = ['added', 'title', 'author'] as const;
  let sort = $state<(typeof SORTS)[number]>(SORTS.find(s => s === router.query.get('sort')) ?? 'added');
  // Filter, Suche und Sortierung stehen in der Adresse: nach einem Blick ins Buch ist alles wie vorher
  $effect(() => router.remember({ filter: filter === 'all' ? '' : filter, q: q.trim(), sort: sort === 'added' ? '' : sort }));

  const own = $derived(!userId || userId === session.me?.id);

  // Massen-Aktionen: mehrere Bücher markieren → gelesen (ohne Datum) oder entfernen
  let selecting = $state(false);
  let picked = $state(new Set<number>());
  let removing = $state<number[] | null>(null);
  let bulkBusy = $state(false);
  let reload = $state(0);
  const canSelect = $derived(own && filter !== 'archive' && filter !== 'sold');

  function toggle(bookId: number) {
    const n = new Set(picked);
    if (!n.delete(bookId)) n.add(bookId);
    picked = n;
  }
  function endSelect() { selecting = false; picked = new Set(); }
  // nur Exemplare, die der Filter zeigt: unter „E-Books“ bleibt das gedruckte Exemplar desselben Buchs unberührt
  const pickedCopies = $derived((items ?? []).filter(i => picked.has(i.book.id) && copyMatches(i, filter)).map(i => i.id));

  // weitere Aktionen: Sprache setzen, Besitz unklar/bestätigt
  let moreOpen = $state(false);
  async function bulkLang(code: string | null) {
    bulkBusy = true;
    try {
      const ids = [...picked];
      await api.put('/me/languages', { bookIds: ids, language: code });
      // ohne eigene Sprache zeigt erst das Neuladen die erkannte wieder an
      if (code === null) reload++;
      else if (items) for (const it of items) if (picked.has(it.book.id)) it.language = code;
      toast(code === null ? t('lang.reset', { n: ids.length }) : t('lang.saved', { n: ids.length }));
      moreOpen = false;
      endSelect();
    } catch (e) { toastError(e); } finally { bulkBusy = false; }
  }
  async function bulkUnsure(unsure: boolean) {
    bulkBusy = true;
    try {
      const ids = [...picked];
      await api.put('/me/unsure', { bookIds: ids, unsure });
      if (items) for (const it of items) if (picked.has(it.book.id)) it.unsure = unsure;
      toast(unsure ? t('own.markedUnsure', { n: ids.length }) : t('own.markedSure', { n: ids.length }));
      moreOpen = false;
      endSelect();
    } catch (e) { toastError(e); } finally { bulkBusy = false; }
  }

  // Format, Bindung, Farbschnitt für alle Exemplare der markierten Bücher
  async function bulkCopies(patch: { format?: Format; binding?: Binding; sprayedEdges?: boolean }) {
    bulkBusy = true;
    try {
      const r = await api.put<{ changed: number; skipped: number }>('/me/copies', { copyIds: pickedCopies, ...patch });
      toast(tn('bulk.copiesSaved', r.changed) + (r.skipped ? ' ' + t('bulk.formatSkipped', { n: r.skipped }) : ''));
      moreOpen = false;
      endSelect();
      reload++;
    } catch (e) { toastError(e); } finally { bulkBusy = false; }
  }

  async function bulkRead() {
    bulkBusy = true;
    try {
      // schon Gelesenes nicht anfassen (behält sein Datum)
      const ids = [...picked].filter(id => items?.find(i => i.book.id === id)?.readStatus !== 'read');
      for (const id of ids) await api.put(`/books/${id}/reading`, { status: 'read', finishedAt: null });
      if (items) for (const it of items) if (picked.has(it.book.id)) it.readStatus = 'read';
      toast(t('bulk.markedRead', { n: picked.size }));
      endSelect();
    } catch (e) { toastError(e); } finally { bulkBusy = false; }
  }

  $effect(() => {
    reload;
    items = null;
    const req = own
      ? api.get<ShelfItem[]>('/copies').then(r => { items = r; ownerName = ''; })
      : api.get<{ owner: { displayName: string }; copies: ShelfItem[] }>(`/users/${userId}/shelf`).then(r => {
          items = r.copies;
          ownerName = r.owner.displayName;
        });
    req.catch(toastError);
  });

  const languages = $derived.by(() => {
    const n = new Map<string, number>();
    for (const it of items ?? []) if (it.language) n.set(it.language, (n.get(it.language) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
  });
  const filters = $derived([
    ['all', t('filter.all')], ['print', t('filter.print')], ['ebook', t('filter.ebook')], ['audio', t('filter.audio')], ['unread', t('read.unread')], ['reading', t('read.reading')],
    ['read', t('read.read')], ['favorite', t('filter.favorites')], ...(own ? [['lent', t('filter.lent')]] : []), ['edges', t('copy.edges')],
    ...(own && items?.some(i => i.unsure) ? [['unsure', t('own.unsure')]] : []),
    // Sprachen nur, wenn es mehr als eine gibt (häufigste zuerst)
    ...(languages.length > 1 ? languages.map(l => [`lang:${l}`, langName(l)]) : []),
    ...(own ? [['archive', t('filter.archive')], ['sold', t('filter.sold')]] : [])
  ] as [Filter, string][]);

  // Archiv wird erst geladen, wenn der Filter gewählt wird
  $effect(() => {
    if ((filter === 'archive' || filter === 'sold') && own && archived === null)
      api.get<ShelfItem[]>('/copies?archived=1').then(r => (archived = r)).catch(toastError);
  });

  const bookCount = $derived(new Set((items ?? []).map(i => i.book.id)).size);

  const shown = $derived.by(() => {
    if (filter === 'archive' || filter === 'sold') {
      const needle = q.trim().toLowerCase();
      return (archived ?? []).filter(it => (filter === 'archive' || it.removedReason === 'sold')
        && (!needle || `${it.book.title} ${it.book.authors.join(' ')}`.toLowerCase().includes(needle)))
        .map(it => ({ ...it, formats: new Set<string>([it.format]) }));
    }
    if (!items) return [];
    const needle = q.trim().toLowerCase();
    const list = items.filter(it => {
      if (needle && !`${it.book.title} ${it.book.subtitle ?? ''} ${it.book.authors.join(' ')}`.toLowerCase().includes(needle)) return false;
      switch (filter) {
        case 'unread': case 'reading': case 'read': return it.readStatus === filter;
        case 'favorite': return it.favorite;
        default: return filter.startsWith('lang:') ? it.language === filter.slice(5) : copyMatches(it, filter);
      }
    });
    const key = (it: ShelfItem) => sort === 'title' ? it.book.title : (it.book.authors[0]?.split(' ').pop() ?? '');
    const sorted = sort === 'added' ? list : [...list].sort((a, b) => key(a).localeCompare(key(b), i18n.lang));
    // gleiche Titel (z. B. gedruckt + E-Book) zu einer Kachel zusammenführen
    const byBook = new Map<number, ShelfItem & { formats: Set<string> }>();
    for (const it of sorted) {
      const g = byBook.get(it.book.id);
      if (!g) byBook.set(it.book.id, { ...it, formats: new Set([it.format]) });
      else { g.formats.add(it.format); g.lent ||= it.lent; g.sprayedEdges ||= it.sprayedEdges; g.unsure ||= it.unsure; }
    }
    return [...byBook.values()];
  });
  const allPicked = $derived(shown.length > 0 && shown.every(it => picked.has(it.book.id)));
</script>

<section>
  <div class="spread head">
    <div>
      <h1>{own ? t('shelf.mine') : t('shelf.of', { name: ownerName })}</h1>
      <div class="meta">
        {#if items}<p class="muted">{tn('n.books', bookCount)}{#if shown.length !== bookCount}{' '}· {t('shelf.shown', { n: shown.length })}{/if}</p>{/if}
        {#if own}<a href="/history" class="histlink small">{t('hist.title')} →</a>{/if}
      </div>
    </div>
    {#if canSelect && items?.length}
      <button class="small selbtn" onclick={() => (selecting ? endSelect() : (selecting = true))}>
        {#if selecting}{t('common.cancel')}{:else}<Icon name="check" size={16} /> {t('bulk.select')}{/if}
      </button>
    {/if}
  </div>

  {#if items && (items.length || own)}
    <div class="tools">
      <div class="searchbox">
        <Icon name="search" size={18} />
        <input bind:value={q} placeholder={t('shelf.filter')} type="search" />
      </div>
      <select bind:value={sort} aria-label={t('shelf.sort')}>
        <option value="added">{t('shelf.newest')}</option>
        <option value="title">{t('book.title')}</option>
        <option value="author">{t('shelf.author')}</option>
      </select>
    </div>
    <div class="chips">
      {#each filters as [key, label]}
        <button class:active={filter === key} onclick={() => { if (filter !== key) { filter = key; picked = new Set(); } }}>{label}</button>
      {/each}
    </div>
  {/if}

  {#if items === null}
    <div class="grid">{#each Array(8) as _}<div class="skeleton"></div>{/each}</div>
  {:else if items.length === 0 && filter !== 'archive' && filter !== 'sold'}
    <div class="empty">
      <h2>{own ? t('shelf.empty') : t('shelf.noBooks')}</h2>
      {#if own}
        <p>{t('shelf.emptyText')}</p>
        <a href="/add" class="btn primary"><Icon name="scan" size={18} /> {t('shelf.addFirst')}</a>
        <p><a href="/import">{t('imp.link')}</a></p>
      {/if}
    </div>
  {:else}
    <div class="grid">
      {#each shown as it (it.id)}
        <a class="item" class:picked={selecting && picked.has(it.book.id)} href="/book/{it.book.id}"
          onclick={e => { if (selecting) { e.preventDefault(); toggle(it.book.id); } }}>
          <div class="cv" class:gone={!!it.removedAt}>
            <Cover url={it.book.coverUrl} title={it.book.title} authors={it.book.authors} />
            <div class="badges">
              {#if it.lent}<span class="chip accent">{t('shelf.lent')}</span>{/if}
              {#if it.removedAt}<span class="chip accent">{t(`rm.${it.removedReason ?? 'other'}` as Key)}</span>{/if}
              {#if it.formats.has('ebook')}<span class="chip">{it.formats.has('print') ? t('shelf.plusEbook') : t('format.ebook')}</span>{/if}
              {#if it.formats.has('audio')}<span class="chip">{t('format.audio')}</span>{/if}
              {#if it.sprayedEdges}<span class="chip edge">{t('copy.edges')}</span>{/if}
              {#if own && it.unsure}<span class="chip unsure" title={t('own.unsureHint')}>?</span>{/if}
            </div>
            {#if selecting}<span class="pick" aria-hidden="true">{#if picked.has(it.book.id)}<Icon name="check" size={18} />{/if}</span>{/if}
            {#if it.readStatus !== 'unread' && !selecting}<span class="status {it.readStatus}" title={labels.read[it.readStatus]}></span>{/if}
          </div>
          <div class="t">{it.book.title}</div>
          <div class="a muted">{it.book.authors.join(', ')}</div>
        </a>
      {/each}
    </div>
    {#if !shown.length}<p class="empty">{t('shelf.nothing')}</p>{/if}
  {/if}
</section>

{#if selecting}
  <div class="bulkbar" role="toolbar" aria-label={t('bulk.select')}>
    <button class="ghost small" onclick={() => (picked = allPicked ? new Set() : new Set(shown.map(it => it.book.id)))}>
      {allPicked ? t('bulk.none') : t('bulk.all')}
    </button>
    <span class="count" aria-label={t('bulk.count', { n: picked.size })}>{picked.size}</span>
    <button class="small" disabled={!picked.size || bulkBusy} onclick={bulkRead}><Icon name="check" size={16} /> {t('read.read')}</button>
    <button class="small" disabled={!picked.size || bulkBusy} onclick={() => (moreOpen = true)} aria-label={t('bulk.more')}><Icon name="edit" size={16} /></button>
    <button class="small danger" disabled={!picked.size || bulkBusy} onclick={() => (removing = pickedCopies)} aria-label={t('rm.title')}><Icon name="trash" size={16} /></button>
  </div>
{/if}

<Sheet open={moreOpen} onclose={() => (moreOpen = false)} title={t('bulk.count', { n: picked.size })}>
  <div class="stack more">
    <span class="lbl">{t('copy.format')}</span>
    <div class="row">
      <button class="small" disabled={bulkBusy} onclick={() => bulkCopies({ format: 'print' })}>{t('format.print')}</button>
      <button class="small" disabled={bulkBusy} onclick={() => bulkCopies({ format: 'ebook' })}>{t('format.ebook')}</button>
      <button class="small" disabled={bulkBusy} onclick={() => bulkCopies({ format: 'audio' })}>{t('format.audio')}</button>
    </div>
    <span class="lbl">{t('copy.binding')}</span>
    <div class="row">
      <button class="small" disabled={bulkBusy} onclick={() => bulkCopies({ binding: 'paperback' })}>{t('binding.paperback')}</button>
      <button class="small" disabled={bulkBusy} onclick={() => bulkCopies({ binding: 'hardcover' })}>{t('binding.hardcover')}</button>
    </div>
    <span class="lbl">{t('copy.edges')}</span>
    <div class="row">
      <button class="small" disabled={bulkBusy} onclick={() => bulkCopies({ sprayedEdges: true })}><Icon name="check" size={16} /> {t('bulk.edgesOn')}</button>
      <button class="small" disabled={bulkBusy} onclick={() => bulkCopies({ sprayedEdges: false })}>{t('bulk.edgesOff')}</button>
    </div>
    <p class="muted small">{t('bulk.printOnly')}</p>
    <span class="lbl">{t('lang.pick', { n: picked.size })}</span>
    <LangPicker value={null} disabled={bulkBusy} onpick={bulkLang} />
    <span class="lbl">{t('own.unsure')}</span>
    <p class="muted small">{t('own.unsureHint')}</p>
    <div class="row">
      <button class="small" disabled={bulkBusy} onclick={() => bulkUnsure(true)}>{t('own.markUnsure')}</button>
      <button class="small" disabled={bulkBusy} onclick={() => bulkUnsure(false)}><Icon name="check" size={16} /> {t('own.markSure')}</button>
    </div>
  </div>
</Sheet>

<RemoveSheet copyId={removing} title={tn('bulk.copies', removing?.length ?? 0)} onclose={() => (removing = null)}
  onsaved={() => { endSelect(); archived = null; reload++; }} />

<style>
  .head { margin-bottom: 1rem; align-items: flex-end; }
  .head p { margin: 0; }
  .meta { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.25rem 1rem; }
  .meta p { margin: 0; }
  .histlink { white-space: nowrap; }
  .tools { display: flex; gap: 0.6rem; margin-bottom: 0.7rem; }
  .tools select { width: auto; }
  .searchbox { position: relative; flex: 1; display: flex; align-items: center; }
  .searchbox :global(svg) { position: absolute; left: 0.8rem; color: var(--muted); pointer-events: none; }
  .searchbox input { padding-left: 2.4rem; }
  .chips { display: flex; gap: 0.4rem; overflow-x: auto; padding-bottom: 0.4rem; margin-bottom: 1rem; scrollbar-width: none; }
  .chips button { font-size: 0.85rem; padding: 0.4em 0.9em; flex-shrink: 0; }
  .chips button { border-radius: 999px; }
  .chips button.active { background: var(--accent); color: var(--accent-ink); }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 1.3rem 0.85rem;
  }
  @media (min-width: 760px) { .grid { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 2rem 1.5rem; } }
  .item { color: var(--text); display: block; }
  .item:hover { text-decoration: none; }
  .cv { position: relative; transition: transform 0.25s cubic-bezier(.2,.8,.3,1.2); }
  .item:hover .cv { transform: translateY(-4px); }
  .gone :global(img) { filter: grayscale(0.85); opacity: 0.7; }
  .badges { position: absolute; left: 8px; right: 6px; bottom: 6px; display: flex; flex-wrap: wrap; gap: 3px; z-index: 1; }
  .badges .chip { white-space: nowrap; box-shadow: 0 1px 4px rgb(0 0 0 / 0.4); }
  .badges .chip:not(.edge):not(.accent) { background: rgb(20 15 10 / 0.8); color: #eee; }
  .badges .chip.accent { background: var(--accent); color: var(--accent-ink); }
  .badges .chip.unsure { background: #c98a1b; color: #1a1205; font-weight: 700; }
  .more { gap: 0.6rem; }
  .more .lbl { margin-top: 0.4rem; font-weight: 600; font-size: 0.9rem; }
  .more p { margin: 0; }
  .status { position: absolute; top: 7px; right: 7px; width: 11px; height: 11px; border-radius: 50%; border: 2px solid rgb(0 0 0 / 0.5); z-index: 1; }
  .status.read { background: var(--ok); }
  .status.reading { background: var(--accent); }
  .t { font-weight: 600; font-size: 0.86rem; margin-top: 0.6rem; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .a { font-size: 0.8rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .selbtn { display: inline-flex; gap: 0.4em; align-items: center; flex: none; }
  .pick { position: absolute; top: 6px; right: 6px; z-index: 2; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center;
    border: 2px solid #fff; background: rgb(0 0 0 / 0.35); color: #fff; box-shadow: 0 1px 4px rgb(0 0 0 / 0.4); }
  .picked .pick { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .picked .cv { transform: scale(0.94); outline: 3px solid var(--accent); outline-offset: 2px; border-radius: 6px; }
  .bulkbar {
    position: fixed; z-index: 45; left: 16px; right: 16px; bottom: calc(72px + var(--nav-bottom));
    max-width: 520px; margin: 0 auto; display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.6rem;
    border-radius: 999px; background: var(--glass); backdrop-filter: blur(20px) saturate(1.6); -webkit-backdrop-filter: blur(20px) saturate(1.6);
    border: 1px solid var(--line); box-shadow: 0 8px 30px rgb(0 0 0 / 0.2);
  }
  .bulkbar .count { flex: 1; min-width: 0; font-size: 0.85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bulkbar button { display: inline-flex; gap: 0.35em; align-items: center; flex: none; }
  @media (min-width: 1000px) { .bulkbar { bottom: 20px; } }
  section:has(~ .bulkbar) { padding-bottom: 5rem; }
  .skeleton { aspect-ratio: 2/3; border-radius: 6px; background: var(--surface-2); animation: pulse 1.2s ease-in-out infinite alternate; }
  @keyframes pulse { to { opacity: 0.5; } }
</style>
