/**
 * İki bot oyuncuyla soket üzerinden tam bir BO3 maçı oynatır.
 *   npm run sim -- [url]          (varsayılan http://localhost:3000)
 * Hızlı deneme için sunucuyu TIMING_SCALE=0.1 MOCK_STAGE_MS=100 ile başlat.
 */
import { io, type Socket } from "socket.io-client";
import type { ChatMessage, ClientToServer, RoomState, ServerToClient } from "../shared/protocol.ts";

const URL = process.argv[2] ?? "http://localhost:3000";
type C = Socket<ServerToClient, ClientToServer>;

function bot(name: string) {
  const socket: C = io(URL, { transports: ["websocket"] });
  const bot = { name, socket, state: null as RoomState | null, word: null as string | null, chats: [] as ChatMessage[], id: "" };
  socket.on("room:state", (s) => (bot.state = s));
  socket.on("word:mine", (p) => (bot.word = p.word));
  socket.on("chat:message", (m) => bot.chats.push(m));
  return bot;
}

const call = <T>(fn: (ack: (r: any) => void) => void) =>
  new Promise<T>((resolve, reject) => fn((r) => (r.ok ? resolve(r) : reject(new Error(r.error)))));

const until = async (pred: () => boolean, label: string, ms = 60_000) => {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error(`zaman aşımı: ${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

const a = bot("Ayşe");
const b = bot("Bora");
const { code, playerId } = await call<{ code: string; playerId: string }>((ack) => a.socket.emit("room:create", { name: a.name }, ack));
a.id = playerId;
b.id = (await call<{ playerId: string }>((ack) => b.socket.emit("room:join", { code, name: b.name }, ack))).playerId;
console.log(`oda ${code}: ${a.name} + ${b.name}`);
await call((ack) => a.socket.emit("room:settings", { guessSeconds: 2, pickSeconds: 10, roundsPerTur: 3 }, ack));
await call((ack) => a.socket.emit("match:start", ack));

const words = [["sinema", "cyborg"], ["kahve", "robot"], ["kale", "gitar"]];
for (let tur = 1; ; tur++) {
  await until(() => a.state?.phase === "wordPick" || a.state?.phase === "matchEnd", `tur ${tur} kelime seçimi`);
  if (a.state!.phase === "matchEnd") break;
  const [wa, wb] = words[(tur - 1) % words.length];
  await call((ack) => a.socket.emit("word:lock", { word: wa }, ack));
  await call((ack) => b.socket.emit("word:lock", { word: wb }, ack));

  // Tur 1'de Ayşe round 2'de bilir; tur 2'de kimse bilemez; sonra Ayşe yine bilir
  const solveRound = tur === 2 ? Infinity : 2;
  for (;;) {
    await until(() => a.state?.phase === "guessing" || a.state?.phase === "turEnd", `tur ${tur} tahmin`);
    const s = a.state!;
    if (s.phase === "turEnd") break;
    const t0 = Date.now() - (s.serverNow - s.phaseStartedAt);
    console.log(`  tur ${tur} round ${s.roundNo}: ${s.panels.map((p) => p.pattern).join(" | ")}`);
    await call((ack) => b.socket.emit("guess:send", { text: "tiyatro" }, ack));
    if (s.roundNo >= solveRound) {
      await new Promise((r) => setTimeout(r, 400));
      await call((ack) => a.socket.emit("guess:send", { text: wb.toUpperCase() }, ack));
    }
    await until(() => a.state!.roundNo !== s.roundNo || a.state!.phase === "turEnd", `round ${s.roundNo} sonu`);
    void t0;
  }
  const end = a.state!;
  const winner = end.players.find((p) => p.id === end.lastTur?.winnerId);
  console.log(`  → Tur ${tur} bitti: ${winner ? winner.name + " kazandı" : "berabere"} · skor ${end.players.map((p) => `${p.name} ${p.wins}`).join(" - ")}`);
}

const fin = a.state!;
const champ = fin.players.find((p) => p.id === fin.matchWinnerId);
const temps = b.chats.filter((m) => m.temperature).map((m) => m.temperature);
const leaked = a.chats.filter((m) => m.temperature && m.playerId === b.id);
console.log(`MAÇ SONU: ${champ?.name ?? "berabere"} · Bora'nın sıcaklıkları: ${temps.join(", ")} · sızıntı: ${leaked.length}`);
if (!champ || leaked.length) process.exitCode = 1;
a.socket.close();
b.socket.close();
