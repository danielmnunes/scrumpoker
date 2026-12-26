<script lang="ts">
  import { COLORS } from '../lib/looks';
  import Buddy from './Buddy.svelte';

  let { code }: { code: string } = $props();
</script>

<div class="page">
  <div class="lost"><Buddy color={COLORS.azul.hex} mood="thinking" card="?" /></div>
  <h1>Código de sala inválido</h1>
  <p class="muted">
    <span class="code">{code}</span> não é o código de uma sala. Confira o link com quem o enviou ou
    comece uma sala nova.
  </p>
  <a class="btn btn-primary" href="/">Ir para o início</a>
</div>

<style>
  .page {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    padding: var(--space-6);
    text-align: center;
  }

  .lost {
    width: 140px;
    margin-bottom: var(--space-4);
  }

  h1 {
    font-size: 28px;
  }

  p {
    max-width: 420px;
    margin: 0 0 var(--space-2);
    font-size: var(--text-body);
  }

  .code {
    color: var(--color-text);
    overflow-wrap: anywhere;
  }

  a {
    padding: 12px 28px;
    border-radius: 999px;
    font-size: 18px;
    text-decoration: none;
  }
</style>
