# DESIGN.md — Scrum Poker

## Overview

Interface dark-first construída sobre o sistema da Supabase: quase-preto como
tela, superfícies monocromáticas e um único acento verde reservado a estados
positivos ou ativos. A profundidade vem do contraste das bordas, não de sombras.

Dados técnicos — código da sala, valores das cartas, estatísticas — usam
monoespaçada, o que dá à mesa de estimativas o ar de um painel de dashboard em
vez de um jogo de tabuleiro.

Os tokens ficam em [`src/app.css`](./src/app.css) como custom properties.
Não existe modo claro.

## Colors

### Primary Palette

| Token                  | Hex       | Uso                                        |
| ---------------------- | --------- | ------------------------------------------ |
| `--color-brand`        | `#3ECF8E` | Acento único: CTA primário, estados ativos |
| `--color-brand-hover`  | `#4FDB9B` | Hover do botão primário                    |
| `--color-brand-active` | `#34B87D` | Botão primário pressionado                 |
| `--color-bg`           | `#1C1C1C` | Fundo da página, fundo de inputs           |
| `--color-surface`      | `#2E2E2E` | Cartas, painéis, botões secundários        |
| `--color-text`         | `#EDEDED` | Texto principal                            |
| `--color-border`       | `#333333` | Borda padrão                               |

### Neutral Palette

| Token              | Hex       | Uso                             |
| ------------------ | --------- | ------------------------------- |
| `--color-gray-900` | `#1C1C1C` | Fundo base; texto sobre o verde |
| `--color-gray-800` | `#2E2E2E` | Superfície de cartão            |
| `--color-gray-700` | `#333333` | Bordas, divisores               |
| `--color-gray-400` | `#999999` | Texto secundário, placeholders  |
| `--color-gray-100` | `#EDEDED` | Texto principal                 |

### Border Hierarchy

A elevação é comunicada por contraste de borda. Três níveis, do discreto ao
proeminente:

| Token                   | Hex       | Uso                                                     |
| ----------------------- | --------- | ------------------------------------------------------- |
| `--color-border-subtle` | `#242424` | Quase invisível: fundo de barras, divisões internas     |
| `--color-border`        | `#333333` | Padrão: painéis, cartas, cabeçalho, rodapé              |
| `--color-border-strong` | `#393939` | Proeminente: inputs, botões secundários, carta revelada |
| —                       | `#4A4A4A` | Apenas hover de controles secundários                   |

### Semantic Colors

| Token             | Hex       | Uso                                             |
| ----------------- | --------- | ----------------------------------------------- |
| `--color-success` | `#3ECF8E` | Conexão ativa, consenso                         |
| `--color-error`   | `#F77374` | Toast de erro, voto mais alto na divergência    |
| `--color-warning` | `#F4BD50` | Reconexão, host, voto mais baixo na divergência |

## Typography

| Papel   | Token            | Família         | Tamanho | Peso | Entrelinha |
| ------- | ---------------- | --------------- | ------- | ---- | ---------- |
| Display | `--text-display` | Inter           | 48px    | 700  | 1.1        |
| Heading | `--text-heading` | Inter           | 32px    | 600  | 1.2        |
| Body    | `--text-body`    | Inter           | 16px    | 400  | 1.6        |
| Small   | `--text-small`   | Inter           | 14px    | 400  | 1.5        |
| Code    | `--text-code`    | Source Code Pro | 14px    | 400  | 1.6        |

Famílias em `--font-sans` e `--font-mono`, servidas pelo próprio domínio a partir
de [`src/fonts.css`](./src/fonts.css), só com os subconjuntos latinos.

**Monoespaçada se aplica a:** código da sala, valores das cartas (baralho e
participantes), média/mediana/moda, contador de rodadas, badge de consenso.
Nunca a texto corrido.

## Spacing

| Token       | Valor | Uso                                  |
| ----------- | ----- | ------------------------------------ |
| `--space-1` | 4px   | Gaps de ícones e nomes               |
| `--space-2` | 8px   | Gap entre cartas, padding de listas  |
| `--space-4` | 16px  | Padding de botões, gaps do cabeçalho |
| `--space-6` | 24px  | Gaps de seção, padding de painéis    |
| `--space-8` | 32px  | Padding da mesa, margens de página   |

