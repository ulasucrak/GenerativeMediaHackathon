import assert from "node:assert/strict";
import { test } from "node:test";
import { isCorrect, letterPattern, normalize, scoreToTemperature, spellingScore, validateWord } from "./words.ts";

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

test("letterPattern: harf sayısı ve kelime araları", () => {
  assert.equal(letterPattern("kahve"), "_ _ _ _ _");
  assert.equal(letterPattern("deniz feneri"), "_ _ _ _ _   _ _ _ _ _ _");
  assert.equal(letterPattern("deniz feneri", new Set([0, 5])), "D _ _ _ _   F _ _ _ _ _");
});

test("validateWord", () => {
  assert.deepEqual(validateWord("  Sinema "), { ok: true, word: "sinema" });
  assert.equal(validateWord("a").ok, false);
  assert.equal(validateWord("r2d2").ok, false);
  assert.equal(validateWord("bir iki üç dört").ok, false);
});

test("sıcaklık kademeleri", () => {
  assert.equal(scoreToTemperature(90), "burning");
  assert.equal(scoreToTemperature(70), "hot");
  assert.equal(scoreToTemperature(50), "warm");
  assert.equal(scoreToTemperature(25), "cold");
  assert.equal(scoreToTemperature(0), "freezing");
  assert.ok(spellingScore("sinema", "sinemaa") > spellingScore("sinema", "kahve"));
});
