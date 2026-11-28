// out/ altındaki denemeleri tek bir karşılaştırma görseline çevirir: node sheet.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module"; const { chromium } = createRequire(import.meta.url)("playwright");
const rows = [];
const only = process.argv[2]; for (const model of readdirSync("out").filter(m => !only || m.startsWith(only))) for (const word of readdirSync(`out/${model}`)) {
  const d = `out/${model}/${word}`;
  const plan = JSON.parse(readFileSync(`${d}/plan.json`, "utf8"));
  const t = JSON.parse(readFileSync(`${d}/timings.json`, "utf8")).timings;
  const imgs = [1,2,3,4,5].map(i => `<td><img src="data:image/png;base64,${readFileSync(`${d}/r${i}.png`).toString("base64")}"><div class=c>R${i} · ${(t["r"+i]/1000).toFixed(1)}s</div></td>`).join("");
  const p = `R1 ${plan.r1}<br>R2 ${plan.r2}<br>R3 ${plan.r3}<br>R4 ${plan.r4}<br>R5 ${plan.r5_target} / ${plan.r5_detail}`;
  rows.push(`<tr><th>${model}<br><b>${word}</b><div class=p>${p}</div></th>${imgs}</tr>`);
}
const html = `<html><style>body{font:12px sans-serif;margin:8px;background:#fff}td,th{vertical-align:top;padding:4px}th{width:220px;text-align:left;font-weight:normal}b{font-size:16px}img{width:220px;height:220px;object-fit:contain;border:1px solid #ccc}.c{color:#555}.p{color:#333;margin-top:6px;font-size:11px}</style><table>${rows.join("")}</table></html>`;
const name = only ? `sheet-${only}` : "sheet"; writeFileSync(`${name}.html`, html);
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1420, height: 800 } });
await pg.setContent(html); await pg.screenshot({ path: `${name}.png`, fullPage: true }); await b.close();
