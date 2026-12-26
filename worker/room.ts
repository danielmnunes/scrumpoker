import { DurableObject } from 'cloudflare:workers'
import {
  CLOSE_ROOM_FULL,
  DEFAULT_DECK,
  numericValue,
  parseClientMessage,
  readAvatar,
  type Avatar,
  type ClientMessage,
  type Participant,
  type Role,
  type RoomState,
  type ServerMessage,
  type Stats,
} from '../shared/protocol'

/** Quanto tempo um participante desconectado fica na lista antes de ser removido. */
const GRACE_PERIOD_MS = 2 * 60_000
/** Quanto tempo o host pode ficar fora antes de perder o cargo de vez. */
const HOST_GRACE_PERIOD_MS = 30_000
/** Revisão de rotina: impede que uma sala que caiu fique guardada para sempre. */
const IDLE_CHECK_MS = 6 * 60 * 60_000
/** Cada mudança reenvia o estado a todos, então o custo cresce ao quadrado. */
const MAX_PARTICIPANTS = 50
const MAX_NAME_LENGTH = 32
const MAX_STORY_LENGTH = 200

interface Member {
  id: string
  /** Prova de identidade ao reconectar. Só o próprio participante a conhece. */
  token: string
  name: string
  role: Role
  avatar: Avatar
  /** Voto da rodada atual. Nunca sai do servidor antes do reveal. */
  vote: string | null
  joinedAt: number
  /** `null` enquanto estiver conectado. */
  disconnectedAt: number | null
}

interface StoredRoom {
  code: string
  deck: string[]
  storyTitle: string
  revealed: boolean
  round: number
  hostId: string | null
  members: Member[]
  /** Calculadas uma única vez, no reveal: o resultado não muda se alguém sair. */
  stats: Stats | null
}

interface Attachment {
  code: string
  /** `null` até a conexão mandar o `join`. */
  participantId: string | null
}

