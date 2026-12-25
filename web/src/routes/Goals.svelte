<script lang="ts">
  // Lesen → Ziel: Leseziel des laufenden Jahres und die der letzten Jahre
  import { api, type Goal } from '../lib/api.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import { toastError } from '../lib/state.svelte.ts';
  import GoalCard from '../components/GoalCard.svelte';
  import Loading from '../components/Loading.svelte';

  const year = new Date().getFullYear();
  const past = [1, 2, 3, 4].map(n => year - n);
  let goals = $state<Record<number, Goal | null> | null>(null);
  $effect(() => {
    Promise.all([year, ...past].map(y => api.get<Goal | null>(`/goals/${y}`).then(g => [y, g] as const)))
      .then(r => { goals = Object.fromEntries(r); }).catch(toastError);
  });
</script>

<section class="stack">
  <h1>{t('goal.page')}</h1>
  {#if !goals}
    <Loading />
  {:else}
    {#if !goals[year]}<p class="muted">{t('goal.none')}</p>{/if}
    <GoalCard {year} goal={goals[year]} compact onchange={g => (goals![year] = g)} />
    {#if past.some(y => goals![y])}
      <h2>{t('goal.past')}</h2>
      {#each past.filter(y => goals![y]) as y (y)}<GoalCard year={y} goal={goals[y]} compact onchange={g => (goals![y] = g)} />{/each}
    {/if}
  {/if}
</section>

<style>
  section { max-width: 560px; }
</style>
