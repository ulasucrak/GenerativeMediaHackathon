/** Guess budget + joker rules on the round engine (mock mode, no fal calls). */
process.env.FAL_MOCK = "1";
process.env.REVEAL_INTERVAL_MS = "60000"; // keep the round on step 1 during the test

import { test } from "node:test";
import assert from "node:assert/strict";

const { RoundEngine } = await import("../src/server/round-engine");

async function duel() {
  const e = new RoundEngine(
    "duel",
    [
      { ownerId: "a", word: "kaktüs", guesserIds: ["b"] },
      { ownerId: "b", word: "deniz feneri", guesserIds: ["a"] },
    ],
    { onChange: () => {}, onLog: () => {}, onScore: () => {} },
  );
  await e.start();
  const [boardA, boardB] = e.publicBoards();
  return { e, guessForA: boardB.id, guessForB: boardA.id };
}

test("one guess per drawing step", async () => {
  const { e, guessForA } = await duel();
  assert.deepEqual(e.guessBudget("a"), { left: 1, max: 1 });
  const r1 = e.guess("a", guessForA, "araba");
  assert.equal(r1.correct, false);
  assert.equal(r1.guessesLeft, 0);
  const r2 = e.guess("a", guessForA, "deniz feneri");
  assert.equal(r2.rejected, "noGuessesLeft");
  assert.equal(r2.correct, false);
  e.dispose();
});

test("Çift tahmin gives one extra guess on the current step only", async () => {
  const { e, guessForA } = await duel();
  e.guess("a", guessForA, "araba");
  await e.useJoker("a", guessForA, "doubleGuess");
  assert.equal(e.jokers("a").doubleGuess, "used");
  assert.deepEqual(e.guessBudget("a"), { left: 1, max: 2 });
  const r = e.guess("a", guessForA, "Deniz Feneri!");
  assert.equal(r.correct, true);
  assert.equal(e.phase, "finished");
  assert.deepEqual(e.winnerIds, ["a"]);
  e.dispose();
});

test("jokers can be used once; audio hint works in mock mode", async () => {
  const { e, guessForA } = await duel();
  await e.useJoker("a", guessForA, "audioHint");
  assert.equal(e.jokers("a").audioHint, "used");
  const hint = e.publicBoards().find((b) => b.id === guessForA)!.hintText;
  assert.ok(hint && hint.length > 0);
  await e.useJoker("a", guessForA, "audioHint"); // second use ignored
  assert.equal(e.jokers("a").audioHint, "used");
  e.dispose();
});

test("players can't guess their own board", async () => {
  const { e, guessForB } = await duel();
  assert.equal(e.guess("a", guessForB, "kaktüs").rejected, "notYourBoard");
  e.dispose();
});

test("+5 saniye pushes the next reveal back by 5 seconds, once", async () => {
  const { e, guessForA } = await duel();
  const before = e.nextRevealAt!;
  await e.useJoker("a", guessForA, "extraTime");
  assert.equal(e.nextRevealAt! - before, 5000);
  assert.equal(e.jokers("a").extraTime, "used");
  await e.useJoker("a", guessForA, "extraTime");
  assert.equal(e.nextRevealAt! - before, 5000);
  e.dispose();
});

test("settings: guesses per step and jokers off", async () => {
  const e = new RoundEngine(
    "duel",
    [
      { ownerId: "a", word: "kaktüs", guesserIds: ["b"] },
      { ownerId: "b", word: "gitar", guesserIds: ["a"] },
    ],
    { onChange: () => {}, onLog: () => {}, onScore: () => {} },
    { guessesPerStep: 2, jokers: false, stages: 3, stepSeconds: 20 },
  );
  await e.start();
  assert.deepEqual(e.guessBudget("a"), { left: 2, max: 2 });
  assert.equal(e.jokers("a").doubleGuess, "off");
  assert.equal(e.publicBoards()[0].totalStages, 3);
  assert.ok(e.nextRevealAt! - Date.now() > 15000);
  e.dispose();
});

test("wrong guesses get a hot/cold rating compared with the player's previous guess", async () => {
  const e = new RoundEngine(
    "duel",
    [
      { ownerId: "a", word: "kaktüs", guesserIds: ["b"] },
      { ownerId: "b", word: "deniz feneri", guesserIds: ["a"] },
    ],
    { onChange: () => {}, onLog: () => {}, onScore: () => {} },
    { guessesPerStep: 3 },
  );
  await e.start();
  const target = e.publicBoards()[1].id;
  const rated = () => new Promise((r) => setTimeout(r, 20));
  // Mock rating = shared letter pairs with "deniz feneri".
  e.guess("a", target, "araba");
  await rated();
  e.guess("a", target, "deniz");
  await rated();
  e.guess("a", target, "zebra");
  await rated();
  const [g1, g2, g3] = e.publicBoards()[1].guesses;
  assert.equal(typeof g1.heat, "number");
  assert.equal(g1.trend, undefined, "nothing to compare the first guess with");
  assert.ok(g2.heat! > g1.heat!);
  assert.equal(g2.trend, "warmer");
  assert.equal(g3.trend, "colder");
  e.dispose();
});

test("boards do not give away the length of the word", async () => {
  const { e } = await duel();
  for (const b of e.publicBoards()) {
    assert.equal(b.word, undefined);
    assert.ok(!("wordPattern" in b));
  }
  e.dispose();
});
