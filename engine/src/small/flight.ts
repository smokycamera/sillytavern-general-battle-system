import { flightCapabilityReason, flightMaintenanceReason, isAirborne } from '../aerial.js';
import { combatHostile, controlReactionAllowed } from '../battle-control.js';
import { weaponModeFor } from '../equipment-batches.js';
import { healingEffectGroups } from '../healing.js';
import { meleeWeapon } from '../loadout.js';
import { revealContacts } from '../observation.js';
import { applyDispel, conditionChance, dispelCandidates } from '../skill-effects.js';
import type { Combatant, EffectOp } from '../types.js';
import { activateHasteMovement } from './action-cost.js';
import { attackModifiers, previewAttackWithEnvironment, skillAttackOptions, weaponContext } from './attack-context.js';
import { resolveAttackWithEnvironment } from './attack.js';
import { applyOnHitTraits, checkDeath, checkGridObjective, landingOutcome } from './battle-effects.js';
import { recordEvent } from './battle-events.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { canOccupy } from './spatial.js';

export function flightRisks(battle: SmallBattle, actorId: string, airborne: boolean): string[] {
  if (!airborne) return [];
  const actor=battle.byId(actorId);
  return battle.visibleCombatants(actor.side).filter(foe=>combatHostile(foe, actor, battle.combatants)&&foe.status==='ready'&&!isAirborne(foe)&&battle.dist(actor,foe)===1&&!foe.suppression&&!battle.reactionSpent.has(foe.id))
    .filter(foe=>{const weapon=meleeWeapon(foe);return weapon&&!weaponContext(battle, foe,actor,{weaponMode:weaponModeFor(foe,weapon)}).reason;}).map(foe=>foe.name+'可能借机一次');
}

export function flightReason(battle: SmallBattle, actorId: string, airborne: boolean): string | undefined {
  const actor = battle.byId(actorId);
  if (actor.ride) return '起降须由平台执行';
  if ((actor.rulesVersion !== 'v2') || actor.status !== 'ready' || !battle.isTurnOf(actorId) || battle.isOver()) return '当前不能改变空地状态';
  if (isAirborne(actor) === airborne) return airborne ? '已经在空中' : '已经在地面';
  if (battle.movementLeft(actorId) < 1) return '起落需要1点移动';
  if (airborne) {
    const reason = flightCapabilityReason(actor, battle.conditions, battle); if (reason) return reason;
  }
  if (!canOccupy(battle.battlefield, battle.visibleCombatants(actor.side), { ...actor, airborne, elevation: undefined }, actor.pos!)) return '当前格没有合法落点或同层容量已满';
  return undefined;
}

export function changeFlight(battle: SmallBattle, actorId: string, airborne: boolean, attackMovement = false): void {
  const reason = battle.flightReason(actorId, airborne); if (reason) throw new Error(reason);
  const actor = battle.byId(actorId);
  if (!attackMovement) activateHasteMovement(battle, actorId);
  battle.movementSpent.set(actorId, (battle.movementSpent.get(actorId) ?? 0) + 1); actor.movedDuringActivation = true; battle.movedThisTurn.add(actorId); delete actor.tacticalPose;
  if (airborne) for (const foe of [...battle.combatants].sort((a, b) => a.id.localeCompare(b.id))) {
    const weapon = meleeWeapon(foe);
    if (actor.status !== 'ready' || flightCapabilityReason(actor, battle.conditions, battle)) break;
    if (!controlReactionAllowed(foe, actor, battle.combatants, battle.dist(foe,actor)) || !combatHostile(foe, actor, battle.combatants) || foe.status !== 'ready' || isAirborne(foe) || battle.dist(actor, foe) !== 1 || !weapon || foe.suppression || battle.reactionSpent.has(foe.id)) continue;
    const context = weaponContext(battle, foe, actor, { weaponMode: weaponModeFor(foe,weapon) }); if (context.reason) continue;
    battle.reactionSpent.add(foe.id); battle.overwatch.delete(foe.id);
    const result = resolveAttackWithEnvironment(battle, { attacker: foe, defender: actor, rng: battle.rng, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry,
      ranged: false, weaponOverride: weapon, ...attackModifiers(battle, foe, actor, context) });
    if (result.hit) applyOnHitTraits(battle, foe, actor, result); checkDeath(battle, actor, foe);
    recordEvent(battle, { round: battle.round, kind: 'attack', text: '起飞借机｜' + result.text, resolution: result });
  }
  actor.airborne = airborne && !flightCapabilityReason(actor, battle.conditions, battle);
  if (actor.airborne || !airborne) delete actor.elevation;
  if (battle[runtime].hasPlatforms) battle.platforms.syncLayers();
  revealContacts(battle.observationContext());
  recordEvent(battle, { round: battle.round, kind: 'move', participants: [actorId], text: `${actor.name} ${actor.airborne ? '起飞' : airborne ? '起飞被中断' : '降落'}，消耗1点移动` });
  checkGridObjective(battle, false);
}

export function abilityFlightPreview(battle: SmallBattle, actor: Combatant, target: Combatant, ability: Combatant['abilities'][number]) {
  if (!isAirborne(target)) return undefined;
  const effects = ability.effects.filter((e): e is Extract<EffectOp, { op: 'condition' }> => e.op === 'condition'
    && !!(battle.conditions.get(e.conditionId)?.skipTurn || battle.conditions.get(e.conditionId)?.preventMove) && conditionChance(target, e) > 0);
  const affected = structuredClone(target);
  for (const effect of healingEffectGroups(ability)) if (effect.op === 'dispel') applyDispel(affected, dispelCandidates(affected, effect));
  const dispelled = !!flightMaintenanceReason(affected, battle.conditions, battle);
  if (!effects.length && !dispelled) return undefined;
  const damage = ability.effects.find((e) => e.op === 'damage');
  const preview = damage ? previewAttackWithEnvironment(battle, { attacker: actor, defender: target, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, actor, target, ability, damage) }) : undefined;
  const hit = preview?.anyHitChance ?? preview?.hitChance ?? 1;
  const fallChance = dispelled ? 1 : 1 - effects.reduce((chance, e) => chance * (1 - conditionChance(target, e) * (e.onDamage ? preview?.damageChance ?? 0 : e.onHit ? hit : 1)), 1);
  return { ...landingOutcome(battle, target, battle.visibleCombatants(actor.side)), fallChance };
}
