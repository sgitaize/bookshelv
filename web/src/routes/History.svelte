<script lang="ts">
  import { untrack } from 'svelte';
  import { api, HISTORY_TYPES, LOAN_TYPES, type HistoryEvent, type HistoryType } from '../lib/api.ts';
  import { toastError } from '../lib/state.svelte.ts';
  import { router } from '../lib/router.svelte.ts';
  import { t, type Key } from '../lib/i18n.svelte.ts';
  import { inDays } from '../lib/day.ts';
  import Timeline from '../components/Timeline.svelte';
  import Icon from '../components/Icon.svelte';
  import Loading from '../components/Loading.svelte';

  type Range = 'all' | '30' | 'year' | 'custom' | `y${string}`;
  const initialTypes = (router.query.get('types') ?? '').split(',').filter(x => HISTORY_TYPES.includes(x as HistoryType)) as HistoryType[];

  let types = $state<HistoryType[]>(initialTypes);
  let range = $state<Range>('all');
  let from = $state('');
  let to = $state('');
  let q = $state('');
  let events = $state<HistoryEvent[] | null>(null);
  let years = $state<string[]>([]);
  let total = $state(0);
  let next = $state<number | null>(null);
  let busy = $state(false);
  let timer: ReturnType<typeof setTimeout>;
  let seq = 0; // nur die Antwort auf die letzte Anfrage zählt

  async function load(params: string, offset = 0) {
    const mine = ++seq;
    busy = true;
    try {
      const r = await api.get<{ events: HistoryEvent[]; years: string[]; total: number; next: number | null }>(`/history?${params}${offset ? `&offset=${offset}` : ''}`);
      if (mine !== seq) return;
      events = offset ? [...(events ?? []), ...r.events] : r.events;
      years = r.years; total = r.total ?? r.events.length; next = r.next ?? null; // ältere Server liefern alles auf einmal
    } catch (e) { if (mine === seq) toastError(e); } finally { if (mine === seq) busy = false; }
  }

  // Zeitraum-Auswahl → konkrete Daten
  const period = $derived.by(() => {
    const now = new Date();
    if (range === '30') return { from: inDays(-30), to: '' };
    if (range === 'year') return { from: `${now.getFullYear()}-01-01`, to: '' };
    if (range.startsWith('y')) return { from: `${range.slice(1)}-01-01`, to: `${range.slice(1)}-12-31` };
    if (range === 'custom') return { from, to };
    return { from: '', to: '' };
  });

  const query = $derived.by(() => {
    const params = new URLSearchParams();
    if (period.from) params.set('from', period.from);
    if (period.to) params.set('to', period.to);
    if (types.length) params.set('types', types.join(','));
    if (q.trim()) params.set('q', q.trim());
    return params.toString();
  });
  $effect(() => {
    const p = query;
    clearTimeout(timer);
    timer = setTimeout(() => load(p), untrack(() => q) ? 300 : 0);
  });

  function toggle(tp: HistoryType) {
    types = types.includes(tp) ? types.filter(x => x !== tp) : [...types, tp];
  }

  const loansOnly = $derived(types.length === LOAN_TYPES.length && LOAN_TYPES.every(x => types.includes(x)));
  const filtered = $derived(types.length > 0 || range !== 'all' || q.trim() !== '');

  function reset() { types = []; range = 'all'; q = ''; from = ''; to = ''; }
</script>

<section class="stack">
  <div class="spread">
    <h1>{t('hist.title')}</h1>
    {#if events}<span class="muted">{t('hist.summary', { n: total })}</span>{/if}
  </div>

  <div class="filters">
    <div class="row">
      <div class="searchbox grow">
        <Icon name="search" size={18} />
        <input bind:value={q} type="search" placeholder={t('hist.search')} />
      </div>
      <select bind:value={range} aria-label={t('hist.title')}>
        <option value="all">{t('hist.range.all')}</option>
        <option value="30">{t('hist.range.30')}</option>
        <option value="year">{t('hist.range.year')}</option>
        {#each years as y}<option value={`y${y}`}>{y}</option>{/each}
        <option value="custom">{t('hist.range.custom')}</option>
      </select>
    </div>
    {#if range === 'custom'}
      <div class="row dates">
        <label class="field"><span>{t('hist.from')}</span><input type="date" bind:value={from} max={to || undefined} /></label>
        <label class="field"><span>{t('hist.to')}</span><input type="date" bind:value={to} min={from || undefined} /></label>
      </div>
    {/if}
    <div class="chips">
      <button class:active={!types.length} onclick={() => (types = [])}>{t('hist.allTypes')}</button>
      <button class:active={loansOnly} onclick={() => (types = loansOnly ? [] : [...LOAN_TYPES])}>{t('hist.loansOnly')}</button>
      {#each HISTORY_TYPES as tp}
        <button class:active={types.includes(tp) && !loansOnly} onclick={() => toggle(tp)}>{t(`hist.t.${tp}` as Key)}</button>
      {/each}
    </div>
  </div>

  {#if events === null}
    <Loading />
  {:else if !events.length}
    <div class="empty">
      <p>{t('hist.none')}</p>
      {#if filtered}<button onclick={reset}>{t('hist.reset')}</button>{/if}
    </div>
  {:else}
    <Timeline {events} />
    {#if next !== null}<button class="more" onclick={() => load(query, next!)} disabled={busy}>{t('feed.more')}</button>{/if}
  {/if}
</section>

<style>
  section { max-width: 820px; margin: 0 auto; }
  .more { justify-self: center; }
  .filters { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.7rem; }
  .row { flex-wrap: nowrap; }
  .grow { flex: 1; min-width: 0; }
  select { width: auto; max-width: 45%; }
  .searchbox { position: relative; display: flex; align-items: center; }
  .searchbox :global(svg) { position: absolute; left: 0.8rem; color: var(--muted); pointer-events: none; }
  .searchbox input { padding-left: 2.4rem; }
  .dates { gap: 0.7rem; }
  .dates .field { flex: 1; min-width: 0; }
  .chips { display: flex; gap: 0.4rem; flex-wrap: wrap; }
  .chips button { font-size: 0.82rem; padding: 0.35em 0.85em; border-radius: 999px; }
  .chips button.active { background: var(--accent); color: var(--accent-ink); }
</style>
