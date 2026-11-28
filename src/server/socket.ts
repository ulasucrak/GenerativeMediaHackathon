/** socket.io event handlers: wires client events to rooms and the round engine. */
import type { Server, Socket } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "../shared/types";
import { RoomManager, type Room } from "./rooms";
import * as falApi from "./fal";

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
type S = Socket<ClientToServerEvents, ServerToClientEvents>;

export function registerSocketHandlers(io: IO): void {
  const broadcast = (room: Room) => io.to(room.code).emit("room:state", room.toState());
  const rooms = new RoomManager(broadcast, (socketId, event, payload) => io.to(socketId).emit(event, payload));

  io.on("connection", (socket: S) => {
    let room: Room | undefined;
    let playerId: string | undefined;

    const join = (r: Room, pid: string) => {
      room = r;
      playerId = pid;
      void socket.join(r.code);
      broadcast(r);
    };

    socket.on("room:create", ({ name, mode, avatar }, ack) => {
      const r = rooms.create(mode === "party" || mode === "match" || mode === "edu" ? mode : "duel");
      const p = r.addPlayer(name, socket.id, undefined, avatar)!;
      join(r, p.id);
      ack({ ok: true, code: r.code, playerId: p.id });
    });

    socket.on("room:join", ({ code, name, playerId: existing, avatar }, ack) => {
      const r = rooms.get(code);
      if (!r) return ack({ ok: false, error: "Oda bulunamadı" });
      const p = r.addPlayer(name, socket.id, existing, avatar);
      if (!p) return ack({ ok: false, error: "Oda dolu" });
      join(r, p.id);
      ack({ ok: true, playerId: p.id });
    });

    socket.on("room:leave", (ack) => {
      if (room && playerId) {
        void socket.leave(room.code);
        if (room.removePlayer(playerId)) rooms.remove(room.code);
      }
      room = undefined;
      playerId = undefined;
      ack?.();
    });

    socket.on("round:suggestWords", async (ack) => {
      try {
        ack({ words: await falApi.suggestWords(3) });
      } catch (err) {
        console.warn("[suggestWords]", (err as Error).message);
        socket.emit("room:error", "Kelime önerilemedi, tekrar dene.");
        ack({ words: [] });
      }
    });

    socket.on("round:pickWord", ({ word }) => {
      if (room && playerId) room.pickWord(playerId, word);
    });

    socket.on("round:start", () => {
      if (!room || playerId !== room.hostId) return;
      room.startRound().catch((err) => {
        console.warn("[startRound]", (err as Error).message);
        socket.emit("room:error", "Tur başlatılamadı, tekrar dene.");
      });
    });

    socket.on("room:settings", (patch) => {
      if (!room || playerId !== room.hostId) return;
      room.updateSettings(patch ?? {});
    });

    socket.on("edu:config", ({ grade, categoryId }) => {
      if (room && playerId) room.setEdu(grade, typeof categoryId === "string" ? categoryId : null);
    });

    socket.on("match:lock", ({ word }) => {
      if (room && playerId) room.lockWord(playerId, word);
    });

    socket.on("round:next", () => {
      if (!room || playerId !== room.hostId) return;
      if (room.mode === "match") return room.startMatch(); // rematch
      // Edu: straight on to the next word of the same topic.
      if (room.mode === "edu") return void room.startRound().catch((err) => console.warn("[edu next]", (err as Error).message));
      room.engine?.dispose();
      room.engine = null;
      room.phase = "lobby";
      room.log = [];
      broadcast(room);
    });

    socket.on("round:guess", ({ boardId, guess }, ack) => {
      if (!room?.engine || !playerId) return ack({ correct: false, boardId, guess });
      ack(room.engine.guess(playerId, boardId, guess));
    });

    socket.on("round:joker", ({ boardId, joker }) => {
      if (!room?.engine || !playerId) return;
      room.engine.useJoker(playerId, boardId, joker).catch((err) => {
        console.warn("[joker]", (err as Error).message);
        socket.emit("room:error", "Joker şu an kullanılamadı.");
      });
    });

    socket.on("disconnect", () => {
      if (!room) return;
      room.disconnect(socket.id);
      broadcast(room);
    });
  });
}
