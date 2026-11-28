"use client";
import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@/shared/types";

let socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;

/** Single shared socket for the whole tab (same origin as the Next app). */
export function getSocket() {
  socket ??= io({ autoConnect: true });
  return socket;
}

// Player id is per tab (sessionStorage) so two tabs on one computer are two
// players, while a page refresh keeps you in the same seat.
const key = (code: string) => `player:${code.toUpperCase()}`;
export const savePlayerId = (code: string, id: string) => sessionStorage.setItem(key(code), id);
export const loadPlayerId = (code: string) => sessionStorage.getItem(key(code)) ?? undefined;
export const clearPlayerId = (code: string) => sessionStorage.removeItem(key(code));
export const saveName = (name: string) => localStorage.setItem("name", name);
/** The character picked on this device (one of AVATAR_IDS); "" until one is picked. */
export const saveAvatar = (code: string) => localStorage.setItem("avatar", code);
export const loadAvatar = () => (typeof window === "undefined" ? "" : localStorage.getItem("avatar") ?? "");
export const loadName = () => (typeof window === "undefined" ? "" : localStorage.getItem("name") ?? "");
