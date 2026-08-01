import { DurableObject } from "cloudflare:workers";
import {
  DEFAULT_DECK,
  numericValue,
  type ClientMessage,
  type Participant,
  type Role,
  type RoomState,
  type ServerMessage,
  type Stats,
} from "../shared/protocol";

/** Quanto tempo um participante desconectado fica na lista antes de ser removido. */
const GRACE_PERIOD_MS = 2 * 60_000;
const MAX_NAME_LENGTH = 32;
const MAX_STORY_LENGTH = 200;

interface Member {
  id: string;
  name: string;
  role: Role;
  /** Voto da rodada atual. Nunca sai do servidor antes do reveal. */
  vote: string | null;
  joinedAt: number;
  /** `null` enquanto estiver conectado. */
  disconnectedAt: number | null;
}

interface StoredRoom {
  code: string;
  deck: string[];
  storyTitle: string;
  revealed: boolean;
  round: number;
  hostId: string | null;
  members: Member[];
}

interface Attachment {
  participantId: string;
}

function emptyRoom(code: string): StoredRoom {
  return {
    code,
    deck: [...DEFAULT_DECK],
    storyTitle: "",
    revealed: false,
    round: 1,
    hostId: null,
    members: [],
  };
}

/**
 * Uma sala de planning poker.
 *
 * Cada sala é uma instância deste Durable Object, o que significa que todas as
 * conexões WebSocket da sala vivem no mesmo objeto, com uma só thread e um só
 * estado — sem races, sem Redis, sem coordenação entre instâncias.
 *
 * Usa a WebSocket Hibernation API: entre mensagens o objeto é descarregado da
 * memória sem fechar as conexões, então não acumula custo de duração. É por
 * isso que o estado precisa estar em `ctx.storage` e não só em memória.
 */
