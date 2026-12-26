<script lang="ts">
  import type { Participant, Stats } from '../../shared/protocol';

  let { stats, players }: { stats: Stats; players: Participant[] } = $props();

  const split = $derived(
    !stats.consensus && !!stats.lowest && stats.lowest.value !== stats.highest?.value,
  );

  function names(ids: string[] = []): string {
    return players
      .filter((p) => ids.includes(p.id))
      .map((p) => p.name)
      .join(', ');
  }
</script>

<section aria-label="Resultado">
  {#if stats.consensus}
    <p class="headline">Todo mundo no <strong>{stats.mode[0]}</strong>!</p>
  {:else}
    <dl>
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
    </dl>
    {#if split}
      <!-- Dizer quem começa poupa o silêncio de depois do reveal. -->
      <p class="hint">
        Quem explica primeiro: {names(stats.lowest?.participantIds)} ({stats.lowest?.value}) e
        {names(stats.highest?.participantIds)} ({stats.highest?.value})
      </p>
    {/if}
  {/if}
</section>

<style>
  section {
    padding: var(--space-4) var(--space-8);
    border-radius: var(--radius-xl);
    background: var(--color-surface);
    text-align: center;
  }

  .headline {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
    line-height: 1.2;
  }

  .headline strong {
    font-size: 48px;
  }

  dl {
    display: flex;
    justify-content: center;
    gap: var(--space-8);
    margin: 0;
  }

  dt {
    font-size: 15px;
    line-height: 1.2;
    color: var(--color-text-muted);
  }

  dd {
    margin: 0;
    font-size: 36px;
    font-weight: 600;
    line-height: 1.2;
  }

  .hint {
    max-width: 60ch;
    margin: var(--space-2) 0 0;
    font-size: var(--text-body);
    line-height: 1.4;
  }

  @media (max-width: 820px) {
    section {
      padding: var(--space-2) var(--space-4);
    }

    dl {
      gap: var(--space-6);
    }

    dd {
      font-size: 26px;
    }

    .hint {
      font-size: 14px;
    }
  }
</style>
