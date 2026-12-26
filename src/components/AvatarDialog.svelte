<script lang="ts">
  import type { Avatar } from '../../shared/protocol';
  import { COLORS, type Look } from '../lib/looks';
  import AvatarPicker from './AvatarPicker.svelte';
  import Buddy from './Buddy.svelte';

  let {
    avatar,
    look,
    onchange,
    onclose,
  }: {
    avatar: Avatar;
    look: Look;
    onchange: (avatar: Avatar) => void;
    onclose: () => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();

  // Confirmar vale também para o que ainda era automático: quem gostou do que
  // viu espera reencontrá-lo na próxima sala.
  function confirm() {
    onchange(look);
    dialog?.close();
  }

  // `showModal` cuida do Esc, de prender o foco e de devolvê-lo ao fechar. Mas
  // focaria o primeiro formato da lista, e as setas partiriam dele, não do atual.
  $effect(() => {
    dialog?.showModal();
    dialog?.querySelector<HTMLInputElement>('input:checked')?.focus();
  });
</script>

<!-- O clique fora do cartão chega no próprio <dialog>; pelo teclado, há o Esc. -->
<dialog
  bind:this={dialog}
  aria-labelledby="avatar-title"
  {onclose}
  onclick={(event) => event.target === dialog && dialog?.close()}
>
  <div class="preview"><Buddy shape={look.shape} color={COLORS[look.color].hex} mood="happy" /></div>
  <div class="card">
    <h2 id="avatar-title">Seu avatar</h2>
    <AvatarPicker {avatar} {look} {onchange} />
    <p>A escolha fica salva neste navegador.</p>
    <button class="btn btn-primary" onclick={confirm}>Pronto</button>
  </div>
</dialog>

<style>
  dialog {
    width: 100%;
    max-width: 440px;
    max-height: 100dvh;
    padding: var(--space-4);
    border: none;
    background: none;
    color: inherit;
  }

  dialog::backdrop {
    background: rgba(28, 35, 80, 0.55);
  }

  /* Pisa na borda do cartão, como na entrada da sala. */
  .preview {
    width: 120px;
    margin: 0 auto;
    pointer-events: none;
  }

  .card {
    padding: var(--space-6);
    border-radius: var(--radius-xl);
    background: var(--color-ground);
  }

  h2 {
    font-size: 24px;
    line-height: 1.2;
  }

  p {
    margin: var(--space-4) 0;
    font-size: 14px;
  }

  .btn {
    width: 100%;
    padding: 12px var(--space-4);
    border-radius: 999px;
    font-size: 18px;
  }
</style>
