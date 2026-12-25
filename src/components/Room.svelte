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
  let joined = $state(false);
  let copied = $state(false);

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

      <div class="roles">
        <button
          type="button"
          class="role"
          class:active={role === 'player'}
          onclick={() => (role = 'player')}
        >
          <strong>Votar</strong>
          <span class="muted">participo na estimativa</span>
        </button>
        <button
          type="button"
          class="role"
          class:active={role === 'observer'}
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
      <a href="/" class="logo">
        <img src="/favicon.svg" alt="" width="20" height="20" />
        Scrum Poker
      </a>
      <span class="divider" aria-hidden="true"></span>
      <span class="code">{code}</span>
    </div>
    <div class="header-actions">
      <span class="status" class:online={session.status === 'open'}>
        <span class="dot"></span>
        {session.status === 'open'
          ? 'Conectado'
          : session.status === 'reconnecting'
            ? 'Reconectando'
            : session.status === 'closed'
              ? 'Desconectado'
              : 'Conectando'}
      </span>
      <button
        class="btn btn-ghost btn-sm"
        disabled={!session.online}
        onclick={() => session.setRole(session.me?.role === 'player' ? 'observer' : 'player')}
      >
        {session.me?.role === 'player' ? 'Mudar para observador' : 'Mudar para votante'}
      </button>
      <button class="btn btn-default btn-sm" onclick={copyLink}>
        {copied ? 'Link copiado' : 'Copiar link'}
      </button>
    </div>
  </header>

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
        <p class="story-text" class:empty={!room?.storyTitle}>
          {room?.storyTitle || 'Sem story definida'}
        </p>
      {/if}
      <span class="round">rodada {room?.round ?? 1}</span>
    </div>

    <div class="panel table">
      {#if session.players.length === 0}
        <p class="muted empty-table">Ainda não há ninguém votando nesta sala.</p>
      {:else}
        <div class="players">
          {#each session.players as participant, i (participant.id)}
            <PlayerCard
              {participant}
              revealed={room?.revealed ?? false}
              isMe={participant.id === session.participantId}
              extreme={extremes[participant.id] ?? null}
              index={i}
            />
          {/each}
        </div>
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
        Observando: {session.observers.map((o) => o.name).join(', ')}
      </p>
    {/if}
  </div>

  {#if session.me?.role === 'player'}
    <footer>
      <Deck
        deck={room?.deck ?? []}
        selected={session.myVote}
        disabled={room?.revealed ?? false}
        onpick={(value) => session.vote(value)}
      />
    </footer>
  {/if}

  {#if session.error}
    <div class="toast" role="alert">{session.error}</div>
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
    bottom: var(--space-6);
    transform: translateX(-50%);
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-md);
    border: 1px solid var(--color-error);
    background: var(--color-surface);
    color: var(--color-error);
    font-size: 13px;
    box-shadow: var(--shadow-md);
  }

  @media (max-width: 520px) {
    header,
    .room,
    footer {
      padding-left: var(--space-4);
      padding-right: var(--space-4);
    }
  }
</style>
