/**
 * Teste de fumo ponta a ponta contra `wrangler dev`.
 *
 * Verifica a propriedade que mais importa neste app: os votos não saem do
 * servidor antes do reveal. Se algum dia isso falhar, a técnica para de
 * funcionar — dá para espiar o voto dos outros no devtools.
 *
 * Uso:
 *   bunx wrangler dev --port 8787   (em um terminal)
 *   bun run test                    (em outro)
 *
 * `LENTO=1 bun run test` também espera as carências reais (cerca de 2,5 min).
 */

import WebSocket from 'ws'

const BASE = process.env.BASE_URL ?? 'ws://127.0.0.1:8787'
// Mesmo alfabeto do servidor — sem 0/1/I/L/O, que são rejeitados de propósito.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const randomCode = () =>
  Array.from({ length: 6 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('')
const CODE = randomCode()

/** Resposta a um `join` repetido; ver `sync`. */
const SYNC_REPLY = 'Você já entrou na sala.'

let failures = 0

function check(label, condition) {
  const ok = Boolean(condition)
  if (!ok) failures += 1
  console.log(`${ok ? '  ok' : 'FAIL'}  ${label}`)
}

function connect(name, role = 'player', { code = CODE, token, avatar } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE}/api/room/${code}/ws`)
    const client = { ws, name, states: [], last: null, participantId: null, token: null, syncs: [] }

    ws.addEventListener('message', (event) => {
      if (event.data === 'pong') return
      const msg = JSON.parse(event.data)
      if (msg.type === 'welcome') {
        client.participantId = msg.participantId
        client.token = msg.token
        client.last = msg.state
        resolve(client)
      } else if (msg.type === 'state') {
        client.last = msg.state
      } else if (msg.type === 'error' && msg.message === SYNC_REPLY && client.syncs.length > 0) {
        client.syncs.shift()()
        return
      } else if (msg.type === 'error') {
        client.error = msg.message
        // Recusado ainda no `join`: não vai haver `welcome`.
        if (!client.participantId) resolve(client)
      }
      client.states.push(msg)
    })

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'join', name, role, token, avatar }))
    })
    ws.addEventListener('error', reject)
    setTimeout(() => reject(new Error(`timeout ao conectar ${name}`)), 8000)
  })
}

const send = (client, msg) => client.ws.send(JSON.stringify(msg))
/** Age sobre a rodada que o cliente está vendo, como faz a interface. */
const act = (client, type, extra) => send(client, { type, round: client.last.round, ...extra })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** Limite para falhar em vez de travar; num servidor saudável nunca é atingido. */
const within = (promise, label, ms = 10_000) =>
  Promise.race([
    promise,
    wait(ms).then(() => {
      throw new Error(`tempo esgotado: ${label}`)
    }),
  ])

/**
 * Espera até que tudo o que estes clientes enviaram tenha sido processado e que
 * todos tenham recebido o resultado.
 *
 * Uma pausa fixa falharia numa máquina lenta e, ao verificar que algo *não*
 * aconteceu, passaria por engano. Aqui cada cliente manda um segundo `join`, que
 * o servidor recusa sem alterar nada. Como cada conexão preserva a ordem, a
 * resposta da primeira volta prova que as ações anteriores foram processadas; a
 * da segunda, que os estados enviados por causa delas já chegaram.
 */
async function sync(...clients) {
  for (let turn = 0; turn < 2; turn += 1) {
    await Promise.all(
      clients.map((client) => {
        const reply = new Promise((resolve) => client.syncs.push(resolve))
        send(client, { type: 'join', name: client.name, role: 'player' })
        return within(reply, `sync de ${client.name}`)
      }),
    )
  }
}

/** Fecha a conexão e espera que os outros fiquem sabendo. */
async function leave(client, ...others) {
  const closed = new Promise((resolve) => client.ws.addEventListener('close', resolve))
  client.ws.close()
  await within(closed, `saída de ${client.name}`)
  await sync(...others)
}
const find = (client, id) => client.last.participants.find((p) => p.id === id)

console.log(`Sala ${CODE} em ${BASE}\n`)

const alice = await connect('Alice')
const bob = await connect('Bob')
const carol = await connect('Carol', 'observer')
await sync(alice, bob, carol)

check(
  'a primeira pessoa a entrar é host',
  alice.last.participants.find((p) => p.id === alice.participantId)?.isHost,
)
check(
  'quem entra depois não é host',
  !bob.last.participants.find((p) => p.id === bob.participantId)?.isHost,
)
check('a sala tem 3 participantes', bob.last.participants.length === 3)

act(alice, 'vote', { value: '5' })
act(bob, 'vote', { value: '13' })
await sync(alice, bob, carol)

const beforeReveal = bob.last
check('a rodada ainda não está revelada', beforeReveal.revealed === false)
check('hasVoted é visível', beforeReveal.participants.filter((p) => p.hasVoted).length === 2)
check(
  'NENHUM voto é enviado antes do reveal',
  beforeReveal.participants.every((p) => p.vote === null),
)
check('não há estatísticas antes do reveal', beforeReveal.stats === null)
check(
  'o próprio voto também não volta do servidor',
  beforeReveal.participants.find((p) => p.id === bob.participantId)?.vote === null,
)

act(bob, 'reveal')
await sync(alice, bob, carol)
check('quem não é host não consegue revelar', bob.last.revealed === false)

act(alice, 'reveal')
await sync(alice, bob, carol)

const revealed = bob.last
check('o host consegue revelar', revealed.revealed === true)
check(
  'os votos aparecem depois do reveal',
  revealed.participants.find((p) => p.id === alice.participantId)?.vote === '5' &&
    revealed.participants.find((p) => p.id === bob.participantId)?.vote === '13',
)
check('média de 5 e 13 = 9', revealed.stats.average === 9)
check('mediana de 5 e 13 = 9', revealed.stats.median === 9)
check('não há consenso', revealed.stats.consensus === false)
check(
  'extremos identificados',
  revealed.stats.lowest.value === '5' && revealed.stats.highest.value === '13',
)
check(
  'o observador não conta como voto',
  revealed.stats.distribution.reduce((s, d) => s + d.count, 0) === 2,
)

act(alice, 'reset')
await sync(alice, bob, carol)
check(
  'a nova rodada limpa os votos',
  bob.last.participants.every((p) => !p.hasVoted && p.vote === null),
)
check('o contador de rodada avança', bob.last.round === 2)

act(bob, 'vote', { value: '99' })
await sync(alice, bob, carol)
check('cartas fora do baralho são rejeitadas', bob.error === 'Carta inválida.')

// Consenso
act(alice, 'vote', { value: '8' })
act(bob, 'vote', { value: '8' })
await sync(alice, bob, carol)
act(alice, 'reveal')
await sync(alice, bob, carol)
check('consenso detectado', bob.last.stats.consensus === true)

// Host sai -> transferência
await leave(alice, bob, carol)
check(
  'o host passa para quem ficou',
  bob.last.participants.find((p) => p.id === bob.participantId)?.isHost === true,
)
check(
  'quem saiu fica marcado como offline',
  bob.last.participants.find((p) => p.id === alice.participantId)?.connected === false,
)

bob.ws.close()
carol.ws.close()

/* --- Identidade ---------------------------------------------------- */
{
  const code = randomCode()
  const ana = await connect('Ana', 'player', { code })
  const beto = await connect('Beto', 'player', { code })
  act(ana, 'vote', { value: '5' })
  await sync(ana, beto)

  check(
    'o token de reconexão nunca aparece no estado da sala',
    typeof ana.token === 'string' && !JSON.stringify(beto.states).includes(ana.token),
  )

  const impostor = await connect('Impostor', 'player', { code, token: ana.participantId })
  check(
    'o id público de alguém não serve para assumir a identidade',
    impostor.participantId !== ana.participantId,
  )
  act(impostor, 'reveal')
  await sync(ana, beto, impostor)
  check(
    'o impostor não vira host nem renomeia ninguém',
    beto.last.revealed === false && find(beto, ana.participantId).name === 'Ana',
  )

  /* --- Reconexão do host --- */
  await leave(ana, beto, impostor)
  check('um substituto conduz enquanto o host está fora', find(beto, beto.participantId).isHost)
  const back = await connect('Ana', 'player', { code, token: ana.token })
  await sync(back, beto, impostor)
  check(
    'com o token, a identidade e o voto voltam',
    back.participantId === ana.participantId && find(back, ana.participantId).hasVoted,
  )
  check('o host recupera o cargo depois de uma oscilação', find(beto, ana.participantId).isHost)

  /* --- Rodadas e resultado --- */
  act(beto, 'vote', { value: '13' })
  await sync(back, beto, impostor)
  act(back, 'reveal')
  await sync(back, beto, impostor)
  send(beto, { type: 'setRole', role: 'observer' })
  await sync(back, beto, impostor)
  check(
    'virar observador depois do reveal não muda o resultado',
    back.last.stats.average === 9 && back.last.stats.distribution.length === 2,
  )

  act(back, 'reset')
  act(back, 'reset')
  await sync(back, beto, impostor)
  check('um reset duplicado avança só uma rodada', back.last.round === 2)
  send(back, { type: 'vote', value: '8', round: 1 })
  await sync(back, beto, impostor)
  check('um voto atrasado não conta na rodada seguinte', !find(back, ana.participantId).hasVoted)

  /* --- Mensagens inválidas --- */
  const invalid = [
    'null',
    '[]',
    '{',
    '{"type":"setStory"}',
    '{"type":"setStory","title":5}',
    '{"type":"setRole","role":"admin"}',
    '{"type":"reveal"}',
    '{"type":"desconhecida"}',
    JSON.stringify({ type: 'setStory', title: 'x'.repeat(5000) }),
  ]
  const errorsBefore = back.states.filter((m) => m.type === 'error').length
  for (const raw of invalid) back.ws.send(raw)
  await sync(back, beto, impostor)
  check(
    'toda mensagem fora do protocolo é recusada com erro',
    back.states.filter((m) => m.type === 'error').length - errorsBefore === invalid.length,
  )
  check('e a sala continua intacta', find(back, ana.participantId).role === 'player')

  for (const c of [beto, impostor, back]) c.ws.close()
}

/* --- Avatar --------------------------------------------------------- */
{
  const code = randomCode()
  const same = (got, shape, color) => got?.shape === shape && got?.color === color
  const avatarOf = (viewer, who) => find(viewer, who.participantId)?.avatar

  const ana = await connect('Ana', 'player', { code, avatar: { shape: 'cone', color: 'rosa' } })
  const beto = await connect('Beto', 'player', { code })
  await sync(ana, beto)
  check('o avatar escolhido chega aos outros', same(avatarOf(beto, ana), 'cone', 'rosa'))
  check('quem não escolheu fica no automático', same(avatarOf(ana, beto), null, null))

  act(ana, 'vote', { value: '5' })
  send(ana, { type: 'setAvatar', avatar: { shape: 'nuvem', color: 'azul' } })
  await sync(ana, beto)
  check('trocar o avatar atualiza a sala', same(avatarOf(beto, ana), 'nuvem', 'azul'))
  check(
    'sem mexer no voto nem no avatar dos outros',
    find(beto, ana.participantId).hasVoted && same(avatarOf(beto, beto), null, null),
  )

  send(ana, { type: 'setAvatar', avatar: { shape: '<svg>', color: 'verde', extra: 1 } })
  await sync(ana, beto)
  check(
    'o servidor só repassa formatos e cores que conhece',
    same(avatarOf(beto, ana), null, 'verde') && Object.keys(avatarOf(beto, ana)).length === 2,
  )

  await leave(ana, beto)
  const back = await connect('Ana', 'player', {
    code,
    token: ana.token,
    avatar: { shape: 'sino', color: 'areia' },
  })
  await sync(back, beto)
  check('o avatar trocado sem conexão vale ao voltar', same(avatarOf(beto, back), 'sino', 'areia'))

  for (const c of [beto, back]) c.ws.close()
}

/* --- Lotação -------------------------------------------------------- */
{
  const code = randomCode()
  const crowd = await Promise.all(
    Array.from({ length: 50 }, (_, i) => connect(`P${i}`, 'player', { code })),
  )
  const extra = await connect('Extra', 'player', { code })
  check(
    'a sala recusa o 51º participante',
    extra.participantId === null && extra.error === 'A sala está cheia.',
  )
  const again = await connect('P0', 'player', { code, token: crowd[0].token })
  check('mas quem já estava consegue reconectar', again.participantId === crowd[0].participantId)
  for (const c of [...crowd, again]) c.ws.close()
}

{
  const solo = await connect('Solo', 'player', { code: randomCode() })
  const closed = new Promise((r) => solo.ws.addEventListener('close', () => r(true)))
  solo.ws.close()
  check(
    'o servidor responde ao fechamento sem demora',
    await Promise.race([closed, wait(2_000).then(() => false)]),
  )
}

{
  const page = await fetch(`${BASE.replace(/^ws/, 'http')}/r/${CODE}`)
  const html = await page.text()
  check(
    'a página sai com CSP restrita ao próprio domínio',
    page.headers.get('content-security-policy')?.startsWith("default-src 'self'"),
  )
  check(
    'e não carrega nada de terceiros',
    !/<(?:script|link)[^>]+(?:src|href)="(?:https?:)?\/\//.test(html),
  )
}

const malformed = await fetch(`${BASE.replace(/^ws/, 'http')}/api/room/%E0%A4%A/ws`)
check('uma URL malformada devolve 400', malformed.status === 400)

/* --- Carências reais ------------------------------------------------ */
if (process.env.LENTO) {
  console.log('\nEsperando as carências (cerca de 2,5 min)...')

  const hostGone = async () => {
    const code = randomCode()
    const ana = await connect('Ana', 'player', { code })
    const beto = await connect('Beto', 'player', { code })
    ana.ws.close()
    await wait(33_000)
    const back = await connect('Ana', 'player', { code, token: ana.token })
    await sync(back, beto)
    check('depois da carência o cargo de host não volta', find(back, beto.participantId).isHost)
  }

  const voterGone = async () => {
    const code = randomCode()
    const ana = await connect('Ana', 'player', { code })
    const beto = await connect('Beto', 'player', { code })
    const caio = await connect('Caio', 'player', { code })
    act(ana, 'vote', { value: '5' })
    act(beto, 'vote', { value: '13' })
    await sync(ana, beto, caio)
    act(ana, 'reveal')
    await sync(ana, beto, caio)
    await leave(beto, ana)
    await leave(caio, ana)
    await wait(124_000)
    check('quem saiu sem votar é removido', !find(ana, caio.participantId))
    check(
      'quem votou permanece enquanto o resultado está na mesa',
      find(ana, beto.participantId)?.vote === '13' && ana.last.stats.average === 9,
    )
    act(ana, 'reset')
    await wait(2_000)
    check('e sai na rodada seguinte', !find(ana, beto.participantId))
  }

  const everyoneGone = async () => {
    const code = randomCode()
    const ana = await connect('Ana', 'player', { code })
    act(ana, 'vote', { value: '5' })
    await sync(ana)
    act(ana, 'reveal')
    await sync(ana)
    ana.ws.close()
    await wait(124_000)
    const nova = await connect('Nova', 'player', { code })
    check(
      'uma sala abandonada é apagada, mesmo com a rodada revelada',
      nova.last.participants.length === 1 && nova.last.revealed === false,
    )
  }

  await Promise.all([hostGone(), voterGone(), everyoneGone()])
}

console.log(`\n${failures === 0 ? 'Todos os testes passaram.' : `${failures} teste(s) falharam.`}`)
process.exit(failures === 0 ? 0 : 1)