export class RoomDurableObject extends DurableObject<Env> {
  private room!: StoredRoom;
  private sessions = new Map<WebSocket, Attachment>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<StoredRoom>("room")) ?? emptyRoom("");
    });

    // Ao acordar da hibernação as conexões continuam abertas, mas o Map foi
    // perdido — reconstruímos a partir do que o runtime guardou.
    for (const ws of ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment | null;
      if (attachment) this.sessions.set(ws, attachment);
    }

    // Responde a "ping" com "pong" sem acordar o objeto: mantém as conexões
    // vivas através de proxies sem custar duração.
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }

  /* ---------------------------------------------------------------- */
  /* Conexão                                                          */
  /* ---------------------------------------------------------------- */

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const code = url.searchParams.get("code") ?? "";

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    // A sala só sabe o próprio código quando alguém informa.
    if (!this.room.code && code) {
      this.room.code = code;
      await this.persist();
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    // `acceptWebSocket` (e não `server.accept()`) é o que torna a conexão
    // hibernável.
    this.ctx.acceptWebSocket(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(
    ws: WebSocket,
    raw: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof raw !== "string") return;

    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      return this.sendError(ws, "Mensagem inválida.");
    }

    if (msg.type === "join") return this.handleJoin(ws, msg);

    const session = this.sessions.get(ws);
    if (!session) return this.sendError(ws, "Você ainda não entrou na sala.");

    const member = this.findMember(session.participantId);
    if (!member) return this.sendError(ws, "Participante desconhecido.");

    switch (msg.type) {
      case "vote": {
        if (member.role !== "player")
          return this.sendError(ws, "Observadores não votam.");
        if (this.room.revealed)
          return this.sendError(ws, "A rodada já foi revelada.");
        if (!this.room.deck.includes(msg.value))
          return this.sendError(ws, "Carta inválida.");
        member.vote = msg.value;
        break;
      }
      case "clearVote": {
        if (this.room.revealed)
          return this.sendError(ws, "A rodada já foi revelada.");
        member.vote = null;
        break;
      }
      case "reveal": {
        if (!this.isHost(member.id))
          return this.sendError(ws, "Só o host pode revelar.");
        this.room.revealed = true;
        break;
      }
      case "reset": {
        if (!this.isHost(member.id))
          return this.sendError(ws, "Só o host pode iniciar uma rodada.");
        for (const m of this.room.members) m.vote = null;
        this.room.revealed = false;
        this.room.round += 1;
        break;
      }
      case "setStory": {
        if (!this.isHost(member.id))
          return this.sendError(ws, "Só o host pode mudar a story.");
        this.room.storyTitle = msg.title.slice(0, MAX_STORY_LENGTH);
        break;
      }
      case "setRole": {
        member.role = msg.role;
        if (msg.role === "observer") member.vote = null;
        break;
      }
      case "rename": {
        const name = sanitizeName(msg.name);
        if (!name) return this.sendError(ws, "Nome inválido.");
        member.name = name;
        break;
      }
      default:
        return this.sendError(ws, "Ação desconhecida.");
    }

    await this.persist();
    this.broadcast();
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.dropSession(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropSession(ws);
  }

  /**
   * Limpa participantes que ficaram desconectados além do período de carência.
   * Sem isso a lista se encheria de fantasmas de quem fechou a aba.
   */
  override async alarm(): Promise<void> {
    const now = Date.now();
    const before = this.room.members.length;

    this.room.members = this.room.members.filter(
      (m) =>
        m.disconnectedAt === null || now - m.disconnectedAt < GRACE_PERIOD_MS,
    );

    if (this.room.members.length === 0) {
      // Sala vazia: libera o armazenamento e deixa o objeto ser recolhido.
      await this.ctx.storage.deleteAll();
      this.room = emptyRoom(this.room.code);
      return;
    }

    if (this.room.members.length !== before) {
      await this.persist();
      this.broadcast();
    }
    await this.scheduleCleanup();
  }

  /* ---------------------------------------------------------------- */
  /* Ações                                                            */
  /* ---------------------------------------------------------------- */

  private async handleJoin(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: "join" }>,
  ): Promise<void> {
    const name = sanitizeName(msg.name);
    if (!name) return this.sendError(ws, "Escolha um nome.");

    // Reconexão: se o cliente trouxer um id que ainda existe, recupera a
    // identidade e o voto em vez de criar um participante novo.
    let member = msg.participantId
      ? this.findMember(msg.participantId)
      : undefined;

    if (member) {
      member.name = name;
      member.role = msg.role;
      member.disconnectedAt = null;
    } else {
      member = {
        id: crypto.randomUUID(),
        name,
        role: msg.role,
        vote: null,
        joinedAt: Date.now(),
        disconnectedAt: null,
      };
      this.room.members.push(member);
    }

    if (!this.room.hostId) this.room.hostId = member.id;

    const attachment: Attachment = { participantId: member.id };
    // Guardado pelo runtime — sobrevive à hibernação do objeto.
    ws.serializeAttachment(attachment);
    this.sessions.set(ws, attachment);

    await this.persist();

    this.send(ws, {
      type: "welcome",
      participantId: member.id,
      state: this.snapshot(),
    });
    this.broadcast(ws);
    await this.scheduleCleanup();
  }

  private async dropSession(ws: WebSocket): Promise<void> {
    const session = this.sessions.get(ws);
    this.sessions.delete(ws);
    if (!session) return;

    const member = this.findMember(session.participantId);
    // Só marca como desconectado se não houver outra aba aberta.
    if (member && !this.hasLiveSocket(member.id)) {
      member.disconnectedAt = Date.now();
      if (this.room.hostId === member.id) {
        this.room.hostId = this.fallbackHostId();
      }
      await this.persist();
      this.broadcast();
      await this.scheduleCleanup();
    }
  }

  private async scheduleCleanup(): Promise<void> {
    const hasDisconnected = this.room.members.some(
      (m) => m.disconnectedAt !== null,
    );
    if (!hasDisconnected) return;
    if ((await this.ctx.storage.getAlarm()) !== null) return;
    await this.ctx.storage.setAlarm(Date.now() + GRACE_PERIOD_MS + 1_000);
  }

  /* ---------------------------------------------------------------- */
  /* Estado                                                           */
  /* ---------------------------------------------------------------- */

  /**
   * Monta a visão pública do estado.
   *
   * É aqui que vive a garantia central do app: `vote` só é incluído se a rodada
   * estiver revelada. Antes disso o cliente recebe apenas `hasVoted`.
   */
  private snapshot(): RoomState {
    const revealed = this.room.revealed;
    const hostId = this.isHostPresent()
      ? this.room.hostId
      : this.fallbackHostId();

    const participants: Participant[] = this.room.members.map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      connected: this.hasLiveSocket(m.id),
      hasVoted: m.vote !== null,
      vote: revealed ? m.vote : null,
      isHost: m.id === hostId,
    }));

    return {
      code: this.room.code,
      deck: this.room.deck,
      storyTitle: this.room.storyTitle,
      revealed,
      participants,
      stats: revealed ? computeStats(this.room.members, this.room.deck) : null,
      round: this.room.round,
    };
  }

  private persist(): Promise<void> {
    return this.ctx.storage.put("room", this.room);
  }

  private findMember(id: string): Member | undefined {
    return this.room.members.find((m) => m.id === id);
  }

  private hasLiveSocket(participantId: string): boolean {
    for (const attachment of this.sessions.values()) {
      if (attachment.participantId === participantId) return true;
    }
    return false;
  }

  private isHostPresent(): boolean {
    return this.room.hostId !== null && this.hasLiveSocket(this.room.hostId);
  }

  /** O participante conectado há mais tempo assume o host quando o host sai. */
  private fallbackHostId(): string | null {
    const candidates = this.room.members
      .filter((m) => this.hasLiveSocket(m.id))
      .sort((a, b) => a.joinedAt - b.joinedAt);
    return candidates[0]?.id ?? null;
  }

  private isHost(participantId: string): boolean {
    const hostId = this.isHostPresent()
      ? this.room.hostId
      : this.fallbackHostId();
    return hostId === participantId;
  }

  /* ---------------------------------------------------------------- */
  /* Envio                                                            */
  /* ---------------------------------------------------------------- */

  private broadcast(except?: WebSocket): void {
    const message: ServerMessage = { type: "state", state: this.snapshot() };
    const payload = JSON.stringify(message);
    for (const ws of this.sessions.keys()) {
      if (ws === except) continue;
      try {
        ws.send(payload);
      } catch {
        this.sessions.delete(ws);
      }
    }
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      this.sessions.delete(ws);
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    this.send(ws, { type: "error", message });
  }
}

