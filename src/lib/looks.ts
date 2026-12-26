/** Três silhuetas, todas com os pés em y=120 para pisarem na mesma linha. */
export const BODIES = [
  { path: 'M10 120V62a40 40 0 0 1 80 0v58z', eye: 58 },
  { path: 'M16 120V38a30 30 0 0 1 30-30h8a30 30 0 0 1 30 30v82z', eye: 40 },
  { path: 'M6 120c0-60 14-88 44-88s44 28 44 88z', eye: 66 },
] as const

export const COLORS = [
  '#ff8f66',
  '#ffc83d',
  '#5cc98b',
  '#5aaeff',
  '#ab92ff',
  '#ff86b4',
  '#35c6ba',
  '#d6a45f',
] as const

export interface Look {
  body: number
  color: string
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/**
 * Cor e silhueta de cada pessoa, a partir do id e não da posição na lista: se
 * alguém sai, quase todos continuam como estavam. Todo navegador recebe a mesma
 * lista, na mesma ordem, e por isso chega ao mesmo resultado sem que o servidor
 * precise saber de aparência.
 *
 * Quando duas pessoas caem na mesma cor, a que entrou depois leva a próxima
 * menos usada; cores só se repetem a partir da nona. É esse desempate que pode
 * trocar a cor de alguém numa saída. Guardar a cor na aba evitaria isso, mas
 * faria duas pessoas verem cores diferentes para o mesmo colega.
 */
export function assignLooks(ids: string[]): Map<string, Look> {
  const looks = new Map<string, Look>()
  const used = COLORS.map(() => 0)
  for (const id of ids) {
    const seed = hash(id)
    const least = Math.min(...used)
    let slot = seed % COLORS.length
    while (used[slot] !== least) slot = (slot + 1) % COLORS.length
    const repeat = used[slot]!++
    looks.set(id, {
      body: ((seed >>> 8) + repeat) % BODIES.length,
      color: COLORS[slot]!,
    })
  }
  return looks
}
