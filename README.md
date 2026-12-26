# Scrum Poker

Planning poker em tempo real para times ágeis. Crie uma sala, compartilhe o link, estimem juntos.
Sem cadastro, sem banco de dados, e hospedável a custo zero.

## Stack

| Camada     | Escolha                        | Por quê                                                                                  |
| ---------- | ------------------------------ | ---------------------------------------------------------------------------------------- |
| Frontend   | Svelte 5 (runes) + Vite        | Runtime ~1,6 kB; o estado vem empurrado do servidor e as runes refletem isso diretamente |
| Servidor   | Cloudflare Workers             | Sobe em milissegundos — sem cold start visível para quem abre o link                     |
| Estado     | Durable Objects (SQLite)       | Uma sala = um objeto: sem races, sem Redis, sem coordenação entre instâncias             |
| Transporte | WebSockets com Hibernation API | Conexões abertas não custam duração enquanto ninguém fala                                |

Bundle do cliente: **~77 kB / 29 kB gzip**, mais ~29 kB de fonte.

## Rodando localmente

```bash
bun install
bun run dev          # http://localhost:5173
```

O plugin do Cloudflare para Vite roda o Worker e o Durable Object no mesmo
processo do dev server, então você não precisa de dois terminais.

Outros comandos:

```bash
bun run check        # svelte-check + tsc do Worker
bun run lint         # oxlint + eslint
bun run format       # oxfmt
bun run build        # compila cliente e Worker para dist/
bun run deploy       # build + wrangler deploy
```

### Testes

Testes de fumaça ponta a ponta contra um Worker de verdade (sem mocks):

```bash
bunx wrangler dev --port 8787   # em um terminal
bun run test                    # em outro
```

Cobrem o fluxo completo — entrar, votar, revelar, nova rodada — e a garantia
central: **nenhum voto sai do servidor antes do reveal**. Cobrem também
identidade, reconexão, mensagens inválidas e lotação. `LENTO=1 bun run test`
espera ainda as carências reais de host e participantes (cerca de 2,5 min).

O CI roda lint, tipos, build e estes testes em todo PR e antes de cada deploy.

## Como está organizado

```
shared/protocol.ts    Tipos e mensagens compartilhados entre cliente e servidor
worker/index.ts       Worker: valida o código e encaminha para o Durable Object
worker/room.ts        A sala. Estado, votos, estatísticas, host, hibernação
src/lib/session.svelte.ts   Cliente WebSocket com reconexão automática
src/components/       Home, Room, InvalidRoom, Crowd, Buddy, AvatarPicker,
                      AvatarDialog, Deck, Results
```

Para o sistema visual, veja [DESIGN.md](./DESIGN.md).

### A decisão que sustenta tudo

Os votos ficam **no servidor** até alguém revelar. O estado que o cliente recebe
inclui `hasVoted: true` mas `vote: null` — o valor só aparece depois do reveal.

Se em vez disso mandássemos os votos para todo mundo e os escondêssemos apenas
na UI, qualquer pessoa os veria no devtools, e planning poker sem voto secreto
não é planning poker: o objetivo é evitar que a primeira estimativa ancore as
demais. Está em `worker/room.ts`, no método `snapshot()`, e há um teste
protegendo isso.

### Outras notas de design

- **Hibernação.** Entre mensagens o Durable Object é descarregado da memória sem
  fechar as conexões. Por isso o estado vive em `ctx.storage` e não só em
  memória, e o `Map` de sessões é reconstruído no construtor a partir de
  `ctx.getWebSockets()`.
- **Keep-alive barato.** O cliente manda `"ping"` a cada 25 s. O runtime responde
  `"pong"` automaticamente sem acordar o objeto — mantém a conexão viva através
  de proxies sem custar duração.
- **Reconexão.** No `welcome` cada um recebe um token secreto, guardado no
  `sessionStorage`; ao reconectar com ele, o servidor devolve a mesma identidade
  e o voto que já estava lá. O `id` do participante é público e não serve para
  isso. Uma carta escolhida sem conexão é enviada quando ela voltar. Um F5 volta
  direto à sala; o formulário só reaparece para quem sai pelo logo.
- **Fantasmas.** Quem fecha a aba fica marcado como offline e é removido por um
  alarme depois de 2 minutos. Sala vazia libera o armazenamento.
- **Host.** É quem entrou primeiro. Se cair, quem está conectado há mais tempo
  conduz a sala; o titular recupera o cargo se voltar em até 30 s.
- **Resultado.** Votos e estatísticas são congelados no reveal: não mudam se
  alguém sair ou virar observador durante a discussão.
- **Avatar.** Formato e cor escolhidos ficam no `localStorage` e valem para todas
  as salas abertas naquele navegador. A sala só os recebe para mostrar aos outros
  e os esquece quando esvazia.
- **Limites.** Até 50 participantes por sala.
- **Privacidade.** Nada é carregado de terceiros, nem as fontes. A CSP em
  `public/_headers` impede que isso mude sem querer.
- **Prévia do link.** `og:image` em `index.html` precisa de endereço absoluto:
  atualize-o ao mudar de domínio.

## Deploy

```bash
bunx wrangler login
bun run deploy
```

Fica em `scrumpoker.<subdominio>.workers.dev`. O mesmo Worker serve a SPA
(assets estáticos) e a API — um único deploy.

### Custo

Cabe no plano gratuito dos Workers com folga: 100.000 requisições/dia, com as
mensagens WebSocket contadas em 20:1 (ou seja, ~2 milhões de mensagens/dia).
Uma sessão de estimativas gasta dezenas de mensagens por pessoa.

Um domínio próprio é o único custo real (~R$ 60/ano). Em `*.workers.dev` fica zero.

## O que ainda não faz

Veja [FEATURES.md](./FEATURES.md) para o plano completo. Fora deste MVP ficaram:
backlog de stories com import CSV, baralhos alternativos (camiseta, custom),
timer por rodada, contas de usuário e histórico de sessões.
