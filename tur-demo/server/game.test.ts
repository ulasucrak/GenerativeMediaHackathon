/**
 * Durum makinesi testi: soket olmadan, hızlandırılmış zamanla tam maç oynatır.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatMessage, RoomState } from "../shared/protocol.ts";

process.env.TIMING_SCALE = "0.01";
process.env.MOCK_STAGE_MS = "20";
const { Room } = await import("./game.ts");
const { mockAi } = await import("./ai/mock.ts");

function setup() {
  const states: RoomState[] = [];
  const chats: { msg: ChatMessage; onlyTo?: string }[] = [];
  const mine = new Map<string, string | null>();
  const room = new Room("TEST", mockAi, {
    state: (s) => states.push(s),
    chat: (msg, onlyTo) => chats.push({ msg, onlyTo }),
    mine: (id, w) => mine.set(id, w),
  });
  const a = room.join("Ayşe");
  const b = room.join("Bora");
  room.attachSocket(a.id, "s1");
  room.attachSocket(b.id, "s2");
  room.updateSettings(a.id, { guessSeconds: 1, pickSeconds: 5 });
  const last = () => states[states.length - 1];
  const waitFor = async (pred: (s: RoomState) => boolean, ms = 3000) => {
    const end = Date.now() + ms;
    while (!pred(last())) {
      if (Date.now() > end) throw new Error(`beklenen durum gelmedi, son faz: ${last().phase} (tur ${last().turNo}, round ${last().roundNo})`);
      await new Promise((r) => setTimeout(r, 5));
    }
    return last();
  };
  return { room, a, b, states, chats, mine, last, waitFor };
}

test("yalnızca host başlatır, en az 2 bağlı oyuncu gerekir", () => {
  const { room, b } = setup();
  assert.throws(() => room.startMatch(b.id), /oda sahibi/);
});

test("BO3: doğru tahmin turu bitirir, 2 tur alan maçı kazanır", async () => {
  const { room, a, b, waitFor, chats, mine } = setup();
  room.startMatch(a.id);

  for (let tur = 1; tur <= 2; tur++) {
    await waitFor((s) => s.phase === "wordPick" && s.turNo === tur);
    room.lockWord(a.id, "sinema");
    room.lockWord(b.id, "Deniz Feneri");
    assert.equal(mine.get(b.id), "deniz feneri");

    const s = await waitFor((s) => s.phase === "guessing");
    assert.equal(s.roundNo, 1);
    assert.equal(s.panels.length, 2);
    assert.ok(s.panels.every((p) => p.imageUrl?.startsWith("data:image/svg")), "iki görsel de aynı anda açılmalı");
    assert.equal(s.panels.find((p) => p.ownerId === b.id)!.pattern, "_ _ _ _ _   _ _ _ _ _ _");

    // Kendi kelimesini yazmak doğru sayılmaz
    room.guess(b.id, "deniz feneri");
    assert.equal(room.phase, "guessing");

    await new Promise((r) => setTimeout(r, 400)); // tahmin bekleme süresi
    room.guess(a.id, "DENİZ FENERİ");
    const end = await waitFor((s) => s.phase === "turEnd");
    assert.equal(end.lastTur?.winnerId, a.id);
    assert.equal(end.panels.find((p) => p.ownerId === b.id)?.revealedWord, "deniz feneri");
  }

  const fin = await waitFor((s) => s.phase === "matchEnd");
  assert.equal(fin.matchWinnerId, a.id);
  assert.equal(fin.players.find((p) => p.id === a.id)?.wins, 2);
  assert.ok(chats.some((c) => c.msg.kind === "correct"));
});

test("round'lar biter ve kimse bilemezse tur berabere, son round'da ilk harf açılır", async () => {
  const { room, a, b, waitFor } = setup();
  room.updateSettings(a.id, { roundsPerTur: 3 });
  room.startMatch(a.id);
  await waitFor((s) => s.phase === "wordPick");
  room.lockWord(a.id, "kahve");
  room.lockWord(b.id, "robot");
  const r3 = await waitFor((s) => s.phase === "guessing" && s.roundNo === 3, 8000);
  assert.equal(r3.panels.find((p) => p.ownerId === a.id)?.pattern, "K _ _ _ _");
  const end = await waitFor((s) => s.phase === "turEnd", 4000);
  assert.equal(end.lastTur?.winnerId, null);
  assert.ok(end.players.every((p) => p.wins === 0));
  room.dispose();
});

test("süre dolunca kelime seçmeyene rastgele kelime atanır; sıcaklık yalnızca tahmin edene gider", async () => {
  const { room, a, b, waitFor, chats, mine } = setup();
  room.updateSettings(a.id, { pickSeconds: 1 });
  room.startMatch(a.id);
  await waitFor((s) => s.phase === "wordPick");
  room.lockWord(a.id, "sinema");
  await waitFor((s) => s.phase === "guessing", 4000);
  assert.ok(mine.get(b.id), "Bora'ya kelime atanmış olmalı");

  room.guess(b.id, "sinemaa");
  await new Promise((r) => setTimeout(r, 50));
  const rated = chats.find((c) => c.msg.temperature);
  assert.equal(rated?.onlyTo, b.id);
  assert.equal(rated?.msg.temperature, "burning");
  const pub = chats.find((c) => c.msg.kind === "guess" && !c.onlyTo);
  assert.equal(pub?.msg.temperature, undefined, "herkese giden mesajda sıcaklık olmamalı");
  room.dispose();
});

test("kelime doğrulama ve kilidi açma", async () => {
  const { room, a, waitFor, last } = setup();
  room.startMatch(a.id);
  await waitFor((s) => s.phase === "wordPick");
  assert.throws(() => room.lockWord(a.id, "x"), /en az 2/);
  room.lockWord(a.id, "kedi");
  assert.deepEqual(last().lockedPlayerIds, [a.id]);
  room.unlockWord(a.id);
  assert.deepEqual(last().lockedPlayerIds, []);
  room.dispose();
});
