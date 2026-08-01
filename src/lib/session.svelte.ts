import type {
  ClientMessage,
  Participant,
  Role,
  RoomState,
  ServerMessage,
} from "../../shared/protocol";

export type ConnectionStatus =
  "idle" | "connecting" | "open" | "reconnecting" | "closed";

const PING_INTERVAL_MS = 25_000;
const MAX_BACKOFF_MS = 10_000;

function socketUrl(code: string): string {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${location.host}/api/room/${encodeURIComponent(code)}/ws`;
}

/**
 * Liga-se ao Durable Object da sala e mantém o estado sincronizado.
 *
 * Nota sobre `myVote`: o servidor esconde os votos de todo mundo até o
 * reveal — inclusive o seu. Por isso guardamos localmente qual carta você
 * escolheu, só para destacá-la na UI.
 */
export class RoomSession {
  state = $state<RoomState | null>(null);
  participantId = $state<string | null>(null);
  status = $state<ConnectionStatus>("idle");
  error = $state<string | null>(null);
  myVote = $state<string | null>(null);

  readonly code: string;

  #ws: WebSocket | null = null;
  #identity: { name: string; role: Role } | null = null;
  #attempt = 0;
  #pingTimer: ReturnType<typeof setInterval> | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;
  #disposed = false;
  #lastRound = 0;

  constructor(code: string) {
    this.code = code;
    this.participantId = sessionStorage.getItem(`sp:pid:${code}`);
  }

  get me(): Participant | null {
    if (!this.state || !this.participantId) return null;
    return (
      this.state.participants.find((p) => p.id === this.participantId) ?? null
    );
  }

  get isHost(): boolean {
    return this.me?.isHost ?? false;
  }

  get players(): Participant[] {
    return this.state?.participants.filter((p) => p.role === "player") ?? [];
  }

  get observers(): Participant[] {
    return this.state?.participants.filter((p) => p.role === "observer") ?? [];
  }

  /** Todos os jogadores conectados já votaram — hora de revelar. */
  get everyoneVoted(): boolean {
    const active = this.players.filter((p) => p.connected);
    return active.length > 0 && active.every((p) => p.hasVoted);
  }

  join(name: string, role: Role): void {
    this.#identity = { name, role };
    localStorage.setItem("sp:name", name);
    this.#connect();
  }

  vote(value: string): void {
    if (this.state?.revealed) return;
    // Otimista: destaca a carta na hora, o servidor confirma no próximo estado.
    this.myVote = this.myVote === value ? null : value;
    this.#send(
      this.myVote === null ? { type: "clearVote" } : { type: "vote", value },
    );
  }

  reveal(): void {
    this.#send({ type: "reveal" });
  }

  reset(): void {
    this.myVote = null;
    this.#send({ type: "reset" });
  }

  setStory(title: string): void {
    this.#send({ type: "setStory", title });
  }

  setRole(role: Role): void {
    if (this.#identity) this.#identity.role = role;
    if (role === "observer") this.myVote = null;
    this.#send({ type: "setRole", role });
  }

  rename(name: string): void {
    if (this.#identity) this.#identity.name = name;
    localStorage.setItem("sp:name", name);
    this.#send({ type: "rename", name });
  }

  dispose(): void {
    this.#disposed = true;
    this.#clearTimers();
    this.#ws?.close(1000, "bye");
    this.#ws = null;
    this.status = "closed";
  }

  /* -------------------------------------------------------------- */

  #connect(): void {
    if (this.#disposed || !this.#identity) return;

    this.status = this.#attempt === 0 ? "connecting" : "reconnecting";

    const ws = new WebSocket(socketUrl(this.code));
    this.#ws = ws;

    ws.addEventListener("open", () => {
      this.#attempt = 0;
      this.status = "open";
      this.error = null;
      this.#send({
        type: "join",
        name: this.#identity!.name,
        role: this.#identity!.role,
        ...(this.participantId ? { participantId: this.participantId } : {}),
      });
      this.#startPing();
    });

    ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string" || event.data === "pong") return;
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      this.#handle(message);
    });

    ws.addEventListener("close", () => {
      this.#clearTimers();
      if (this.#disposed) return;
      this.#scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      // O evento `close` vem sempre a seguir; a reconexão é tratada lá.
    });
  }

  #handle(message: ServerMessage): void {
    switch (message.type) {
      case "welcome":
        this.participantId = message.participantId;
        sessionStorage.setItem(`sp:pid:${this.code}`, message.participantId);
        this.#applyState(message.state);
        break;
      case "state":
        this.#applyState(message.state);
        break;
      case "error":
        this.error = message.message;
        break;
    }
  }

  #applyState(state: RoomState): void {
    // Rodada nova => a carta local deixa de fazer sentido.
    if (state.round !== this.#lastRound) {
      this.#lastRound = state.round;
      this.myVote = null;
    }
    // Reconexão: o servidor sabe se eu tinha votado, mas não me diz o quê.
    // Se ele diz que não votei, limpo o destaque local.
    const me = this.participantId
      ? state.participants.find((p) => p.id === this.participantId)
      : undefined;
    if (me && !me.hasVoted) this.myVote = null;
    if (state.revealed && me?.vote) this.myVote = me.vote;

    this.state = state;
  }

  #scheduleReconnect(): void {
    this.status = "reconnecting";
    const delay = Math.min(500 * 2 ** this.#attempt, MAX_BACKOFF_MS);
    this.#attempt += 1;
    this.#retryTimer = setTimeout(() => this.#connect(), delay);
  }

  #startPing(): void {
    this.#pingTimer = setInterval(() => {
      // "ping" tem resposta automática do runtime e não acorda o Durable
      // Object — mantém a conexão viva sem custar duração.
      if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send("ping");
    }, PING_INTERVAL_MS);
  }

  #clearTimers(): void {
    if (this.#pingTimer) clearInterval(this.#pingTimer);
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    this.#pingTimer = null;
    this.#retryTimer = null;
  }

  #send(message: ClientMessage): void {
    if (this.#ws?.readyState !== WebSocket.OPEN) return;
    this.#ws.send(JSON.stringify(message));
  }
}
