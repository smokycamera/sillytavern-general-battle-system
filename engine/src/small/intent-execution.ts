import { abilityTargetReason, weaponTargetReason } from '../actions.js';
import { isAirborne, sameLayer } from '../aerial.js';
import { armsWeaponReason } from '../arms.js';
import { batchWeapons, weaponModeFor } from '../equipment-batches.js';
import { rangedScreen } from '../guard-screen.js';
import { liveTraces } from '../intel.js';
import { isRangedWeapon } from '../loadout.js';
import { MEMBER_HEALTH_MODEL } from '../member-health.js';
import { canSpot } from '../observation.js';
import type { Combatant } from '../types.js';
import { nonSkillActionAvailable } from './action-cost.js';
import { recordEvent } from './battle-events.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { walkPath } from './battlefield-movement.js';
import { findIntentRoute, intentPlace, intentRouteFailure } from './intent-path.js';
import { intactStructure, isElevated, meleeContact } from './layers.js';
import { gridAbility } from './skill-range.js';
import { skillTargetReason } from './skill-targets.js';
import { canOccupy, cellLabel, gridDistance, movementStepCost, unitLineOfSight } from './spatial.js';
import { gatePositionReason } from './structures.js';
import type { UnitIntent } from './team-tactics.js';
import { gridWeapon } from './weapon-range.js';

export function knownIntentTargets(battle: SmallBattle, unit: Combatant): Combatant[] {
  const known = battle.visibleCombatants(unit.side);
  return [...known, ...liveTraces(battle[runtime].intel, unit.side, battle.round, new Set(known.map(u => u.id)))
    .flatMap(t => t.seen && t.cell !== undefined ? [{ ...t.seen, pos: t.cell }] : [])];
}

/** Complete as much of the directed route as this activation permits, then fight in place.
 * Each step uses the normal engine executor, including reactions, capacity and action costs. */