## Border Radius

| Token         | Valor | Uso                                |
| ------------- | ----- | ---------------------------------- |
| `--radius-sm` | 4px   | Badges, cartas decorativas, barras |
| `--radius-md` | 6px   | Botões, inputs, toast              |
| `--radius-lg` | 8px   | Cartas de jogo, painéis            |
| `--radius-xl` | 12px  | Cartão de entrada na sala          |

## Elevation

| Nível         | Valor                        | Uso                       |
| ------------- | ---------------------------- | ------------------------- |
| `--shadow-sm` | `0 1px 3px rgba(0,0,0,0.3)`  | Reservado                 |
| `--shadow-md` | `0 4px 16px rgba(0,0,0,0.4)` | Toast de erro             |
| `--shadow-lg` | `0 8px 32px rgba(0,0,0,0.5)` | Cartão de entrada na sala |

Sombras **só** em elementos que flutuam sobre o conteúdo. Tudo que está no fluxo
— painéis, cartas, cabeçalho — usa borda.

## Components

### Button

Três variantes, altura ~34px, `--radius-md`, texto 14px.

- `.btn-primary` — fundo verde, texto `#1C1C1C`, peso 600. Uma só por tela.
- `.btn-default` — fundo `--color-surface`, borda `--color-border-strong`.
  O hover altera apenas a borda para `#4A4A4A`.
- `.btn-ghost` — transparente, borda `--color-border`, texto secundário.
- `.btn-sm` — variante compacta (4px 10px, 13px).

### Input

Fundo `--color-bg` (mais escuro que a superfície ao redor), borda
`--color-border-strong`, `--radius-md`. No foco a borda passa a verde — sem
glow, sem box-shadow.

### Panel

`.panel` — fundo `--color-surface`, borda `--color-border`, `--radius-lg`.
Base da mesa de estimativas e do painel de resultados.

### Carta de participante

62×88px, `--radius-lg`, flip 3D em `rotateY` com delay escalonado de 55 ms por
posição.

- Sem votar: superfície com borda padrão e reticências cinzas.
- Votou: borda verde e um anel verde — estado ativo, sem revelar o valor.
- Revelada: face de trás com borda `--color-border-strong` e o valor em mono.
- Extremos: borda e valor em `warning` (mais baixo) ou `error` (mais alto).

### Baralho

52×74px, `--radius-lg`, mono 18px. O hover levanta 6px e reforça a borda; a
carta selecionada preenche de verde com texto escuro e levanta 12px.

### Cabeçalho da sala

48px de altura, borda inferior. Logo, divisor de 1px, código em mono e indicador
de conexão (ponto de 6px: verde conectado, `warning` reconectando). Até 520px
ficam o ícone, o código, o ponto e rótulos curtos nos botões.

### Painel de resultados

Barras verticais sobre fundo `--color-bg` com borda `--color-border-subtle`; a
barra mais votada preenche de verde, as demais em `--color-border-strong`.
Métricas em grade de 4 com valores em mono 20px.

### Toast

Fixo na parte de baixo, logo acima do baralho para não cobrir as cartas.
Superfície com borda e texto em `--color-error`, `--shadow-md`. Some sozinho
depois de 6 s.

## Do's and Don'ts

### Do

- Manter contraste de pelo menos 4,5:1 em texto pequeno, medido sobre
  `--color-surface` (o pior caso)
- Dizer também em texto (`.visually-hidden`) o que só a cor ou um ícone mostra
- Usar o verde apenas para estados positivos ou ativos: CTA primário, carta
  selecionada, quem já votou, consenso, conexão estabelecida
- Comunicar profundidade pelo contraste das bordas, subindo na hierarquia
  `subtle → padrão → strong`
- Usar monoespaçada em todos os dados técnicos e numéricos
- No hover de controles secundários, alterar a borda e deixar o fundo quieto
- Manter uma única ação primária por tela

### Don't

- Não usar o verde em ações destrutivas nem para sinalizar divergência — essa é
  a leitura de `error` e `warning`
- Não clarear nenhum fundo acima de `#2E2E2E`
- Não aplicar sombras a elementos no fluxo
- Não adicionar glow ou anel de foco colorido em inputs — a borda verde basta
- Não usar fontes serifadas
- Não introduzir modo claro
