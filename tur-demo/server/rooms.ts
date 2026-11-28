import type { AiService } from "./ai/types.ts";
import { Room, type Broadcaster } from "./game.ts";

// Karışan karakterler yok (0/O, 1/I)
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const IDLE_MS = 30 * 60_000;

export class RoomRegistry {
  private rooms = new Map<string, Room>();

  constructor(
    private ai: AiService,
    private makeBroadcaster: (code: string) => Broadcaster,
  ) {
    // Boş ve uzun süredir hareketsiz odaları temizle
    setInterval(() => {
      const now = Date.now();
      for (const [code, room] of this.rooms) {
        if (room.isEmpty() && now - room.lastActivity > IDLE_MS) {
          room.dispose();
          this.rooms.delete(code);
        }
      }
    }, 60_000).unref();
  }

  create(): Room {
    let code: string;
    do {
      code = Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
    } while (this.rooms.has(code));
    const room = new Room(code, this.ai, this.makeBroadcaster(code));
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }
}
