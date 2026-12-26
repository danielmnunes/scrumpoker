<script lang="ts">
  import { flip } from 'svelte/animate';
  import { prefersReducedMotion } from 'svelte/motion';
  import type { Participant } from '../../shared/protocol';
  import { assignLooks } from '../lib/looks';
  import Buddy from './Buddy.svelte';

  let {
    players,
    deck,
    revealed,
    meId,
    extremes,
  }: {
    players: Participant[];
    deck: string[];
    revealed: boolean;
    meId: string | null;
    extremes: Record<string, 'low' | 'high'>;
  } = $props();

  const looks = $derived(assignLooks(players.map((p) => p.id)));

  /*
   * No reveal a turma se arruma do menor para o maior voto: a distância entre
   * as opiniões vira distância na tela.
   */
  const crowd = $derived.by(() => {
    if (!revealed) return players;
    const rank = (vote: string | null) => (vote === null ? deck.length : deck.indexOf(vote));
    return [...players].sort((a, b) => rank(a.vote) - rank(b.vote));
  });

  function mood(p: Participant) {
    if (!p.connected) return 'away';
    if (p.hasVoted) return 'happy';
    return revealed ? 'idle' : 'thinking';
  }

  function summary(p: Participant): string {
    const vote = revealed
      ? p.vote === null
        ? 'não votou'
        : `votou ${p.vote}`
      : p.hasVoted
        ? 'já votou'
        : 'ainda não votou';
    const extreme =
      extremes[p.id] === 'low' ? 'voto mais baixo' : extremes[p.id] && 'voto mais alto';
    return [p.isHost && 'host', !p.connected && 'offline', vote, extreme]
      .filter(Boolean)
      .join(', ');
  }
</script>

<ul class={{ dense: players.length > 9 }}>
  {#each crowd as p (p.id)}
    <li
      class={{ offline: !p.connected }}
      animate:flip={{ duration: prefersReducedMotion.current ? 0 : 600 }}
    >
      <span class="name" title={p.name}>{p.name}</span>
      {#if p.id === meId || p.isHost}
        <span class="tags">
          {[p.id === meId && 'você', p.isHost && 'host'].filter(Boolean).join(', ')}
        </span>
      {/if}
      <span class="visually-hidden">{summary(p)}</span>
      <div class="buddy">
        <Buddy
          {...looks.get(p.id) ?? { body: 0, color: 'var(--color-surface)' }}
          mood={mood(p)}
          card={revealed ? p.vote : p.hasVoted ? 'down' : null}
          edge={extremes[p.id] ?? null}
        />
      </div>
    </li>
  {/each}
</ul>

<style>
  ul {
    --w: clamp(116px, 11.5vw, 176px);
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    align-content: flex-end;
    justify-content: center;
    gap: var(--space-6) var(--space-4);
    max-width: 1400px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .dense {
    --w: 84px;
    gap: var(--space-4) var(--space-2);
  }

  li {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: calc(var(--w) + 12px);
  }

  /* Duas linhas antes de cortar: nomes completos são a regra, não a exceção. */
  .name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    max-width: 100%;
    overflow: hidden;
    overflow-wrap: anywhere;
    text-align: center;
    font-size: 17px;
    font-weight: 500;
    line-height: 1.2;
  }

  .offline .name {
    color: var(--color-text-muted);
  }

  .tags {
    font-size: 14px;
    line-height: 1.3;
    color: var(--color-text-muted);
  }

  .buddy {
    width: var(--w);
  }

  @media (max-width: 820px) {
    ul {
      --w: 76px;
      gap: var(--space-4) var(--space-2);
    }

    .dense {
      --w: 56px;
    }

    .name {
      font-size: 14px;
    }
  }
</style>
