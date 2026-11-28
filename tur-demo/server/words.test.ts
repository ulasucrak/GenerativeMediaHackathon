import assert from "node:assert/strict";
import { test } from "node:test";
import { isCorrect, normalize, scoreToTemperature, spellingScore, validateWord } from "./words.ts";

test("normalize: Türkçe karakterler ve büyük/küçük harf", () => {
  assert.equal(normalize("  SİNEMA! "), "sinema");
  assert.equal(normalize("Deniz   Feneri"), "deniz feneri");
  assert.equal(normalize("Şemsiye"), "semsiye");
  assert.equal(normalize("IŞIK"), "isik");
});

test("isCorrect: yazım farklarını tolere eder", () => {
  assert.ok(isCorrect("sinema", "Sinema"));
  assert.ok(isCorrect("deniz feneri", "denizfeneri"));
  assert.ok(isCorrect("şemsiye", "semsiye"));
  assert.ok(!isCorrect("sinema", "tiyatro"));
  assert.ok(!isCorrect("sinema", ""));
});

test("validateWord", () => {
  assert.deepEqual(validateWord("  Sinema "), { ok: true, word: "sinema" });
  assert.equal(validateWord("a").ok, false);
  assert.equal(validateWord("r2d2").ok, false);
  assert.equal(validateWord("bir iki üç dört").ok, false);
});

test("sıcaklık kademeleri", () => {
  assert.equal(scoreToTemperature(95), "burning");
  assert.equal(scoreToTemperature(75), "hot");
  assert.equal(scoreToTemperature(50), "warm");
  assert.equal(scoreToTemperature(25), "cold");
  assert.equal(scoreToTemperature(0), "freezing");
  assert.ok(spellingScore("sinema", "sinemaa") > spellingScore("sinema", "kahve"));
});
