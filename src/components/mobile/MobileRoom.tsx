"use client";
import type { BoardPublic, JokerType, PlayerPublic, RoomState } from "@/shared/types";
import { useVisualViewport } from "@/lib/useMobile";
import { MobileLobby } from "./MobileLobby";
import { MobileRound } from "./MobileRound";

/** Everything the room page already knows, handed to the phone layout. */
export interface MobileRoomProps {
  state: RoomState;
  playerId: string | undefined;
  me: PlayerPublic | undefined;
  opponent: PlayerPublic | undefined;
  isHost: boolean;
  hostName: string;
  joinUrl: string;
  baseUrl: string;
  canStart: boolean;
  waitingForOpponent: boolean;
  error: string | null;
  muted: boolean;
  toggleMute: () => void;
  onStart: () => void;
  onNextRound: () => void;
  /** Leave the room and go back to the home page. */
  onLeave: () => void;
  /** Edu mode: back to the topic menu. */
  onMenu?: () => void;
  // word pick
  myWord: string | null;
  suggestions: string[];
  loadingWords: boolean;
  customWord: string;
  setCustomWord: (v: string) => void;
  suggest: () => void;
  pick: (w: string) => void;
  /** My word could not be drawn (rejected or swapped). */
  wordNotice: string | null;
  // round
  myTarget: BoardPublic | undefined;
  myOwn: BoardPublic | undefined;
  roundOpen: boolean;
  canGuess: boolean;
  guessesLeft: number;
  guessesMax: number;
  iWon: boolean;
  resultText: string | null;
  guess: string;
  setGuess: (v: string) => void;
  submitGuess: () => void;
  playJoker: (j: JokerType) => void;
  feedback: string | null;
  /** Optional extra lobby content (e.g. host settings panel). */
  lobbyExtra?: React.ReactNode;
}

/**
 * Phone shell for the match word pick. It follows the visible part of the screen,
 * so the word field stays above the on-screen keyboard instead of ending up under it.
 */
export function MobilePick({ children }: { children: React.ReactNode }) {
  const keyboard = useVisualViewport();
  return <div className={`m-screen m-pick${keyboard ? " kb" : ""}`}>{children}</div>;
}

/** Dedicated phone layout for the room: same data and actions as desktop, different screens. */
export function MobileRoom(props: MobileRoomProps) {
  const keyboard = useVisualViewport();
  const inRound = ["generating", "revealing", "finished"].includes(props.state.phase);
  return inRound ? <MobileRound {...props} keyboard={keyboard} /> : <MobileLobby {...props} keyboard={keyboard} />;
}