/* ------------------------------------------------------------------ */
/* Puro                                                               */
/* ------------------------------------------------------------------ */

function sanitizeName(raw: string): string | null {
  const name = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return name.length > 0 ? name : null;
}

/** Exportado para ser testável sem subir um Durable Object. */
export function computeStats(
  members: Pick<Member, "id" | "role" | "vote">[],
  deck: string[],
): Stats {
  const votes = members
    .filter((m) => m.role === "player" && m.vote !== null)
    .map((m) => ({ id: m.id, value: m.vote as string }));

  const distribution = deck
    .map((value) => ({
      value,
      count: votes.filter((v) => v.value === value).length,
    }))
    .filter((d) => d.count > 0);

  const maxCount = distribution.reduce((acc, d) => Math.max(acc, d.count), 0);
  const mode = distribution
    .filter((d) => d.count === maxCount)
    .map((d) => d.value);

  // `?` e `☕` não entram na conta — não são quantidades.
  const numeric = votes
    .map((v) => ({ id: v.id, value: v.value, n: numericValue(v.value) }))
    .filter((v): v is { id: string; value: string; n: number } => v.n !== null);

  let average: number | null = null;
  let median: number | null = null;
  let lowest: Stats["lowest"] = null;
  let highest: Stats["highest"] = null;

  if (numeric.length > 0) {
    average =
      Math.round(
        (numeric.reduce((s, v) => s + v.n, 0) / numeric.length) * 100,
      ) / 100;

    const sorted = [...numeric].sort((a, b) => a.n - b.n);
    const mid = Math.floor(sorted.length / 2);
    median =
      sorted.length % 2 === 0
        ? (sorted[mid - 1]!.n + sorted[mid]!.n) / 2
        : sorted[mid]!.n;

    const minN = sorted[0]!.n;
    const maxN = sorted[sorted.length - 1]!.n;
    lowest = {
      value: sorted[0]!.value,
      participantIds: numeric.filter((v) => v.n === minN).map((v) => v.id),
    };
    highest = {
      value: sorted[sorted.length - 1]!.value,
      participantIds: numeric.filter((v) => v.n === maxN).map((v) => v.id),
    };
  }

  return {
    average,
    median,
    mode,
    consensus: votes.length > 1 && distribution.length === 1,
    distribution,
    lowest,
    highest,
  };
}
