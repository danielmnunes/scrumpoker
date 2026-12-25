<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { Role } from '../../shared/protocol';
  import { RoomSession } from '../lib/session.svelte';
  import Deck from './Deck.svelte';
  import PlayerCard from './PlayerCard.svelte';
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

  let storyEl = $state<HTMLInputElement>();
  let storyDraft = $state('');
  let storyTimer: ReturnType<typeof setTimeout> | undefined;

  const room = $derived(session.state);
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

    // Enter já aciona o controle focado; agir aqui também faria as duas coisas.
    const control =
      event.target instanceof Element ? event.target.closest('a, button, input') : null;
    if (control && !(pointerFocus && control.closest('.deck'))) return;

    if (room?.revealed) session.reset();
    else if (canReveal) session.reveal();
    else return;
    event.preventDefault();
  }
</script>

<svelte:window onkeydown={handleKeydown} onpointerdown={() => (pointerFocus = true)} />

{#if !joined}
  <div class="gate">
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

  <div class="room">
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

    <div class="panel table">
      {#if session.players.length === 0}
        <p class="muted empty-table">Ainda não há ninguém votando nesta sala.</p>
      {:else}
        <ul class="players">
          {#each session.players as participant, i (participant.id)}
            <PlayerCard
              {participant}
              revealed={room?.revealed ?? false}
              isMe={participant.id === session.participantId}
              extreme={extremes[participant.id] ?? null}
              index={i}
            />
          {/each}
        </ul>
      {/if}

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
    </div>

    {#if room?.revealed && room.stats}
      <Results stats={room.stats} />
    {/if}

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
    <footer bind:offsetHeight={deckHeight}>
      <Deck
        deck={room?.deck ?? []}
        selected={session.myVote}
        disabled={room?.revealed ?? false}
        onpick={(value) => session.vote(value)}
      />
    </footer>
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
    display: grid;
    place-items: center;
    padding: var(--space-6);
  }

  .gate-card {
    width: 100%;
    max-width: 360px;
    padding: var(--space-8);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-lg);
  }

  .gate-card h1 {
    font-size: 20px;
  }

  .room-code {
    margin: var(--space-1) 0 var(--space-6);
    font-family: var(--font-mono);
    font-size: var(--text-code);
    letter-spacing: 0.16em;
    color: var(--color-brand);
  }

  .roles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
    margin: var(--space-4) 0 var(--space-6);
  }

  .role {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-2) 10px;
    text-align: left;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border-strong);
    font-size: 13px;
    line-height: 1.4;
    transition: border-color 0.15s ease;
  }

  .role:hover {
    border-color: #4a4a4a;
  }

  .role.active {
    border-color: var(--color-brand);
  }

  .full {
    width: 100%;
    padding: 10px var(--space-4);
    font-size: var(--text-small);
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
    font-family: var(--font-mono);
    font-size: 13px;
    letter-spacing: 0.14em;
    color: var(--color-gray-400);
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
    color: var(--color-gray-400);
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-warning);
  }

  /* Conexão ativa: é um estado positivo, logo verde. */
  .status.online .dot {
    background: var(--color-success);
  }

  /* --- room --- */
  .room {
    flex: 1;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    padding: var(--space-8) var(--space-6);
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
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
    color: var(--color-gray-400);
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
    color: var(--color-gray-400);
    font-weight: 400;
  }

  .round {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1;
    color: var(--color-gray-400);
    white-space: nowrap;
  }

  .table {
    padding: var(--space-8) var(--space-6) var(--space-6);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-8);
  }

  .players {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-6) var(--space-2);
  }

  .empty-table {
    margin: 0;
    font-size: var(--text-small);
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

  .observers {
    margin: 0;
    text-align: center;
    font-size: 13px;
  }

  .host-mark {
    color: var(--color-warning);
    white-space: nowrap;
  }

  /* --- footer --- */
  footer {
    position: sticky;
    bottom: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-6);
    border-top: 1px solid var(--color-border);
    background: var(--color-bg);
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

  @media (max-width: 520px) {
    .wide-only {
      display: none;
    }

    .narrow-only {
      display: inline;
    }

    /* Fora da vista, mas ainda lido: ali o ícone e o ponto dizem o mesmo. */
    .icon-label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .brand,
    .header-actions {
      gap: var(--space-2);
    }

    header,
    .room,
    footer {
      padding-left: var(--space-4);
      padding-right: var(--space-4);
    }

    footer {
      padding-top: var(--space-4);
      padding-bottom: var(--space-4);
    }
  }
</style>
