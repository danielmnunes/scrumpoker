<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { Role } from '../../shared/protocol';
  import { assignLooks, COLORS } from '../lib/looks';
  import { RoomSession } from '../lib/session.svelte';
  import AvatarDialog from './AvatarDialog.svelte';
  import AvatarPicker from './AvatarPicker.svelte';
  import Buddy from './Buddy.svelte';
  import Crowd from './Crowd.svelte';
  import Deck from './Deck.svelte';
  import Results from './Results.svelte';

  let { code }: { code: string } = $props();

  // Ler `code` uma única vez é intencional: o App envolve este componente em um
  // `{#key code}`, então trocar de sala remonta tudo com uma sessão nova.
  // svelte-ignore state_referenced_locally
  const session = new RoomSession(code);
  onDestroy(() => session.dispose());

  let name = $state(localStorage.getItem('sp:name') ?? '');
  let role = $state<Role>('player');
  let joined = $state(session.resume());
  let copied = $state(false);
  let deckHeight = $state(0);
  let editingAvatar = $state(false);

  let storyEl = $state<HTMLInputElement>();
  let storyDraft = $state('');
  let storyTimer: ReturnType<typeof setTimeout> | undefined;

  const room = $derived(session.state);
  // O próprio avatar vem da escolha local: muda no clique, sem esperar a rede.
  const looks = $derived(
    assignLooks(
      session.players.map((p) =>
        p.id === session.participantId ? { id: p.id, avatar: session.avatar } : p,
      ),
    ),
  );
  const myLook = $derived(session.participantId ? looks.get(session.participantId) : undefined);
  const canReveal = $derived(
    session.online &&
      session.isHost &&
      !room?.revealed &&
      session.players.some((p) => p.hasVoted),
  );
  /** Lido por leitores de tela a cada mudança; na tela isso é dito pelas cartas. */
  const announcement = $derived.by(() => {
    if (!room) return '';
    if (room.revealed) {
      const { stats } = room;
      if (!stats || stats.distribution.length === 0) return 'Cartas reveladas, sem votos.';
      if (stats.consensus) return `Cartas reveladas. Consenso em ${stats.mode[0]}.`;
      const range =
        stats.lowest && stats.highest && stats.lowest.value !== stats.highest.value
          ? ` Votos de ${stats.lowest.value} a ${stats.highest.value}, média ${stats.average}.`
          : '';
      return `Cartas reveladas.${range}`;
    }
    const active = session.players.filter((p) => p.connected);
    const voted = active.filter((p) => p.hasVoted).length;
    if (voted === 0) return `Rodada ${room.round}, aguardando votos.`;
    return session.everyoneVoted ? 'Todos votaram.' : `${voted} de ${active.length} votaram.`;
  });
  const extremes = $derived.by(() => {
    const stats = room?.stats;
    const map: Record<string, 'low' | 'high'> = {};
    if (!stats || stats.consensus) return map;
    if (stats.lowest && stats.highest && stats.lowest.value !== stats.highest.value) {
      for (const id of stats.lowest.participantIds) map[id] = 'low';
      for (const id of stats.highest.participantIds) map[id] = 'high';
    }
    return map;
  });

  // Só sincroniza o input com o servidor quando ele não está sendo digitado,
  // senão o cursor pularia a cada mensagem recebida.
  $effect(() => {
    const remote = room?.storyTitle ?? '';
    if (storyEl !== document.activeElement) storyDraft = remote;
  });

  function submitJoin(event: SubmitEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    session.join(trimmed, role);
    joined = true;
  }

  function onStoryInput() {
    clearTimeout(storyTimer);
    storyTimer = setTimeout(() => session.setStory(storyDraft), 300);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      copied = true;
      setTimeout(() => (copied = false), 1800);
    } catch {
      /* clipboard bloqueado — o usuário pode copiar da barra de endereços */
    }
  }

  // Depois de clicar numa carta com o mouse o foco fica nela, mas o host ainda
  // espera que Enter revele. Com o foco vindo do teclado, Enter é da carta.
  let pointerFocus = false;

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Tab') pointerFocus = false;
    // `repeat`: segurar a tecla revelaria e reiniciaria rodadas em sequência.
    if (event.key !== 'Enter' || event.repeat || !joined || !session.isHost) return;
    // Com o diálogo aberto o Enter é dele, e não da rodada que está atrás.
    if (editingAvatar) return;

    // Enter já aciona o controle focado; agir aqui também faria as duas coisas.
    const control =
      event.target instanceof Element ? event.target.closest('a, button, input') : null;
    if (control && !(pointerFocus && control.closest('.deck'))) return;

    if (room?.revealed) session.reset();
    else if (canReveal) session.reveal();
    else return;
    event.preventDefault();
  }

  /** Quem ainda falta: é a pergunta que o time faz enquanto espera. */
  const missing = $derived(session.players.filter((p) => p.connected && !p.hasVoted));
  const votedCount = $derived(session.players.filter((p) => p.hasVoted).length);
