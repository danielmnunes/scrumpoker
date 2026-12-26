<script lang="ts">
  import { generateRoomCode, isValidRoomCode } from '../../shared/protocol';
  import { COLORS } from '../lib/looks';
  import { router } from '../lib/router.svelte';
  import Buddy from './Buddy.svelte';

  // Uma turma qualquer, já com as cartas na mão.
  const TEAM = [
    { card: '1', shape: 'arco', color: COLORS.coral.hex },
    { card: '2', shape: 'pilula', color: COLORS.amarelo.hex },
    { card: '3', shape: 'sino', color: COLORS.verde.hex },
    { card: '5', shape: 'nuvem', color: COLORS.azul.hex },
    { card: '8', shape: 'cone', color: COLORS.roxo.hex },
  ] as const;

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
    <h1>Scrum Poker</h1>
    <p class="tagline">Privacy first</p>

    <button class="btn btn-primary btn-lg" onclick={createRoom}>Criar sala</button>

    <form onsubmit={joinRoom}>
      <label for="code">ou entre em uma sala existente</label>
      <div class="join-row">
        <input
          id="code"
          class="input code-input"
          bind:value={joinCode}
          placeholder="CÓDIGO"
          maxlength="12"
          autocapitalize="characters"
          autocomplete="off"
          spellcheck="false"
        />
        <button class="btn btn-default" type="submit" disabled={!canJoin}>Entrar</button>
      </div>
    </form>
  </div>

  <div class="team" aria-hidden="true">
    {#each TEAM as buddy, i (buddy.card)}
      <div class="member" style:--i={i}><Buddy {...buddy} mood="happy" /></div>
    {/each}
  </div>

  <footer>© {new Date().getFullYear()} Scrum Poker</footer>
</div>

<style>
  .page {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .hero {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    width: 100%;
    max-width: 448px;
    padding: var(--space-8) var(--space-6);
    text-align: center;
  }

  h1 {
    font-size: clamp(44px, 9vw, 72px);
    white-space: nowrap;
    line-height: 1;
  }

  .tagline {
    margin: var(--space-2) 0 var(--space-6);
    font-size: 18px;
    color: var(--color-text-muted);
  }

  .btn-lg {
    padding: 14px var(--space-4);
    border-radius: 999px;
    font-size: 20px;
  }

  form {
    margin-top: var(--space-6);
  }

  label {
    display: block;
    margin-bottom: var(--space-2);
    font-size: 15px;
    color: var(--color-text-muted);
  }

  .join-row {
    display: flex;
    gap: var(--space-2);
  }

  .code-input {
    background: var(--color-surface);
    font-size: var(--text-body);
    text-transform: uppercase;
    letter-spacing: 0.12em;
  }

  .team {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: clamp(6px, 2vw, 24px);
    width: 100%;
    padding: 0 var(--space-4);
  }

  .member {
    flex: 0 1 clamp(100px, 20vh, 168px);
    min-width: 0;
    animation: rise 0.5s cubic-bezier(0.2, 1.2, 0.4, 1) backwards;
    animation-delay: calc(var(--i) * 70ms);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(40%);
    }
  }

  footer {
    width: 100%;
    padding: var(--space-6);
    background: var(--color-ground);
    text-align: center;
    font-size: 14px;
  }
</style>
