/**
 * fal anahtarını dener: tek, ucuz bir LLM çağrısı yapar ve sonucu Türkçe açıklar.
 *   npm run check-fal
 * Anahtar tur-demo/.env içindeki FAL_KEY'den (ya da ortam değişkeninden) okunur.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const envPath = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const key = process.env.FAL_KEY?.trim();
if (!key) {
  console.log(`❌ FAL_KEY bulunamadı.\n   ${envPath} dosyasını oluştur ve içine şunu yaz:\n   FAL_KEY=senin_anahtarın\n   (anahtar: https://fal.ai/dashboard/keys)`);
  process.exit(1);
}
if (process.env.AI_MODE === "mock") console.log("⚠️  AI_MODE=mock ayarlı: anahtar çalışsa bile oyun mock modda açılır. .env'den AI_MODE satırını sil.");

const headers = { "Content-Type": "application/json", Authorization: `Key ${key}` };
const t0 = Date.now();
try {
  const sub = await fetch("https://queue.fal.run/openrouter/router", {
    method: "POST",
    headers,
    body: JSON.stringify({ model: "google/gemini-2.5-flash", prompt: "Sadece TAMAM yaz.", system_prompt: "Tek kelimeyle cevap ver." }),
  });
  if (sub.status === 401 || sub.status === 403) {
    console.log(`❌ fal anahtarı reddetti (${sub.status}). Anahtar yanlış, silinmiş ya da yetkisiz olabilir. Panelden yeni anahtar al.`);
    process.exit(1);
  }
  if (!sub.ok) {
    console.log(`❌ fal ${sub.status} döndü: ${(await sub.text()).slice(0, 300)}`);
    process.exit(1);
  }
  const { status_url, response_url } = (await sub.json()) as Record<string, string>;
  for (;;) {
    await new Promise((r) => setTimeout(r, 500));
    const st = (await (await fetch(status_url, { headers })).json()) as { status?: string };
    if (st.status === "COMPLETED") break;
    if (st.status !== "IN_QUEUE" && st.status !== "IN_PROGRESS") throw new Error(JSON.stringify(st));
    if (Date.now() - t0 > 60_000) throw new Error("60 sn içinde cevap gelmedi");
  }
  const out = (await (await fetch(response_url, { headers })).json()) as { output?: string };
  console.log(`✅ fal anahtarı çalışıyor (${Date.now() - t0} ms, cevap: "${out.output?.trim()}").`);
  console.log("   Şimdi `npm run dev` ile başlat; terminalde 'AI: fal (nano-banana-2.1, chain)' görmelisin.");
} catch (err) {
  console.log(`❌ fal'a ulaşılamadı: ${(err as Error).message}\n   İnternet bağlantını ya da şirket ağı/VPN engelini kontrol et.`);
  process.exit(1);
}
