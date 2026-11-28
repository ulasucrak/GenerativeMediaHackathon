import type { Server, Socket } from "socket.io";
import type { Ack, ClientToServer, ServerToClient } from "../shared/protocol.ts";
import type { AiService } from "./ai/types.ts";
import { GameError, type Room } from "./game.ts";
import { RoomRegistry } from "./rooms.ts";

interface SocketData {
  playerId?: string;
  code?: string;
}

type IO = Server<ClientToServer, ServerToClient, {}, SocketData>;
type S = Socket<ClientToServer, ServerToClient, {}, SocketData>;

const roomChannel = (code: string) => `room:${code}`;
const playerChannel = (id: string) => `player:${id}`;

export function attachGame(io: IO, ai: AiService): RoomRegistry {
  const registry = new RoomRegistry(ai, (code) => ({
    state: (s) => io.to(roomChannel(code)).emit("room:state", s),
    chat: (m, onlyTo) => (onlyTo ? io.to(playerChannel(onlyTo)) : io.to(roomChannel(code))).emit("chat:message", m),
    mine: (playerId, word) => io.to(playerChannel(playerId)).emit("word:mine", { word }),
    joker: (playerId, result) => io.to(playerChannel(playerId)).emit("joker:result", result),
  }));

  io.on("connection", (socket: S) => {
    const bind = (room: Room, playerId: string) => {
      if (socket.data.code && socket.data.playerId) {
        registry.get(socket.data.code)?.detachSocket(socket.data.playerId, socket.id);
        socket.leave(roomChannel(socket.data.code));
        socket.leave(playerChannel(socket.data.playerId));
      }
      socket.data = { code: room.code, playerId };
      socket.join(roomChannel(room.code));
      socket.join(playerChannel(playerId));
      room.attachSocket(playerId, socket.id);
      socket.emit("chat:history", room.chatHistoryFor(playerId));
      socket.emit("word:mine", { word: room.wordOf(playerId) });
      socket.emit("room:state", room.toState());
    };

    /** Handler'ı sarmalar: GameError'ı ack ile döner, beklenmeyen hatayı loglar. */
    const handle =
      <A extends unknown[]>(fn: (room: Room, playerId: string, ...args: A) => void) =>
      (...args: [...A, Ack?]) => {
        const maybeAck = args[args.length - 1];
        const ack = typeof maybeAck === "function" ? (maybeAck as Ack) : undefined;
        const params = (ack ? args.slice(0, -1) : args) as A;
        try {
          const room = socket.data.code ? registry.get(socket.data.code) : undefined;
          if (!room || !socket.data.playerId) throw new GameError("Önce bir odaya katıl");
          fn(room, socket.data.playerId, ...params);
          ack?.({ ok: true });
        } catch (err) {
          reply(err, ack);
        }
      };

    socket.on("room:create", (p, ack) => {
      try {
        const room = registry.create();
        const player = room.join(p?.name, p?.playerId);
        bind(room, player.id);
        ack({ ok: true, code: room.code, playerId: player.id });
      } catch (err) {
        reply(err, ack);
      }
    });

    socket.on("room:join", (p, ack) => {
      try {
        const room = registry.get(String(p?.code ?? ""));
        if (!room) throw new GameError("Oda bulunamadı");
        const player = room.join(p.name, p.playerId);
        bind(room, player.id);
        ack({ ok: true, playerId: player.id });
      } catch (err) {
        reply(err, ack);
      }
    });

    socket.on("room:settings", handle((room, pid, patch) => room.updateSettings(pid, patch ?? {})));
    socket.on("match:start", handle((room, pid) => room.startMatch(pid)));
    socket.on("match:rematch", handle((room, pid) => room.startMatch(pid)));
    socket.on("word:lock", handle((room, pid, p) => room.lockWord(pid, String(p?.word ?? ""))));
    socket.on("word:unlock", handle((room, pid) => room.unlockWord(pid)));
    socket.on("stage:loaded", (p) => {
      const room = socket.data.code ? registry.get(socket.data.code) : undefined;
      if (room && socket.data.playerId) room.stageLoaded(socket.data.playerId, Number(p?.turNo), Number(p?.roundNo));
    });
    socket.on("joker:use", handle((room, pid, p) => room.useJoker(pid, p?.kind, p?.ownerId)));
    socket.on("guess:send", handle((room, pid, p) => room.guess(pid, String(p?.text ?? ""))));

    socket.on("disconnect", () => {
      const { code, playerId } = socket.data;
      if (code && playerId) registry.get(code)?.detachSocket(playerId, socket.id);
    });
  });

  return registry;
}

function reply(err: unknown, ack?: Ack<any>) {
  if (err instanceof GameError) return ack?.({ ok: false, error: err.message });
  console.error("[socket] beklenmeyen hata", err);
  ack?.({ ok: false, error: "Sunucu hatası" });
}
