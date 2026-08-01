/**
 * Protocolo compartilhado entre o Worker (servidor) e o cliente Svelte.
 *
 * Regra de ouro: `Participant.vote` só vem preenchido quando `RoomState.revealed`
 * for `true`. O servidor nunca envia valores de voto antes disso — se enviasse,
 * qualquer pessoa veria o resultado no devtools e a técnica pararia de funcionar.
 */

export const DEFAULT_DECK = [
  "0",
  "1",
  "2",
  "3",
  "5",
  "8",
  "13",
  "21",
  "34",
  "?",
  "☕",
] as const;

export type Role = "player" | "observer";

export interface Participant {
  id: string;
  name: string;
  role: Role;
  /** Está com uma conexão WebSocket aberta neste momento. */
  connected: boolean;
  /** Já votou nesta rodada (não revela *o quê*). */
  hasVoted: boolean;
  /** O voto. `null` enquanto a rodada não estiver revelada. */
  vote: string | null;
  /** É quem controla revelar / nova rodada / story. */
  isHost: boolean;
}

export interface Distribution {
  value: string;
  count: number;
}

export interface Stats {
  /** Média dos votos numéricos. `null` se não houver nenhum. */
  average: number | null;
  /** Mediana dos votos numéricos. */
  median: number | null;
  /** Valor(es) mais votado(s) — inclui os não numéricos como `?` e `☕`. */
  mode: string[];
  /** Todos votaram exatamente a mesma coisa. */
  consensus: boolean;
  /** Contagem por carta, na ordem do baralho. */
  distribution: Distribution[];
  /** Extremos numéricos — úteis para saber quem deve discutir primeiro. */
  lowest: { value: string; participantIds: string[] } | null;
  highest: { value: string; participantIds: string[] } | null;
}

export interface RoomState {
  code: string;
  deck: string[];
  storyTitle: string;
  revealed: boolean;
  participants: Participant[];
  /** Só preenchido quando `revealed` é `true`. */
  stats: Stats | null;
  /** Nº de rodadas já concluídas nesta sala. */
  round: number;
}

/* ------------------------------------------------------------------ */
/* Cliente -> Servidor                                                 */
/* ------------------------------------------------------------------ */

export type ClientMessage =
  | {
      type: "join";
      name: string;
      role: Role;
      /** Reenviado ao reconectar para recuperar a identidade e o voto. */
      participantId?: string;
    }
  | { type: "vote"; value: string }
  | { type: "clearVote" }
  | { type: "reveal" }
  | { type: "reset" }
  | { type: "setStory"; title: string }
  | { type: "setRole"; role: Role }
  | { type: "rename"; name: string };

/* ------------------------------------------------------------------ */
/* Servidor -> Cliente                                                 */
/* ------------------------------------------------------------------ */

export type ServerMessage =
  | { type: "welcome"; participantId: string; state: RoomState }
  | { type: "state"; state: RoomState }
  | { type: "error"; message: string };

/* ------------------------------------------------------------------ */
/* Utilitários                                                         */
/* ------------------------------------------------------------------ */

/** Alfabeto sem caracteres ambíguos (0/O, 1/I/L) — os códigos são lidos em voz alta. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function generateRoomCode(length = 6): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

export function isValidRoomCode(code: string): boolean {
  return /^[2-9A-HJ-NP-Z]{4,12}$/.test(code);
}

/** `'8'` -> `8`; `'?'` e `'☕'` -> `null`. */
export function numericValue(card: string): number | null {
  const n = Number(card);
  return Number.isFinite(n) ? n : null;
}
