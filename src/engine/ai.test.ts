import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../data/scenarios';
import { chooseAction, legalActions } from './ai';
import { actorOf, applyOnline } from './online';
import { defaultState, gameReducer } from './gameReducer';
import type { GameState } from '../types';

const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

/** Plays one battle; `players[seat]` is 'ai' or 'random'. Returns the winner (or undefined for a stalemate cap) and the number of steps. */
function play(scenarioId: string, players: ('ai' | 'random')[], seed: number, cap = 4000) {
  const rand = lcg(seed);
  let s: GameState = gameReducer(defaultState, { type: "SELECT_SCENARIO", scenarioId });
  let steps = 0;
  while (s.phase !== 'game-over' && steps++ < cap) {
    const seat = actorOf(s)!;
    let a;
    if (players[seat] === 'ai') a = chooseAction(s, seat, rand);
    else { const l = legalActions(s, seat); a = l.length ? l[Math.floor(rand() * l.length)] : null; }
    expect(a, `a move exists for seat ${seat} in phase ${s.phase} (scenario ${scenarioId})`).not.toBeNull();
    s = applyOnline(s, seat, a!);   // the server's own gatekeeper: throws on any illegal move
  }
  return { winner: s.phase === 'game-over' ? s.winner : undefined, steps, over: s.phase === 'game-over' };
}

describe('computer opponent', () => {
  it('only ever plays legal moves and finishes every scenario against itself', () => {
    for (const sc of SCENARIOS) {
      const r = play(sc.id, ['ai', 'ai'], 7);
      expect(r.over, `${sc.id} finished in ${r.steps} steps`).toBe(true);
    }
  }, 120_000);

  it('beats a random mover most of the time', () => {
    let aiWins = 0, games = 0, unfinished = 0;
    for (const sc of SCENARIOS) for (const aiSeat of [0, 1]) for (let k = 0; k < 2; k++) {
      const pl: ('ai' | 'random')[] = aiSeat === 0 ? ['ai', 'random'] : ['random', 'ai'];
      const r = play(sc.id, pl, 100 + games);
      games++; if (!r.over) unfinished++; else if (r.winner === aiSeat) aiWins++;
    }
    console.log(`AI won ${aiWins} of ${games} against a random mover (${unfinished} unfinished)`);
    expect(unfinished).toBe(0);
    expect(aiWins / games).toBeGreaterThan(0.75);
  }, 300_000);
});
