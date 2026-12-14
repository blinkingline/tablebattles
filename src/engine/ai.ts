// A computer opponent for Table Battles. It sees exactly what a player sees (the whole board; there is no hidden information),
// lists its legal moves, plays each one on a copy of the state through the real rules reducer, and keeps the move that leaves the board best for it.
import type { GameState } from '../types';
import { getCard } from '../data/cards';
import { actorOf, whyNot } from './online';
import { canAssignDiceSet, canRollDice, gameReducer, type GameAction } from './gameReducer';

type Seat = 0 | 1;

/** How good is this position for `me`? Morale decides the battle, so it dominates; then units on the table and routed formations. */
export function evaluate(s: GameState, me: Seat): number {
  if (s.phase === 'game-over') return s.winner === me ? 1e6 : s.winner === undefined ? 0 : -1e6;
  const opp = (1 - me) as Seat, a = s.players[me], b = s.players[opp];
  const strength = (p: typeof a) => p.formations.reduce((t, f) => (f.isRouted || f.isRetired ? t : t + f.unitsRemaining + f.cubesOnCard * 0.5), 0);
  const routed = (p: typeof a) => p.formations.filter((f) => f.isRouted).length;
  return (a.morale - b.morale) * 14 + (strength(a) - strength(b)) * 3 + (routed(b) - routed(a)) * 4
    + (a.morale <= 2 ? -25 : 0) + (b.morale <= 2 ? 25 : 0);
}

/** The rules sometimes answer an impossible move with only a log line ("cannot Bombard…"); that is not a move. */
const same = (a: GameState, b: GameState) => a === b || (a.phase === b.phase && a.currentPlayerIndex === b.currentPlayerIndex && JSON.stringify({ ...a, log: 0 }) === JSON.stringify({ ...b, log: 0 }));

/** Resolve a pending reaction the way a sensible opponent would (the reply that is worst for `me`), so an attack is judged by its result. */
function settle(s: GameState, me: Seat, depth = 0): GameState {
  if (s.phase !== 'awaiting-reaction' || depth > 4) return s;
  const reactor = (1 - s.pendingAction!.actingPlayerIndex) as Seat;
  const options: GameAction[] = s.availableReactions.map((r) => ({ type: 'TAKE_REACTION' as const, formationId: r.formationId, actionIndex: r.actionIndex }));
  if (whyNot(s, reactor, { type: 'NO_REACTION' }) === null) options.push({ type: 'NO_REACTION' });
  let pick: GameState | null = null, pickScore = reactor === me ? -Infinity : Infinity;
  for (const o of options) {
    let n: GameState; try { n = gameReducer(s, o); } catch { continue; }
    if (same(n, s)) continue;
    const v = evaluate(settle(n, me, depth + 1), me);
    if (reactor === me ? v > pickScore : v < pickScore) { pickScore = v; pick = n; }
  }
  return pick ? settle(pick, me, depth + 1) : s;
}

/** Every move `seat` may make now, each checked against the real rules. */
export function legalActions(s: GameState, seat: Seat): GameAction[] {
  if (actorOf(s) !== seat) return [];
  const out: GameAction[] = [], ok = (a: GameAction) => { if (whyNot(s, seat, a) === null) { try { if (!same(gameReducer(s, a), s)) out.push(a); } catch { /* not legal */ } } };
  const p = s.players[seat];
  switch (s.phase) {
    case 'roll-phase': {
      if (canRollDice(s)) { out.push({ type: 'ROLL_DICE' }); break; }
      const n = p.dicePool.length;
      for (let mask = 1; mask < 1 << n; mask++) {
        const idx = [...Array(n).keys()].filter((i) => mask & (1 << i));
        for (const f of p.formations) if (canAssignDiceSet(s, seat, idx, f.cardId)) out.push({ type: 'ASSIGN_DICE', diePoolIndices: idx, formationId: f.cardId });
      }
      ok({ type: 'END_ROLL_PHASE' });
      break;
    }
    case 'action-phase':
      for (const f of p.formations) {
        getCard(f.cardId).actions.forEach((_, i) => ok({ type: 'TAKE_ACTION', formationId: f.cardId, actionIndex: i }));
        if (getCard(f.cardId).retire) ok({ type: 'RETIRE', formationId: f.cardId });
      }
      ok({ type: 'PASS_ACTION' });
      break;
    case 'awaiting-reaction':
      for (const r of s.availableReactions) ok({ type: 'TAKE_REACTION', formationId: r.formationId, actionIndex: r.actionIndex });
      ok({ type: 'NO_REACTION' });
      break;
    default: break;
  }
  return out;
}

