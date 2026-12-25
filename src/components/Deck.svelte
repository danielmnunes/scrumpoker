<script lang="ts">
  let {
    deck,
    selected,
    disabled = false,
    onpick,
  }: {
    deck: string[];
    selected: string | null;
    disabled?: boolean;
    onpick: (value: string) => void;
  } = $props();
</script>

<div class="deck" role="group" aria-label="Baralho">
  {#each deck as value (value)}
    <button
      class={['card', { selected: selected === value }]}
      {disabled}
      aria-pressed={selected === value}
      onclick={() => onpick(value)}
    >
      {value}
    </button>
  {/each}
</div>

<style>
  .deck {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
  }

  .card {
    width: 52px;
    height: 74px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-mono);
    font-size: 18px;
    font-weight: 600;
    transition:
      transform 0.14s cubic-bezier(0.3, 1.4, 0.5, 1),
      border-color 0.14s ease,
      background-color 0.14s ease,
      color 0.14s ease;
  }

  .card:hover:not(:disabled) {
    transform: translateY(-6px);
    border-color: var(--color-border-strong);
  }

  /* Carta escolhida = estado ativo. */
  .card.selected {
    background: var(--color-brand);
    border-color: var(--color-brand);
    color: var(--color-gray-900);
    transform: translateY(-12px);
  }

  .card:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  @media (max-width: 520px) {
    /* Seis cartas por linha mesmo em 320px: o baralho todo em duas linhas. */
    .deck {
      gap: var(--space-1);
    }

    .card {
      width: 44px;
      height: 62px;
      font-size: 16px;
    }
  }
</style>
