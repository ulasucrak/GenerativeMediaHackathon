/**
 * Custom server: Next.js (pages + API) and socket.io on the same port.
 *   dev : npm run dev
 *   prod: npm run build && npm start
 */
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import nextEnv from "@next/env";
import next from "next";
import { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "./src/shared/types";

const dev = process.env.NODE_ENV !== "production";
// Load .env* before importing modules that read process.env (e.g. FAL_KEY).
nextEnv.loadEnvConfig(process.cwd(), dev);
const { registerSocketHandlers } = await import("./src/server/socket");
const { MOCK_MODE } = await import("./src/server/fal");

const port = Number(process.env.PORT ?? 3000);

function lanAddress(): string {
  for (const ifaces of Object.values(networkInterfaces())) {
    for (const i of ifaces ?? []) if (i.family === "IPv4" && !i.internal) return i.address;
  }
  return "localhost";
}

// Used by /api/info so the QR code points at an address phones can reach.
process.env.PUBLIC_BASE_URL ||= `http://${lanAddress()}:${port}`;

const app = next({ dev, hostname: "0.0.0.0", port });
const handle = app.getRequestHandler();

await app.prepare();

const httpServer = createServer((req, res) => handle(req, res));
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  // Don't kill Next's HMR websocket upgrades in dev.
  destroyUpgrade: false,
});
registerSocketHandlers(io);

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`> Ready on http://localhost:${port}`);
  console.log(`> Phones on the same Wi-Fi: ${process.env.PUBLIC_BASE_URL}`);
  console.log(`> fal: ${MOCK_MODE ? "MOCK mode (no FAL_KEY)" : "live"}`);
});
