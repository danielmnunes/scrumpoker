<script lang="ts">
  import type { Stats } from '../../shared/protocol';

  let { stats }: { stats: Stats } = $props();

  const total = $derived(stats.distribution.reduce((sum, d) => sum + d.count, 0));
  const peak = $derived(stats.distribution.reduce((max, d) => Math.max(max, d.count), 1));
</script>

<section class="panel results">
  <header class="head">
    <h2>Resultado</h2>
    {#if stats.consensus}
      <span class="badge">Consenso · {stats.mode[0]}</span>
    {/if}
  </header>

  <div class="bars">
    {#each stats.distribution as item (item.value)}
      <div class="bar">
        <div class="track">
          <div
            class={['fill', { top: item.count === peak }]}
            style="height: {(item.count / peak) * 100}%"
          ></div>
        </div>
        <span class="value">{item.value}</span>
        <span class="count muted">{item.count}</span>
      </div>
    {/each}
  </div>

  <dl class="figures">
    <div>
      <dt>Média</dt>
      <dd>{stats.average ?? '—'}</dd>
    </div>
    <div>
      <dt>Mediana</dt>
      <dd>{stats.median ?? '—'}</dd>
    </div>
    <div>
      <dt>Mais votado</dt>
      <dd>{stats.mode.join(' / ') || '—'}</dd>
    </div>
    <div>
      <dt>Votos</dt>
      <dd>{total}</dd>
    </div>
  </dl>

  {#if !stats.consensus && stats.lowest && stats.highest && stats.lowest.value !== stats.highest.value}
    <p class="hint muted">
      Maior divergência entre <span class="low">{stats.lowest.value}</span> e
      <span class="high">{stats.highest.value}</span>. Comecem a discussão por aí.
    </p>
  {/if}
</section>

<style>
  .results {
    padding: var(--space-6);
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: 24px;
  }

  h2 {
    margin: 0;
    font-size: var(--text-body);
    font-weight: 600;
    line-height: 1.2;
  }

  .badge {
    padding: 2px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-brand);
    color: var(--color-brand);
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .bars {
    display: flex;
    align-items: flex-end;
    justify-content: flex-start;
    gap: var(--space-4);
    min-height: 108px;
  }

  .bar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    /* Encolhe no celular: com o baralho todo votado, 11 barras não cabem. */
    flex: 0 1 40px;
    min-width: 0;
  }

  .track {
    width: 100%;
    height: 80px;
    display: flex;
    align-items: flex-end;
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    border: 1px solid var(--color-border-subtle);
    overflow: hidden;
  }

  .fill {
    width: 100%;
    background: var(--color-border-strong);
    animation: grow 0.45s cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom;
  }

  .fill.top {
    background: var(--color-brand);
  }

  @keyframes grow {
    from {
      transform: scaleY(0);
    }
  }

  .value {
    font-family: var(--font-mono);
    font-size: var(--text-code);
    font-weight: 600;
  }

  .count {
    font-size: 12px;
  }

  .figures {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-4);
    margin: 0;
    padding-top: var(--space-4);
    border-top: 1px solid var(--color-border);
  }

  .figures div {
    text-align: center;
  }

  dt {
    font-size: 12px;
    color: var(--color-gray-400);
  }

  dd {
    margin: var(--space-1) 0 0;
    font-family: var(--font-mono);
    font-size: 20px;
    font-weight: 600;
  }

  .hint {
    margin: 0;
    text-align: center;
    font-size: 13px;
  }

  .low,
  .high {
    font-family: var(--font-mono);
  }

  .low {
    color: var(--color-warning);
  }

  .high {
    color: var(--color-error);
  }

  @media (max-width: 520px) {
    .bars {
      gap: var(--space-1);
    }

    .figures {
      grid-template-columns: repeat(2, 1fr);
    }
  }
</style>
