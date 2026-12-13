// Rules for who may do what in an invite-link game, shared by the server (which enforces them) and the client (which shows them).
import type { GameState } from '../types';
import { SCENARIOS } from '../data/scenarios';
import { canRollDice, gameReducer, type GameAction } from './gameReducer';
import { getCard } from '../data/cards';

/** Whose move the game is waiting on: 0 or 1 (the creator picks the scenario first), or null once it is over. */
export function actorOf(s: GameState): 0 | 1 | null {
  switch (s.phase) {
    case 'scenario-select': return 0;
    case 'awaiting-reaction': return (1 - s.pendingAction!.actingPlayerIndex) as 0 | 1;
    case 'action-phase':
    case 'roll-phase': return s.currentPlayerIndex;
    case 'game-over': return null;
  }
}

const isIdx = (n: unknown, max = 50) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < max;
const isId = (x: unknown) => typeof x === 'string' && x.length <= 20;

/** Validates untrusted input into a GameAction (RESTART is never accepted from a client), or null. */
export function cleanGameAction(a: unknown): GameAction | null {
  if (!a || typeof a !== 'object') return null;
  const o = a as Record<string, unknown>;
  switch (o.type) {
    case 'SELECT_SCENARIO': return isId(o.scenarioId) ? { type: 'SELECT_SCENARIO', scenarioId: o.scenarioId as string } : null;
    case 'ROLL_DICE': return { type: 'ROLL_DICE' };
    case 'ASSIGN_DICE':
      return Array.isArray(o.diePoolIndices) && o.diePoolIndices.length > 0 && o.diePoolIndices.length <= 6 && o.diePoolIndices.every((i) => isIdx(i, 6)) && isId(o.formationId)
        ? { type: 'ASSIGN_DICE', diePoolIndices: o.diePoolIndices as number[], formationId: o.formationId as string } : null;
    case 'RETURN_DIE': return isId(o.formationId) && isIdx(o.dieIndex, 12) ? { type: 'RETURN_DIE', formationId: o.formationId as string, dieIndex: o.dieIndex as number } : null;
    case 'END_ROLL_PHASE': return { type: 'END_ROLL_PHASE' };
    case 'TAKE_ACTION': return isId(o.formationId) && isIdx(o.actionIndex, 10) ? { type: 'TAKE_ACTION', formationId: o.formationId as string, actionIndex: o.actionIndex as number } : null;
    case 'TAKE_REACTION': return isId(o.formationId) && isIdx(o.actionIndex, 10) ? { type: 'TAKE_REACTION', formationId: o.formationId as string, actionIndex: o.actionIndex as number } : null;
    case 'NO_REACTION': return { type: 'NO_REACTION' };
    case 'PASS_ACTION': return { type: 'PASS_ACTION' };
    case 'RETIRE': return isId(o.formationId) ? { type: 'RETIRE', formationId: o.formationId as string } : null;
    default: return null;
  }
}

/** Is `a` a move `seat` may make now? Returns the problem, or null if fine. */
export function whyNot(s: GameState, seat: 0 | 1, a: GameAction): string | null {
  if (actorOf(s) !== seat) return 'It is not your move.';
  switch (a.type) {
    case 'SELECT_SCENARIO': return s.phase === 'scenario-select' && SCENARIOS.some((x) => x.id === a.scenarioId) ? null : 'Unknown scenario.';
    case 'ROLL_DICE': return canRollDice(s) ? null : 'You cannot roll now.';
    case 'ASSIGN_DICE':
    case 'RETURN_DIE': return s.phase === 'roll-phase' ? null : 'Not the roll phase.';
    case 'END_ROLL_PHASE': return s.phase === 'roll-phase' && !canRollDice(s) ? null : 'Roll your dice first.';
    case 'TAKE_ACTION':
    case 'PASS_ACTION':
    case 'RETIRE': return s.phase === 'action-phase' ? null : 'Not the action phase.';
    case 'TAKE_REACTION':
      return s.phase === 'awaiting-reaction' && s.availableReactions.some((r) => r.formationId === a.formationId && r.actionIndex === a.actionIndex) ? null : 'That is not an available reaction.';
    case 'NO_REACTION':
      return s.phase === 'awaiting-reaction' && s.availableReactions.every((r) => getCard(r.formationId).actions[r.actionIndex]?.voluntary === true) ? null : 'You must react.';
    default: return 'Not allowed.';
  }
}

/** Applies a client action to a game; throws a short message if it is not allowed or changes nothing. */
export function applyOnline(s: GameState, seat: 0 | 1, a: GameAction): GameState {
  const why = whyNot(s, seat, a);
  if (why) throw new Error(why);
  let next: GameState;
  try { next = gameReducer(s, a); } catch { throw new Error('That move is not allowed right now.'); }
  if (next === s) throw new Error('That move is not allowed right now.');
  return next;
}
