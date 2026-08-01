<script lang="ts">
  import { generateRoomCode, isValidRoomCode } from '../../shared/protocol';
  import { router } from '../lib/router.svelte';

  let joinCode = $state('');

  const normalized = $derived(joinCode.trim().toUpperCase());
  const canJoin = $derived(isValidRoomCode(normalized));

  function createRoom() {
    router.navigate(`/r/${generateRoomCode()}`);
  }

  function joinRoom(event: SubmitEvent) {
    event.preventDefault();
    if (canJoin) router.navigate(`/r/${normalized}`);
  }
</script>

<div class="page">
  <div class="hero">
    <div class="cards" aria-hidden="true">
      {#each ['1', '2', '3', '5', '8'] as value, i (value)}
        <span class="mini" style="--i: {i}">{value}</span>
      {/each}
    </div>

    <h1>Scrum Poker</h1>
    <p class="tagline">Privacy first</p>

    <button class="btn btn-primary btn-lg" onclick={createRoom}>Criar sala</button>

    <form class="join" onsubmit={joinRoom}>
      <span class="divider"><span>ou entre em uma sala existente</span></span>
      <div class="join-row">
        <input
          class="input code-input"
          bind:value={joinCode}
          placeholder="CÓDIGO"
          maxlength="12"
          autocapitalize="characters"
          autocomplete="off"
          spellcheck="false"
          aria-label="Código da sala"
        />
        <button class="btn btn-default" type="submit" disabled={!canJoin}>Entrar</button>
      </div>
    </form>
  </div>

  <footer>
    © {new Date().getFullYear()} Scrum Poker · Sem contas · Sem rastreamento ·
    Fornecido “como está”, sem garantias
  </footer>
</div>

<style>
  .page {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: var(--space-8) var(--space-6);
    gap: var(--space-8);
  }

  .hero {
    width: 100%;
    max-width: 400px;
    text-align: center;
  }

  .cards {
    display: flex;
    justify-content: center;
    gap: var(--space-2);
    margin-bottom: var(--space-6);
  }

  .mini {
    display: grid;
    place-items: center;
    width: 34px;
    height: 48px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-mono);
    font-size: var(--text-code);
    color: var(--color-gray-400);
    transform: rotate(calc((var(--i) - 2) * 5deg)) translateY(calc(abs(var(--i) - 2) * 3px));
    animation: rise 0.5s cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
    animation-delay: calc(var(--i) * 60ms);
  }

  /* A carta do meio é a única com o acento — verde marca destaque, não decora. */
  .mini:nth-child(3) {
    border-color: var(--color-brand);
    color: var(--color-brand);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(14px) rotate(0deg);
    }
  }

  h1 {
    font-size: var(--text-display);
    font-weight: 700;
    line-height: 1.1;
    margin-bottom: var(--space-2);
  }

  .tagline {
    color: var(--color-gray-400);
    font-size: var(--text-small);
    margin: 0 0 var(--space-6);
  }

  .btn-lg {
    width: 100%;
    padding: 11px var(--space-4);
    font-size: var(--text-body);
  }

  .join {
    margin-top: var(--space-6);
  }

  .divider {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-4);
    font-size: 13px;
    color: var(--color-gray-400);
  }

  .divider::before,
  .divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--color-border);
  }

  .join-row {
    display: flex;
    gap: var(--space-2);
  }

  .code-input {
    font-family: var(--font-mono);
    text-transform: uppercase;
    letter-spacing: 0.16em;
  }

  footer {
    max-width: 400px;
    text-align: center;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-gray-400);
  }

  @media (max-width: 480px) {
    h1 {
      font-size: var(--text-heading);
    }
  }
</style>
