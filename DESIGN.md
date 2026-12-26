# DESIGN.md — Scrum Poker

## Overview

A sala é uma cena: céu, gramado e a turma. Cada pessoa é um personagem que
pensa, vota e levanta a carta, e é olhando para eles que se entende em que pé
está a rodada. No reveal a turma se ordena do menor para o maior voto, de modo
que a distância entre as opiniões vira distância na tela.

O desenho é claro e chapado, como recorte de papel. As cores vivas pertencem às
pessoas; a interface fica em azul-marinho e branco para não disputar atenção.

Os tokens ficam em [`src/app.css`](./src/app.css) como custom properties. As
cores e silhuetas dos personagens ficam em [`src/lib/looks.ts`](./src/lib/looks.ts).
Não existe modo escuro.

## Colors

### Cena e interface

| Token                   | Hex       | Uso                                                     |
| ----------------------- | --------- | ------------------------------------------------------- |
| `--color-bg`            | `#CFE8F5` | Céu: fundo da página                                    |
| `--color-ground`        | `#8FD19E` | Chão: faixa de ações, rodapé da home, cartão de entrada |
| `--color-surface`       | `#FFFFFF` | Cartas, baralho, resultado, inputs                      |
| `--color-text`          | `#1C2350` | Texto, traços do rosto, verso das cartas                |
| `--color-text-muted`    | `#4C5A80` | Texto secundário sobre céu ou branco, nunca sobre chão  |
| `--color-brand`         | `#1C2350` | Botão primário, carta escolhida, foco                   |
| `--color-on-brand`      | `#FFFFFF` | Texto sobre `--color-brand`                             |
| `--color-border`        | `#B4D3E4` | Borda das cartas do baralho e do botão discreto         |
| `--color-border-strong` | `#86AEC5` | Inputs e botão secundário                               |

### Semânticas

| Token             | Hex       | Uso                                |
| ----------------- | --------- | ---------------------------------- |
| `--color-success` | `#13805A` | Conexão ativa                      |
| `--color-warning` | `#8F5200` | Reconexão                          |
| `--color-error`   | `#B8263F` | Aviso de erro                      |
| `--color-low`     | `#FFB020` | Contorno da carta de menor voto    |
| `--color-high`    | `#E2405A` | Contorno da carta de maior voto    |

### Personagens

Oito cores e seis formatos: arco, pílula, sino, bloco, cone e nuvem. Cada pessoa
escolhe os seus, juntos ou só um deles. O que ela não escolher, `assignLooks()`
deriva do id, e não da posição na lista: todos os navegadores chegam ao mesmo
resultado, e quando alguém sai quase ninguém muda de cor.

Cores podem se repetir. Elas servem só para reconhecer, nunca para significar, e
evitar a coincidência faria a escolha de um mudar o avatar de outro.

Um formato novo precisa ter os pés em y=120, ser largo o bastante para os olhos
(x de 28 a 72 na altura deles) e tê-los acima da carta, que começa em y=75.

## Typography

Fredoka em tudo, servida pelo próprio domínio a partir de
[`src/fonts.css`](./src/fonts.css), só com o subconjunto latino.

| Papel                 | Tamanho            | Peso |
| --------------------- | ------------------ | ---- |
| Título da home        | 44 a 72px          | 600  |
| Story                 | 34px (24 celular)  | 600  |
| Números do resultado  | 36px (26 celular)  | 600  |
| Cartas do baralho     | 28px (20 celular)  | 600  |
| Nome das pessoas      | 17px (14 celular)  | 500  |
| Corpo                 | 16px               | 400  |
| Apoio                 | 14px               | 400  |

## Spacing, radius e elevação

- Espaços: `--space-1` 4px, `--space-2` 8px, `--space-4` 16px, `--space-6` 24px,
  `--space-8` 32px.
- Raios: `--radius-sm` 8px, `--radius-md` 14px, `--radius-lg` 16px (cartas),
  `--radius-xl` 28px (resultado, entrada). Ação principal é uma pílula.
- `--shadow-md` é a única sombra e só o aviso de erro a usa. Todo o resto é
  chapado: quem separa os planos é a cor.

## Components

### Buddy

O personagem, em um viewBox de 100×120 com os pés em y=120. É só desenho
(`aria-hidden`): quem o usa diz em texto o que a cena mostra.

| Humor      | Quando                         | Rosto                      |
| ---------- | ------------------------------ | -------------------------- |
| `thinking` | Ainda não votou                | Olha para cima             |
| `happy`    | Votou                          | Olha para a frente e sorri |
| `idle`     | Cartas reveladas, sem voto     | Boca reta                  |
| `away`     | Desconectado                   | Olhos fechados, esmaecido  |

A carta fica na mão, ao lado, para não tapar o rosto: azul quando virada, branca
com o valor quando revelada, com contorno `low` ou `high` nos extremos.

### Crowd

A turma sempre termina na linha do chão. A largura de cada um acompanha a tela
(116 a 176px) e cai para 84px a partir de dez pessoas; no celular, 76 e 56px.
Nomes usam até duas linhas antes de cortar, e o `title` mostra o nome inteiro.

O próprio personagem é um botão, marcado com um lápis, que abre o seletor.

### Seletor de avatar

Uma linha de formatos, já na cor atual, e uma de cores. A opção marcada tem borda
`--color-brand`. São radios nativos, com o nome de cada opção em texto. Aparece no
cartão de entrada e, dentro da sala, em um `<dialog>` com o personagem em cima.
Cada clique vale na hora, para a sala inteira.

### Resultado

Cartão branco no céu com média, mediana e mais votado. Havendo divergência, diz
quem explica primeiro: as pessoas do menor e do maior voto. No consenso, tudo
isso dá lugar a "Todo mundo no 5!".

### Baralho

Faixa branca abaixo do chão, presa ao rodapé enquanto se vota. Depois do reveal
ela se solta, para não cobrir a cena. A carta escolhida fica azul e sobe 12px.

### Entrada

O personagem fica sem cor até a pessoa escolher uma: a automática só é definida
quando ela entra. Pensa até o nome ser digitado, e só segura uma carta se for votar.

### Aviso de erro

Flutua acima do baralho, para não cobrir as cartas, e some sozinho em 6 s.

## Do's and Don'ts

### Do

- Manter contraste de pelo menos 4,5:1 em texto pequeno
- Dizer também em texto (`.visually-hidden`) o que o rosto, a carta ou a cor mostram
- Manter uma única ação primária por tela
- Fazer os personagens pisarem em alguma coisa: chão ou borda do cartão

### Don't

- Não usar as cores dos personagens em botões, estados ou gráficos
- Não usar `--color-text-muted` sobre `--color-ground`: o contraste não chega lá
- Não usar `--color-low` nem `--color-high` como cor de texto
- Não dar expressão triste ou de bronca a quem não votou ou divergiu
- Não acrescentar sombras a elementos no fluxo
