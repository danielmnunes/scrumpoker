# CLAUDE.md

Guidance for any AI coding agent working in this repository. It is tool-agnostic.

## Commands

Package manager is **bun** (`packageManager: bun@1.3.14`); CI uses `bun install --frozen-lockfile`.

```bash
bun run dev      # Vite + Worker + Durable Object in one process (http://localhost:5173)
bun run check    # wrangler types, then svelte-check (app) + tsc (worker)
bun run lint     # oxlint --fix, then eslint --fix --cache
bun run format   # oxfmt
bun run build    # client + Worker into dist/
bun run deploy   # build + wrangler deploy
```

The Cloudflare Vite plugin runs the Worker and the DO inside the dev server — no second terminal for `dev`.

### Tests

There is no test framework. `worker/room.test.mjs` is a single end-to-end smoke script that talks to a real Worker over WebSockets, so it needs a server already running:

```bash
bunx wrangler dev --port 8787
```

then, in another terminal:

```bash
bun run test
```

It picks a random room code per run and exits non-zero on failure. Point it elsewhere with `BASE_URL=ws://host:port`. Since it is one script, "run a single test" means editing/commenting `check(...)` calls — prefer adding new `check(...)` assertions to the existing flow rather than creating a parallel harness.

CI (`.github/workflows/deploy.yml`) runs lint + both typecheckers + build, then deploys on push to `main`. It does **not** run the smoke test.

## Architecture

One Worker serves both the SPA (static assets) and the API — a single deploy. `wrangler.jsonc` sets `run_worker_first: ["/api/*"]` so API paths aren't swallowed by the SPA fallback, and `new_sqlite_classes` in the migration (required: only SQLite-backed DOs exist on the free plan).

Request flow: `worker/index.ts` is deliberately thin — it validates the room code and forwards to `env.ROOM.getByName(code)`, which derives the same Durable Object for everyone on the same link. All logic lives in `worker/room.ts`.

`shared/protocol.ts` is imported by **both** sides and is the single source of truth for `RoomState`, `ClientMessage`, `ServerMessage`, the deck, and room-code validation. Change it and both tsconfigs typecheck it.

### The invariant that governs everything

Votes never leave the server before reveal. `RoomDurableObject.snapshot()` sends `hasVoted: true` but `vote: null` (and `stats: null`) until `revealed` is true — including the caller's own vote. Hiding votes only in the UI would make them readable in devtools, which defeats the point of planning poker. The smoke test asserts this; do not "simplify" `snapshot()` by sending votes early.

Consequence on the client: `RoomSession.myVote` is a purely local echo so the selected card can be highlighted, reconciled in `#applyState` (cleared on a new `round`, cleared if the server says `hasVoted` is false, adopted from the server after reveal).

### Durable Object specifics

- **Hibernation.** Connections are accepted with `ctx.acceptWebSocket()`, so between messages the object is evicted from memory with sockets still open. Therefore room state must live in `ctx.storage` (`persist()` after every mutation), the `sessions` Map is rebuilt in the constructor from `ctx.getWebSockets()` + `deserializeAttachment()`, and per-socket identity is stored via `ws.serializeAttachment()`. Anything kept only in a field will be lost.
- **Keep-alive.** `setWebSocketAutoResponse('ping' → 'pong')`; the client pings every 25 s. This is answered by the runtime without waking the object — don't turn it into a normal message handler.
- **Ghosts.** Closing a tab marks `disconnectedAt`; an alarm (`GRACE_PERIOD_MS`, 2 min) removes stragglers and `deleteAll()`s an emptied room.
- **Host.** First joiner; `fallbackHostId()` transfers to the longest-connected participant when the host is gone. `isHost()` gates reveal/reset/setStory.
- **Reconnect identity.** The client stores `participantId` in `sessionStorage` and resends it on `join`, which restores the same member and their existing vote.

### Client

Svelte 5 runes, no framework router or store library:

- `src/lib/router.svelte.ts` — ~15-line router; `App.svelte` matches `/r/:CODE` and renders `Room`, otherwise `Home`.
- `src/lib/session.svelte.ts` — `RoomSession` owns the socket, exponential-backoff reconnect, ping timer, and all reactive state (`$state` fields plus derived getters like `me`, `isHost`, `everyoneVoted`). Components read from a session instance; they don't open sockets themselves.
- `src/components/` — `Home`, `Room`, `Deck`, `PlayerCard`, `Results`.

## Conventions

- **Portuguese (pt-BR)** for code comments, UI strings, server error messages, and docs. Match it.
- Comments explain *why* a constraint exists (hibernation, vote secrecy, cost). Keep that register; don't add narration of what the code plainly does.
- oxfmt: no semicolons, single quotes, 2-space indent, 100 cols. `.svelte` files in the repo currently carry semicolons in their `<script>` blocks — leave existing formatting alone unless running `bun run format`.
- Two separate TS projects: `tsconfig.app.json` (DOM libs, `src/` + `shared/`) and `tsconfig.worker.json` (**no DOM lib**, `worker/` + `shared/`). Code in `shared/` must compile under both — no `window`/`document` there.
- `worker-configuration.d.ts` is generated by `wrangler types` (via `bun run typegen`); regenerate it after changing bindings in `wrangler.jsonc`, and never hand-edit it.
- Design tokens live in `src/app.css` as custom properties and are specified in `DESIGN.md` — dark-only, single green accent for positive/active states, depth from border contrast rather than shadows, monospace for technical data (room code, card values, stats). Read `DESIGN.md` before touching styles.
- `FEATURES.md` records what is deliberately out of scope for the MVP (story backlog, alternative decks, timer, accounts, history). Don't add those uninvited.
