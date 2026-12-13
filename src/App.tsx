import { useEffect, useReducer, useState } from 'react';
import { gameReducer, defaultState } from './engine/gameReducer';
import ScenarioSelect from './components/ScenarioSelect';
import GameBoard from './components/GameBoard';
import PlayerAid from './components/PlayerAid';
import OnlineBar from './components/OnlineBar';
import { useOnline } from './online/useOnline';
import { parseRoomHash } from './vendor/geebkit/client';
import { saveToken } from './net';

const randomRoom = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14).replace(/[^a-z0-9]/g, 'x');

/** The room named by the address (`#/g/<room>`), or null. A seat-transfer link has its secret moved into storage and dropped from the address bar. */
function roomFromHash(): string | null {
  const m = parseRoomHash(location.hash);
  if (m?.token) { saveToken(m.room, m.token); history.replaceState(null, '', `${location.pathname}${location.search}#/g/${m.room}`); }
  return m ? m.room : null;
}

export default function App() {
  const [room, setRoom] = useState<string | null>(roomFromHash);
  const [local, setLocal] = useState(false);
  useEffect(() => {
    const f = () => { setRoom(roomFromHash()); setLocal(false); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);

  return (
    <>
      {room ? <OnlineGame room={room} /> : local ? <LocalGame onMenu={() => setLocal(false)} /> : <Menu onLocal={() => setLocal(true)} />}
      <PlayerAid />
    </>
  );
}

function Menu({ onLocal }: { onLocal: () => void }) {
  const btn = { background: 'rgba(201,168,76,0.2)', border: '1px solid rgba(201,168,76,0.6)', color: '#8a6a10' };
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 gap-4 text-center">
      <h1 className="text-4xl font-bold" style={{ fontFamily: 'Georgia, serif', color: '#8a6a10' }}>Table Battles</h1>
      <p className="text-sm" style={{ color: '#5b6860' }}>2nd Edition · by Amabel Holland</p>
      <div className="flex flex-col gap-3 w-full max-w-xs">
        <button className="px-6 py-3 rounded-lg font-semibold" style={btn} onClick={() => { location.hash = `#/g/${randomRoom()}`; }}>Play a friend (invite link)</button>
        <button className="px-6 py-3 rounded-lg font-semibold" style={btn} onClick={onLocal}>Pass-and-play (one device)</button>
        <button className="px-6 py-3 rounded-lg font-semibold" style={{ border: '1px solid rgba(201,168,76,0.4)', color: '#5b6860' }} onClick={() => { window.location.href = 'https://games.geeb.us'; }}>← Back to Games Hub</button>
      </div>
      <p className="text-xs" style={{ color: '#7b867d' }}>No computer opponent yet.</p>
    </div>
  );
}

function LocalGame({ onMenu }: { onMenu: () => void }) {
  const [state, dispatch] = useReducer(gameReducer, defaultState);
  return state.phase === 'scenario-select'
    ? <ScenarioSelect onSelect={(id) => dispatch({ type: 'SELECT_SCENARIO', scenarioId: id })} />
    : <GameBoard state={state} dispatch={dispatch} gameOverAction={undefined} banner={<button className="text-xs underline px-4" onClick={onMenu}>← Menu</button>} />;
}

function OnlineGame({ room }: { room: string }) {
  const o = useOnline(room);
  const menu = () => { history.replaceState(null, '', location.pathname + location.search); window.dispatchEvent(new HashChangeEvent('hashchange')); };
  if (o.full) return <Notice text="This game already has two players." onMenu={menu} />;
  if (!o.state) return <Notice text="Joining the game…" onMenu={menu} />;
  const bar = <OnlineBar o={o} />;
  const s = o.state;
  if (s.phase === 'scenario-select') {
    return (
      <>
        {bar}
        <ScenarioSelect
          onSelect={(id) => o.act({ type: 'SELECT_SCENARIO', scenarioId: id })}
          waiting={o.seat !== 0}
          note={o.seat === 0 ? 'You command the first side of whichever battle you choose' : 'Your friend picks the battle; you command the second side'}
        />
      </>
    );
  }
  const btn = { background: 'rgba(201,168,76,0.2)', border: '1px solid rgba(201,168,76,0.6)', color: '#8a6a10' };
  const again = (
    <button className="px-6 py-3 rounded-lg font-semibold transition-all" style={btn} disabled={o.rematchAsked || !o.present[1 - o.seat]} onClick={o.rematch}>
      {o.rematchAsked ? 'Waiting for friend…' : o.oppRematch ? 'Accept rematch' : 'Rematch'}
    </button>
  );
  return <GameBoard state={s} dispatch={o.act} viewer={o.seat} gameOverAction={again} banner={bar} />;
}

function Notice({ text, onMenu }: { text: string; onMenu: () => void }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4">
      <h1 className="text-3xl font-bold" style={{ fontFamily: 'Georgia, serif', color: '#8a6a10' }}>Table Battles</h1>
      <p style={{ color: '#5b6860' }}>{text}</p>
      <button className="underline" onClick={onMenu}>Menu</button>
    </div>
  );
}