function emptyRoom(code: string): StoredRoom {
  return {
    code,
    deck: [...DEFAULT_DECK],
    storyTitle: '',
    revealed: false,
    round: 1,
    hostId: null,
    members: [],
    stats: null,
  }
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
  private room!: StoredRoom
  private sessions = new Map<WebSocket, string>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)

    // Ao acordar da hibernação as conexões continuam abertas, mas o Map foi
    // perdido — reconstruímos a partir do que o runtime guardou.
    for (const ws of ctx.getWebSockets()) {
      const participantId = readAttachment(ws)?.participantId
      if (participantId) this.sessions.set(ws, participantId)
    }

    ctx.blockConcurrencyWhile(async () => {
      this.room = migrate((await ctx.storage.get<StoredRoom>('room')) ?? emptyRoom(''))

      // Se o objeto caiu sem que `webSocketClose` rodasse, há membros marcados
      // como conectados sem conexão nenhuma. Sem isto nunca seriam removidos.
      const lost = this.room.members.filter(
        (m) => m.disconnectedAt === null && !this.hasLiveSocket(m.id),
      )
      if (lost.length === 0) return
      for (const m of lost) m.disconnectedAt = Date.now()
      await this.persist()
      await this.scheduleAlarm()
    })

    // Responde a "ping" com "pong" sem acordar o objeto: mantém as conexões
    // vivas através de proxies sem custar duração.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  /* ---------------------------------------------------------------- */
  /* Conexão                                                          */
  /* ---------------------------------------------------------------- */

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const code = url.searchParams.get('code') ?? ''

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }

    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]

    // `acceptWebSocket` (e não `server.accept()`) é o que torna a conexão
    // hibernável.
    this.ctx.acceptWebSocket(server)

    // O código fica na conexão, e não no storage, até alguém entrar de fato:
    // abrir um socket e não fazer nada não deve deixar uma sala gravada.
    writeAttachment(server, { code, participantId: null })

    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string') return

    const msg = parseClientMessage(raw)
    if (!msg) return this.sendError(ws, 'Mensagem inválida.')

    if (msg.type === 'join') return this.handleJoin(ws, msg)

    const participantId = this.sessions.get(ws)
    if (!participantId) return this.sendError(ws, 'Você ainda não entrou na sala.')

    const member = this.findMember(participantId)
    if (!member) return this.sendError(ws, 'Participante desconhecido.')

    // Ação de outra rodada: clique duplicado ou mensagem que chegou tarde. Não é
    // erro de quem enviou, então é ignorada em silêncio.
    if ('round' in msg && msg.round !== this.room.round) return

    switch (msg.type) {
      case 'vote': {
        if (member.role !== 'player') return this.sendError(ws, 'Observadores não votam.')
        if (this.room.revealed) return this.sendError(ws, 'A rodada já foi revelada.')
        if (!this.room.deck.includes(msg.value)) return this.sendError(ws, 'Carta inválida.')
        member.vote = msg.value
        break
      }
      case 'clearVote': {
        if (this.room.revealed) return this.sendError(ws, 'A rodada já foi revelada.')
        member.vote = null
        break
      }
      case 'reveal': {
        if (!this.isHost(member.id)) return this.sendError(ws, 'Só o host pode revelar.')
        if (this.room.revealed) return
        this.room.revealed = true
        this.room.stats = computeStats(this.room.members, this.room.deck)
        break
      }
      case 'reset': {
        if (!this.isHost(member.id)) return this.sendError(ws, 'Só o host pode iniciar uma rodada.')
        for (const m of this.room.members) m.vote = null
        this.room.revealed = false
        this.room.stats = null
        this.room.round += 1
        // Quem saiu durante o resultado deixa de ser retido (ver `isRetained`).
        await this.scheduleAlarm()
        break
      }
      case 'setStory': {
        if (!this.isHost(member.id)) return this.sendError(ws, 'Só o host pode mudar a story.')
        this.room.storyTitle = msg.title.slice(0, MAX_STORY_LENGTH)
        break
      }
      case 'setRole': {
        this.assignRole(member, msg.role)
        break
      }
      case 'rename': {
        const name = sanitizeName(msg.name)
        if (!name) return this.sendError(ws, 'Nome inválido.')
        member.name = name
        break
      }
      case 'setAvatar': {
        member.avatar = msg.avatar
        break
      }
    }

    await this.persist()
    this.broadcast()
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    // Completa o handshake: sem esta resposta o cliente fica cerca de 10 s em
    // `CLOSING`, sem perceber que caiu e sem tentar reconectar.
    ws.close()
    await this.dropSession(ws)
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropSession(ws)
  }

  /**
   * Remove quem ficou desconectado além da carência — sem isso a lista se
   * encheria de fantasmas de quem fechou a aba — e passa o cargo de host adiante
   * se ele não voltou a tempo.
   */
  override async alarm(): Promise<void> {
    const now = Date.now()
    const before = this.room.members.length

    this.room.members = this.room.members.filter(
      (m) =>
        m.disconnectedAt === null || this.isRetained(m) || now - m.disconnectedAt < GRACE_PERIOD_MS,
    )

    if (this.room.members.length === 0) {
      // Sala vazia: libera o armazenamento e deixa o objeto ser recolhido.
      await this.ctx.storage.deleteAll()
      this.room = emptyRoom(this.room.code)
      return
    }

    const hostChanged = this.settleHost(now)
    if (hostChanged || this.room.members.length !== before) {
      await this.persist()
      this.broadcast()
    }
    await this.scheduleAlarm()
  }

  /* ---------------------------------------------------------------- */
  /* Ações                                                            */
  /* ---------------------------------------------------------------- */

  private async handleJoin(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'join' }>,
  ): Promise<void> {
    // Um segundo `join` trocaria a identidade da conexão e deixaria a primeira
    // para trás, sem ninguém para desconectá-la.
    if (this.sessions.has(ws)) return this.sendError(ws, 'Você já entrou na sala.')

    const name = sanitizeName(msg.name)
    if (!name) return this.sendError(ws, 'Escolha um nome.')

    // Reconexão: se o cliente trouxer um token que ainda existe, recupera a
    // identidade e o voto em vez de criar um participante novo.
    let member = msg.token ? this.room.members.find((m) => m.token === msg.token) : undefined

    if (member) {
      member.name = name
      member.disconnectedAt = null
      if (msg.avatar) member.avatar = msg.avatar
      this.assignRole(member, msg.role)
    } else {
      if (this.room.members.length >= MAX_PARTICIPANTS) {
        this.sendError(ws, 'A sala está cheia.')
        ws.close(CLOSE_ROOM_FULL, 'room full')
        return
      }
      member = {
        id: crypto.randomUUID(),
        token: crypto.randomUUID(),
        name,
        role: msg.role,
        avatar: msg.avatar ?? readAvatar(null),
        vote: null,
        joinedAt: Date.now(),
        disconnectedAt: null,
      }
      this.room.members.push(member)
    }

    // A sala só sabe o próprio código quando alguém entra.
    if (!this.room.code) this.room.code = readAttachment(ws)?.code ?? ''

    // Guardado pelo runtime — sobrevive à hibernação do objeto.
    writeAttachment(ws, { code: this.room.code, participantId: member.id })
    this.sessions.set(ws, member.id)
    this.settleHost(Date.now())

    await this.persist()

    this.send(ws, {
      type: 'welcome',
      participantId: member.id,
      token: member.token,
      state: this.snapshot(),
    })
    this.broadcast(ws)
    await this.scheduleAlarm()
  }

  private async dropSession(ws: WebSocket): Promise<void> {
    // Se foi este fechamento que acordou o objeto, a conexão pode já não estar
    // em `getWebSockets()` — e portanto no Map —, mas o attachment permanece.
    const participantId = this.sessions.get(ws) ?? readAttachment(ws)?.participantId
    this.sessions.delete(ws)
    if (!participantId) return

    const member = this.findMember(participantId)
    // Só marca como desconectado se não houver outra aba aberta.
    if (member && !this.hasLiveSocket(member.id)) {
      member.disconnectedAt ??= Date.now()
      await this.persist()
      this.broadcast()
      await this.scheduleAlarm()
    }
  }

  private assignRole(member: Member, role: Role): void {
    member.role = role
    // Depois do reveal o voto já faz parte do resultado e não é apagado.
    if (role === 'observer' && !this.room.revealed) member.vote = null
  }

  /**
   * Agenda o próximo prazo. Há um só alarme por objeto, por isso ele aponta
   * sempre para o mais próximo — e existe enquanto houver alguém na sala.
   */
  private async scheduleAlarm(): Promise<void> {
    const now = Date.now()
    const deadlines = [now + IDLE_CHECK_MS]

    for (const m of this.room.members) {
      if (m.disconnectedAt !== null && !this.isRetained(m)) {
        deadlines.push(m.disconnectedAt + GRACE_PERIOD_MS)
      }
    }

    const host = this.room.hostId ? this.findMember(this.room.hostId) : undefined
    if (host && host.disconnectedAt !== null && this.fallbackHostId()) {
      deadlines.push(host.disconnectedAt + HOST_GRACE_PERIOD_MS)
    }

    await this.ctx.storage.setAlarm(Math.max(now, Math.min(...deadlines)))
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
    const revealed = this.room.revealed
    const hostId = this.isHostPresent() ? this.room.hostId : this.fallbackHostId()

    const participants: Participant[] = this.room.members.map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      connected: this.hasLiveSocket(m.id),
      hasVoted: m.vote !== null,
      vote: revealed ? m.vote : null,
      isHost: m.id === hostId,
      avatar: m.avatar,
    }))

    return {
      code: this.room.code,
      deck: this.room.deck,
      storyTitle: this.room.storyTitle,
      revealed,
      participants,
      stats: revealed ? this.room.stats : null,
      round: this.room.round,
    }
  }

  private persist(): Promise<void> {
    return this.ctx.storage.put('room', this.room)
  }

  private findMember(id: string): Member | undefined {
    return this.room.members.find((m) => m.id === id)
  }

  private hasLiveSocket(participantId: string): boolean {
    for (const id of this.sessions.values()) {
      if (id === participantId) return true
    }
    return false
  }

  /**
   * Quem votou continua na mesa até a próxima rodada, mesmo que saia: senão a
   * carta sumiria no meio da discussão do resultado. Sem ninguém conectado não
   * há discussão, e a sala volta a poder ser removida.
   */
  private isRetained(member: Member): boolean {
    return this.room.revealed && member.vote !== null && this.sessions.size > 0
  }

  private isHostPresent(): boolean {
    return this.room.hostId !== null && this.hasLiveSocket(this.room.hostId)
  }

  /**
   * Passa o cargo adiante se o host não voltou dentro da carência. Antes disso
   * `isHost()` já deixa um substituto conduzir a sala, mas o titular recupera o
   * cargo ao voltar: uma oscilação de rede não deve custar isso a ninguém.
   */
  private settleHost(now: number): boolean {
    if (this.isHostPresent()) return false

    const host = this.room.hostId ? this.findMember(this.room.hostId) : undefined
    if (host && now - (host.disconnectedAt ?? now) < HOST_GRACE_PERIOD_MS) return false

    const next = this.fallbackHostId()
    if (!next) return false
    this.room.hostId = next
    return true
  }

  /** O participante conectado há mais tempo substitui o host ausente. */
  private fallbackHostId(): string | null {
    const candidates = this.room.members
      .filter((m) => this.hasLiveSocket(m.id))
      .sort((a, b) => a.joinedAt - b.joinedAt)
    return candidates[0]?.id ?? null
  }

  private isHost(participantId: string): boolean {
    const hostId = this.isHostPresent() ? this.room.hostId : this.fallbackHostId()
    return hostId === participantId
  }

  /* ---------------------------------------------------------------- */
  /* Envio                                                            */
  /* ---------------------------------------------------------------- */

  private broadcast(except?: WebSocket): void {
    const message: ServerMessage = { type: 'state', state: this.snapshot() }
    const payload = JSON.stringify(message)
    for (const ws of this.sessions.keys()) {
      if (ws === except) continue
      try {
        ws.send(payload)
      } catch {
        this.sessions.delete(ws)
      }
    }
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message))
    } catch {
      this.sessions.delete(ws)
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    this.send(ws, { type: 'error', message })
  }
}

