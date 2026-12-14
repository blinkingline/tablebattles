import type { GameState } from '../types';
import type { GameAction } from '../engine/gameReducer';
import { getCard } from '../data/cards';

interface Props {
  state: GameState;
  playerIndex: 0 | 1;
  dispatch: (action: GameAction) => void;
  isActive: boolean;
}

export default function DiceRoller({ state, playerIndex, dispatch, isActive }: Props) {
  const player = state.players[playerIndex];
  const isRollPhase = state.phase === 'roll-phase';
  const isCurrentPlayer = state.currentPlayerIndex === playerIndex;
  const canInteract = isActive && isRollPhase && isCurrentPlayer;

  if (!isRollPhase || !canInteract) return null;

  const totalDice = 6;
  const diceOnFormations = player.formations.reduce((sum, f) => sum + f.diceOnCard.length, 0);
  // Special formations consume dice from the pool but store cubes, not dice — track separately
  const specialDiceConsumed = player.formations.reduce((sum, f) => {
    const card = getCard(f.cardId);
    return card.isSpecial ? sum + f.diceAddedThisRoll.length : sum;
  }, 0);
  const poolSize = totalDice - diceOnFormations - specialDiceConsumed;
  // hasRolled: the pool dice have been rolled this phase (or nothing left to roll)
  const hasRolled = player.dicePool.length > 0 || poolSize === 0;

  return (
    <div className="flex items-center gap-2 flex-wrap mt-1">
      {!hasRolled && (
        <button
          onClick={() => dispatch({ type: 'ROLL_DICE' })}
          className="btn"
        >
          Roll {poolSize} {poolSize === 1 ? 'Die' : 'Dice'}
          {diceOnFormations > 0 && <span className="ml-1 text-xs opacity-70">({diceOnFormations} on cards)</span>}
        </button>
      )}

      {hasRolled && (
        <button
          onClick={() => dispatch({ type: 'END_ROLL_PHASE' })}
          className="btn alt"
        >
          End Roll Phase
          {player.dicePool.length > 0 && (
            <span className="ml-1 text-xs opacity-70">(discards {player.dicePool.length} unassigned)</span>
          )}
        </button>
      )}
    </div>
  );
}