/** The best attack/command available right now, as how much it improves the board for `seat`. 0 when there is none worth taking. */
function bestActionGain(s0: GameState, seat: Seat, base: number): number {
  const s: GameState = s0.phase === 'action-phase' ? s0 : { ...s0, phase: 'action-phase', currentPlayerIndex: seat }; // dice placed in the roll phase are used in this side's next action phase
  let best = 0;
  for (const f of s.players[seat].formations) {
    getCard(f.cardId).actions.forEach((_, i) => {
      let n: GameState; try { n = gameReducer(s, { type: 'TAKE_ACTION', formationId: f.cardId, actionIndex: i }); } catch { return; }
      if (same(n, s)) return;
      best = Math.max(best, evaluate(settle(n, seat), seat) - base);
    });
  }
  return best;
}

/**
 * The move the computer makes for `seat`, or null when it is not its turn / the game is over.
 * `rand` (0..1) only breaks ties, so a game is not played identically twice.
 */
export function chooseAction(s: GameState, seat: Seat, rand: () => number = Math.random): GameAction | null {
  const legal = legalActions(s, seat);
  if (!legal.length) return null;
  const base = evaluate(s, seat);
  // Two sides that keep passing would never end the battle, so the more recent passes in the log, the more willing the computer is to commit dice and attack.
  const stall = s.log.slice(-14).filter((l) => l.includes('passes their action')).length;
  const jitter = () => rand() * 0.01;

  if (s.phase === 'roll-phase') {
    if (legal[0].type === 'ROLL_DICE') return legal[0];
    // Place dice on the formation that makes the best action possible; stop when no placement opens anything new.
    const now = bestActionGain(s, seat, base);
    let best: GameAction | null = null, bestV = stall >= 2 ? -Infinity : now + 0.5;
    for (const a of legal) {
      if (a.type !== 'ASSIGN_DICE') continue;
      let n: GameState; try { n = gameReducer(s, a); } catch { continue; }
      const v = bestActionGain(n, seat, base) + (a.diePoolIndices.length === 1 ? 0 : 0.2) + jitter(); // prefer using more dice only to break ties
      if (v > bestV) { bestV = v; best = a; }
    }
    return best ?? legal.find((a) => a.type === 'END_ROLL_PHASE') ?? legal[0];
  }

  // action phase and reactions: one move deep, with the opponent's reply folded in
  let best: GameAction | null = null, bestV = -Infinity;
  for (const a of legal) {
    let n: GameState; try { n = gameReducer(s, a); } catch { continue; }
    let v = evaluate(settle(n, seat), seat);
    if (a.type === 'PASS_ACTION') v -= 0.5 + stall * 2;         // use an action when one helps at all
    if (a.type === 'RETIRE') v -= 2;                            // retiring is a last resort
    if (a.type === 'NO_REACTION') v += 0.3;                     // declining is free when nothing is gained by reacting
    v += jitter();
    if (v > bestV) { bestV = v; best = a; }
  }
  if (s.phase === 'action-phase' && best && best.type !== 'PASS_ACTION' && best.type !== 'RETIRE' && bestV < base - 3 - stall * 3) return legal.find((a) => a.type === 'PASS_ACTION') ?? best; // never throw units away
  return best;
}
