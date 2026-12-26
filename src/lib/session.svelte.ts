import {
  CLOSE_ROOM_FULL,
  readAvatar,
  type Avatar,
  type ClientMessage,
  type Participant,
  type Role,
  type RoomState,
  type ServerMessage,
} from '../../shared/protocol'

export type ConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'

const PING_INTERVAL_MS = 25_000
/** Sem resposta neste prazo a conexão é dada como morta. */
const PONG_TIMEOUT_MS = 5_000
const MAX_BACKOFF_MS = 10_000
/** Tempo para ler um aviso antes de ele sumir. */
const ERROR_VISIBLE_MS = 6_000

interface Identity {
  name: string
  role: Role
}

interface Choice {
  round: number
  value: string | null
}

function socketUrl(code: string): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${location.host}/api/room/${encodeURIComponent(code)}/ws`
}

/** Do navegador, e não da aba: vale para todas as salas e para as próximas visitas. */
const AVATAR_KEY = 'sp:avatar'

/** Por padrão, dados desta aba, nesta sala: sobrevivem ao F5 e somem com a aba. */
function load<T>(key: string, storage = sessionStorage): T | null {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

function save(key: string, value: unknown): void {
  if (value === null) sessionStorage.removeItem(key)
  else sessionStorage.setItem(key, JSON.stringify(value))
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
  /** Eco local da escolha: aparece na hora, mesmo antes de entrar ou offline. */
  avatar = $state.raw<Avatar>(readAvatar(load(AVATAR_KEY, localStorage)))

  readonly code: string

  #ws: WebSocket | null = null
  #identity: Identity | null = null
  #attempt = 0
  #pingTimer: ReturnType<typeof setInterval> | null = null
  #pongTimer: ReturnType<typeof setTimeout> | null = null
  #retryTimer: ReturnType<typeof setTimeout> | null = null
  #errorTimer: ReturnType<typeof setTimeout> | null = null
  #listeners = new AbortController()
  #disposed = false
  #token: string | null
  /** Última escolha feita nesta aba e a rodada a que pertence. `null` = retirou. */
  #choice: Choice | null = null

  constructor(code: string) {
    this.code = code
    this.#token = sessionStorage.getItem(`sp:token:${code}`)
    this.#choice = load<Choice>(`sp:choice:${code}`)

    // A rede voltou ou a aba voltou para a frente: é o momento de conferir a
    // conexão, em vez de esperar o próximo ping ou a próxima tentativa.
    const { signal } = this.#listeners
    addEventListener('online', () => this.#wake(), { signal })
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') this.#wake()
      },
      { signal },
    )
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
    this.#setIdentity({ name, role })
    localStorage.setItem('sp:name', name)
    this.#connect()
  }

  /** Depois de um F5, volta à sala sem passar de novo pelo formulário. */
  resume(): boolean {
    this.#identity = load<Identity>(`sp:me:${this.code}`)
    if (!this.#identity) return false
    this.#connect()
    return true
  }

  /**
   * Saída voluntária: na próxima visita o formulário reaparece, para se poder
   * trocar de nome. O token fica, então a identidade e o voto são os mesmos.
   */
  leave(): void {
    // Só o que está guardado: até a página sair, a sessão atual segue valendo.
    save(`sp:me:${this.code}`, null)
  }

  /** Funciona mesmo offline: a escolha é reenviada quando a conexão voltar. */
  vote(value: string): void {
    if (!this.state || this.state.revealed) return
    // Otimista: destaca a carta na hora, o servidor confirma no próximo estado.
    this.myVote = this.myVote === value ? null : value
    this.#setChoice({ round: this.state.round, value: this.myVote })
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
    if (this.#identity) this.#setIdentity({ ...this.#identity, role })
    if (role === 'observer') {
      this.#setChoice(null)
      this.myVote = null
    }
    this.#send({ type: 'setRole', role })
  }

  rename(name: string): void {
    if (this.#identity) this.#setIdentity({ ...this.#identity, name })
    localStorage.setItem('sp:name', name)
    this.#send({ type: 'rename', name })
  }

  /** Sem conexão a escolha só é guardada; o próximo `join` a leva para a sala. */
  setAvatar(avatar: Avatar): void {
    this.avatar = avatar
    localStorage.setItem(AVATAR_KEY, JSON.stringify(avatar))
    this.#send({ type: 'setAvatar', avatar })
  }

  dispose(): void {
    this.#disposed = true
    this.#listeners.abort()
    this.#clearTimers()
    if (this.#errorTimer) clearTimeout(this.#errorTimer)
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

    // Uma conexão abandonada ainda pode emitir eventos depois de substituída.
    const current = () => this.#ws === ws

    ws.addEventListener('open', () => {
      if (!current()) return
      const join: ClientMessage = {
        type: 'join',
        name: this.#identity!.name,
        role: this.#identity!.role,
        avatar: this.avatar,
        ...(this.#token ? { token: this.#token } : {}),
      }
      // Direto no socket: `#send` só libera ações depois do `welcome`.
      ws.send(JSON.stringify(join))
      this.#startPing()
    })

    ws.addEventListener('message', (event) => {
      if (!current()) return
      // Qualquer mensagem, e não só o "pong", prova que a conexão está viva.
      this.#clearPongTimer()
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
      if (!current()) return
      this.#clearTimers()
      if (event.code === CLOSE_ROOM_FULL) {
        this.status = 'closed'
        // Aqui o aviso fica: é a única explicação para a tela parada.
        if (this.#errorTimer) clearTimeout(this.#errorTimer)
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
        if (message.token !== this.#token) this.#setChoice(null)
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
        this.#showError(message.message)
        break
    }
  }

  #showError(message: string): void {
    this.error = message
    if (this.#errorTimer) clearTimeout(this.#errorTimer)
    this.#errorTimer = setTimeout(() => (this.error = null), ERROR_VISIBLE_MS)
  }

  #setIdentity(identity: Identity): void {
    this.#identity = identity
    save(`sp:me:${this.code}`, identity)
  }

  #setChoice(choice: Choice | null): void {
    this.#choice = choice
    save(`sp:choice:${this.code}`, choice)
  }

  #applyState(state: RoomState): void {
    if (state.revealed) {
      // Só o voto que o servidor contou interessa daqui em diante.
      this.#setChoice(null)
      this.myVote = state.participants.find((p) => p.id === this.participantId)?.vote ?? null
    } else {
      // Rodada nova => a carta local deixa de fazer sentido. Na mesma rodada ela
      // vale mesmo com `hasVoted: false`: o estado pode ter saído do servidor
      // antes de o voto chegar lá.
      if (this.#choice && this.#choice.round !== state.round) this.#setChoice(null)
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
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = null
      this.#connect()
    }, delay)
  }

  #startPing(): void {
    this.#pingTimer = setInterval(() => this.#ping(), PING_INTERVAL_MS)
  }

  /**
   * "ping" tem resposta automática do runtime e não acorda o Durable Object —
   * mantém a conexão viva sem custar duração. A resposta também importa: quando
   * a rede some sem aviso o socket continua `OPEN` por minutos.
   */
  #ping(): void {
    if (this.#ws?.readyState !== WebSocket.OPEN) return
    this.#ws.send('ping')
    this.#pongTimer ??= setTimeout(() => this.#abandon(), PONG_TIMEOUT_MS)
  }

  #wake(): void {
    if (this.#retryTimer) {
      this.#clearTimers()
      this.#connect()
    } else {
      this.#ping()
    }
  }

  /** Não espera pelo `close`: sem rede, o handshake de fechamento demoraria. */
  #abandon(): void {
    const ws = this.#ws
    this.#ws = null
    this.#clearTimers()
    ws?.close()
    this.#scheduleReconnect()
  }

  #clearPongTimer(): void {
    if (this.#pongTimer) clearTimeout(this.#pongTimer)
    this.#pongTimer = null
  }

  #clearTimers(): void {
    this.#clearPongTimer()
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
