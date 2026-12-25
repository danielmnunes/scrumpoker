<script lang="ts">
  let { code }: { code: string } = $props();
</script>

<div class="page">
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

  h1 {
    font-size: 20px;
  }

  p {
    max-width: 360px;
    margin: 0 0 var(--space-2);
    font-size: var(--text-small);
  }

  .code {
    font-family: var(--font-mono);
    color: var(--color-text);
    overflow-wrap: anywhere;
  }

  a {
    text-decoration: none;
  }
</style>
