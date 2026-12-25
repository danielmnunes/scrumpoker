import { isValidRoomCode } from '../shared/protocol'

export { RoomDurableObject } from './room'

/**
 * O Worker é deliberadamente fino: só valida o código da sala e encaminha a
 * conexão para o Durable Object correspondente. Toda a lógica vive lá dentro.
 *
 * Tudo o que não seja `/api/*` é servido como asset estático (a SPA Svelte),
 * configurado em `wrangler.jsonc`.
 */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/health') {
      return Response.json({ ok: true })
    }

    // /api/room/:code/ws
    const match = /^\/api\/room\/([^/]+)\/ws$/.exec(url.pathname)
    if (match) {
      // Sem `decodeURIComponent`: códigos válidos são só letras e dígitos, e ele
      // lança exceção com sequências malformadas como `%E0%A4%A`.
      const code = match[1]!.toUpperCase()

      if (!isValidRoomCode(code)) {
        return new Response('Código de sala inválido', { status: 400 })
      }
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Esperado um upgrade para WebSocket', {
          status: 426,
        })
      }

      // `getByName` deriva sempre o mesmo Durable Object a partir do código,
      // então todo mundo com o mesmo link cai na mesma sala.
      const stub = env.ROOM.getByName(code)

      const forwarded = new URL(request.url)
      forwarded.searchParams.set('code', code)
      return stub.fetch(new Request(forwarded, request))
    }

    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>
