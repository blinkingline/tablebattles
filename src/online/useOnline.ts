import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameAction } from '../engine/gameReducer';
import type { GameState } from '../types';
import { Net, type NetStatus } from '../net';
import { saveToken } from '../net';
import type { Meta, S2C, SeatNames } from '../protocol';
import { fetchNext, fetchPlay, type NextInfo, type PlayInfo } from '../vendor/geebkit/client';

export const HUB: string = ((import.meta.env?.VITE_HUB_URL as string | undefined) ?? '').replace(/\/$/, '');

export interface OnlineGame {
  room: string;
  seat: 0 | 1;
  state: GameState | null;
  status: NetStatus;
  present: [boolean, boolean];
  joined: [boolean, boolean];
  names: SeatNames;
  account: { name: string } | null;
  meta: Meta | null;
  next: NextInfo | null;
  play: PlayInfo | null; // the finished game as the hub records it (for the BGG button)
  setPlay: (p: PlayInfo) => void;
  full: boolean;
  rematchAsked: boolean;
  oppRematch: boolean;
  error: string | null;
  act: (a: GameAction) => void;
  rematch: () => void;
  takeBack: () => void;
}

/** One invite-link game: connects to the server, keeps the latest copy of the game, and sends moves. */
export function useOnline(room: string): OnlineGame {
  const [g, setG] = useState({
    seat: 0 as 0 | 1, state: null as GameState | null, status: 'connecting' as NetStatus, present: [false, false] as [boolean, boolean], joined: [false, false] as [boolean, boolean],
    names: [null, null] as SeatNames, account: null as { name: string } | null, meta: null as Meta | null, next: null as NextInfo | null, play: null as PlayInfo | null,
    full: false, rematchAsked: false, oppRematch: false, error: null as string | null,
  });
  const net = useRef<Net | null>(null);

  useEffect(() => {
    let nextTimer = 0; let errTimer = 0; let account: { name: string } | null = null;
    const patch = (p: Partial<typeof g>) => setG((x) => ({ ...x, ...p }));
    const n = new Net(room, {
      status: (status) => patch({ status }),
      msg: (m: S2C) => {
        switch (m.t) {
          case 'welcome': saveToken(room, m.token); account = m.account; patch({ seat: m.seat, state: m.state, present: m.present, joined: m.joined, names: m.names, account: m.account, meta: m.meta }); break;
          case 'presence': patch({ present: m.present, joined: m.joined, names: m.names }); break;
          case 'update': patch({ state: m.state, meta: m.meta }); break;
          case 'reset': patch({ state: m.state, meta: m.meta, rematchAsked: false, oppRematch: false }); break;
          case 'cancelled': patch({ meta: m.meta }); break;
          case 'rematch': patch({ oppRematch: true }); break;
          case 'full': patch({ full: true }); break;
          case 'err': patch({ error: m.msg }); clearTimeout(errTimer); errTimer = window.setTimeout(() => patch({ error: null }), 3500); break;
        }
        if ((m.t === 'welcome' || m.t === 'update') && HUB && account) {
          clearTimeout(nextTimer); // the hub hears about the move from the game server a moment after we do
          nextTimer = window.setTimeout(async () => { const nx = await fetchNext(HUB, 'tablebattles', room); if (nx) patch({ next: nx }); if (m.t === 'update' && m.state.phase === 'game-over') { const pl = await fetchPlay(HUB, 'tablebattles', room); if (pl) patch({ play: pl }); } }, 700);
        }
      },
    });
    net.current = n; n.connect();
    return () => { clearTimeout(nextTimer); clearTimeout(errTimer); n.close(); net.current = null; };
  }, [room]);

  const act = useCallback((a: GameAction) => net.current?.send({ t: 'act', action: a }), []);
  const rematch = useCallback(() => { net.current?.send({ t: 'rematch' }); setG((x) => ({ ...x, rematchAsked: true })); }, []);
  const takeBack = useCallback(() => net.current?.reconnect(), []);
  const setPlay = useCallback((p: PlayInfo) => setG((x) => ({ ...x, play: p })), []);
  return { room, ...g, act, rematch, takeBack, setPlay };
}
