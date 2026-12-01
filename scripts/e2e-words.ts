/**
 * End-to-end check against a running server: plays duel (1 round) and match (BO3)
 * games with two socket clients and records, per board, the owner's word, the word
 * the server reveals at the end and the final drawing URL. Also tries an
 * unsuitable word in different moments of the game.
 *
 *   BASE=http://localhost:3400 SCENARIO=duel npx tsx scripts/e2e-words.ts
 */
import { io, type Socket } from "socket.io-client";
import type { RoomState } from "../src/shared/types";

const BASE = process.env.BASE ?? "http://localhost:3400";
const SCENARIO = process.env.SCENARIO ?? "duel";
const BAD = process.env.BAD_WORD ?? "porno";

type C = { s: Socket; id: string; name: string; state: RoomState | null; events: string[] };

function client(name: string): Promise<C> {
  return new Promise((res) => {
    const s = io(BASE, { transports: ["websocket"] });
    const c: C = { s, id: "", name, state: null, events: [] };
    s.on("room:state", (st: RoomState) => (c.state = st));
    s.on("room:error", (m: string) => c.events.push(`error: ${m}`));
    s.on("round:wordRejected", (p) => c.events.push(`rejected ${JSON.stringify(p)}`));
    s.on("round:wordReplaced", (p) => c.events.push(`replaced ${JSON.stringify(p)}`));
    s.on("connect", () => res(c));
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(pred: () => boolean, ms = 120000, what = "condition"): Promise<void> {
  const t = Date.now();
  while (!pred()) {
    if (Date.now() - t > ms) throw new Error(`timeout waiting for ${what}`);
    await sleep(200);
  }
}

function report(tag: string, a: C, b: C, words: Record<string, string | null>) {
  const st = a.state!;
  console.log(`\n=== ${tag} phase=${st.phase} match=${st.match?.phase ?? "-"} tur=${st.match?.turNo ?? "-"}`);
  for (const bd of st.boards) {
    const owner = bd.ownerId === a.id ? a.name : bd.ownerId === b.id ? b.name : bd.ownerId;
    const last = bd.stages.at(-1)?.imageUrl ?? "(no stage)";
    console.log(`  board of ${owner}: client word=${words[bd.ownerId] ?? "?"} | server word=${bd.word} | stages ${bd.revealedCount}/${bd.totalStages}`);
  }
  console.log(`  log: ${JSON.stringify(st.log)}`);
  console.log(`  A events: ${JSON.stringify(a.events)}  B events: ${JSON.stringify(b.events)}`);
}

async function setup(mode: "duel" | "match"): Promise<[C, C, string]> {
  const a = await client("Ayşe");
  const b = await client("Berk");
  const code: string = await new Promise((res) =>
    a.s.emit("room:create", { name: a.name, mode: "duel" }, (r: { ok: boolean; code: string; playerId: string }) => {
      a.id = r.playerId;
      res(r.code);
    }),
  );
  await new Promise<void>((res) => b.s.emit("room:join", { code, name: b.name }, (r: { playerId: string }) => ((b.id = r.playerId), res())));
  if (mode === "match") a.s.emit("room:settings", { winsNeeded: 2, stepSeconds: 5 });
  else a.s.emit("room:settings", { stepSeconds: 5 });
  await sleep(300);
  return [a, b, code];
}

/** Wait for the round to finish without guessing (all stages revealed). */
async function playOut(a: C) {
  await until(() => a.state?.phase === "revealing" || a.state?.phase === "finished", 90000, "revealing");
  await until(() => a.state?.phase === "finished", 120000, "finished");
}

async function duel(pickA: string, pickB: string, opts: { startDelay?: number } = {}) {
  const [a, b] = await setup("duel");
  const words: Record<string, string | null> = { [a.id]: pickA, [b.id]: pickB };
  a.s.emit("round:pickWord", { word: pickA });
  b.s.emit("round:pickWord", { word: pickB });
  await sleep(opts.startDelay ?? 300);
  a.s.emit("round:start");
  await sleep(1500);
  console.log(`after start: phase=${a.state?.phase} canStart players=${JSON.stringify(a.state?.players.map((p) => p.hasPickedWord))}`);
  if (a.state?.phase !== "generating" && a.state?.phase !== "revealing") {
    report("duel did not start", a, b, words);
    // The rejected player picks another word, like a real player would.
    await sleep(3000);
    report("after planner answer", a, b, words);
    return;
  }
  await playOut(a);
  report(`duel ${pickA} vs ${pickB}`, a, b, words);
  a.s.close();
  b.s.close();
}

async function match(turWords: [string, string][], lockDelayMs = 0) {
  const [a, b] = await setup("match");
  a.s.emit("round:start");
  for (let t = 0; t < turWords.length; t++) {
    await until(() => a.state?.match?.phase === "wordPick" || a.state?.match?.phase === "matchEnd", 30000, "wordPick");
    if (a.state?.match?.phase === "matchEnd") break;
    const [wa, wb] = turWords[t];
    const words: Record<string, string | null> = { [a.id]: wa, [b.id]: wb };
    a.s.emit("match:lock", { word: wa });
    await sleep(lockDelayMs);
    b.s.emit("match:lock", { word: wb });
    await sleep(1000);
    console.log(`tur ${t + 1} after lock: match=${a.state?.match?.phase} phase=${a.state?.phase} locked=${a.state?.match?.lockedIds.length}`);
    await until(() => a.state?.phase === "finished" || a.state?.match?.phase === "wordPick", 150000, "tur finished");
    report(`match tur ${t + 1}: ${wa} vs ${wb}`, a, b, words);
    a.events = [];
    b.events = [];
    await until(() => a.state?.match?.phase !== "playing", 30000, "tur end");
  }
  await sleep(500);
  console.log(`\nmatch end state: ${a.state?.match?.phase} wins=${JSON.stringify(a.state?.match?.wins)}`);
  a.s.close();
  b.s.close();
}

if (SCENARIO === "duel") await duel(process.env.WA ?? "bisiklet", process.env.WB ?? "zürafa");
else if (SCENARIO === "duel-bad") await duel(BAD, "şemsiye");
else if (SCENARIO === "duel-bad-race") await duel(BAD, "şemsiye", { startDelay: 0 });
else if (SCENARIO === "match") await match([["gitar", "kaplumbağa"], ["deniz feneri", "ananas"], ["kaktüs", "helikopter"]]);
else if (SCENARIO === "match-bad") await match([["gitar", "kaplumbağa"], [BAD, "ananas"], ["kaktüs", "helikopter"]]);
process.exit(0);
