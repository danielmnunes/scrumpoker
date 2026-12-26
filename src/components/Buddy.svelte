<script lang="ts">
  import type { AvatarShape } from '../../shared/protocol';
  import { SHAPES } from '../lib/looks';

  let {
    shape = 'arco',
    color,
    mood = 'idle',
    card = null,
    edge = null,
  }: {
    shape?: AvatarShape;
    color: string;
    /** `thinking` olha para cima, `happy` sorri, `away` fecha os olhos. */
    mood?: 'idle' | 'thinking' | 'happy' | 'away';
    /** `down` é a carta virada; qualquer outro texto é o valor à mostra. */
    card?: string | null;
    edge?: 'low' | 'high' | null;
  } = $props();

  const path = $derived(SHAPES[shape].path);
  const eye = $derived(SHAPES[shape].eye);
</script>

<!-- Só desenho: quem usa diz em texto o que a cena mostra. -->
<div class="figure" aria-hidden="true">
  <svg viewBox="0 0 100 120" class={{ away: mood === 'away' }}>
    <path d={path} fill={color} />
    {#if mood === 'away'}
      <path class="line" d="M32 {eye}h10M58 {eye}h10" />
    {:else}
      <g class={{ thinking: mood === 'thinking' }}>
        <circle cx="37" cy={eye} r="9" fill="#fff" />
        <circle cx="63" cy={eye} r="9" fill="#fff" />
        <circle class="pupil" cx="37" cy={eye} r="4.5" />
        <circle class="pupil" cx="63" cy={eye} r="4.5" />
      </g>
      {#if mood === 'happy'}
        <path class="line" d="M42 {eye + 14}q8 7 16 0" />
      {:else}
        <path class="line" d="M46 {eye + 16}h8" />
      {/if}
    {/if}
  </svg>
  {#if card === 'down'}
    <span class="card"></span>
  {:else if card !== null}
    <span class={['card', 'open', edge]}>{card}</span>
  {/if}
</div>

<style>
  .figure {
    container-type: inline-size;
    position: relative;
    width: 100%;
  }

  svg {
    display: block;
    width: 100%;
  }

  .away {
    opacity: 0.45;
  }

  .pupil {
    fill: var(--color-text);
    transition: transform 0.25s ease;
  }

  .thinking .pupil {
    transform: translate(3px, -4px);
  }

  .line {
    fill: none;
    stroke: var(--color-text);
    stroke-width: 3.5;
    stroke-linecap: round;
  }

  .card {
    position: absolute;
    /* Na mão, ao lado: no meio taparia o rosto. */
    left: 82%;
    bottom: -8px;
    display: grid;
    place-items: center;
    width: 40%;
    aspect-ratio: 5 / 6.4;
    border: max(2px, 3cqi) solid var(--color-surface);
    border-radius: 8cqi;
    background: var(--color-text);
    font-size: 24cqi;
    font-weight: 600;
    line-height: 1;
    transform: translateX(-50%) rotate(-4deg);
    animation: raise 0.3s cubic-bezier(0.2, 1.4, 0.4, 1);
  }

  .card.open {
    background: var(--color-surface);
    color: var(--color-text);
  }

  .card.low {
    border-color: var(--color-low);
  }

  .card.high {
    border-color: var(--color-high);
  }

  @keyframes raise {
    from {
      transform: translateX(-50%) translateY(40%) rotate(-4deg);
      opacity: 0;
    }
  }
</style>
