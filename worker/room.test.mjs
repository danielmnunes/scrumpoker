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
 */

import WebSocket from "ws";

const BASE = process.env.BASE_URL ?? "ws://127.0.0.1:8787";
// Mesmo alfabeto do servidor — sem 0/1/I/L/O, que são rejeitados de propósito.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE = Array.from(
  { length: 6 },
  () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)],
).join("");

let failures = 0;

function check(label, condition) {
  const ok = Boolean(condition);
  if (!ok) failures += 1;
  console.log(`${ok ? "  ok" : "FAIL"}  ${label}`);
}

function connect(name, role = "player") {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE}/api/room/${CODE}/ws`);
    const client = { ws, name, states: [], last: null, participantId: null };

    ws.addEventListener("message", (event) => {
      if (event.data === "pong") return;
      const msg = JSON.parse(event.data);
      if (msg.type === "welcome") {
        client.participantId = msg.participantId;
        client.last = msg.state;
        resolve(client);
      } else if (msg.type === "state") {
        client.last = msg.state;
      } else if (msg.type === "error") {
        client.error = msg.message;
      }
      client.states.push(msg);
    });

    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ type: "join", name, role }));
    });
    ws.addEventListener("error", reject);
    setTimeout(() => reject(new Error(`timeout ao conectar ${name}`)), 8000);
  });
}

const send = (client, msg) => client.ws.send(JSON.stringify(msg));
const settle = () => new Promise((r) => setTimeout(r, 250));

console.log(`Sala ${CODE} em ${BASE}\n`);

const alice = await connect("Alice");
const bob = await connect("Bob");
const carol = await connect("Carol", "observer");
await settle();

check(
  "a primeira pessoa a entrar é host",
  alice.last.participants.find((p) => p.id === alice.participantId)?.isHost,
);
check(
  "quem entra depois não é host",
  !bob.last.participants.find((p) => p.id === bob.participantId)?.isHost,
);
check("a sala tem 3 participantes", bob.last.participants.length === 3);

send(alice, { type: "vote", value: "5" });
send(bob, { type: "vote", value: "13" });
await settle();

const beforeReveal = bob.last;
check("a rodada ainda não está revelada", beforeReveal.revealed === false);
check(
  "hasVoted é visível",
  beforeReveal.participants.filter((p) => p.hasVoted).length === 2,
);
check(
  "NENHUM voto é enviado antes do reveal",
  beforeReveal.participants.every((p) => p.vote === null),
);
check("não há estatísticas antes do reveal", beforeReveal.stats === null);
check(
  "o próprio voto também não volta do servidor",
  beforeReveal.participants.find((p) => p.id === bob.participantId)?.vote ===
    null,
);

send(bob, { type: "reveal" });
await settle();
check("quem não é host não consegue revelar", bob.last.revealed === false);

send(alice, { type: "reveal" });
await settle();

const revealed = bob.last;
check("o host consegue revelar", revealed.revealed === true);
check(
  "os votos aparecem depois do reveal",
  revealed.participants.find((p) => p.id === alice.participantId)?.vote ===
    "5" &&
    revealed.participants.find((p) => p.id === bob.participantId)?.vote ===
      "13",
);
check("média de 5 e 13 = 9", revealed.stats.average === 9);
check("mediana de 5 e 13 = 9", revealed.stats.median === 9);
check("não há consenso", revealed.stats.consensus === false);
check(
  "extremos identificados",
  revealed.stats.lowest.value === "5" && revealed.stats.highest.value === "13",
);
check(
  "o observador não conta como voto",
  revealed.stats.distribution.reduce((s, d) => s + d.count, 0) === 2,
);

send(alice, { type: "reset" });
await settle();
check(
  "a nova rodada limpa os votos",
  bob.last.participants.every((p) => !p.hasVoted && p.vote === null),
);
check("o contador de rodada avança", bob.last.round === 2);

send(bob, { type: "vote", value: "99" });
await settle();
check("cartas fora do baralho são rejeitadas", bob.error === "Carta inválida.");

// Consenso
send(alice, { type: "vote", value: "8" });
send(bob, { type: "vote", value: "8" });
await settle();
send(alice, { type: "reveal" });
await settle();
check("consenso detectado", bob.last.stats.consensus === true);

// Host sai -> transferência
alice.ws.close();
await settle();
check(
  "o host passa para quem ficou",
  bob.last.participants.find((p) => p.id === bob.participantId)?.isHost ===
    true,
);
check(
  "quem saiu fica marcado como offline",
  bob.last.participants.find((p) => p.id === alice.participantId)?.connected ===
    false,
);

bob.ws.close();
carol.ws.close();

console.log(
  `\n${failures === 0 ? "Todos os testes passaram." : `${failures} teste(s) falharam.`}`,
);
process.exit(failures === 0 ? 0 : 1);
