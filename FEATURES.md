# Scrum Planning Poker — Funcionalidades

Análise de PlanITpoker, ScrumPoker-Online e PlanningPokerOnline (jul/2026).

## Comparação dos 3 exemplos

|                   | PlanITpoker               | ScrumPoker-Online           | PlanningPokerOnline                         |
| ----------------- | ------------------------- | --------------------------- | ------------------------------------------- |
| Entrar sem conta  | Sim (quick play)          | Sim (anonymous sign-in)     | Sim                                         |
| Backlog / stories | Sim, com import CSV/XML   | Não (só votação)            | Sim, sidebar de issues                      |
| Baralhos          | Múltiplos                 | Fibonacci; custom com conta | Fibonacci, camiseta, custom                 |
| Estatísticas      | Gráficos + distribuição   | Média/mediana (premium)     | Resultados visuais                          |
| Integrações       | Jira                      | Nenhuma (deliberado)        | Jira, Linear, GitHub, Azure DevOps, CSV/URL |
| Timer             | —                         | Premium                     | —                                           |
| Histórico         | Sim (retry de stories)    | Não                         | Premium                                     |
| Modelo            | Free 7 users / US$ 20 mês | Free + ads / US$ 40 ano     | Free limitado / US$ 30 facilitador/mês      |
| i18n              | EN                        | 6 idiomas                   | EN                                          |

---

## MVP — o núcleo indispensável

### Salas

- Criar sala instantânea **sem cadastro** (fricção zero é o padrão dos três)
- URL/room ID compartilhável + QR code para entrar pelo celular
- Escolher nome de exibição ao entrar
- Sala persistente enquanto houver participantes; reentrar sem perder o estado

### Participantes

- Lista em tempo real de quem está online
- Papéis: **host/facilitador** vs **votante** vs **espectador** (PO/stakeholder
  que assiste sem votar)
- Indicador de quem já votou (sem revelar o valor)

### Votação

- Baralho de cartas: Fibonacci (0,1,2,3,5,8,13,21,34,?,☕)
- Voto **secreto** até a revelação — evita ancoragem, é a razão de existir da técnica
- Revelar todas as cartas ao mesmo tempo (ação do host)
- Nova rodada / reset para revotar a mesma story
- Alterar o voto antes da revelação

### Resultados

- Todas as cartas visíveis com o nome de quem votou
- Média, mediana, moda e distribuição dos votos
- Destaque do consenso ou da divergência (maior vs menor)
- Guardar a estimativa final da story (pode diferir do cálculo — decisão do host)

### Tempo real

- WebSockets: entradas/saídas, votos e revelação propagados na hora
- Reconexão automática sem perder o voto

---

## v2 — o que torna o app utilizável de verdade

### Backlog / stories

- Adicionar, editar, reordenar e excluir stories dentro da sala
- Story ativa em destaque; navegar para a próxima
- Import CSV (e Jira XML)
- Export CSV dos resultados
- Revotar stories já estimadas

### Baralhos e configuração

- Baralhos alternativos: camiseta (PP–GG), potências de 2, dias/horas, sequência linear
- Baralho personalizado (lista de valores definida pelo usuário)
- Configurações da sala: auto-revelar quando todos votarem, permitir mudar voto,
  quem pode revelar/limpar

### Sessão

- Timer por story (time-box de 3–5 min mantém a sessão focada)
- Histórico de sessões e retomar sessão anterior
- Contas de usuário: salas permanentes, room ID reutilizável, times salvos

### UX

- Responsivo / mobile-first para quem entra pelo celular
- Dark mode
- i18n (PT/EN no mínimo)

---

## Diferenciais opcionais

- Integrações: Jira, Linear, GitHub Issues, Azure DevOps (escrever a estimativa de volta)
- Modo assíncrono (votar sem estar todos ao mesmo tempo)
- Chat ou notas por story
- Emoji/reações e som ao revelar — o "feels like a game"
- Métricas de time: velocidade, tempo médio por estimativa, taxa de consenso
- Remover participante / moderação
- Salas privadas com senha

---

## Decisões de arquitetura implícitas

- **Tempo real**: WebSocket (Socket.IO / SignalR / native WS) — polling não serve
- **Estado da sala**: em memória + cache (Redis) para salas efêmeras; banco só
  para contas/histórico
- **Anônimo primeiro**: identidade do participante = sessão do navegador, não conta
- **Autoridade do servidor**: o servidor guarda os votos e só os envia no reveal;
  nunca mandar votos ao cliente antes disso (senão é trivial espiar no devtools)
