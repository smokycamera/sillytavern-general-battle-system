import { fallDamage, flightCapabilityReason, isAirborne, sameLayer } from '../aerial.js';
import { denialReady } from '../arms.js';
import { combatHostile, controlReactionAllowed } from '../battle-control.js';
import { baseMechanism } from '../data/weapons.js';
import { meleeWeapon } from '../loadout.js';
import { canSpot } from '../observation.js';
import { formationMarchSteps } from '../tactics.js';
import type { Combatant } from '../types.js';
import { conditionMap } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import {
  FORMATION_NODES, type FormationNode, RANKS, formationCanOccupy, formationDistance, formationNode,
  formationNodeDistance, formationScreened,
} from './formation.js';

/** 战报用阵位名，与既有机动记录同一写法。 */
export const nodeLabel = (node: FormationNode): string => `${node.side === 'ally' ? '我方' : '敌方'}${node.wing}${{ front: '前线', rear: '支援', reserve: '预备' }[node.rank]}`;

export function maneuverDestination(battle: MassBattle, order: Order, units = battle.combatants, stepsOverride?: number) {
  const actor = units.find((u) => u.id === order.unitId)!;
  let node = formationNode(actor);
  if (!['rank-forward', 'rank-back', 'shift-left', 'shift-right'].includes(order.type)) return node;
  const steps = stepsOverride ?? (actor.numericModel || ['rank-forward', 'rank-back'].includes(order.type) ? Math.floor(formationMarchSteps(actor, battle.fieldTags) + 1e-9) : 1);
  for (let step = 0; step < steps; step++) {
    const rankIndex = RANKS.indexOf(node.rank) + (order.type === 'rank-forward' ? -1 : order.type === 'rank-back' ? 1 : 0);
    const x = node.x + (order.type === 'shift-left' ? -1 : order.type === 'shift-right' ? 1 : 0);
    const dy = (order.type === 'rank-forward' ? -1 : order.type === 'rank-back' ? 1 : 0) * (actor.side === 'enemy' ? -1 : 1);
    const target = actor.formationPosition !== undefined ? FORMATION_NODES.find((n) => n.x === x && n.y === node.y + dy) : FORMATION_NODES.find((n) => n.side === actor.side && n.x === x && n.rank === RANKS[rankIndex]);
    if (!target || target.id === node.id || !formationCanOccupy(units, actor, target, battle.attached, battle.formationSlots ?? 3)) break;
    node = target;
  }
  return node;
}

export function flightOrderReason(battle: MassBattle, unit: Combatant, airborne: boolean, units = battle.combatants): string | undefined {
  if (isAirborne(unit) === airborne) return airborne ? '已经在空中' : '已经在地面';
  if (airborne) {
    const reason = flightCapabilityReason(unit, battle.conditions, battle); if (reason) return reason;
    if (battle.attached.has(unit.id) && (unit.body ?? 'human') === 'human') return '该飞行编队不能承载随队者升空';
  }
  if (!formationCanOccupy(units, { ...unit, airborne }, formationNode(unit), battle.attached, battle.formationSlots ?? 3)) return '同层落点容量不足或有敌方占位';
  return undefined;
}

export function diveDestination(battle: MassBattle, unit: Combatant, target: Combatant, units = battle.combatants) {
  const from = formationNode(unit), to = formationNode(target);
  return FORMATION_NODES.filter((node) => formationNodeDistance(from, node) <= 1 && formationNodeDistance(node, to) === 1
    && formationCanOccupy(units, { ...unit, airborne: false }, node, battle.attached, battle.formationSlots ?? 3))
    .sort((a, b) => formationNodeDistance(from, a) - formationNodeDistance(from, b) || a.y - b.y || a.x - b.x)[0];
}

/** 冲锋是一格真实接近；相邻缠斗没有助跑，落点仍受占位和地空层限制。 */
export function chargeDestination(battle: MassBattle, unit: Combatant, target: Combatant, units = battle.combatants) {
  if (formationDistance(unit, target) !== 2) return undefined;
  const from = formationNode(unit), to = formationNode(target);
  const arrival = isAirborne(unit) && !isAirborne(target) ? { ...unit, airborne: false } : unit;
  return FORMATION_NODES.filter((node) => formationNodeDistance(from, node) === 1 && formationNodeDistance(node, to) === 1
    && formationCanOccupy(units, unit, node, battle.attached, battle.formationSlots ?? 3) && formationCanOccupy(units, arrival, node, battle.attached, battle.formationSlots ?? 3))
    .sort((a, b) => Math.abs(a.x - from.x) - Math.abs(b.x - from.x) || a.y - b.y || a.x - b.x)[0];
}

export function landingOutcome(battle: MassBattle, unit: Combatant, units = battle.combatants) {
  const from = formationNode(unit), grounded = { ...unit, airborne: false };
  const landing = FORMATION_NODES.filter((node) => formationNodeDistance(from, node) <= 1 && formationCanOccupy(units, grounded, node, battle.attached, battle.formationSlots ?? 3))
    .sort((a, b) => formationNodeDistance(from, a) - formationNodeDistance(from, b) || a.y - b.y || a.x - b.x)[0];
  return { landing, fallDamage: fallDamage(unit), forcedExit: !landing };
}

export function denialSources(battle: MassBattle, actor: Combatant, destination: FormationNode, units = battle.visibleCombatants(actor.side), spent = new Set<string>()): Combatant[] {
  if (isAirborne(actor)) return [];
  const arrival={...actor,formationPosition:destination.id};
  return units.filter(holder => combatHostile(holder,actor,battle.combatants) && denialReady(holder,conditionMap(battle)) && !spent.has(holder.id)
    && holder.denialTriggered?.round !== battle.round && sameLayer(holder,arrival) && formationDistance(holder,actor)>2 && formationDistance(holder,arrival)<=2
    && controlReactionAllowed(holder,arrival,battle.combatants,formationDistance(holder,arrival)) && canSpot(battle.observationContext(units),holder,arrival)
    && !formationScreened(holder,arrival,units));
}

export function takeoffThreats(battle: MassBattle, actor: Combatant, units = battle.combatants): Combatant[] {
  return units.filter((foe) => combatHostile(foe, actor, battle.combatants) && foe.status === 'ready' && !battle.isAttached(foe.id) && !isAirborne(foe) && formationDistance(foe, actor) <= 1
    && meleeWeapon(foe) && !foe.suppression && !foe.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn || battle.conditions.get(c.id)?.preventAttack && baseMechanism(meleeWeapon(foe)) !== 'natural'));
}
