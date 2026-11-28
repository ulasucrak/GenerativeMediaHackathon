/** A word that can't be drawn must never break the round, the match or later rounds (mock mode). */
process.env.FAL_MOCK = "1";
process.env.MOCK_UNSUITABLE_WORDS = "yasak,yasak2";
process.env.REVEAL_INTERVAL_MS = "60000";

import { test } from "node:test";
import assert from "node:assert/strict";

const { RoundEngine } = await import("../src/server/round-engine");
const { RoomManager } = await import("../src/server/rooms");
const { DrawingJob } = await import("../src/server/drawing-job");

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

test("round engine swaps a word that can't be drawn and tells the owner", async () => {
  const log: string[] = [];
  const replaced: { ownerId: string; word: string; reason: string }[] = [];
  const e = new RoundEngine(
    "duel",
    [
      { ownerId: "a", word: "kaktüs", guesserIds: ["b"] },
      { ownerId: "b", word: "yasak", guesserIds: ["a"] },
    ],
    { onChange: () => {}, onLog: (l) => log.push(l), onScore: () => {}, onWordReplaced: (ownerId, word, reason) => replaced.push({ ownerId, word, reason }) },
  );
  await e.start();
  assert.equal(e.phase, "revealing", "the round goes on");
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].ownerId, "b");
  assert.equal(replaced[0].reason, "unsuitable");
  assert.notEqual(replaced[0].word, "yasak");
  // The swapped word is the one that has to be guessed now.
  const board = e.publicBoards()[1];
  assert.equal(board.revealedCount, 1);
  assert.equal(e.guess("a", board.id, replaced[0].word).correct, true);
  // Players only ever see a plain Turkish line, never the raw error.
  assert.ok(log.every((l) => !/LLM|JSON|Error|not suitable/i.test(l)), log.join(" | "));
  assert.ok(log.some((l) => l.includes("uygun değil")));
  e.dispose();
});

test("a pre-started job that already failed is handled the same way", async () => {
  const job = new DrawingJob("yasak", 5);
  await tick();
  assert.equal(job.errorKind, "unsuitable");
  const e = new RoundEngine(
    "duel",
    [
      { ownerId: "a", word: "kaktüs", guesserIds: ["b"] },
      { ownerId: "b", word: "yasak", guesserIds: ["a"], job },
    ],
    { onChange: () => {}, onLog: () => {}, onScore: () => {} },
  );
  await e.start();
  assert.equal(e.phase, "revealing");
  e.dispose();
});

test("lobby: an unsuitable pick is taken back and only that player is told; the next round is clean", async () => {
  const notes: { socketId: string; event: string; word: string }[] = [];
  const rooms = new RoomManager(
    () => {},
    (socketId, event, payload) => notes.push({ socketId, event, word: payload.word }),
  );
  const room = rooms.create("duel");
  const a = room.addPlayer("A", "sock-a")!;
  const b = room.addPlayer("B", "sock-b")!;
  room.pickWord(a.id, "kaktüs");
  room.pickWord(b.id, "yasak");
  await tick();
  assert.deepEqual(notes, [{ socketId: "sock-b", event: "round:wordRejected", word: "yasak" }]);
  assert.equal(room.toState().players.find((p) => p.id === b.id)!.hasPickedWord, false);
  assert.equal(room.canStart(), false, "the round can't start until B picks another word");

  room.pickWord(b.id, "gitar");
  await tick();
  assert.equal(room.canStart(), true);
  await room.startRound();
  await tick(400);
  const s = room.toState();
  assert.equal(s.phase, "revealing");
  assert.deepEqual(s.log, [], "nothing from the rejected word shows up in the round");
  room.engine?.dispose();
});

test("started before the planner answered: the round swaps the word, later rounds start clean", async () => {
  const notes: { event: string; word: string }[] = [];
  const rooms = new RoomManager(
    () => {},
    (_socketId, event, payload) => notes.push({ event, word: payload.word }),
  );
  const room = rooms.create("duel");
  const a = room.addPlayer("A", "sock-a")!;
  const b = room.addPlayer("B", "sock-b")!;
  room.pickWord(a.id, "kaktüs");
  room.pickWord(b.id, "yasak");
  await room.startRound(); // right away, before the pick could be rejected
  await tick(600);
  let s = room.toState();
  assert.equal(s.phase, "revealing", "round 1 is played with a swapped word");
  assert.equal(notes.filter((n) => n.event === "round:wordReplaced").length, 1);
  assert.ok(s.log.length > 0 && s.log.every((l) => !/LLM|JSON|Error/i.test(l)));

  // Finish round 1, start round 2: no message of round 1 is left.
  const target = s.boards.find((x) => x.guesserIds.includes(a.id))!;
  room.engine!.guess(a.id, target.id, notes.find((n) => n.event === "round:wordReplaced")!.word);
  assert.equal(room.toState().phase, "finished");
  room.engine!.dispose();
  room.engine = null;
  room.phase = "lobby";
  room.pickWord(a.id, "gemi");
  room.pickWord(b.id, "gitar");
  await tick();
  await room.startRound();
  await tick(400);
  s = room.toState();
  assert.equal(s.phase, "revealing");
  assert.deepEqual(s.log, []);
  (room.engine as { dispose(): void } | null)?.dispose();
});

test("match: a refused word does not cost the tur", async () => {
  const rooms = new RoomManager(() => {}, () => {});
  const room = rooms.create("match");
  const a = room.addPlayer("A", "sock-a")!;
  const b = room.addPlayer("B", "sock-b")!;
  room.startMatch();
  // skip the tur intro
  (room as unknown as { setMatchPhase: (p: string, ms: number | null) => void }).setMatchPhase("wordPick", null);
  room.phase = "picking";
  room.lockWord(a.id, "kaktüs");
  room.lockWord(b.id, "yasak"); // both locked -> the round starts at once
  await tick(700);
  const s = room.toState();
  assert.equal(s.match!.phase, "playing");
  assert.equal(s.phase, "revealing", "the tur is being played, not lost");
  assert.equal(s.match!.lastTur, null);
  room.engine?.dispose();
});

test("leaving a room frees the seat, hands the host role on and sends the other player back to the lobby", async () => {
  const rooms = new RoomManager(() => {}, () => {});
  const room = rooms.create("duel");
  const a = room.addPlayer("A", "sock-a")!;
  const b = room.addPlayer("B", "sock-b")!;
  room.pickWord(a.id, "kaktüs");
  room.pickWord(b.id, "gitar");
  await room.startRound();
  await tick(300);
  assert.equal(room.toState().phase, "revealing");

  assert.equal(room.removePlayer(a.id), false, "B is still there");
  const s = room.toState();
  assert.equal(s.phase, "lobby");
  assert.equal(s.hostId, b.id);
  assert.deepEqual(s.players.map((p) => p.name), ["B"]);
  assert.deepEqual(s.log, ["A odadan ayrıldı."]);
  // The seat is free again.
  assert.ok(room.addPlayer("C", "sock-c"));
  assert.equal(room.removePlayer(b.id), false);
  assert.equal(room.removePlayer([...room.players.keys()][0]), true, "empty now");
  rooms.remove(room.code);
  assert.equal(rooms.get(room.code), undefined);
});
