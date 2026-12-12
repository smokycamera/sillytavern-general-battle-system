import { controlPolicy } from '../battle-control.js';
import { recordEvent } from './battle-events.js';
import { runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';

export function usingHaste(battle: SmallBattle, actorId: string): boolean { return battle.hasteAvailable(actorId) && (battle.hasteSelected.has(actorId) || battle.actedThisTurn.has(actorId)); }

export function nonSkillActionAvailable(battle: SmallBattle, actorId: string): boolean {
  const actor = battle.byId(actorId);
  if (battle.platforms.sheltered(actor)) return false;
  if (controlPolicy(actor) === 'charmed' && !battle[runtime].controlledExecution.has(actorId)) return false;
  if (actor.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn)) return false;
  return !battle.actedThisTurn.has(actorId) || battle.hasteAvailable(actorId);
}

export function spendAction(battle: SmallBattle, actorId: string, haste = usingHaste(battle, actorId)): void {
  if (haste) { battle.hasteSpent.set(actorId, battle.round); battle.hasteSelected.delete(actorId); }
  else battle.actedThisTurn.add(actorId);
}

export function activateHasteMovement(battle: SmallBattle, actorId: string): void {
  if (!battle.hasteSelected.has(actorId) || !battle.hasteAvailable(actorId)) return;
  battle.hasteMovement.set(actorId, battle.movementBudget(actorId));
  battle.hasteSpent.set(actorId, battle.round); battle.hasteSelected.delete(actorId);
  recordEvent(battle, { round: battle.round, kind: 'move', participants: [actorId], text: battle.byId(actorId).name + ' 使用加速动作' });
}
