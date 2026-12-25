import {
  CLOSE_ROOM_FULL,
  type ClientMessage,
  type Participant,
  type Role,
  type RoomState,
  type ServerMessage,
} from '../../shared/protocol'

export type ConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'

const PING_INTERVAL_MS = 25_000
const MAX_BACKOFF_MS = 10_000

function socketUrl(code: string): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${location.host}/api/room/${encodeURIComponent(code)}/ws`
}

/**
 * Liga-se ao Durable Object da sala e mantém o estado sincronizado.
 *
 * Nota sobre `myVote`: o servidor esconde os votos de todo mundo até o
 * reveal — inclusive o seu. Por isso guardamos localmente qual carta você
 * escolheu, para destacá-la na UI e para reenviá-la se a conexão cair: sem o
 * reenvio, a tela mostraria uma carta e o reveal, outra.
 */
export class RoomSession {
  state = $state<RoomState | null>(null)
  participantId = $state<string | null>(null)
  status = $state<ConnectionStatus>('idle')
  error = $state<string | null>(null)
  myVote = $state<string | null>(null)

  readonly code: string

  #ws: WebSocket | null = null
  #identity: { name: string; role: Role } | null = null
  #attempt = 0
  #pingTimer: ReturnType<typeof setInterval> | null = null
  #retryTimer: ReturnType<typeof setTimeout> | null = null
  #disposed = false
  #token: string | null
  /** Última escolha feita nesta aba e a rodada a que pertence. `null` = retirou. */
  #choice: { round: number; value: string | null } | null = null

  constructor(code: string) {
    this.code = code
    this.#token = sessionStorage.getItem(`sp:token:${code}`)
  }

  get me(): Participant | null {
    if (!this.state || !this.participantId) return null
    return this.state.participants.find((p) => p.id === this.participantId) ?? null
  }

  /** Dentro da sala: só a partir daqui o servidor aceita ações. */
  get online(): boolean {
    return this.status === 'open'
  }

  get isHost(): boolean {
    return this.me?.isHost ?? false
  }

  get players(): Participant[] {
    return this.state?.participants.filter((p) => p.role === 'player') ?? []
  }

  get observers(): Participant[] {
    return this.state?.participants.filter((p) => p.role === 'observer') ?? []
  }

  /** Todos os jogadores conectados já votaram — hora de revelar. */
  get everyoneVoted(): boolean {
    const active = this.players.filter((p) => p.connected)
    return active.length > 0 && active.every((p) => p.hasVoted)
  }

  join(name: string, role: Role): void {
    this.#identity = { name, role }
    localStorage.setItem('sp:name', name)
    this.#connect()
  }

  /** Funciona mesmo offline: a escolha é reenviada quando a conexão voltar. */
  vote(value: string): void {
    if (!this.state || this.state.revealed) return
    // Otimista: destaca a carta na hora, o servidor confirma no próximo estado.
    this.myVote = this.myVote === value ? null : value
    this.#choice = { round: this.state.round, value: this.myVote }
    this.#sendChoice()
  }

  reveal(): void {
    if (this.state) this.#send({ type: 'reveal', round: this.state.round })
  }

  reset(): void {
    if (this.state) this.#send({ type: 'reset', round: this.state.round })
  }

  setStory(title: string): void {
    this.#send({ type: 'setStory', title })
  }

  setRole(role: Role): void {
    if (!this.online) return
    if (this.#identity) this.#identity.role = role
    if (role === 'observer') {
      this.#choice = null
      this.myVote = null
    }
    this.#send({ type: 'setRole', role })
  }

  rename(name: string): void {
    if (this.#identity) this.#identity.name = name
    localStorage.setItem('sp:name', name)
    this.#send({ type: 'rename', name })
  }

  dispose(): void {
    this.#disposed = true
    this.#clearTimers()
    this.#ws?.close(1000, 'bye')
    this.#ws = null
    this.status = 'closed'
  }

  /* -------------------------------------------------------------- */

  #connect(): void {
    if (this.#disposed || !this.#identity) return

    this.status = this.#attempt === 0 ? 'connecting' : 'reconnecting'

    const ws = new WebSocket(socketUrl(this.code))
    this.#ws = ws

    ws.addEventListener('open', () => {
      const join: ClientMessage = {
        type: 'join',
        name: this.#identity!.name,
        role: this.#identity!.role,
        ...(this.#token ? { token: this.#token } : {}),
      }
      // Direto no socket: `#send` só libera ações depois do `welcome`.
      ws.send(JSON.stringify(join))
      this.#startPing()
    })

    ws.addEventListener('message', (event) => {
      if (typeof event.data !== 'string' || event.data === 'pong') return
      let message: ServerMessage
      try {
        message = JSON.parse(event.data) as ServerMessage
      } catch {
        return
      }
      this.#handle(message)
    })

    ws.addEventListener('close', (event) => {
      this.#clearTimers()
      if (this.#disposed) return
      if (event.code === CLOSE_ROOM_FULL) {
        this.status = 'closed'
        return
      }
      this.#scheduleReconnect()
    })

    ws.addEventListener('error', () => {
      // O evento `close` vem sempre a seguir; a reconexão é tratada lá.
    })
  }

  #handle(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome':
        // Outra identidade: a carência expirou, ou a sala foi recriada e a
        // rodada 1 de agora não é a rodada 1 em que a carta foi escolhida.
        if (message.participantId !== this.participantId) this.#choice = null
        this.participantId = message.participantId
        this.#token = message.token
        sessionStorage.setItem(`sp:token:${this.code}`, message.token)
        this.#attempt = 0
        this.status = 'open'
        this.error = null
        this.#applyState(message.state)
        this.#sendChoice()
        break
      case 'state':
        this.#applyState(message.state)
        break
      case 'error':
        this.error = message.message
        break
    }
  }

  #applyState(state: RoomState): void {
    if (state.revealed) {
      // Só o voto que o servidor contou interessa daqui em diante.
      this.#choice = null
      this.myVote = state.participants.find((p) => p.id === this.participantId)?.vote ?? null
    } else {
      // Rodada nova => a carta local deixa de fazer sentido. Na mesma rodada ela
      // vale mesmo com `hasVoted: false`: o estado pode ter saído do servidor
      // antes de o voto chegar lá.
      if (this.#choice?.round !== state.round) this.#choice = null
      this.myVote = this.#choice?.value ?? null
    }

    this.state = state
  }

  #sendChoice(): void {
    if (!this.#choice) return
    const { round, value } = this.#choice
    this.#send(value === null ? { type: 'clearVote', round } : { type: 'vote', value, round })
  }

  #scheduleReconnect(): void {
    this.status = 'reconnecting'
    const delay = Math.min(500 * 2 ** this.#attempt, MAX_BACKOFF_MS)
    this.#attempt += 1
    this.#retryTimer = setTimeout(() => this.#connect(), delay)
  }

  #startPing(): void {
    this.#pingTimer = setInterval(() => {
      // "ping" tem resposta automática do runtime e não acorda o Durable
      // Object — mantém a conexão viva sem custar duração.
      if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send('ping')
    }, PING_INTERVAL_MS)
  }

  #clearTimers(): void {
    if (this.#pingTimer) clearInterval(this.#pingTimer)
    if (this.#retryTimer) clearTimeout(this.#retryTimer)
    this.#pingTimer = null
    this.#retryTimer = null
  }

  #send(message: ClientMessage): void {
    if (!this.online || this.#ws?.readyState !== WebSocket.OPEN) return
    this.#ws.send(JSON.stringify(message))
  }
}
