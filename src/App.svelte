<script lang="ts">
  import Home from './components/Home.svelte';
  import Room from './components/Room.svelte';
  import { router } from './lib/router.svelte';

  const roomCode = $derived(
    /^\/r\/([^/]+)\/?$/.exec(router.path)?.[1]?.toUpperCase() ?? null,
  );
</script>

<main>
  {#if roomCode}
    {#key roomCode}
      <Room code={roomCode} />
    {/key}
  {:else}
    <Home />
  {/if}
</main>

<style>
  main {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
  }
</style>
