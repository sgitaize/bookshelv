<script lang="ts">
  // Umschalter Cover/Liste (Leselisten zusätzlich Tabelle) – steht überall rechts in der Zeile über den Büchern
  import { views, setView, VIEW_LABEL, type Place, type View } from '../lib/view.svelte.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import Icon from './Icon.svelte';

  let { place, options = ['grid', 'list'] }: { place: Place; options?: View[] } = $props();
</script>

<div class="segmented views" role="group" aria-label={t('list.view')}>
  {#each options as v (v)}
    <button type="button" class:active={views[place] === v} aria-pressed={views[place] === v} aria-label={t(VIEW_LABEL[v])} title={t(VIEW_LABEL[v])}
      onclick={() => setView(place, v)}><Icon name={v} size={18} /></button>
  {/each}
</div>

<style>
  .views { flex: none; margin-left: auto; }
  .views button { padding: 0.35em 0.7em; display: grid; place-items: center; }
</style>
