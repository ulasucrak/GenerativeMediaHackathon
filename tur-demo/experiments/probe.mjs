// Tek bir fal modelini dener: node probe.mjs <model> '<json input>'
const [model, json] = process.argv.slice(2);
const h = { "Content-Type": "application/json", Authorization: "Key proxy-injected" };
const t = Date.now();
const s = await fetch(`https://queue.fal.run/${model}`, { method: "POST", headers: h, body: json });
if (!s.ok) { console.log(model, "SUBMIT", s.status, (await s.text()).slice(0, 300)); process.exit(); }
const { status_url, response_url } = await s.json();
for (;;) { await new Promise(r => setTimeout(r, 700)); const st = await (await fetch(status_url, { headers: h })).json(); if (st.status === "COMPLETED") break; if (!["IN_QUEUE","IN_PROGRESS"].includes(st.status)) { console.log(model, st); process.exit(); } }
const r = await fetch(response_url, { headers: h });
console.log(model, r.status, Date.now() - t, "ms", (await r.text()).slice(0, 300));
