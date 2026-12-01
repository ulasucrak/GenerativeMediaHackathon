/** When the drawing service is unavailable (e.g. fal balance exhausted) players keep their own word. */
process.env.FAL_MOCK = "1";
process.env.MOCK_SERVICE_DOWN_WORDS = "kapalı";
process.env.REVEAL_INTERVAL_MS = "60000";

import { test } from "node:test";
import assert from "node:assert/strict";

const { RoundEngine, SERVICE_DOWN_TEXT } = await import("../src/server/round-engine");
const { RoomManager } = await import("../src/server/rooms");
const { isServiceError } = await import("../src/server/fal");

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

test("fal errors that mean 'service unavailable' are recognised", () => {
  assert.equal(isServiceError(Object.assign(new Error("Forbidden"), { status: 403 })), true);
  assert.equal(isServiceError(new Error("User is locked. Reason: Exhausted balance.")), true);
  assert.equal(isServiceError(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } })), true);
  assert.equal(isServiceError(new Error("LLM did not return JSON: ...")), false);
  assert.equal(isServiceError(Object.assign(new Error("Unprocessable"), { status: 422 })), false);
});

test("round: a service failure ends the round with a plain message and never swaps the word", async () => {
  const log: string[] = [];
  const replaced: string[] = [];
  const e = new RoundEngine(
    "duel",
    [
      { ownerId: "a", word: "kaktüs", guesserIds: ["b"] },
      { ownerId: "b", word: "kapalı", guesserIds: ["a"] },
    ],
    { onChange: () => {}, onLog: (l) => log.push(l), onScore: () => {}, onWordReplaced: (_o, w) => replaced.push(w) },
  );
  await e.start();
  assert.equal(e.phase, "finished");
  assert.deepEqual(replaced, [], "the word is not swapped");
  assert.ok(log.includes(SERVICE_DOWN_TEXT), log.join(" | "));
  assert.equal(e.publicBoards()[1].word, "kapalı", "the player's own word is kept");
  e.dispose();
});

test("lobby: a service failure tells the player it's the service, not their word", async () => {
  const notes: { event: string; word: string; reason: string }[] = [];
  const rooms = new RoomManager(
    () => {},
    (_s, event, payload) => notes.push({ event, word: payload.word, reason: payload.reason }),
  );
  const room = rooms.create("duel");
  const a = room.addPlayer("A", "sock-a")!;
  room.addPlayer("B", "sock-b");
  room.pickWord(a.id, "kapalı");
  await tick();
  assert.deepEqual(notes, [{ event: "round:wordRejected", word: "kapalı", reason: "service" }]);
});
