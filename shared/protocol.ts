/**
 * Protocolo compartilhado entre o Worker (servidor) e o cliente Svelte.
 *
 * Regra de ouro: `Participant.vote` só vem preenchido quando `RoomState.revealed`
 * for `true`. O servidor nunca envia valores de voto antes disso — se enviasse,
 * qualquer pessoa veria o resultado no devtools e a técnica pararia de funcionar.
 */

export const DEFAULT_DECK = ['0', '1', '2', '3', '5', '8', '13', '21', '34', '?', '☕'] as const

export type Role = 'player' | 'observer'

/*
 * Nomes, e não posições ou códigos de cor: a escolha fica guardada no navegador
 * de cada um e precisa continuar valendo se a lista mudar de ordem ou de tom.
 */
export const AVATAR_SHAPES = ['arco', 'pilula', 'sino', 'bloco', 'cone', 'nuvem'] as const
export const AVATAR_COLORS = [
  'coral',
  'amarelo',
  'verde',
  'azul',
  'roxo',
  'rosa',
  'turquesa',
  'areia',
] as const

export type AvatarShape = (typeof AVATAR_SHAPES)[number]
export type AvatarColor = (typeof AVATAR_COLORS)[number]

/** O que a pessoa escolheu. `null` = não escolheu, e a interface decide. */
export interface Avatar {
  shape: AvatarShape | null
  color: AvatarColor | null
}

export interface Participant {
  id: string
  name: string
  role: Role
  /** Está com uma conexão WebSocket aberta neste momento. */
  connected: boolean
  /** Já votou nesta rodada (não revela *o quê*). */
  hasVoted: boolean
  /** O voto. `null` enquanto a rodada não estiver revelada. */
  vote: string | null
  /** É quem controla revelar / nova rodada / story. */
  isHost: boolean
  avatar: Avatar
}

export interface Distribution {
  value: string
  count: number
}

export interface Stats {
  /** Média dos votos numéricos. `null` se não houver nenhum. */
  average: number | null
  /** Mediana dos votos numéricos. */
  median: number | null
  /** Valor(es) mais votado(s) — inclui os não numéricos como `?` e `☕`. */
  mode: string[]
  /** Todos votaram exatamente a mesma coisa. */
  consensus: boolean
  /** Contagem por carta, na ordem do baralho. */
  distribution: Distribution[]
  /** Extremos numéricos — úteis para saber quem deve discutir primeiro. */
  lowest: { value: string; participantIds: string[] } | null
  highest: { value: string; participantIds: string[] } | null
}

export interface RoomState {
  code: string
  deck: string[]
  storyTitle: string
  revealed: boolean
  participants: Participant[]
  /** Só preenchido quando `revealed` é `true`. */
  stats: Stats | null
  /** Nº de rodadas já concluídas nesta sala. */
  round: number
}

/* ------------------------------------------------------------------ */
/* Cliente -> Servidor                                                 */
/* ------------------------------------------------------------------ */

export type ClientMessage =
  | {
      type: 'join'
      name: string
      role: Role
      /**
       * Segredo recebido no `welcome`, reenviado ao reconectar para recuperar a
       * identidade e o voto. Não pode ser o `Participant.id`: esse vai para a
       * sala inteira, e bastaria copiá-lo para votar no lugar de outra pessoa.
       */
      token?: string
      avatar?: Avatar
    }
  // `round` diz a que rodada a ação se refere. Sem isso, um clique duplicado ou
  // uma mensagem atrasada agiria sobre a rodada seguinte.
  | { type: 'vote'; value: string; round: number }
  | { type: 'clearVote'; round: number }
  | { type: 'reveal'; round: number }
  | { type: 'reset'; round: number }
  | { type: 'setStory'; title: string }
  | { type: 'setRole'; role: Role }
  | { type: 'rename'; name: string }
  | { type: 'setAvatar'; avatar: Avatar }

/* ------------------------------------------------------------------ */
/* Servidor -> Cliente                                                 */
/* ------------------------------------------------------------------ */

export type ServerMessage =
  /** `token` só vai para o próprio participante — nunca entra em `RoomState`. */
  | { type: 'welcome'; participantId: string; token: string; state: RoomState }
  | { type: 'state'; state: RoomState }
  | { type: 'error'; message: string }

/** Código de fechamento quando a sala está cheia: o cliente não deve insistir. */
export const CLOSE_ROOM_FULL = 4001

/* ------------------------------------------------------------------ */
/* Validação                                                           */
/* ------------------------------------------------------------------ */

/** Folga sobre a maior mensagem legítima (story de 200 caracteres). */
const MAX_MESSAGE_LENGTH = 4096

/**
 * Lê uma mensagem do cliente, ou devolve `null` se ela não respeitar o
 * protocolo. Os tipos de `ClientMessage` só valem para o nosso cliente: pela
 * rede chega qualquer coisa.
 */
export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > MAX_MESSAGE_LENGTH) return null

  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null

  const { type, name, role, token, value, title, round, avatar } = data as Record<string, unknown>

  switch (type) {
    case 'join':
      if (typeof name !== 'string' || !isRole(role)) return null
      return {
        type,
        name,
        role,
        ...(typeof token === 'string' ? { token } : {}),
        ...(avatar === undefined ? {} : { avatar: readAvatar(avatar) }),
      }
    case 'vote':
      if (typeof value !== 'string' || typeof round !== 'number') return null
      return { type, value, round }
    case 'clearVote':
    case 'reveal':
    case 'reset':
      return typeof round === 'number' ? { type, round } : null
    case 'setStory':
      return typeof title === 'string' ? { type, title } : null
    case 'setRole':
      return isRole(role) ? { type, role } : null
    case 'rename':
      return typeof name === 'string' ? { type, name } : null
    case 'setAvatar':
      return { type, avatar: readAvatar(avatar) }
    default:
      return null
  }
}

/**
 * Aceita o que reconhece e descarta o resto, em vez de recusar tudo: um formato
 * que deixou de existir, ainda guardado num navegador, não pode impedir ninguém
 * de entrar na sala.
 */
export function readAvatar(value: unknown): Avatar {
  const { shape, color } = (value ?? {}) as Record<string, unknown>
  return {
    shape: AVATAR_SHAPES.find((s) => s === shape) ?? null,
    color: AVATAR_COLORS.find((c) => c === color) ?? null,
  }
}

function isRole(value: unknown): value is Role {
  return value === 'player' || value === 'observer'
}

/* ------------------------------------------------------------------ */
/* Utilitários                                                         */
/* ------------------------------------------------------------------ */

/** Alfabeto sem caracteres ambíguos (0/O, 1/I/L) — os códigos são lidos em voz alta. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

export function generateRoomCode(length = 6): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  let out = ''
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return out
}

export function isValidRoomCode(code: string): boolean {
  return /^[2-9A-HJ-NP-Z]{4,12}$/.test(code)
}

/** `'8'` -> `8`; `'?'` e `'☕'` -> `null`. */
export function numericValue(card: string): number | null {
  const n = Number(card)
  return Number.isFinite(n) ? n : null
}
