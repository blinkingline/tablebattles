import type { GameAction } from './engine/gameReducer';
import type { GameState } from './types';

export const EXPIRE_MS = 7 * 24 * 3600 * 1000; // a game with no move for 7 days is cancelled

export interface Meta { lastMove: number; cancelled: boolean; expiresAt: number }
/** Names of the signed-in players by seat (null: a guest or an empty seat). Seat 0 commands the scenario's first side. */
export type SeatNames = [string | null, string | null];

export type C2S =
  | { t: 'hello'; room: string; token?: string }
  | { t: 'act'; action: GameAction }
  | { t: 'rematch' };

export type S2C =
  | { t: 'welcome'; seat: 0 | 1; token: string; state: GameState; present: [boolean, boolean]; joined: [boolean, boolean]; names: SeatNames; meta: Meta; account: { name: string } | null }
  | { t: 'presence'; present: [boolean, boolean]; joined: [boolean, boolean]; names: SeatNames }
  | { t: 'update'; state: GameState; meta: Meta }
  | { t: 'reset'; state: GameState; meta: Meta }
  | { t: 'cancelled'; meta: Meta }
  | { t: 'rematch'; from: 0 | 1 }
  | { t: 'full' }
  | { t: 'err'; msg: string };

export const ROOM_RE = /^[a-z0-9]{8,24}$/;
