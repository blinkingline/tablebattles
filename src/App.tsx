import { useEffect, useReducer, useState } from 'react';
import { gameReducer, defaultState } from './engine/gameReducer';
import { chooseAction } from './engine/ai';
import { actorOf } from './engine/online';
import ScenarioSelect from './components/ScenarioSelect';
import GameBoard from './components/GameBoard';
import PlayerAid from './components/PlayerAid';
import OnlineBar from './components/OnlineBar';
import { HUB, useOnline, type OnlineGame } from './online/useOnline';
import { logPlayOnBgg, parseRoomHash, playSummary, watchLogged } from './vendor/geebkit/client';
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
  const [local, setLocal] = useState<false | 'pass' | 'ai'>(false);
  useEffect(() => {
    const f = () => { setRoom(roomFromHash()); setLocal(false); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);

  return (
    <>
      {room ? <OnlineGame room={room} /> : local ? <LocalGame vsAi={local === 'ai'} onMenu={() => setLocal(false)} /> : <Menu onLocal={setLocal} />}
      <PlayerAid />
    </>
  );
}

function Menu({ onLocal }: { onLocal: (m: 'pass' | 'ai') => void }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 gap-4 text-center">
      <h1 className="text-4xl font-bold" style={{ color: '#8a6a10' }}>Table Battles</h1>
      <p className="text-sm" style={{ color: '#5b6860' }}>2nd Edition · by Amabel Holland</p>
      <div className="flex flex-col gap-3 w-full max-w-xs">
        <button className="btn" onClick={() => onLocal('ai')}>Play the computer</button>
        <button className="btn" onClick={() => { location.hash = `#/g/${randomRoom()}`; }}>Play a friend (invite link)</button>
        <button className="btn alt" onClick={() => onLocal('pass')}>Pass-and-play (one device)</button>
        <button className="btn alt" onClick={() => { window.location.href = 'https://games.geeb.us'; }}>← Back to Games Hub</button>
      </div>
    </div>
  );
}

const CPU_SEAT = 1 as const;

function LocalGame({ vsAi, onMenu }: { vsAi: boolean; onMenu: () => void }) {
  const [state, dispatch] = useReducer(gameReducer, defaultState);
  // Against the computer you command the first side of the battle you pick; it plays the second side, a beat after each of your moves so you can follow along.
  useEffect(() => {
    if (!vsAi || state.phase === 'game-over' || state.phase === 'scenario-select' || actorOf(state) !== CPU_SEAT) return;
    const t = window.setTimeout(() => { const a = chooseAction(state, CPU_SEAT); if (a) dispatch(a); }, state.phase === 'roll-phase' ? 450 : 750);
    return () => clearTimeout(t);
  }, [state, vsAi]);
  const menu = <button className="text-xs underline px-4" onClick={onMenu}>← Menu</button>;
  return state.phase === 'scenario-select'
    ? <ScenarioSelect onSelect={(id) => dispatch({ type: 'SELECT_SCENARIO', scenarioId: id })} note={vsAi ? 'You command the first side of whichever battle you choose; the computer commands the second' : undefined} />
    : <GameBoard state={state} dispatch={vsAi ? (a) => { if (a.type === 'RESTART' || actorOf(state) === 0) dispatch(a); } : dispatch} viewer={vsAi ? 0 : undefined} gameOverAction={undefined} banner={menu} />;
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
  const again = (
    <button className="btn" disabled={o.rematchAsked || !o.present[1 - o.seat]} onClick={o.rematch}>
      {o.rematchAsked ? 'Waiting for friend…' : o.oppRematch ? 'Accept rematch' : 'Rematch'}
    </button>
  );
  return <GameBoard state={s} dispatch={o.act} viewer={o.seat} gameOverAction={<>{o.account && <LogToBgg o={o} />}{again}</>} banner={bar} />;
}

/** "Log to BGG" for a finished invite game: the hub records the play when a BGG password is saved; otherwise BGG's form opens. */
function LogToBgg({ o }: { o: OnlineGame }) {
  const [msg, setMsg] = useState('');
  const user = o.next?.user;
  if (!user) return null;
  if (user.bgg && o.play?.logged) return <button className="btn alt" disabled>Logged on BGG ✓</button>;
  if (!user.bgg) return HUB ? <a className="btn alt" href={`${HUB}/#profile`} target="_blank" rel="noopener">Set your BGG name to log plays</a> : null;
  const go = async () => {
    const r = await logPlayOnBgg(HUB, user, 'tablebattles', o.room, 230650, playSummary(o.play, "Table Battles, played online. Location: Gee's Game Hub."));
    setMsg(r.message);
    if (r.logged) { if (o.play) o.setPlay({ ...o.play, logged: true }); }
    else watchLogged(HUB, 'tablebattles', o.room, (i) => o.setPlay(i));
  };
  return <><button className="btn alt" onClick={go}>{user.bggLogin ? 'Log to BGG' : 'Log on BGG'}</button>{msg && <span className="text-sm">{msg}</span>}</>;
}

function Notice({ text, onMenu }: { text: string; onMenu: () => void }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4">
      <h1 className="text-3xl font-bold" style={{ color: '#8a6a10' }}>Table Battles</h1>
      <p style={{ color: '#5b6860' }}>{text}</p>
      <button className="underline" onClick={onMenu}>Menu</button>
    </div>
  );
}