export function followIntent(battle: SmallBattle, unit: Combatant, intent: UnitIntent): void {
  if (intent.mode === 'use_ability' && battle[runtime].intentUseDone) return;
  const field = battle.battlefield, blocked = new Set<number>();
  let reportedBlocked = false;
  const feedback = (reason: string, temporary: boolean) => recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unit.id],
    intentFailure: { unitId: unit.id, ...(intent.cell !== undefined ? { cell: intent.cell } : {}), temporary },
    text: `${unit.name} 指令未完成${intent.cell === undefined ? '' : '（目标' + cellLabel(field, intent.cell) + '）'}：${reason}` });
  const structureCommand = intent.mode === 'attack' && !intent.targetId && intent.cell !== undefined;
  const weapons = batchWeapons(unit);
  const structureModes = [...weapons.map(w => weaponModeFor(unit,w)), ...unit.abilities.filter(a => a.effects.some(e => e.op === 'damage')).map(a => 'ability:' + a.id)];
  const structureMode = (actor: Combatant) => structureModes.map(mode => ({ mode, ...battle.structurePreview(unit.id, intent.cell!, mode, actor) }))
    .filter(p => !p.reason).sort((a, b) => b.damage - a.damage)[0]?.mode;
  for (let step = 0; step < field.tiles.length * 2 && battle.isTurnOf(unit.id) && unit.status === 'ready' && !battle.isOver(); step++) {
    if (structureCommand && (!intactStructure(field, intent.cell!) || !nonSkillActionAvailable(battle, unit.id))) break;
    const known = battle.visibleCombatants(unit.side), remembered = knownIntentTargets(battle, unit);
    const target = remembered.find(u => u.id === intent.targetId && (intent.mode === 'use_ability' ? ['ready', 'routing', 'dying'].includes(u.status) : u.side !== unit.side && ['ready', 'routing'].includes(u.status)));
    const ability = intent.mode === 'use_ability' ? unit.abilities.find(a => a.id === intent.abilityId) : undefined;
    const cast = () => {
      const result = battle.useAbility(unit.id, ability!.id, ability!.target === 'zone' ? 'cell:' + target!.pos : target!.id);
      if (result.ok) battle[runtime].intentUseDone = true;
      if (!result.ok) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unit.id], text: `${unit.name} 无法按指令使用${ability!.name}：${result.reason}` });
    };
    if (ability && target && !skillTargetReason(battle, unit, battle.itemUse(unit, ability, target).ability, target)) { cast(); break; }
    const support = known.find(u => u.id === intent.supportId && u.side === unit.side && ['ready', 'routing'].includes(u.status));
    const gateCommand = intent.mode === 'open_gate' || intent.mode === 'close_gate';
    const door = gateCommand && intactStructure(field, intent.cell!);
    if (gateCommand && (!door || door.kind !== 'gate' || door.gateState === (intent.mode === 'open_gate' ? 'open' : 'closed'))) break;
    const destination = gateCommand || structureCommand || intent.cell === undefined ? undefined : intentPlace(field, unit, intent.cell) ?? { cell: intent.cell, layer: 'ground' as const };
    const attackPosition = (actor: Combatant) => !!target && weapons.some(weapon => {
      if (armsWeaponReason(actor,weapon)) return false;
      const ranged = isRangedWeapon(weapon), adapted = gridWeapon(weapon, battle.rules.combatModel === MEMBER_HEALTH_MODEL, battle.rules.armsModel);
      // 扑击的接敌格按落地后的状态判定，不能把目标头顶当作可攻击落点。
      const landing = isAirborne(actor) && !isAirborne(target) && !ranged;
      const strike = landing ? { ...actor, airborne: false, elevation: undefined } : actor;
      if (landing && !canOccupy(field, known, strike, strike.pos!)) return false;
      return !weaponTargetReason({ actor: strike, target, weapon: adapted, ranged, distance: battle.dist(strike, target), field, units: known })
        && (ranged || meleeContact(field, strike, target)) && (weapon?.indirect
          ? known.some(observer => observer.side === unit.side && observer.status === 'ready' && canSpot(battle.observationContext(known), observer, target))
          : unitLineOfSight(field, strike, target))
        && (!ranged || !rangedScreen(strike, target, weapon, known, { mode: 'small', width: field.width, battlefield: field }, conditionMap(battle)));
    });
    const goal = (actor: Combatant) => gateCommand ? !gatePositionReason(battle, actor, intent.cell!, known)
      : structureCommand ? structureMode(actor) !== undefined
      : intent.mode === 'attack' ? attackPosition(actor)
      : intent.mode === 'use_ability' ? !!ability && !!target && !abilityTargetReason({ actor, ability: gridAbility(battle.itemUse(actor, ability, target).ability, actor.armsModel), target,
          distance: battle.dist(actor, target), field, units: known }) && unitLineOfSight(field, actor, target)
      : intent.mode === 'support' ? !!support && sameLayer(actor, support) && gridDistance(field, actor.pos!, support.pos!) <= 1 && actor.pos !== support.pos
      : !!destination && actor.pos === destination.cell && isElevated(actor) === (destination.layer === 'platform');
    if (goal(unit)) {
      if (structureCommand) { battle.attackStructure(unit.id, intent.cell!, structureMode(unit)!); continue; }
      if (gateCommand && !battle.gateReason(unit.id, intent.cell!)) battle.toggleGate(unit.id, intent.cell!);
      if (ability && target) cast();
      break;
    }
    if (!gateCommand && !structureCommand && (['attack', 'use_ability'].includes(intent.mode) && !target || intent.mode === 'support' && !support || !['attack', 'support', 'use_ability'].includes(intent.mode) && !destination)) break;
    const toward = gateCommand || structureCommand ? intent.cell : intent.mode === 'attack' || intent.mode === 'use_ability' ? target?.pos : intent.mode === 'support' ? support?.pos : destination?.cell;
    let reachable: Combatant[] = [];
    let route = findIntentRoute(field, unit, known, goal, (actor, cell) => !gatePositionReason(battle, actor, cell, known),
      battle.movementBudget(unit.id), battle.climbMovementCost(unit.id), battle.fieldTags, blocked, undefined, actors => { reachable = actors; });
    if (!route && !reportedBlocked) {
      feedback(intentRouteFailure(field, unit, known, reachable, toward, battle.visibleCells(unit.side), (actor, cell) => !gatePositionReason(battle, actor, cell, known)), false);
      reportedBlocked = true;
    }
    // An occupied assigned cell still needs to be approached, then cleared or vacated.
    if (!route && destination && !canOccupy(field, known, { ...unit, elevation: destination.layer === 'platform' ? 1 : undefined }, destination.cell))
      route = findIntentRoute(field, unit, known, actor => isElevated(actor) === (destination.layer === 'platform') && gridDistance(field, actor.pos!, destination.cell) === 1,
        (actor, cell) => !gatePositionReason(battle, actor, cell, known), battle.movementBudget(unit.id), battle.climbMovementCost(unit.id), battle.fieldTags, blocked);
    if (!route && toward !== undefined) route = findIntentRoute(field, unit, known, goal, (actor, cell) => !gatePositionReason(battle, actor, cell, known),
      battle.movementBudget(unit.id), battle.climbMovementCost(unit.id), battle.fieldTags, blocked, actor => gridDistance(field, actor.pos!, toward));
    if (!route) break;
    const next = route[0]; if (!next) break;
    const before = unit.pos, beforeLayer = unit.elevation;
    if (next.kind === 'open') {
      const reason = battle.gateReason(unit.id, next.cell); if (reason) { if (!reportedBlocked) feedback(reason, true); break; }
      battle.toggleGate(unit.id, next.cell); continue;
    }
    if (next.kind === 'climb') {
      const reason = battle.climbReason(unit.id, next.cell); if (reason) { if (!reportedBlocked) feedback(reason, true); break; }
      battle.climb(unit.id, next.cell);
    } else {
      const cost = movementStepCost(field, next.cell, unit, battle.fieldTags, unit.pos);
      if (cost > battle.movementLeft(unit.id)) { if (!reportedBlocked) feedback('路线可通行，本轮剩余移动额度不足', true); break; }
      walkPath(battle, unit.id, { cells: [unit.pos!, next.cell], cost }, { spend: true, haste: true, opportunity: true });
    }
    if (before === unit.pos && beforeLayer === unit.elevation) {
      blocked.add(next.cell + (next.layer === 'platform' ? field.tiles.length : 0));
      if (next.kind === 'climb') break;
    }
  }
}
