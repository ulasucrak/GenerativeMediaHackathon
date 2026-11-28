/**
 * Tek port: HTTP + socket.io + istemci.
 * Geliştirmede Vite middleware modunda çalışır (HMR), production'da dist/ statik sunulur.
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join, normalize as normPath } from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { createAi } from "./ai/index.ts";
import { attachGame } from "./socket.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
loadEnvFile(join(ROOT, ".env"));

const PORT = Number(process.env.PORT ?? 3000);
const PROD = process.env.NODE_ENV === "production";

function loadEnvFile(path: string) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

function lanIp(): string | null {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  }
  return null;
}

/** QR kodun göstereceği adres: PUBLIC_BASE_URL > LAN IP > istek host'u */
function publicBaseUrl(req: IncomingMessage): string {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, "");
  const host = req.headers.host ?? `localhost:${PORT}`;
  if (/^(localhost|127\.)/.test(host)) {
    const ip = lanIp();
    if (ip) return `http://${ip}:${PORT}`;
  }
  return `http://${host}`;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const dist = join(ROOT, "dist");
  const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
  let file = normPath(join(dist, url));
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}

const ai = await createAi();

let vite: import("vite").ViteDevServer | null = null;

const http = createServer((req, res) => {
  if (req.url === "/api/info") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ baseUrl: publicBaseUrl(req), ai: ai.name }));
    return;
  }
  if (vite) vite.middlewares(req, res);
  else serveStatic(req, res);
});

// HMR aynı port üzerinden: telefonlar ayrı bir porta bağlanmak zorunda kalmaz
if (!PROD) {
  vite = await (await import("vite")).createServer({
    root: ROOT,
    server: { middlewareMode: true, hmr: { server: http } },
    appType: "spa",
  });
}

const io = new Server(http, { cors: PROD ? undefined : { origin: "*" } });
attachGame(io, ai);

http.listen(PORT, () => {
  const ip = lanIp();
  console.log(`\n  Tur Demo hazır (AI: ${ai.name}${PROD ? ", production" : ""})`);
  if (ai.name === "mock") {
    console.log("  ⚠️  FAL_KEY yok: YAPAY ZEKÂ KAPALI, görseller yer tutucu olacak.");
    console.log("     tur-demo/.env dosyasına FAL_KEY=... ekleyip sunucuyu yeniden başlat.");
  }
  console.log(`  ➜ Bilgisayar: http://localhost:${PORT}`);
  if (ip) console.log(`  ➜ Telefon (aynı Wi-Fi): http://${ip}:${PORT}\n`);
});
