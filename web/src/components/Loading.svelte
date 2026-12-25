<script lang="ts">
  // Ladekreis einer Seite; schlägt das Laden fehl, steht hier der Grund und ein Knopf zum erneuten Versuch
  import { loadError } from '../lib/state.svelte.ts';
  import { router } from '../lib/router.svelte.ts';
  import { t } from '../lib/i18n.svelte.ts';

  const before = loadError.n;
  const failed = $derived(loadError.n !== before);
</script>

{#if failed}
  <div class="empty" role="alert">
    <p>{loadError.text}</p>
    <div class="row acts">
      <button class="primary" onclick={() => router.reload()}>{t('common.retry')}</button>
      <a class="btn" href="/">{t('common.toStart')}</a>
    </div>
  </div>
{:else}
  <div class="spinner" role="status" aria-label={t('common.loading')}></div>
{/if}

<style>
  .acts { justify-content: center; }
  .spinner { margin: 2rem auto; }
</style>
