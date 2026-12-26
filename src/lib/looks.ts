import {
  AVATAR_COLORS,
  AVATAR_SHAPES,
  type Avatar,
  type AvatarColor,
  type AvatarShape,
} from '../../shared/protocol'

/**
 * Todas as silhuetas têm os pés em y=120, para pisarem na mesma linha, e os
 * olhos onde o corpo já é largo o bastante, mas acima da carta (y=75).
 */
export const SHAPES: Record<AvatarShape, { label: string; path: string; eye: number }> = {
  arco: { label: 'Arco', path: 'M10 120V62a40 40 0 0 1 80 0v58z', eye: 58 },
  pilula: {
    label: 'Pílula',
    path: 'M16 120V38a30 30 0 0 1 30-30h8a30 30 0 0 1 30 30v82z',
    eye: 40,
  },
  sino: { label: 'Sino', path: 'M6 120c0-60 14-88 44-88s44 28 44 88z', eye: 66 },
  bloco: {
    label: 'Bloco',
    path: 'M10 120V46a16 16 0 0 1 16-16h48a16 16 0 0 1 16 16v74z',
    eye: 60,
  },
  cone: { label: 'Cone', path: 'M6 120L32 36q6-18 18-18t18 18l26 84z', eye: 62 },
  nuvem: {
    label: 'Nuvem',
    path: 'M8 120V58a15 15 0 0 1 14-15a16 16 0 0 1 28-9a16 16 0 0 1 28 9a15 15 0 0 1 14 15v62z',
    eye: 64,
  },
}

export const COLORS: Record<AvatarColor, { label: string; hex: string }> = {
  coral: { label: 'Coral', hex: '#ff8f66' },
  amarelo: { label: 'Amarelo', hex: '#ffc83d' },
  verde: { label: 'Verde', hex: '#5cc98b' },
  azul: { label: 'Azul', hex: '#5aaeff' },
  roxo: { label: 'Roxo', hex: '#ab92ff' },
  rosa: { label: 'Rosa', hex: '#ff86b4' },
  turquesa: { label: 'Turquesa', hex: '#35c6ba' },
  areia: { label: 'Areia', hex: '#d6a45f' },
}

/** Um avatar já resolvido, com tudo que falta escolher preenchido. */
export interface Look {
  shape: AvatarShape
  color: AvatarColor
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/**
 * Formato e cor de cada pessoa. O que ela não escolheu sai do id, e não da
 * posição na lista: se alguém sai, quase todos continuam como estavam. Todo
 * navegador recebe a mesma lista, na mesma ordem, e chega ao mesmo resultado.
 *
 * O automático é distribuído como se ninguém tivesse escolhido nada. Com isso
 * uma cor escolhida pode coincidir com a de outra pessoa, mas o contrário seria
 * pior: mudar o seu avatar mudaria também o dos colegas.
 *
 * Quando duas pessoas caem na mesma cor, a que entrou depois leva a próxima
 * menos usada. É esse desempate que pode trocar a cor de alguém numa saída.
 * Guardar a cor na aba evitaria isso, mas faria duas pessoas verem cores
 * diferentes para o mesmo colega.
 */
export function assignLooks(people: { id: string; avatar: Avatar }[]): Map<string, Look> {
  const looks = new Map<string, Look>()
  const used = AVATAR_COLORS.map(() => 0)
  for (const { id, avatar } of people) {
    const seed = hash(id)
    const least = Math.min(...used)
    let slot = seed % used.length
    while (used[slot] !== least) slot = (slot + 1) % used.length
    const repeat = used[slot]!++
    looks.set(id, {
      shape: avatar.shape ?? AVATAR_SHAPES[((seed >>> 8) + repeat) % AVATAR_SHAPES.length]!,
      color: avatar.color ?? AVATAR_COLORS[slot]!,
    })
  }
  return looks
}
