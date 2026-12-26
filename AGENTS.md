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

`LENTO=1 bun run test` additionally waits out the real grace periods (~2.5 min); run it when touching host transfer, ghosts or the alarm.

It picks a random room code per run and exits non-zero on failure. Point it elsewhere with `BASE_URL=ws://host:port`. Since it is one script, "run a single test" means editing/commenting `check(...)` calls — prefer adding new `check(...)` assertions to the existing flow rather than creating a parallel harness. Before asserting, wait with `sync(...clients)` (or `leave()` for disconnects), never with a fixed pause: it is what keeps the test reliable enough to gate deploys.

CI (`.github/workflows/deploy.yml`) runs `lint:ci` (no `--fix`, plus the format check), both typecheckers, the build and the smoke test on every PR and push to `main`; pushes to `main` then deploy that same build. The `LENTO=1` checks do **not** run in CI.

## Architecture

One Worker serves both the SPA (static assets) and the API — a single deploy. `wrangler.jsonc` sets `run_worker_first: ["/api/*"]` so API paths aren't swallowed by the SPA fallback, and `new_sqlite_classes` in the migration (required: only SQLite-backed DOs exist on the free plan).

Request flow: `worker/index.ts` is deliberately thin — it validates the room code and forwards to `env.ROOM.getByName(code)`, which derives the same Durable Object for everyone on the same link. All logic lives in `worker/room.ts`.

`shared/protocol.ts` is imported by **both** sides and is the single source of truth for `RoomState`, `ClientMessage`, `ServerMessage`, the deck, and room-code validation. Change it and both tsconfigs typecheck it.

### The invariant that governs everything

Votes never leave the server before reveal. `RoomDurableObject.snapshot()` sends `hasVoted: true` but `vote: null` (and `stats: null`) until `revealed` is true — including the caller's own vote. Hiding votes only in the UI would make them readable in devtools, which defeats the point of planning poker. The smoke test asserts this; do not "simplify" `snapshot()` by sending votes early.

Consequence on the client: `RoomSession.myVote` is a purely local echo so the selected card can be highlighted, derived in `#applyState` from `#choice` (the last pick made in this tab, tagged with its round). `#choice` is resent after every `welcome`, so a card picked offline is not lost; it is dropped on a new `round` or a new identity, and after reveal `myVote` is whatever the server counted. Do not clear it on `hasVoted: false`: that state may have left the server before the vote arrived.

`parseClientMessage()` validates everything that arrives over the wire; a new message type needs a case there. `vote`, `clearVote`, `reveal` and `reset` carry the `round` they refer to, and the server silently ignores a stale one (duplicate click, late message).

### Durable Object specifics

- **Hibernation.** Connections are accepted with `ctx.acceptWebSocket()`, so between messages the object is evicted from memory with sockets still open. Therefore room state must live in `ctx.storage` (`persist()` after every mutation), the `sessions` Map is rebuilt in the constructor from `ctx.getWebSockets()` + `deserializeAttachment()`, and per-socket identity is stored via `ws.serializeAttachment()`. Anything kept only in a field will be lost.
- **Keep-alive.** `setWebSocketAutoResponse('ping' → 'pong')`; the client pings every 25 s. This is answered by the runtime without waking the object — don't turn it into a normal message handler.
- **Ghosts.** Closing a tab marks `disconnectedAt`; an alarm (`GRACE_PERIOD_MS`, 2 min) removes stragglers and `deleteAll()`s an emptied room. The constructor also marks members without a live socket, because `webSocketClose` never runs if the object crashed. There is one alarm per object: `scheduleAlarm()` always points it at the nearest deadline.
- **Host.** First joiner. While the host is gone `isHost()` lets `fallbackHostId()` (longest-connected) act as substitute; `settleHost()` makes it permanent only after `HOST_GRACE_PERIOD_MS` (30 s). `isHost()` gates reveal/reset/setStory.
- **Reconnect identity.** `welcome` carries a secret `token`, kept in `sessionStorage` and resent on `join`, which restores the same member and their existing vote. `Participant.id` is public, so it must never be accepted as proof of identity, and `token` must never enter `snapshot()`.
- **Frozen result.** `stats` is computed once, on reveal. Members who voted are retained (`isRetained()`) until the next round, so the result doesn't change mid-discussion.

### Client

Svelte 5 runes, no framework router or store library:

- `src/lib/router.svelte.ts` — ~15-line router; `App.svelte` matches `/r/:CODE` and renders `Room`, otherwise `Home`.
- `src/lib/session.svelte.ts` — `RoomSession` owns the socket, exponential-backoff reconnect, ping timer, and all reactive state (`$state` fields plus derived getters like `me`, `isHost`, `everyoneVoted`). Components read from a session instance; they don't open sockets themselves.
- `src/components/` — `Home`, `Room`, `InvalidRoom`, `Crowd` (everyone in the room), `Buddy` (one character, drawing only), `AvatarPicker` (used by the join form and by `AvatarDialog`), `Deck`, `Results`.
- `src/lib/looks.ts` — how characters look. `Participant.avatar` carries only what the person picked (`null` = not picked); `assignLooks()` fills the rest from the participant id, on the client and as if nobody had picked anything, so one person's choice never changes someone else's character. Shape and color names are stored in browsers: never rename or remove one lightly, and note that `readAvatar()` drops unknown values instead of rejecting the message.

Per-room `sessionStorage` keys: `sp:token:` (identity proof), `sp:me:` (name and role, lets `resume()` skip the form after F5; removed by `leave()`), `sp:choice:` (last pick, so the highlight survives F5). Browser-wide `localStorage` keys: `sp:name` and `sp:avatar`. A socket can look `OPEN` long after the network is gone, so every ping expects an answer within `PONG_TIMEOUT_MS`; `#abandon()` replaces a silent one.

`public/_headers` sets a CSP of `default-src 'self'`: any external or inline resource is blocked in production, so check there when something loads in dev but not after deploy.

## Conventions

- **Portuguese (pt-BR)** for code comments, UI strings, server error messages, and docs. Match it.
- Comments explain *why* a constraint exists (hibernation, vote secrecy, cost). Keep that register; don't add narration of what the code plainly does.
- oxfmt: no semicolons, single quotes, 2-space indent, 100 cols. `.svelte` files in the repo currently carry semicolons in their `<script>` blocks — leave existing formatting alone unless running `bun run format`.
- Two separate TS projects: `tsconfig.app.json` (DOM libs, `src/` + `shared/`) and `tsconfig.worker.json` (**no DOM lib**, `worker/` + `shared/`). Code in `shared/` must compile under both — no `window`/`document` there.
- `worker-configuration.d.ts` is generated by `wrangler types` (via `bun run typegen`); regenerate it after changing bindings in `wrangler.jsonc`, and never hand-edit it.
- Design tokens live in `src/app.css` as custom properties and are specified in `DESIGN.md` — light-only and flat, navy and white for the interface, bright colors reserved for the characters, a single typeface (Fredoka). Read `DESIGN.md` before touching styles.
- `FEATURES.md` records what is deliberately out of scope for the MVP (story backlog, alternative decks, timer, accounts, history). Don't add those uninvited.
