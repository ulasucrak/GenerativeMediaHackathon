/** Eğitim modu: one player, topic words from the curriculum, ASCII-typed Turkish letters accepted. */
process.env.FAL_MOCK = "1";
process.env.REVEAL_INTERVAL_MS = "60000";

import { test } from "node:test";
import assert from "node:assert/strict";

const { RoomManager } = await import("../src/server/rooms");
const { categoryById, EDU_CATEGORIES, foldTurkish } = await import("../src/shared/curriculum");

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const until = async (fn: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!fn() && Date.now() < end) await tick();
};

test("curriculum data is well-formed", () => {
  const ids = new Set<string>();
  for (const c of EDU_CATEGORIES) {
    assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
    ids.add(c.id);
    assert.ok(c.grades[0] >= 1 && c.grades[1] <= 8 && c.grades[0] <= c.grades[1], c.id);
    assert.ok(c.words.length >= 8, `${c.id} has too few words`);
    for (const [w, info] of c.words) {
      assert.equal(w, w.toLocaleLowerCase("tr"), `${w} should be lower case`);
      assert.ok(info.length > 5, `${w} needs an info line`);
    }
  }
  for (let g = 1; g <= 8; g++) assert.ok(EDU_CATEGORIES.some((c) => g >= c.grades[0] && g <= c.grades[1]), `grade ${g}`);
  assert.equal(foldTurkish("Zürafa Çığ Şöğüt"), "zurafa cig sogut");
});

test("edu room: single seat, topic word, lenient guess, next word prepared", async () => {
  const rooms = new RoomManager(() => {});
  const room = rooms.create("edu");
  const p = room.addPlayer("Ece", "s1")!;
  assert.equal(room.addPlayer("İkinci", "s2"), null, "single device: no second seat");
  assert.equal(room.canStart(), false, "needs a topic");
  room.setEdu(2, "canlilar-yapi");
  assert.equal(room.edu!.categoryId, null, "grade 2 can't pick a grade 5-8 topic");
  room.setEdu(2, "hayvanlar");
  assert.equal(room.toState().edu!.categoryId, "hayvanlar");
  await until(() => room.edu!.nextReady);
  assert.ok(room.edu!.nextReady, "first word prepared in the background");

  await room.startRound();
  await until(() => room.engine?.phase === "revealing");
  const words = categoryById("hayvanlar")!.words.map(([w]) => w);
  const board = room.engine!.publicBoards()[0];
  // Word isn't public during the round: find it by trying (mock mode), using the ASCII spelling.
  let hit = false;
  for (const w of words) {
    const r = room.engine!.guess(p.id, board.id, foldTurkish(w));
    if (r.correct) {
      hit = true;
      break;
    }
    if (r.rejected === "noGuessesLeft") break;
  }
  // With 2 guesses per step we can't try every word; just check the round ends cleanly when it does hit.
  if (hit) {
    assert.equal(room.engine!.phase, "finished");
    assert.equal(room.toState().winnerIds[0], p.id);
    assert.equal(room.edu!.solved, 1);
    const w = room.engine!.publicBoards()[0].word!;
    assert.ok(words.includes(w), "word comes from the chosen topic");
  }
  assert.equal(room.edu!.played, 1);
  room.setEdu(2, null);
  rooms.remove(room.code);
});

test("lenient boards accept ASCII spelling, normal boards don't", async () => {
  const { RoundEngine } = await import("../src/server/round-engine");
  const cb = { onChange: () => {}, onLog: () => {}, onScore: () => {} };
  const edu = new RoundEngine("party", [{ ownerId: "ai", word: "zürafa", guesserIds: ["a"], lenient: true }], cb, { guessesPerStep: 2 });
  await edu.start();
  const b = edu.publicBoards()[0];
  assert.equal(edu.guess("a", b.id, "ZURAFA").correct, true);
  assert.equal(edu.phase, "finished");
  assert.deepEqual(edu.winnerIds, ["a"]);
  edu.dispose();

  const duel = new RoundEngine("duel", [{ ownerId: "x", word: "zürafa", guesserIds: ["a"] }, { ownerId: "a", word: "kedi", guesserIds: ["x"] }], cb, { guessesPerStep: 2 });
  await duel.start();
  assert.equal(duel.guess("a", duel.publicBoards()[0].id, "zurafa").correct, false, "duel rules unchanged");
  duel.dispose();
});