</script>

<svelte:window onkeydown={handleKeydown} onpointerdown={() => (pointerFocus = true)} />

{#if !joined}
  <div class="gate">
    <!-- Sem cor até escolher uma: a automática só é definida ao entrar. -->
    <div class="newcomer">
      <Buddy
        shape={session.avatar.shape ?? undefined}
        color={session.avatar.color ? COLORS[session.avatar.color].hex : 'var(--color-border)'}
        mood={name.trim() ? 'happy' : 'thinking'}
        card={role === 'player' ? 'down' : null}
      />
    </div>
    <form class="gate-card" onsubmit={submitJoin}>
      <h1>Entrar na sala</h1>
      <p class="room-code">{code}</p>

      <label class="label" for="name">Seu nome</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        id="name"
        class="input"
        bind:value={name}
        placeholder="Ex.: John Doe"
        maxlength="32"
        autofocus
      />

      <AvatarPicker avatar={session.avatar} onchange={(avatar) => session.setAvatar(avatar)} />

      <div class="roles" role="group" aria-label="Como participar">
        <button
          type="button"
          class={['role', { active: role === 'player' }]}
          aria-pressed={role === 'player'}
          onclick={() => (role = 'player')}
        >
          <strong>Votar</strong>
          <span class="muted">participo na estimativa</span>
        </button>
        <button
          type="button"
          class={['role', { active: role === 'observer' }]}
          aria-pressed={role === 'observer'}
          onclick={() => (role = 'observer')}
        >
          <strong>Observar</strong>
          <span class="muted">assisto sem votar</span>
        </button>
      </div>

      <button class="btn btn-primary full" type="submit" disabled={!name.trim()}>
        Entrar
      </button>
    </form>
  </div>
{:else}
  <header>
    <div class="brand">
      <a href="/" class="logo" onclick={() => session.leave()}>
        <img src="/favicon.svg" alt="" width="20" height="20" />
        <span class="icon-label">Scrum Poker</span>
      </a>
      <span class="divider" aria-hidden="true"></span>
      <span class="code">{code}</span>
    </div>
    <div class="header-actions">
      <span class={['status', { online: session.status === 'open' }]} role="status">
        <span class="dot"></span>
        <span class="icon-label"
          >{session.status === 'open'
          ? 'Conectado'
          : session.status === 'reconnecting'
            ? 'Reconectando'
            : session.status === 'closed'
              ? 'Desconectado'
              : 'Conectando'}</span
        >
      </span>
      <button
        class="btn btn-ghost btn-sm"
        disabled={!session.online}
        onclick={() => session.setRole(session.me?.role === 'player' ? 'observer' : 'player')}
      >
        <span class="wide-only"
          >{session.me?.role === 'player' ? 'Mudar para observador' : 'Mudar para votante'}</span
        >
        <span class="narrow-only">{session.me?.role === 'player' ? 'Observar' : 'Votar'}</span>
      </button>
      <button class="btn btn-default btn-sm" onclick={copyLink}>
        <span class="wide-only">{copied ? 'Link copiado' : 'Copiar link'}</span>
        <span class="narrow-only">{copied ? 'Copiado' : 'Copiar'}</span>
      </button>
    </div>
  </header>

  <p class="visually-hidden" aria-live="polite">{announcement}</p>

  <div class="scene">
    <div class="story">
      {#if session.isHost}
        <input
          bind:this={storyEl}
          bind:value={storyDraft}
          oninput={onStoryInput}
          class="story-input"
          readonly={!session.online}
          placeholder="Qual story vocês estão estimando?"
          maxlength="200"
          aria-label="Story a estimar"
        />
      {:else}
        <p class={['story-text', { empty: !room?.storyTitle }]}>
          {room?.storyTitle || 'Sem story definida'}
        </p>
      {/if}
      <span class="round">rodada {room?.round ?? 1}</span>
    </div>

    {#if room?.revealed && room.stats}
      <Results stats={room.stats} players={session.players} />
    {:else if session.players.length > 0}
      <p class="mood">
        {#if session.everyoneVoted}
          Todo mundo votou. Hora de revelar!
        {:else if votedCount === 0}
          Todo mundo pensando…
        {:else if missing.length === 1}
          Só falta {missing[0]?.name}
        {:else}
          {votedCount} de {session.players.length} já votaram
        {/if}
      </p>
    {/if}

    {#if session.players.length === 0}
      <p class="mood">Ainda não há ninguém votando nesta sala.</p>
    {:else}
      <Crowd
        players={session.players}
        {looks}
        deck={room?.deck ?? []}
        revealed={room?.revealed ?? false}
        meId={session.participantId}
        {extremes}
        onedit={() => (editingAvatar = true)}
      />
    {/if}
  </div>

  <div class="ground">
      <div class="controls">
        {#if session.isHost}
          {#if room?.revealed}
            <button
              class="btn btn-primary"
              disabled={!session.online}
              onclick={() => session.reset()}
            >
              Nova rodada
            </button>
          {:else}
            <button
              class="btn btn-primary"
              disabled={!canReveal}
              onclick={() => session.reveal()}
            >
              Revelar cartas
              {#if session.everyoneVoted}<span class="ready">·  todos votaram</span>{/if}
            </button>
          {/if}
        {:else}
          <span class="muted waiting-host">
            {room?.revealed
              ? 'Aguardando a próxima rodada'
              : 'O host revela quando vocês estiverem prontos'}
          </span>
        {/if}
      </div>

    {#if session.observers.length > 0}
      <p class="observers muted">
        Observando:
        {#each session.observers as observer, i (observer.id)}{i > 0 ? ', ' : ' '}{observer.name}{#if observer.isHost}&nbsp;<span
              class="host-mark"><span aria-hidden="true">★</span> host</span
            >{/if}{/each}
      </p>
    {/if}
  </div>

  {#if session.me?.role === 'player'}
    <footer class={{ revealed: room?.revealed }} bind:offsetHeight={deckHeight}>
      <Deck
        deck={room?.deck ?? []}
        selected={session.myVote}
        disabled={room?.revealed ?? false}
        onpick={(value) => session.vote(value)}
      />
    </footer>
  {/if}

  {#if editingAvatar && myLook}
    <AvatarDialog
      avatar={session.avatar}
      look={myLook}
      onchange={(avatar) => session.setAvatar(avatar)}
      onclose={() => (editingAvatar = false)}
    />
  {/if}

  {#if session.error}
    <div
      class="toast"
      role="alert"
      style:--deck-height="{session.me?.role === 'player' ? deckHeight : 0}px"
    >
      {session.error}
    </div>
  {/if}
{/if}

<style>
  /* --- gate --- */
  .gate {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: var(--space-6);
  }

  /* Pisa na borda do cartão, que faz as vezes de chão. */
  .newcomer {
    width: 96px;
  }

  .gate-card {
    width: 100%;
    max-width: 400px;
    padding: 20px var(--space-6) var(--space-6);
    background: var(--color-ground);
    border-radius: var(--radius-xl);
  }

  .gate-card h1 {
    font-size: 28px;
  }

  .gate-card .input,
  .gate-card .role {
    background: var(--color-surface);
  }

  .gate-card .label {
    color: var(--color-text);
  }

  .room-code {
    margin: 0 0 var(--space-4);
    font-size: var(--text-body);
    letter-spacing: 0.12em;
    color: var(--color-brand);
  }

  .roles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
    margin: var(--space-4) 0;
  }

  .role {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-2) 10px;
    text-align: left;
    border-radius: var(--radius-md);
    border: 2px solid transparent;
    font-size: 14px;
    line-height: 1.4;
    transition: border-color 0.15s ease;
  }

  .role:hover {
    border-color: var(--color-text-muted);
  }

  .role.active {
    border-color: var(--color-brand);
  }

  .full {
    width: 100%;
    padding: 12px var(--space-4);
    border-radius: 999px;
    font-size: 18px;
  }

  /* --- header --- */
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-6);
    height: 48px;
    border-bottom: 1px solid var(--color-border);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
  }

  .logo {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-small);
    font-weight: 600;
    color: var(--color-text);
    text-decoration: none;
  }

  .logo img {
    flex-shrink: 0;
  }

  .divider {
    width: 1px;
    height: 16px;
    background: var(--color-border-strong);
  }

  .code {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
    letter-spacing: 0.14em;
    color: var(--color-text-muted);
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 13px;
    color: var(--color-text-muted);
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-warning);
  }

  /* Conexão ativa é um estado positivo. */
  .status.online .dot {
    background: var(--color-success);
  }

  .story {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-height: 38px;
  }

  .story-input {
    flex: 1;
    min-width: 0;
    padding: 6px 10px;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: transparent;
    font-size: var(--text-body);
    font-weight: 500;
    line-height: 1.4;
    outline: none;
    transition: border-color 0.15s ease;
  }

  .story-input:hover {
    border-color: var(--color-border);
  }

  .story-input:focus {
    border-color: var(--color-brand);
  }

  .story-input::placeholder {
    color: var(--color-text-muted);
    font-weight: 400;
  }

  .story-text {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 6px 10px;
    font-size: var(--text-body);
    font-weight: 500;
    line-height: 1.4;
  }

  .story-text.empty {
    color: var(--color-text-muted);
    font-weight: 400;
  }

  .round {
    flex-shrink: 0;
    font-size: 12px;
    line-height: 1;
    color: var(--color-text-muted);
    white-space: nowrap;
  }

  .controls {
    min-height: 34px;
    display: grid;
    place-items: center;
  }

  .ready {
    font-weight: 400;
    opacity: 0.7;
  }

  .waiting-host {
    font-size: 13px;
  }

  .host-mark {
    color: var(--color-warning);
    white-space: nowrap;
  }

  .toast {
    position: fixed;
    left: 50%;
    /* Acima do baralho: o aviso não pode cobrir a carta que se quer clicar. */
    bottom: calc(var(--deck-height) + var(--space-4));
    transform: translateX(-50%);
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-md);
    border: 1px solid var(--color-error);
    background: var(--color-surface);
    color: var(--color-error);
    font-size: 13px;
    box-shadow: var(--shadow-md);
  }

  .narrow-only {
    display: none;
  }

  /* --- turma --- */
  header {
    height: 60px;
    border-bottom: none;
  }

  .scene {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-4) var(--space-6) 0;
  }

  .story {
    width: 100%;
    max-width: 900px;
    flex-direction: column;
    gap: 0;
  }

  .story-input,
  .story-text {
    flex: none;
    width: 100%;
    text-align: center;
    font-size: 34px;
    font-weight: 600;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .round {
    font-size: 15px;
    line-height: 1.6;
  }

  .mood {
    margin: 0;
    font-size: 20px;
    text-align: center;
  }

  /* O chão onde a turma pisa; a cena termina exatamente nesta linha. */
  .ground {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-6) var(--space-6) var(--space-4);
    background: var(--color-ground);
  }

  .ground .muted {
    color: var(--color-text);
  }

  .ground .host-mark {
    color: inherit;
    font-weight: 600;
  }

  .controls :global(.btn) {
    padding: 12px 30px;
    border-radius: 999px;
    font-size: 18px;
  }

  .controls :global(.btn:disabled) {
    opacity: 0.55;
  }

  .waiting-host {
    font-size: var(--text-body);
  }

  .observers {
    margin: 0;
    text-align: center;
    font-size: 14px;
  }

  footer {
    position: sticky;
    bottom: 0;
    z-index: 1;
    padding: var(--space-4) var(--space-6);
    background: var(--color-surface);
  }

  /* Depois do reveal não há o que escolher: o baralho não cobre mais nada. */
  footer.revealed {
    position: static;
  }

  @media (max-width: 820px) {
    .gate {
      padding: var(--space-4);
    }

    .newcomer {
      width: 80px;
    }

    .scene {
      gap: var(--space-2);
      padding: 0 var(--space-4);
    }

    .story-input,
    .story-text {
      font-size: 24px;
    }

    /* A pergunta inteira precisa caber em 360px. */
    .story-input::placeholder {
      font-size: 19px;
    }

    .mood {
      font-size: 17px;
    }

    .ground {
      padding: var(--space-4);
    }

    footer {
      padding: var(--space-2) var(--space-4) var(--space-4);
    }
  }

  @media (max-width: 520px) {
    .wide-only { display: none; }
    .narrow-only { display: inline; }

    /* Fora da vista, mas ainda lido: ali o ícone e o ponto dizem o mesmo. */
    .icon-label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .brand, .header-actions { gap: var(--space-2); }
    header { padding-left: var(--space-4); padding-right: var(--space-4); }
  }
</style>