/* ------------------------------------------------------------------ */
/* Puro                                                               */
/* ------------------------------------------------------------------ */

function readAttachment(ws: WebSocket): Attachment | null {
  return ws.deserializeAttachment() as Attachment | null
}

function writeAttachment(ws: WebSocket, attachment: Attachment): void {
  ws.serializeAttachment(attachment)
}

/** Completa salas gravadas antes de existirem `token`, `avatar` e `stats`. */
function migrate(room: StoredRoom): StoredRoom {
  for (const m of room.members) {
    m.token ??= crypto.randomUUID()
    m.avatar ??= readAvatar(null)
  }
  room.stats ??= room.revealed ? computeStats(room.members, room.deck) : null
  return room
}

function sanitizeName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH)
  return name.length > 0 ? name : null
}

/** Exportado para ser testável sem subir um Durable Object. */
export function computeStats(
  members: Pick<Member, 'id' | 'role' | 'vote'>[],
  deck: string[],
): Stats {
  const votes = members
    .filter((m) => m.role === 'player' && m.vote !== null)
    .map((m) => ({ id: m.id, value: m.vote as string }))

  const distribution = deck
    .map((value) => ({
      value,
      count: votes.filter((v) => v.value === value).length,
    }))
    .filter((d) => d.count > 0)

  const maxCount = distribution.reduce((acc, d) => Math.max(acc, d.count), 0)
  const mode = distribution.filter((d) => d.count === maxCount).map((d) => d.value)

  // `?` e `☕` não entram na conta — não são quantidades.
  const numeric = votes
    .map((v) => ({ id: v.id, value: v.value, n: numericValue(v.value) }))
    .filter((v): v is { id: string; value: string; n: number } => v.n !== null)

  let average: number | null = null
  let median: number | null = null
  let lowest: Stats['lowest'] = null
  let highest: Stats['highest'] = null

  if (numeric.length > 0) {
    average = Math.round((numeric.reduce((s, v) => s + v.n, 0) / numeric.length) * 100) / 100

    const sorted = [...numeric].sort((a, b) => a.n - b.n)
    const mid = Math.floor(sorted.length / 2)
    median = sorted.length % 2 === 0 ? (sorted[mid - 1]!.n + sorted[mid]!.n) / 2 : sorted[mid]!.n

    const minN = sorted[0]!.n
    const maxN = sorted[sorted.length - 1]!.n
    lowest = {
      value: sorted[0]!.value,
      participantIds: numeric.filter((v) => v.n === minN).map((v) => v.id),
    }
    highest = {
      value: sorted[sorted.length - 1]!.value,
      participantIds: numeric.filter((v) => v.n === maxN).map((v) => v.id),
    }
  }

  return {
    average,
    median,
    mode,
    consensus: votes.length > 1 && distribution.length === 1,
    distribution,
    lowest,
    highest,
  }
}
