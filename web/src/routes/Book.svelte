<script lang="ts">
  import { isLocal } from '../lib/state.svelte.ts';
  import { QueuedError } from '../lib/offline.svelte.ts';
  import { api, labels, emptyCopy, percent, type Book, type Copy, type CopyValues, type Reading, type ReadStatus, type BuddyRead, type Reread } from '../lib/api.ts';
  import ProgressSheet from '../components/ProgressSheet.svelte';
  import Reviews from '../components/Reviews.svelte';
  import LendSheet from '../components/LendSheet.svelte';
  import Timeline from '../components/Timeline.svelte';
  import RemoveSheet from '../components/RemoveSheet.svelte';
  import type { HistoryEvent, ArchivedCopy } from '../lib/api.ts';
  import { toast, toastError, session, avoid } from '../lib/state.svelte.ts';
  import { router } from '../lib/router.svelte.ts';
  import { t, tn, i18n, fmtDate as fmtD, type Key } from '../lib/i18n.svelte.ts';
  import Cover from '../components/Cover.svelte';
  import CopyForm from '../components/CopyForm.svelte';
  import LangPicker from '../components/LangPicker.svelte';
  import { langName } from '../lib/lang.ts';
  import Sheet from '../components/Sheet.svelte';
  import Icon from '../components/Icon.svelte';
  import ListSheet from '../components/ListSheet.svelte';
  import ReadSheet from '../components/ReadSheet.svelte';
  import SeriesLine from '../components/SeriesLine.svelte';
  import FollowAuthors from '../components/FollowAuthors.svelte';
  import Avatar from '../components/Avatar.svelte';
  import DatesSheet from '../components/DatesSheet.svelte';
  import RereadSheet from '../components/RereadSheet.svelte';
  import ContentNotes from '../components/ContentNotes.svelte';
  import Stars from '../components/Stars.svelte';
  import FeedList from '../components/FeedList.svelte';
  import type { FeedItem } from '../lib/api.ts';
  import Loading from '../components/Loading.svelte';

  let { id }: { id: number } = $props();

  let listOpen = $state(false);
  let datesOpen = $state(false);
  let datesJust = $state(false);
  let rereadEdit = $state<{ reread: Reread | null } | null>(null);
  let bookFeed = $state<FeedItem[]>([]);
  $effect(() => { api.get<{ items: FeedItem[] }>(`/feed?book=${id}&limit=20`).then(r => (bookFeed = r.items.filter(f => f.user.id !== session.me?.id))).catch(() => {}); });
  let data = $state<{ book: Book; copies: Copy[]; canEdit: boolean; wishlisted: boolean; reading: Reading; rereads: Reread[]; archived: ArchivedCopy[];
    language: { auto: string; mine: string | null } } | null>(null);
  let langEdit = $state(false);
  async function setLang(code: string | null) {
    try {
      await api.put('/me/languages', { bookIds: [id], language: code });
      data!.language.mine = code;
      langEdit = false;
      toast(t('common.saved'));
    } catch (e) { toastError(e); }
  }
  let removing = $state<{ id: number; archived: boolean } | null>(null);
  let progressOpen = $state(false);
  let askReview = $state(false);
  let lendCopy = $state<number | null>(null);

  // Leihanfrage an ein Exemplar aus dem Freundeskreis
  let asking = $state<number | null>(null);
  let askText = $state('');
  async function sendRequest(c: Copy) {
    try {
      await api.post(`/copies/${c.id}/requests`, { message: askText.trim() || null });
      asking = null;
      toast(t('req.sent', { name: c.ownerName }));
      await load();
    } catch (e) { toastError(e); }
  }
  async function cancelRequest(id: number) {
    try { await api.del(`/loan-requests/${id}`); await load(); } catch (e) { toastError(e); }
  }

  async function gotBack(loanId: number) {
    try {
      await api.post(`/loans/${loanId}/return`, {});
      toast(t('loan.returned'));
      await load();
    } catch (e) { toastError(e); }
  }
  let editing = $state<{ copyId: number | null; values: CopyValues } | null>(null);
  let editBook = $state<{ title: string; subtitle: string; authors: string; publisher: string; year: string; pages: string } | null>(null);
  let busy = $state(false);

  let history = $state<HistoryEvent[]>([]);
  const loadHistory = () => api.get<{ events: HistoryEvent[] }>(`/history?book=${id}`).then(r => (history = r.events)).catch(() => {});
  const load = () => Promise.all([
    api.get<typeof data>(`/books/${id}`).then(r => (data = r)),
    loadHistory(),
    isLocal() ? null : api.get<BuddyRead[]>(`/reads?book=${id}`).then(r => (reads = r)).catch(() => {})
  ]).catch(toastError);
  let reads = $state<BuddyRead[]>([]);
  let startRead = $state(false);
  $effect(() => { load(); });

  // Schlagworte entdoppeln ("Fiction" vs. "Fiction, science fiction, general") und auf wenige kürzen
  const subjects = $derived.by(() => {
    const out: string[] = [];
    for (const s of data?.book.subjects ?? []) {
      const l = s.toLowerCase();
      if (!out.some(o => l.includes(o.toLowerCase()) || o.toLowerCase().includes(l))) out.push(s);
    }
    return out.slice(0, 4);
  });

  // läuft gerade: die erste Lektüre oder eine weitere (mit eigenem Fortschritt)
  const again = $derived(data?.reading.status === 'read' ? data.rereads.find(r => !r.finishedAt) ?? null : null);
  const now = $derived(!data ? null : again ? { progress: again.progress ?? null, rereadId: again.id } : data.reading.status === 'reading' ? { progress: data.reading.progress, rereadId: null } : null);

  const mine = $derived(data?.copies.filter(c => c.mine) ?? []);
  const others = $derived(data?.copies.filter(c => !c.mine) ?? []);

  async function setReading(patch: Partial<Reading>) {
    const old = $state.snapshot(data!.reading), before = old.status;
    if (patch.status === before) return;
    try {
      data!.reading = await api.put<Reading>(`/books/${id}/reading`, patch);
      // ein Fehltipp darf Daten und Fortschritt nicht kosten
      if (patch.status) toast(t('status.changed', { s: labels.read[patch.status] }), 'ok', 'status', { label: t('common.undo'), run: () => undoStatus(old) });
      justDone(before, patch.status);
      loadHistory();
    } catch (e) {
      toastError(e);
      if (e instanceof QueuedError) { data!.reading = { ...data!.reading, ...patch }; justDone(before, patch.status); }
    }
  }
  async function undoStatus(old: Reading) {
    askReview = datesOpen = false;
    try {
      const r = await api.put<Reading>(`/books/${id}/reading`, { status: old.status, progress: old.progress, startedAt: old.startedAt, finishedAt: old.finishedAt });
      if (data) data.reading = r;
      loadHistory();
    } catch (e) { toastError(e); }
  }

  // gerade fertig gelesen → wie bei Booky sofort bewerten (Enddatum setzt der Server auf heute, änderbar über die Datumszeile);
  // abgebrochen → fragen, wann
  function justDone(before: string, status?: string) {
    if (status === before) return;
    if (status === 'read') askReview = true;
    else if (status === 'dnf') { datesJust = true; datesOpen = true; }
  }

  const fmtDate = (d: string | null) => fmtD(d);

  function describe(c: Copy) {
    const dur = c.durationMin ? `${Math.floor(c.durationMin / 60)}:${String(c.durationMin % 60).padStart(2, '0')} h` : null;
    return [labels.format[c.format], c.binding && labels.binding[c.binding], dur, c.store].filter(Boolean).join(' · ');
  }

  async function saveCopy() {
    if (!editing) return;
    busy = true;
    try {
      if (editing.copyId) await api.patch(`/copies/${editing.copyId}`, editing.values);
      else await api.post('/copies', { bookId: id, ...editing.values });
      editing = null;
      toast(t('common.saved'));
      await load();
    } catch (e) { toastError(e); } finally { busy = false; }
  }

  async function toggleWish() {
    try {
      if (data!.wishlisted) await api.del(`/books/${id}/wishlist`);
      else { await api.put(`/books/${id}/wishlist`, {}); toast(t('wish.added')); }
      data!.wishlisted = !data!.wishlisted;
    } catch (e) { toastError(e); }
  }

  /** Eigenes Cover: im Browser auf max. 900 px Höhe verkleinern, dann hochladen */
  async function pickCover(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (!file) return;
    try {
      const img = await createImageBitmap(file);
      const scale = Math.min(1, 900 / img.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      let image = canvas.toDataURL('image/webp', 0.85);
      if (!image.startsWith('data:image/webp')) image = canvas.toDataURL('image/jpeg', 0.85);
      data!.book = await api.post<Book>(`/books/${id}/cover`, { image });
      toast(t('cover.saved'));
    } catch (err) { toastError(err); }
  }

  function removeCopy(c: { id: number }, archived = false) {
    editing = null;
    removing = { id: c.id, archived };
  }

  async function restore(id: number) {
    try {
      await api.post(`/copies/${id}/restore`);
      toast(t('rm.restored'));
      await load();
    } catch (e) { toastError(e); }
  }

  function openBookEdit() {
    const b = data!.book;
    editBook = { title: b.title, subtitle: b.subtitle ?? '', authors: b.authors.join(', '), publisher: b.publisher ?? '',
      year: b.year?.toString() ?? '', pages: b.pages?.toString() ?? '' };
  }

  async function saveBook(e: SubmitEvent) {
    e.preventDefault();
    if (!editBook) return;
    busy = true;
    try {
      await api.patch(`/books/${id}`, {
        ...editBook,
        authors: editBook.authors.split(/[,;]/).map(a => a.trim()).filter(Boolean),
        year: editBook.year || null, pages: editBook.pages || null
      });
      editBook = null;
      await load();
    } catch (err) { toastError(err); } finally { busy = false; }
  }
</script>

{#if !data}
  <Loading />
{:else}
  {@const b = data.book}
  <button class="ghost back" onclick={() => router.back()}><Icon name="back" size={18} /> {t('common.back')}</button>
  <article class="detail">
    <div class="cover-wrap">
      <div class="glow" style={b.coverUrl && !(avoid.covers.includes(b.coverUrl) && !avoid.revealed.includes(b.coverUrl)) ? `background-image: url(${b.coverUrl})` : ''}></div>
      <Cover url={b.coverUrl} title={b.title} authors={b.authors} size="lg" />
    </div>
    <div class="meta">
      <h1>{b.title}</h1>
      {#if b.subtitle}<p class="subtitle">{b.subtitle}</p>{/if}
      <FollowAuthors authors={b.authors} />
      <SeriesLine book={b} onchange={nb => (data!.book = nb)} />
      <dl>
        {#if b.publisher}<dt>{t('book.publisher')}</dt><dd>{b.publisher}</dd>{/if}
        {#if b.year}<dt>{t('book.year')}</dt><dd>{b.year}</dd>{/if}
        {#if b.pages}<dt>{t('book.pages')}</dt><dd>{b.pages.toLocaleString(i18n.locale)}</dd>{/if}
        {#if b.isbn13}<dt>ISBN</dt><dd>{b.isbn13}</dd>{/if}
        <dt>{t('lang.title')}</dt>
        <dd><button class="link" onclick={() => (langEdit = !langEdit)}>{langName(data.language.mine ?? data.language.auto)} <Icon name="edit" size={13} /></button></dd>
      </dl>
      {#if langEdit}<LangPicker value={data.language.mine} auto={data.language.auto} onpick={setLang} />{/if}
      {#if subjects.length}
        <div class="row subjects">{#each subjects as s}<span class="chip">{s}</span>{/each}</div>
      {/if}
      <div class="bookacts">
        {#if !mine.length || data.wishlisted}
          <button class:on={data.wishlisted} onclick={toggleWish} aria-pressed={!!data.wishlisted} title={data.wishlisted ? t('wish.on') : t('wish.add')}><Icon name={data.wishlisted ? 'check' : 'bookmark'} size={18} /> {t('act.wish')}</button>
        {/if}
        <button onclick={() => (listOpen = true)} title={t('list.addTo')}><Icon name="list" size={18} /> {t('act.list')}</button>
        {#if data.canEdit || (!b.coverUrl && mine.length)}
          <label class="btn" title={t('cover.upload')}><Icon name="image" size={18} /> {t('act.cover')}<input type="file" accept="image/*" onchange={pickCover} hidden /></label>
        {/if}
        {#if data.canEdit}<button onclick={openBookEdit} title={t('book.edit')}><Icon name="edit" size={18} /> {t('act.edit')}</button>{/if}
      </div>
    </div>
  </article>

  {@const r = data.reading}
  <section class="card reading">
    <div class="spread">
      <div class="segmented four">
        {#each ['unread', 'reading', 'read', 'dnf'] as const as st}
          <button class:active={r.status === st} onclick={() => setReading({ status: st as ReadStatus })}>{labels.read[st]}</button>
        {/each}
      </div>
      <button class="icon ghost fav" class:on={r.favorite} onclick={() => setReading({ favorite: !r.favorite })}
        aria-label={r.favorite ? t('book.unfav') : t('book.fav')} aria-pressed={r.favorite}>
        <Icon name="heart" size={22} />
      </button>
    </div>
    {#if now}
      {@const pct = percent(now.progress, b.pages)}
      <button class="bar" onclick={() => (progressOpen = true)} title={t('book.tapUpdate')}>
        <span class="pct"><span>{t('pct', { n: pct })}{#if now.progress && b.pages}{' '}· {t('book.pageOf', { p: now.progress, n: b.pages })}{/if}</span><Icon name="edit" size={14} /></span>
        <span class="track"><span class="fill" style="width: {pct}%"></span></span>
      </button>
    {/if}
    {#if r.status !== 'unread'}
      <button class="ghost small dates" onclick={() => { datesJust = false; datesOpen = true; }}>
        <span>
          {#if r.startedAt}{t('book.started', { d: fmtDate(r.startedAt) })}{/if}{#if r.startedAt && (r.finishedAt || r.status === 'read' || r.status === 'dnf')}{' '}·{' '}{/if}{#if r.finishedAt}{r.status === 'dnf' ? t('book.dnfOn', { d: fmtDate(r.finishedAt) }) : t('book.finishedOn', { d: fmtDate(r.finishedAt) })}{:else if r.status === 'read' || r.status === 'dnf'}{t('dates.noDate')}{/if}{#if !r.startedAt && r.status === 'reading'}{t('dates.noStart')}{/if}
        </span>
        <Icon name="edit" size={14} />
      </button>
    {/if}
    {#each data.rereads as rr, i (rr.id)}
      <button class="ghost small dates" onclick={() => (rereadEdit = { reread: rr })}>
        <span>
          <b>{t('reread.nth', { n: i + 2 })}</b>{#if rr.startedAt}{' '}· {t('book.started', { d: fmtDate(rr.startedAt) })}{/if}
          · {rr.finishedAt ? t('book.finishedOn', { d: fmtDate(rr.finishedAt) }) : t('reread.ongoing')}
          {#if rr.rating}<Stars value={rr.rating} size={13} />{/if}
        </span>
        <Icon name="edit" size={14} />
      </button>
    {/each}
    {#if r.status === 'read'}
      <button class="ghost small again" onclick={() => (rereadEdit = { reread: null })}><Icon name="plus" size={14} /> {t('reread.add')}</button>
    {/if}
  </section>

  <Reviews bookId={id} title={b.title} bind:askReview />

  {#key id}<ContentNotes bookId={id} coverUrl={b.coverUrl} />{/key}

  <section class="stack copies">
    <div class="spread">
      <h2>{t('book.myCopies')}</h2>
      <button onclick={() => (editing = { copyId: null, values: emptyCopy() })}><Icon name="plus" size={16} /> {mine.length ? t('book.another') : t('add.toShelf')}</button>
    </div>
    {#if !mine.length}<p class="muted">{t('book.notOwned')}</p>{/if}
    {#each mine as c (c.id)}
      <div class="card copy">
        <span class="fmt"><Icon name={c.format === 'ebook' ? 'tablet' : c.format === 'audio' ? 'headphones' : 'book'} /></span>
        <div class="grow">
          <strong>{describe(c)}</strong>
          {#if c.sprayedEdges || c.ownerUnsure}<div class="row tags">
            {#if c.sprayedEdges}<span class="chip edge">{t('copy.edges')}</span>{/if}
            {#if c.ownerUnsure}<span class="chip unsure" title={t('own.unsureHint')}>{t('own.unsure')}</span>{/if}
          </div>{/if}
          {#if c.notes}<p class="muted small note">{c.notes}</p>{/if}
          {#if c.loan}
            <p class="loaninfo small">
              <Icon name="users" size={14} /> <span>{t('loan.lentTo', { name: c.loan.borrowerName ?? '–' })} · {t('loan.since', { d: fmtDate(c.loan.lentAt) })}{#if c.loan.dueAt}{' '}· {t('loan.dueOn', { d: fmtDate(c.loan.dueAt) })}{/if}</span>
            </p>
            <div class="row loanacts">
              <button class="small primary" onclick={() => gotBack(c.loan!.id!)}><Icon name="check" size={14} /> {t('loan.back')}</button>
              <a class="small" href="/loans">{t('loan.all')}</a>
            </div>
          {:else}
            <div class="row loanacts">
              <button class="small lendbtn" onclick={() => (lendCopy = c.id)}><Icon name="users" size={14} /> {t('loan.lend')}</button>
              <button class="small ghost danger" onclick={() => removeCopy(c)}><Icon name="trash" size={14} /> {t('copy.removeFromShelf')}</button>
            </div>
          {/if}
        </div>
        <button class="icon ghost" aria-label={t('common.edit')}
          onclick={() => (editing = { copyId: c.id, values: { format: c.format, binding: c.binding, sprayedEdges: c.sprayedEdges, readStatus: c.readStatus, notes: c.notes ?? '', storeId: c.storeId, durationMin: c.durationMin ?? null, ownerUnsure: !!c.ownerUnsure } })}>
          <Icon name="edit" size={18} />
        </button>
      </div>
    {/each}

    {#if others.length}
      <h2>{t('book.amongFriends')}</h2>
      {#each others as c (c.id)}
        <div class="card copy">
          <a class="avatar" href="/people/{c.ownerId}">{c.ownerName.slice(0, 1).toUpperCase()}</a>
          <div class="grow">
            <a class="owner" href="/people/{c.ownerId}"><strong>{c.ownerName}</strong></a>
            <div class="muted small">{describe(c)} · {labels.read[c.readStatus]}{#if c.loan}{' '}· {c.loan.borrowerName ? t('loan.at', { name: c.loan.borrowerName }) : t('loan.lentOut')}{/if}</div>
            {#if c.format === 'print' && c.loan?.borrowerId !== session.me?.id}
              {#if asking === c.id}
                <div class="ask">
                  <input bind:value={askText} maxlength="300" placeholder={t('req.messagePh')} />
                  <div class="row loanacts">
                    <button class="small primary" onclick={() => sendRequest(c)}>{t('req.send')}</button>
                    <button class="small ghost" onclick={() => (asking = null)}>{t('common.cancel')}</button>
                  </div>
                </div>
              {:else if c.requestId}
                <div class="row loanacts">
                  <span class="chip">{t('req.pending')}</span>
                  <button class="small ghost" onclick={() => cancelRequest(c.requestId!)}>{t('req.withdraw')}</button>
                </div>
              {:else}
                <div class="row loanacts"><button class="small lendbtn" onclick={() => { asking = c.id; askText = ''; }}><Icon name="users" size={14} /> {t('req.ask')}</button></div>
              {/if}
            {/if}
          </div>
          {#if c.sprayedEdges}<span class="chip edge">{t('copy.edges')}</span>{/if}
        </div>
      {/each}
    {/if}
  </section>

  {#if !isLocal()}<section class="stack reads">
    <h2>{t('reads.title')}</h2>
    {#each reads as r (r.id)}
      <a class="card readrow" href="/reads/{r.id}">
        <span class="faces">{#each r.members.slice(0, 5) as m (m.id)}<Avatar name={m.displayName} url={m.avatarUrl} size={24} />{/each}</span>
        <span class="grow small">{#if r.invited}<b class="new">{t('reads.invited')}</b>{' · '}{/if}{tn('reads.nPeople', r.members.length)} · {tn('reads.nPosts', r.posts ?? 0)}{#if r.unseen}{' · '}<b class="new">{t('reads.new', { n: r.unseen })}</b>{/if}</span>
        <Icon name="arrow" size={16} />
      </a>
    {/each}
    <button class="lendbtn small readbtn" onclick={() => (startRead = true)}><Icon name="message" size={14} /> {t('reads.start')}</button>
  </section>{/if}

  {#if data.archived.length}
    <section class="stack archived">
      <h2>{t('rm.archivedTitle')}</h2>
      {#each data.archived as a (a.id)}
        <div class="card copy">
          <span class="fmt"><Icon name="trash" /></span>
          <div class="grow">
            <strong>{describe({ format: a.format, binding: a.binding, store: null } as Copy)}</strong>
            <p class="muted small note">{t('rm.archivedOn', { reason: t(`rm.${a.removedReason ?? 'other'}` as Key), d: fmtDate(a.removedAt) })}</p>
            <div class="row loanacts">
              <button class="small" onclick={() => restore(a.id)}>{t('rm.restore')}</button>
              <button class="small ghost danger" onclick={() => removeCopy(a, true)}>{t('rm.purge')}</button>
            </div>
          </div>
        </div>
      {/each}
    </section>
  {/if}

  {#if bookFeed.length}
    <section class="hist">
      <h2>{t('feed.bookHistory')}</h2>
      <FeedList items={bookFeed} compact />
    </section>
  {/if}

  {#if history.length}
    <section class="hist">
      <h2>{t('hist.book')}</h2>
      <Timeline events={history} compact />
    </section>
  {/if}
{/if}

{#if data}
  <DatesSheet bookId={id} reading={data.reading} open={datesOpen} just={datesJust}
    onclose={() => { datesOpen = false; datesJust = false; }}
    onsaved={r => { data!.reading = r; loadHistory(); datesOpen = false; datesJust = false; }} />
  <RereadSheet bookId={id} reread={rereadEdit?.reread ?? null} open={!!rereadEdit} onclose={() => (rereadEdit = null)}
    onsaved={list => { data!.rereads = list; data!.reading.status = 'read'; rereadEdit = null; loadHistory(); toast(t('common.saved')); }} />
  <ListSheet bookId={id} open={listOpen} onclose={() => (listOpen = false)} />
  <ProgressSheet item={progressOpen ? { book: data.book, progress: now?.progress ?? null, status: 'reading', rereadId: now?.rereadId } : null}
    onclose={() => (progressOpen = false)} onsaved={load} onfinished={() => (askReview = true)} />
{/if}

<RemoveSheet copyId={removing?.id ?? null} archivedOnly={removing?.archived ?? false} title={data?.book.title ?? ''}
  onclose={() => (removing = null)} onsaved={load} />

<ReadSheet bookId={id} open={startRead} onclose={() => (startRead = false)} />
<LendSheet copyId={lendCopy} title={data?.book.title ?? ''} onclose={() => (lendCopy = null)} onsaved={load} />

<Sheet open={!!editing} onclose={() => (editing = null)} title={editing?.copyId ? t('book.editCopy') : t('book.addCopy')}>
  {#if editing}
    <CopyForm bind:value={editing.values} showStatus={false} />
    <div class="row actions">
      <button class="primary" onclick={saveCopy} disabled={busy}>{t('common.save')}</button>
      {#if editing.copyId}
        {@const c = mine.find(m => m.id === editing!.copyId)}
        {#if c}<button class="danger ghost" onclick={() => removeCopy(c)}><Icon name="trash" size={16} /> {t('common.remove')}</button>{/if}
      {/if}
    </div>
  {/if}
</Sheet>

<Sheet open={!!editBook} onclose={() => (editBook = null)} title={t('book.edit')}>
  {#if editBook}
    <form class="stack" onsubmit={saveBook}>
      <label class="field"><span>{t('book.title')}</span><input bind:value={editBook.title} required /></label>
      <label class="field"><span>{t('book.subtitle')}</span><input bind:value={editBook.subtitle} /></label>
      <label class="field"><span>{t('book.authors')}</span><input bind:value={editBook.authors} /></label>
      <label class="field"><span>{t('book.publisher')}</span><input bind:value={editBook.publisher} /></label>
      <div class="row">
        <label class="field grow"><span>{t('book.year')}</span><input bind:value={editBook.year} inputmode="numeric" /></label>
        <label class="field grow"><span>{t('book.pages')}</span><input bind:value={editBook.pages} inputmode="numeric" /></label>
      </div>
      <p class="muted small">{t('book.shared')}</p>
      <button class="primary" disabled={busy}>{t('common.save')}</button>
    </form>
  {/if}
</Sheet>

<style>
  button.link { background: none; border: none; padding: 0; height: auto; color: inherit; font: inherit; display: inline-flex; gap: 0.3em; align-items: center; cursor: pointer; position: relative; min-height: 0; }
  button.link::after { content: ''; position: absolute; inset: -11px -8px; }
  .chip.unsure { background: #c98a1b; color: #1a1205; }
  .back { margin: -0.6rem 0 0.4rem -0.8rem; border: none; background: none; color: var(--muted); padding: 0.4em 0.6em; }
  .meta { width: 100%; min-width: 0; }
  .detail { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.6rem; justify-items: center; text-align: center; margin-bottom: 2rem; }
  .cover-wrap { position: relative; max-width: 100%; }
  .glow {
    position: absolute; inset: 10% -20%;
    background-size: cover; background-position: center;
    filter: blur(50px) saturate(1.4); opacity: 0.3; z-index: -1;
  }
  .subjects { gap: 0.3rem; margin-bottom: 0.8rem; justify-content: inherit; }
  .reading { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.8rem; margin-bottom: 2rem; }
  .fav { color: var(--muted); }
  .fav.on { color: #e0475b; }
  .fav.on :global(path) { fill: currentColor; }
  .bar {
    padding: 0.3rem 0; border: none; background: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.4rem; width: 100%; white-space: normal;
  }
  .track { display: block; height: 8px; border-radius: 4px; background: var(--surface-3); overflow: hidden; }
  .fill { display: block; height: 100%; background: var(--progress); border-radius: 4px; }
  .pct { display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; font-size: 0.88rem; font-weight: 500; text-align: left; }
  .pct :global(svg) { color: var(--muted); flex: none; }
  .again { margin: 0; justify-self: start; color: var(--muted); padding: 0.3rem 0.5rem; }
  .dates { margin: 0; justify-self: start; justify-content: flex-start; gap: 0.4rem; color: var(--muted); padding: 0.3rem 0.5rem; white-space: normal; text-align: left; }
  .subtitle { font-size: 1.15rem; color: var(--muted); margin-top: -0.3rem; }
  .subtitle { color: var(--muted); }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 1rem; margin: 1rem 0; text-align: left; font-size: 0.92rem; }
  dt { color: var(--muted); }
  dd { margin: 0; }
  @media (min-width: 720px) {
    .detail { grid-template-columns: auto 1fr; text-align: left; justify-items: start; align-items: start; gap: 2.5rem; }
  }
  .copies { margin-top: 2rem; }
  .reads { margin-top: 2rem; }
  .reads h2 { margin: 0.6rem 0 0; }
  .readrow { display: flex; align-items: center; gap: 0.7rem; padding: 0.7rem 0.9rem; color: var(--text); }
  .readrow:hover { text-decoration: none; }
  .faces { display: flex; gap: 0.1rem; }
  .new { color: var(--accent); }
  .readbtn { justify-self: start; align-self: flex-start; }
  .copies h2 { margin: 0.6rem 0 0; }
  .copy { display: flex; align-items: flex-start; gap: 0.9rem; padding: 0.9rem 1rem; color: var(--text); }
  .copy a.avatar:hover, .copy a.owner:hover { text-decoration: none; }
  .owner { color: var(--text); }
  .ask { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.4rem; margin-top: 0.5rem; }
  .grow { flex: 1; min-width: 0; }
  .fmt { color: var(--accent); }
  .tags { margin-top: 0.3rem; gap: 0.3rem; }
  .note { margin: 0.4rem 0 0; white-space: pre-wrap; }
  .loaninfo { margin: 0.5rem 0 0; display: flex; align-items: flex-start; gap: 0.35rem; color: var(--accent); font-weight: 500; }
  .loaninfo :global(svg) { flex: none; margin-top: 0.2rem; }
  .reading .spread { flex-wrap: nowrap; align-items: flex-start; gap: 0.6rem; }
  .reading .fav { flex: none; }
  .loanacts { margin-top: 0.4rem; gap: 0.6rem; }
  button.small { padding: 0.35em 0.75em; font-size: 0.82rem; }
  a.small { font-size: 0.82rem; }
  .lendbtn { margin: 0; }
  .hist, .archived { margin-top: 2rem; }
  /* gleich breite Knöpfe in einer Zeile, Symbol über der Beschriftung */
  .bookacts { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 0.5rem; width: 100%; max-width: 30rem; }
  .bookacts > :global(*) { flex-direction: column; gap: 0.3rem; padding: 0.55rem 0.2rem; font-size: 0.8rem; white-space: normal; border-radius: 12px; }
  .bookacts :global(svg) { margin: 0; }
  .bookacts .on { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
  .bookacts label { cursor: pointer; }
  .hist h2 { margin-bottom: 1rem; }
  .avatar {
    width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0;
    background: var(--surface-3); font-weight: 700; color: var(--accent);
  }
  .actions { margin-top: 1.2rem; }
  .actions .primary { flex: 1; }
</style>
