import type { GameState } from '../types';
import type { GameAction } from '../engine/gameReducer';
import { SCENARIOS } from '../data/scenarios';
import type { ReactNode } from 'react';
import PlayerArea from './PlayerArea';

interface Props {
  state: GameState;
  dispatch: (action: GameAction) => void;
  /** invite-link game: the seat whose view this is (always shown at the bottom, nobody's board is turned upside down) */
  viewer?: 0 | 1;
  /** replaces the Play Again button on the game-over screen */
  gameOverAction?: ReactNode;
  /** shown above the board */
  banner?: ReactNode;
}

function phaseLabel(state: GameState): string {
  switch (state.phase) {
    case 'action-phase': return `${state.players[state.currentPlayerIndex].factionName} — Action Phase`;
    case 'roll-phase': return `${state.players[state.currentPlayerIndex].factionName} — Roll Phase`;
    case 'awaiting-reaction': return 'Awaiting Reaction...';
    case 'game-over': return 'Game Over';
    default: return '';
  }
}

export default function GameBoard({ state, dispatch, viewer, gameOverAction, banner }: Props) {
  const scenario = SCENARIOS.find(s => s.id === state.scenarioId);

  // The "bottom" player is always the one whose turn it is.
  // During awaiting-reaction, bottom is the DEFENDER (opponent of acting player).
  const bottomPlayerIndex: 0 | 1 = viewer !== undefined ? viewer : state.phase === 'awaiting-reaction'
    ? (1 - state.pendingAction!.actingPlayerIndex) as 0 | 1
    : state.currentPlayerIndex;
  const topPlayerIndex: 0 | 1 = (1 - bottomPlayerIndex) as 0 | 1;

  if (state.phase === 'game-over') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6">
        <div
          className="rounded-xl p-8 max-w-md w-full text-center"
          style={{
            background: 'rgba(251,246,233,0.9)',
            border: '2px solid rgba(201,168,76,0.4)',
          }}
        >
          <div className="text-5xl mb-4">⚔️</div>
          <h2 className="text-2xl font-bold mb-2" style={{ color: '#8a6a10' }}>Battle Concluded</h2>
          {state.winner !== undefined && (
            <p className="text-xl font-semibold mb-2" style={{ color: '#26332b' }}>
              {state.players[state.winner].factionName} wins!
            </p>
          )}
          {state.winReason && (
            <p className="mb-6" style={{ color: '#5b6860' }}>{state.winReason}</p>
          )}
          {gameOverAction ?? <button
            onClick={() => dispatch({ type: 'RESTART' })}
            className="px-6 py-3 rounded-lg font-semibold transition-all"
            style={{
              background: 'rgba(201,168,76,0.2)',
              border: '1px solid rgba(201,168,76,0.6)',
              color: '#8a6a10',
            }}
          >
            Play Again
          </button>}
          <button
            onClick={() => { window.location.href = 'https://games.geeb.us' }}
            className="ml-3 px-6 py-3 rounded-lg font-semibold transition-all"
            style={{
              background: 'transparent',
              border: '1px solid rgba(201,168,76,0.4)',
              color: '#5b6860',
            }}
          >
            ← Back to Games Hub
          </button>
        </div>

        {/* Final log */}
        <div className="mt-4 max-w-md w-full">
          <div
            className="rounded-lg p-3 max-h-48 overflow-y-auto"
            style={{ background: 'rgba(255,255,255,0.65)', border: '1px solid rgba(38,51,43,0.25)' }}
          >
            {[...state.log].reverse().map((entry, i) => (
              <div key={i} className="text-xs mb-0.5" style={{ color: i === 0 ? '#8a6a10' : '#5b6860' }}>
                {entry}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ maxHeight: '100vh', overflow: 'hidden' }}>
      {banner}
      {/* Top player (opponent perspective) */}
      <div
        className="flex-1 overflow-auto"
        style={{
          borderBottom: '1px solid rgba(38,51,43,0.25)',
          background: 'rgba(255,255,255,0.65)',
        }}
      >
        <PlayerArea
          state={state}
          playerIndex={topPlayerIndex}
          dispatch={dispatch}
          isBottom={false}
          flipped={viewer === undefined}
        />
      </div>

      {/* Center panel: phase indicator + log */}
      <div
        className="px-4 py-2 flex items-center justify-between gap-4"
        style={{
          background: 'rgba(255,255,255,0.65)',
          borderTop: '1px solid rgba(38,51,43,0.25)',
          borderBottom: '1px solid rgba(38,51,43,0.25)',
          minHeight: '56px',
        }}
      >
        {/* Scenario + phase */}
        <div>
          <div className="text-xs font-mono" style={{ color: '#7b867d' }}>
            {scenario?.scenarioNumber} · {scenario?.name}
          </div>
          <div className="text-sm font-semibold" style={{ color: '#8a6a10' }}>
            {phaseLabel(state)}
          </div>
        </div>

        {/* Log (last 3 entries) */}
        <div className="text-right flex-1 min-w-0">
          {state.log.slice(-3).map((entry, i, arr) => (
            <div
              key={i}
              className="text-xs truncate"
              style={{ color: i === arr.length - 1 ? '#26332b' : '#7b867d' }}
            >
              {entry}
            </div>
          ))}
        </div>
      </div>

      {/* Bottom player (active perspective) */}
      <div
        className="flex-1 overflow-auto"
        style={{ background: 'rgba(251,246,233,0.9)' }}
      >
        <PlayerArea
          state={state}
          playerIndex={bottomPlayerIndex}
          dispatch={dispatch}
          isBottom={true}
        />
      </div>
    </div>
  );
}
