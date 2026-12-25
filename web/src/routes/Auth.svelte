<script lang="ts">
  import { tick } from 'svelte';
  import { api } from '../lib/api.ts';
  import { loadSession, session, instance } from '../lib/state.svelte.ts';
  import { app, inApp, openAppPanel, publicHost, askSavedPassword, onAppEvent } from '../lib/app.svelte.ts';
  import Icon from '../components/Icon.svelte';
  import { router } from '../lib/router.svelte.ts';
  import { t, tn, i18n, fmtDate } from '../lib/i18n.svelte.ts';

  // login | setup (erster Admin) | register (per Einladungslink; ohne Token: offene Registrierung, falls die Instanz sie erlaubt)
  let { mode, inviteToken = '' }: { mode: 'login' | 'setup' | 'register'; inviteToken?: string } = $props();

  let username = $state('');
  let displayName = $state('');
  let password = $state('');
  let password2 = $state('');
  let setupToken = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);
  let invite = $state<{ valid: boolean; invitedBy?: string } | null>(null);

  $effect(() => {
    if (mode === 'register' && inviteToken) api.get<typeof invite>(`/invites/check/${encodeURIComponent(inviteToken)}`).then(r => (invite = r));
    else if (mode === 'register') invite = instance.loaded ? { valid: instance.openRegistration } : null;
  });

  // App: gespeicherte Zugangsdaten anbieten; ausgewählt = gleich anmelden
  let form = $state<HTMLFormElement>();
  $effect(() => {
    if (mode !== 'login' || !app.info?.passwords) return;
    const off = onAppEvent(async ev => {
      if (ev.type !== 'password' || busy) return;
      username = ev.username;
      password = ev.password;
      await tick();
      form?.requestSubmit();
    });
    askSavedPassword(true);
    return off;
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = null;
    // Passwort-Manager/iOS-Autofill setzen Werte teils ohne input-Event → direkt aus dem Formular lesen
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const val = (k: string, cur: string) => (typeof f.get(k) === 'string' ? (f.get(k) as string) : cur);
    username = val('username', username).trim();
    password = val('password', password);
    password2 = val('password-confirm', password2);
    displayName = val('nickname', displayName);
    if (mode !== 'login' && password !== password2) return (error = t('auth.pwMismatch'));
    busy = true;
    try {
      if (mode === 'login') await api.post('/login', { username, password });
      else if (mode === 'setup') await api.post('/setup', { token: setupToken.trim(), username, displayName, password });
      else await api.post('/register', { ...(inviteToken ? { token: inviteToken } : {}), username, displayName, password });
      await loadSession();
      router.go('/', true);
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<main class="auth">
  <div class="hero">
    <div class="books" aria-hidden="true">
      {#each [[25, '#e8a54b'], [35, '#c8553d'], [29, '#33777c'], [40, '#e9e4d8'], [24, '#5fb0b3'], [32, '#e8a54b'], [37, '#c8553d']] as [h, c], i}
        <span style="height: {h}px; background: {c}; --i: {i}"></span>
      {/each}
    </div>
    <h1>bookshelv</h1>
    {#if mode === 'login'}<p class="muted">{inApp() ? t('auth.signInAt', { host: publicHost() }) : t('auth.tagline')}</p>{/if}
  </div>

  <form class="stack" bind:this={form} method="post" action={mode === 'login' ? '/login' : '/register'} onsubmit={submit}>
    {#if mode === 'setup'}
      <h2>{t('auth.setup')}</h2>
      <p class="muted small">{t('auth.setupInfo')} <code>data/setup-token.txt</code>.</p>
      <label class="field"><span>Setup-Token</span><input name="setup-token" id="setup-token" bind:value={setupToken} required autocomplete="off" /></label>
    {:else if mode === 'register'}
      {#if invite === null}
        <div class="spinner"></div>
      {:else if !invite.valid && !inviteToken}
        <h2>{instance.full ? t('auth.fullTitle') : t('auth.closedTitle')}</h2>
        <p class="muted">{instance.full ? t('auth.fullText') : t('auth.noAccount')}</p>
        <a href="/" class="btn">{t('auth.toLogin')}</a>
      {:else if !invite.valid}
        <h2>{t('auth.inviteInvalid')}</h2>
        <p class="muted">{t('auth.inviteInvalidText')}</p>
        <a href="/" class="btn">{t('auth.toLogin')}</a>
      {:else}
        <h2>{t('auth.welcome')}</h2>
        {#if invite.invitedBy}<p class="muted small">{t('auth.invitedBy', { n: invite.invitedBy })}</p>
        {:else}<p class="muted small">{t('auth.signupInfo', { host: publicHost() })}</p>{/if}
      {/if}
    {/if}

    {#if mode !== 'register' || invite?.valid}
      <label class="field"><span>{t('auth.username')}</span>
        <input name="username" id="username" type="text" inputmode="text" bind:value={username} required autocomplete="username" autocapitalize="off" spellcheck="false" minlength="3" maxlength="32" pattern="[a-zA-Z0-9._\-]+" />
      </label>
      {#if mode !== 'login'}
        <label class="field"><span>{t('auth.displayName')}</span><input name="nickname" id="nickname" bind:value={displayName} maxlength="60" autocomplete="nickname" placeholder={t('auth.displayNamePh')} /></label>
      {/if}
      <div class="pw"><label class="field"><span>{t('auth.password')}</span>
        <input type="password" name="password" id="password" bind:value={password} required minlength={mode === 'login' ? 1 : 8} autocomplete={mode === 'login' ? 'current-password' : 'new-password'} />
      </label>
      {#if mode === 'login' && app.info?.passwords}<button type="button" class="key" aria-label={t('auth.savedPassword')} onclick={() => askSavedPassword()}><Icon name="key" size={20} /></button>{/if}</div>
      {#if mode !== 'login'}
        <label class="field"><span>{t('auth.password2')}</span><input type="password" name="password-confirm" id="password-confirm" bind:value={password2} required minlength="8" autocomplete="new-password" /></label>
      {/if}
      {#if error}<p class="err">{error}</p>{/if}
      <button type="submit" class="primary" disabled={busy}>
        {mode === 'login' ? t('auth.signIn') : mode === 'setup' ? t('auth.createAdmin') : t('auth.createAccount')}
      </button>
      {#if mode === 'login' && !session.needsSetup}
        {#if instance.openRegistration}
          <p class="muted small center">{t('auth.noAccountYet')} <a href="/signup">{t('auth.createAccount')}</a></p>
        {:else}
          <p class="muted small center">{t('auth.noAccount')}</p>
        {/if}
      {:else if mode === 'register' && !inviteToken}
        <p class="muted small center"><a href="/">{t('auth.haveAccount')}</a></p>
      {/if}
    {/if}
  </form>

  {#if inApp()}
    <p class="center"><button class="lang small" onclick={() => openAppPanel('switch')}>{t('auth.otherPlace')}</button></p>
  {:else}
    <p class="center muted small getapp">{t('appx.get')}: <a href="https://github.com/sgitaize/bookshelv/releases/latest/download/bookshelv.apk">Android</a> · <a href="https://apps.apple.com/de/app/bookshelv/id6823521958">iPhone</a></p>
  {/if}

  <footer class="muted small">
    <a href="/legal#impressum">{t('privacy.imprint')}</a> · <a href="/legal#datenschutz">{t('privacy.title')}</a>
    · <button class="lang" onclick={() => i18n.set(i18n.lang === 'de' ? 'en' : 'de')}>{i18n.lang === 'de' ? 'English' : 'Deutsch'}</button>
  </footer>
</main>

<style>
  .auth {
    min-height: 100dvh;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 1.6rem;
    padding: calc(1.5rem + env(safe-area-inset-top)) 1.5rem calc(1.5rem + env(safe-area-inset-bottom));
  }
  .hero { text-align: center; max-width: 420px; }
  .hero h1 { font-size: 2.2rem; margin: 0; }
  .hero p { margin: 0.4rem 0 0; overflow-wrap: anywhere; }
  .books { display: flex; gap: 3px; justify-content: center; align-items: flex-end; height: 42px; margin-bottom: 0.7rem; }
  .books span {
    width: 10px;
    border-radius: 2px 2px 1px 1px;
    box-shadow: inset -3px 0 0 rgb(0 0 0 / 0.18), inset 0 6px 0 rgb(255 255 255 / 0.12);
    animation: rise 0.6s cubic-bezier(.2,.9,.3,1.3) backwards;
    animation-delay: calc(var(--i) * 60ms);
  }
  .books span:nth-child(4) { rotate: 8deg; transform-origin: bottom left; }
  @keyframes rise { from { transform: translateY(30px); opacity: 0; } }
  form { width: min(360px, 100%); }
  form .primary { min-height: 48px; margin-top: 0.3rem; }
  .pw { position: relative; }
  .pw:has(.key) input { padding-right: 3.2rem; }
  .key { position: absolute; right: 0; bottom: 0; width: 46px; height: 46px; padding: 0; display: grid; place-items: center; border: none; background: none; color: var(--accent); }
  footer { text-align: center; }
  .lang { padding: 0.6rem 0; border: none; background: none; color: var(--accent); font-size: inherit; font-weight: 500; }
  .lang:hover { background: none; text-decoration: underline; }
  .err { color: var(--danger); margin: 0; font-size: 0.9rem; }
  .center { text-align: center; margin: 0; }
  code { font-size: 0.85em; background: var(--surface-2); padding: 0.1em 0.35em; border-radius: 5px; }
  footer a, footer .lang { display: inline-block; padding: 0.6rem 0; color: inherit; font-weight: 400; }
  .getapp { max-width: 420px; }
</style>
