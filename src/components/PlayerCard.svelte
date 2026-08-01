<script lang="ts">
  import type { Participant } from '../../shared/protocol';

  let {
    participant,
    revealed,
    isMe = false,
    extreme = null,
    index = 0,
  }: {
    participant: Participant;
    revealed: boolean;
    isMe?: boolean;
    extreme?: 'low' | 'high' | null;
    index?: number;
  } = $props();

  const flipped = $derived(revealed && participant.vote !== null);
</script>

<div class="slot" class:offline={!participant.connected}>
  <div class="card-wrap">
    <div
      class="card"
      class:flipped
      class:voted={participant.hasVoted}
      class:low={extreme === 'low'}
      class:high={extreme === 'high'}
      style="--delay: {index * 55}ms"
    >
      <div class="inner">
        <div class="face front" aria-hidden={flipped}>
          {#if participant.hasVoted}
            <span class="mark"></span>
          {:else}
            <span class="waiting">···</span>
          {/if}
        </div>
        <div class="face back" aria-hidden={!flipped}>
          <span class="value">{participant.vote}</span>
        </div>
      </div>
    </div>

    {#if participant.isHost}
      <span class="host" title="Host">★</span>
    {/if}
  </div>

  <p class="name" title={participant.name}>{participant.name}</p>
  {#if isMe}<span class="you">você</span>{/if}
</div>

<style>
  /*
   * A largura acompanha o rótulo, não a carta. O nome tem a linha toda para
   * si — a estrela de host virou badge sobre a carta e o "você" foi para
   * baixo — então sobra espaço para quebrar em duas linhas em vez de cortar.
   */
  .slot {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    min-width: 76px;
    max-width: 116px;
    transition: opacity 0.2s ease;
  }

  .slot.offline {
    opacity: 0.35;
  }

  .card-wrap {
    position: relative;
  }

  .card {
    width: 62px;
    height: 88px;
    perspective: 700px;
  }

  .inner {
    position: relative;
    width: 100%;
    height: 100%;
    transform-style: preserve-3d;
    transition: transform 0.55s cubic-bezier(0.4, 0.1, 0.2, 1);
    transition-delay: var(--delay);
  }

  .card.flipped .inner {
    transform: rotateY(180deg);
  }

  .face {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: var(--radius-lg);
    backface-visibility: hidden;
    border: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  /* Já votou é um estado ativo — é o que justifica o verde. */
  .card.voted .front {
    border-color: var(--color-brand);
  }

  .mark {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 2px solid var(--color-brand);
  }

  .waiting {
    color: var(--color-gray-400);
    font-size: 20px;
    letter-spacing: 2px;
    line-height: 1;
  }

  .back {
    transform: rotateY(180deg);
    border-color: var(--color-border-strong);
  }

  .value {
    font-family: var(--font-mono);
    font-size: 22px;
    font-weight: 600;
  }

  /* Divergência não é erro nem sucesso: cor semântica, nunca a da marca. */
  .card.low .back {
    border-color: var(--color-warning);
  }

  .card.low .value {
    color: var(--color-warning);
  }

  .card.high .back {
    border-color: var(--color-error);
  }

  .card.high .value {
    color: var(--color-error);
  }

  /* Fora do `.card`, para não girar junto com o flip. */
  .host {
    position: absolute;
    top: -6px;
    right: -6px;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--color-bg);
    border: 1px solid var(--color-border-strong);
    color: var(--color-warning);
    font-size: 9px;
    line-height: 1;
  }

  /*
   * Quebra entre palavras e para na segunda linha. Nomes longos demais ganham
   * reticências, e o `title` mostra o nome inteiro ao passar o mouse.
   */
  .name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    margin: 0;
    max-width: 100%;
    text-align: center;
    font-size: 13px;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .you {
    margin-top: -4px;
    color: var(--color-gray-400);
    font-size: 11px;
    line-height: 1;
  }
</style>
