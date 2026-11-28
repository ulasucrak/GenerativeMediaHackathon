/**
 * Uçtan uca tarayıcı testi: masaüstü (host) + telefon (QR ile katılan) tam bir BO3 maçı oynar.
 *   node scripts/e2e.mjs [url] [shotsDir] [scale]
 * Sunucuyu önceden başlat (mock için: AI_MODE=mock TIMING_SCALE=0.6 MOCK_STAGE_MS=1500).
 * Playwright global kurulu olmalı (NODE_PATH=$(npm root -g)).
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const URL = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "e2e-shots";
const SCALE = Number(process.argv[4] ?? 1);
const LONG = Number(process.env.E2E_TIMEOUT ?? 60_000);
/** Gerçek AI: Canlandır jokerini de dener */
const REAL = process.env.E2E_REAL === "1";
const seen = { video: false, peek: false };
mkdirSync(SHOTS, { recursive: true });

const errors = [];
const browser = await chromium.launch();
/** E2E_VIDEO=klasör: iki tarayıcının da videosunu kaydeder */
const VIDEO = process.env.E2E_VIDEO;
const desk = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: SCALE,
  ...(VIDEO && { recordVideo: { dir: `${VIDEO}/desktop`, size: { width: 1280, height: 800 } } }),
});
const { deviceScaleFactor: _d, ...iphone } = devices["iPhone 13"];
const phoneCtx = await browser.newContext({
  ...iphone,
  deviceScaleFactor: SCALE === 1 ? 1 : 3,
  ...(VIDEO && { recordVideo: { dir: `${VIDEO}/phone`, size: { width: 390, height: 664 } } }),
});
const host = await desk.newPage();
const phone = await phoneCtx.newPage();
for (const [name, page] of [["host", host], ["phone", phone]]) {
  page.on("console", (m) => m.type() === "error" && !/fonts\.(googleapis|gstatic)/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${name} pageerror: ${e.message}`));
}

let n = 0;
const shot = async (page, label) => {
  const file = `${SHOTS}/${String(++n).padStart(2, "0")}-${label}.png`;
  await page.screenshot({ path: file });
  console.log("📸", file);
};
const step = (msg) => console.log(`• ${msg}`);
const phaseOf = (page) => page.evaluate(() => document.querySelector(".game")?.className.match(/phase-(\w+)/)?.[1] ?? (document.querySelector(".lobby") ? "lobby" : "home"));
const waitPhase = (page, phase, timeout = LONG) => page.waitForSelector(`.game.phase-${phase}`, { timeout });

// 1) Ana sayfa → oda kur
await host.goto(URL);
await shot(host, "home");
await host.getByPlaceholder("örn. Ayşe").fill("Ayşe");
await host.getByRole("button", { name: "Yeni oda aç" }).click();
await host.waitForSelector(".lobby");
const code = (await host.textContent(".lobby .room-code")).trim();
step(`oda kuruldu: ${code}`);
const qrAlt = await host.getAttribute(".qr", "alt");
if (!qrAlt?.includes(`/r/${code}`)) throw new Error(`QR yanlış adres: ${qrAlt}`);

// 2) Telefon QR adresini açar (aynı sunucu), ismini girer
await phone.goto(`${URL}/r/${code}`);
await phone.getByPlaceholder("örn. Bora").fill("Bora");
await phone.getByRole("button", { name: "Odaya gir" }).click();
await phone.waitForSelector(".lobby");
await host.waitForFunction(() => document.querySelectorAll(".player-list li:not(.ghost-slot)").length === 2);
await host.getByRole("button", { name: "5 sn", exact: true }).click(); // tahmin süresi
await host.getByRole("button", { name: "3", exact: true }).click(); // round sayısı
await host.waitForSelector(".chip.on:text('3')");
await shot(host, "lobby-host");
await shot(phone, "lobby-phone");

// Büyüteç görseli maç boyunca herhangi bir anda görünürse yakala
const peekWatch = (async () => {
  while (!seen.peek && !(await host.$(".game.phase-matchEnd"))) {
    if (await host.$(".peek")) {
      seen.peek = true;
      await shot(host, "joker-zoom");
    }
    await host.waitForTimeout(250);
  }
})().catch(() => {});

// 3) Maç
await host.getByRole("button", { name: "Oyunu başlat" }).click();
await waitPhase(host, "turIntro", 5000);
await host.waitForTimeout(700);
await shot(host, "tur-intro");

const words = [
  ["sinema", "cyborg"],
  ["kahve", "robot"],
  ["kale", "gitar"],
];
for (let tur = 1; tur <= 5; tur++) {
  const ph = await Promise.race([waitPhase(host, "wordPick").then(() => "wordPick"), waitPhase(host, "matchEnd").then(() => "matchEnd")]);
  if (ph === "matchEnd") break;
  step(`tur ${tur}: kelime seçimi`);
  const [wa, wb] = words[(tur - 1) % words.length];
  if (tur === 1) await shot(phone, "wordpick-phone");
  await host.getByLabel("Kelimen").fill(wa);
  await host.getByRole("button", { name: /Kilitle/ }).click();
  await host.waitForSelector(".locked-card");
  if (tur === 1) await shot(host, "wordpick-locked");
  await phone.getByLabel("Kelimen").fill(wb);
  await phone.getByRole("button", { name: /Kilitle/ }).click();

  if (tur === 1) {
    await waitPhase(host, "roundIntro");
    await host.waitForTimeout(600);
    await shot(host, "round-intro");
    const d = await Promise.race([waitPhase(host, "drawing").then(() => "drawing"), waitPhase(host, "guessing").then(() => "guessing")]);
    if (d === "drawing") await shot(host, "drawing");
  }

  // Tur 1: Ayşe round 2'de bilir; tur 2: kimse bilemez; tur 3: Bora bilir; tur 4: Ayşe bilir → 2-1
  for (;;) {
    const p = await Promise.race([waitPhase(host, "guessing").then(() => "guessing"), waitPhase(host, "turEnd").then(() => "turEnd")]);
    if (p === "turEnd") break;
    const round = Number((await host.textContent(".round-pill")).match(/Round (\d+)/)[1]);
    step(`  round ${round}: tahmin`);
    // Phone: yanlış tahmin → sıcaklık etiketi görmeli
    await phone.getByRole("textbox", { name: "Tahmin" }).fill("tiyatro");
    await phone.getByRole("textbox", { name: "Tahmin" }).press("Enter");
    if (tur === 1 && round === 1) {
      await phone.waitForSelector(".msg.own .temp", { timeout: 5000 });
      if (!REAL) {
        await host.getByRole("button", { name: /Büyüteç/ }).click();
        await host.waitForSelector(".peek", { timeout: 15000 });
      }
      await host.getByRole("textbox", { name: "Tahmin" }).fill("robot kol");
      await host.getByRole("textbox", { name: "Tahmin" }).press("Enter");
      await host.waitForSelector(".msg.own .temp", { timeout: 5000 });
      await shot(host, "guessing-host");
      await shot(phone, "guessing-phone");
      const leaked = await host.$$eval(".msg.guess:not(.own) .temp", (els) => els.length);
      if (leaked) throw new Error("Rakibin sıcaklık etiketi host'a sızdı");
    }
    if (REAL && tur === 2 && round === 1) {
      await phone.getByRole("button", { name: /Canlandır/ }).click();
      await host.getByRole("button", { name: /Büyüteç/ }).click();
    }
    if (REAL && tur === 2) {
      if (!seen.video && (await phone.$("video.art"))) {
        seen.video = true;
        await phone.waitForTimeout(1500);
        await shot(phone, "joker-video");
      }
    }
    if (REAL && tur === 1 && round === 2) await shot(host, "real-r2");
    if (REAL && tur === 1 && round === 1) await shot(host, "real-r1");
    const solve = (tur === 1 && round === 2) || (tur === 3 && round === 1) || (tur === 4 && round === 1);
    if (solve) {
      const [page, answer] = tur === 3 ? [phone, wa] : [host, wb.toUpperCase()];
      await page.waitForTimeout(400);
      await page.getByRole("textbox", { name: "Tahmin" }).fill(answer);
      await page.getByRole("textbox", { name: "Tahmin" }).press("Enter");
      await waitPhase(host, "turEnd", 5000);
      break;
    }
    await host.waitForFunction((r) => !document.querySelector(".game.phase-guessing") || !document.querySelector(".round-pill")?.textContent?.includes(`Round ${r}`), round, { timeout: LONG });
  }
  await host.waitForSelector(".curtain-card", { timeout: 5000 });
  await host.waitForTimeout(1300);
  const sub = await host.textContent(".curtain-sub");
  const score = await host.$$eval(".fs-player b", (els) => els.map((e) => e.textContent).join("-"));
  step(`  → ${sub} · skor ${score}`);
  if (tur === 1) {
    await shot(host, "tur-end-host");
    await shot(phone, "tur-end-phone");
  }
}

await waitPhase(host, "matchEnd");
await host.waitForTimeout(1300);
const title = await host.textContent(".curtain-title");
step(`maç sonu: ${title}`);
await shot(host, "match-end");
await shot(phone, "match-end-phone");
if (!/kazandın|kazandı/.test(title)) throw new Error(`beklenmeyen maç sonu: ${title}`);

// Rövanş: lobi değil, doğrudan yeni maç başlar
await host.getByRole("button", { name: /Rövanş/ }).click();
await waitPhase(host, "turIntro", 5000);
step("rövanş başladı");

await peekWatch;
step(`büyüteç ${seen.peek ? "✓" : "görülmedi"}`);
if (!seen.peek) process.exitCode = 1;
if (REAL) step(`jokerler: video ${seen.video ? "✓" : "görülmedi"}`);
await desk.close();
await phoneCtx.close(); // videolar kapanışta diske yazılır
await browser.close();
if (errors.length) {
  console.log("KONSOL HATALARI:\n" + errors.join("\n"));
  process.exitCode = 1;
} else console.log("✅ e2e geçti, konsol hatası yok");
