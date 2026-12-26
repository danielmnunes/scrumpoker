<script lang="ts">
  import { AVATAR_COLORS, AVATAR_SHAPES, type Avatar } from '../../shared/protocol';
  import { COLORS, SHAPES, type Look } from '../lib/looks';
  import Buddy from './Buddy.svelte';

  let {
    avatar,
    look = null,
    onchange,
  }: {
    avatar: Avatar;
    /** Como a pessoa aparece agora; `null` antes de entrar, quando o automático ainda não existe. */
    look?: Look | null;
    onchange: (avatar: Avatar) => void;
  } = $props();

  // Dentro da sala, mexer em um dos dois fixa também o outro, como ele aparece.
  const current = $derived<Avatar>(look ?? avatar);
  const paint = $derived(current.color ? COLORS[current.color].hex : 'var(--color-border)');

  // O seletor aparece na entrada e no diálogo: cada um precisa do próprio grupo.
  const uid = $props.id();
</script>

<!-- Radios nativos: setas, leitor de tela e foco já funcionam como se espera. -->
<fieldset>
  <legend>Formato</legend>
  <div class="options shapes">
    {#each AVATAR_SHAPES as value (value)}
      <label title={SHAPES[value].label}>
        <input
          class="visually-hidden"
          type="radio"
          name="{uid}-shape"
          checked={current.shape === value}
          onchange={() => onchange({ ...current, shape: value })}
        />
        <span class="option"><Buddy shape={value} color={paint} /></span>
        <span class="visually-hidden">{SHAPES[value].label}</span>
      </label>
    {/each}
  </div>
</fieldset>

<fieldset>
  <legend>Cor</legend>
  <div class="options colors">
    {#each AVATAR_COLORS as value (value)}
      <label title={COLORS[value].label}>
        <input
          class="visually-hidden"
          type="radio"
          name="{uid}-color"
          checked={current.color === value}
          onchange={() => onchange({ ...current, color: value })}
        />
        <span class="option" style:background={COLORS[value].hex}></span>
        <span class="visually-hidden">{COLORS[value].label}</span>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  fieldset {
    min-width: 0;
    margin: var(--space-4) 0 0;
    padding: 0;
    border: none;
  }

  legend {
    margin-bottom: var(--space-1);
    padding: 0;
    font-size: 14px;
    font-weight: 500;
  }

  .options {
    display: grid;
    gap: 6px;
  }

  .shapes {
    grid-template-columns: repeat(6, 1fr);
  }

  .colors {
    grid-template-columns: repeat(8, 1fr);
  }

  label {
    position: relative;
    cursor: pointer;
  }

  .option {
    display: block;
    border: 3px solid var(--color-surface);
    border-radius: var(--radius-md);
    transition: transform 0.14s cubic-bezier(0.3, 1.4, 0.5, 1);
  }

  .shapes .option {
    padding: 4px 6px 0;
    background: var(--color-surface);
  }

  .colors .option {
    aspect-ratio: 1;
    border-radius: 50%;
  }

  label:hover .option {
    transform: translateY(-2px);
  }

  input:checked + .option {
    border-color: var(--color-brand);
  }

  /* A borda já diz qual está marcada; o foco precisa de um sinal à parte. */
  input:focus-visible + .option {
    outline: 3px solid var(--color-brand);
    outline-offset: 2px;
  }
</style>
