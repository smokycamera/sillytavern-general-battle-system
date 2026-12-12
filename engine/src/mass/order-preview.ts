import { abilityRangeDistance } from '../actions.js';
import { isAirborne, rangedTargetDistance } from '../aerial.js';
import { canAnchorArea, zoneTarget } from '../area-effects.js';
import { healingYield } from '../combat-model.js';
import { previewAttack } from '../damage.js';
import { diceAvg } from '../data/weapons.js';
import { hasteAttackScale } from '../haste.js';
import { MEMBER_HEALTH_MODEL } from '../member-health.js';
import { moraleChangePreview } from '../morale.js';
import { recoveryCapacity } from '../recovery.js';
import { areaSkillEffectLines, skillEffectLines } from '../skill-effects.js';
import { moveEffects, movementOnlySkill } from '../skill-movement.js';
import {
  abilityFlightPreview, mountedShotDestination, orderAttackOptions, previewAttackWithEnvironment,
  skillAttackOptions, vehicleShotDestination,
} from './attack-context.js';
import { conditionMap } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import { FORMATION_NODES, formationDistance, formationNode, formationNodeDistance } from './formation.js';
import { chargeDestination, denialSources, diveDestination, maneuverDestination, nodeLabel, takeoffThreats } from './movement-options.js';
import { orderReason, planningUnits } from './order-rules.js';
import { skillMoveNode, skillWithdrawNode, supportTargets } from './skill-targets.js';

export function orderPreview(battle: MassBattle, order: Order): { distance?: number; rangeDistance?: number; effects?: string[]; fallChance?: number; areaTargets?: string[]; areaTargetIds?: string[]; areaPreviews?: import('../actions.js').ActionPreview['areaPreviews']; vehicleMove?: typeof FORMATION_NODES[number]; withdrawal?: typeof FORMATION_NODES[number]; weaponName?: string; approach?: typeof FORMATION_NODES[number]; moraleBefore?: number; moraleAfter?: number; breakChance?: number; rallyChance?: number; healing?: number; reason?: string; preview?: ReturnType<typeof previewAttack>; landing?: typeof FORMATION_NODES[number]; extraFatigue?: number; forcedLanding?: typeof FORMATION_NODES[number]; fallDamage?: number; forcedExit?: boolean; reactions?: string[]; layer?: 'air' | 'ground'; destination?: typeof FORMATION_NODES[number] } {
  const known = planningUnits(battle, order), reason = orderReason(battle, order, known);
  if (reason) return { reason };
  if (order.type === 'reload') return { effects: ['装填时间减少1轮'] };
  if (['shift-left', 'shift-right', 'rank-forward', 'rank-back'].includes(order.type)) {
    const destination = maneuverDestination(battle, order, known), actor = battle.byId(order.unitId);
    return { destination, layer: isAirborne(actor) ? 'air' : 'ground', ...(order.type === 'rank-forward' && destination && denialSources(battle, actor, destination, known).length ? { reactions: denialSources(battle, actor, destination, known).map(u => u.name) } : {}) };
  }
  if (order.type === 'brace' && battle.byId(order.unitId).combatModel === MEMBER_HEALTH_MODEL && battle.byId(order.unitId).shield) return {
    effects: ['正面防御提高，持盾时掩护同阵位队友。'],
  };
  if (order.type === 'takeoff' || order.type === 'land') { const actor = battle.byId(order.unitId); return { destination: formationNode(actor), layer: order.type === 'takeoff' ? 'air' : 'ground', ...(order.type === 'takeoff' ? { reactions: takeoffThreats(battle, actor, known).map((u) => u.name) } : {}) }; }
  if (order.type === 'ability') {
    const source = battle.effectiveUnit(battle.byId(order.abilityActorId ?? order.unitId), known), listed = source.abilities.find((a) => a.id === order.abilityId)!;
    const target = listed.target === 'self' ? source : listed.target === 'zone' ? zoneTarget(battle.observationContext(known),source,order.targetId) : known.find((u) => u.id === order.targetId);
    const itemUse = battle.itemUse(source, listed, target, known);
    if (itemUse.reason) return { reason: itemUse.reason };
    const ability = itemUse.ability;
    if (target && movementOnlySkill(ability)) return { destination: formationNode(target), layer: isAirborne(source) ? 'air' : 'ground', effects: skillEffectLines(battle.observationContext(known), source, target, ability) };
    // 带突进/闪现的技能从位移后的阵位出手。
    const move = target ? skillMoveNode(battle, source, ability, target, known) : {};
    const actor = move.node ? { ...source, formationPosition: move.node.id } : source;
    const healing = ability.effects.find((e) => e.op === 'heal'), morale = ability.effects.find((e) => e.op === 'morale'), damage = ability.effects.find((e) => e.op === 'damage');
    const strike = target && damage ? previewAttackWithEnvironment(battle, { attacker: actor, defender: battle.effectiveUnit(target, known), rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, known, actor, target, ability, damage, !!move.charge) }, known) : undefined;
    const area = target && (ability.area || (damage?.shape ?? ability.shape) === 'burst') ? supportTargets(battle, actor, ability, target, known) : [];
    const supportArea = canAnchorArea(ability, battle.rules) && area.length > 0 && !damage;
    const areaPreviews = damage ? area.map((affected) => ({
      targetId: affected.id,
      ...previewAttackWithEnvironment(battle, { attacker: actor, defender: battle.effectiveUnit(affected, known), rules: battle.rules,
        conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry,
        ...skillAttackOptions(battle, known, actor, affected, ability, damage, !!move.charge && affected.id === target?.id) }, known),
    })) : [];
    return target ? {
      distance: formationDistance(source, target),
      rangeDistance: abilityRangeDistance(source, ability, target, formationDistance(source, target), 'mass'),
      ...(move.node ? { approach: move.node } : {}),
      ...(moveEffects(ability).after && skillWithdrawNode(battle, actor, known) ? { withdrawal: skillWithdrawNode(battle, actor, known) } : {}),
      effects: [...(move.node ? [(move.mode === 'dash' ? '先突进至' : '先闪现至') + nodeLabel(move.node) + (move.charge ? '，以冲锋接敌' : '')] : []), ...(supportArea ? areaSkillEffectLines(battle.observationContext(known), actor, area, ability) : skillEffectLines(battle.observationContext(known), actor, target, ability))],
      ...(strike ? { preview: strike } : {}),
      ...(area.length ? { areaTargets: area.map((u) => u.name), areaTargetIds: area.map((u) => u.id), areaPreviews } : {}),
      ...abilityFlightPreview(battle, actor, target, ability, known),
      ...(morale ? moraleChangePreview(battle.observationContext(known), target, morale.amount, battle.rules.morale.breakAt,
        battle.traitRegistry, ability.effects.flatMap((e) => e.op === 'condition' ? [{ id: e.conditionId, dur: e.dur }] : [])) : {}),
      ...(healing ? { healing: (supportArea ? area : [target]).reduce((sum, affected) => sum + Math.min(recoveryCapacity(affected), healingYield(actor, affected, healing.amount ?? diceAvg(healing.dice!), !!ability.itemSourceId, healing.power)), 0) } : {}),
    } : {};
  }
  const actor = battle.byId(order.unitId), target = known.find((u) => u.id === order.targetId);
  const landing = ['attack', 'charge'].includes(order.type) && target && isAirborne(actor) && !isAirborne(target) ? diveDestination(battle, actor, target, known) : undefined;
  const approach = order.type === 'charge' && target ? chargeDestination(battle, actor, target, known) : undefined;
  if (!['attack', 'charge', 'volley'].includes(order.type)) return {};
  const attack = { ...orderAttackOptions(battle, order, known), actionDamageScale: order.haste ? hasteAttackScale(actor) : 1 };
  const vehicleMove = order.type === 'volley' && target ? vehicleShotDestination(battle, actor, target, known) : undefined;
  return { distance: formationDistance(attack.attacker, attack.defender),
    rangeDistance: attack.ranged ? rangedTargetDistance(attack.attacker, attack.defender, formationDistance(attack.attacker, attack.defender), 'mass') : formationDistance(attack.attacker, attack.defender),
    ...(vehicleMove ? { vehicleMove, reactions: takeoffThreats(battle, actor, known).filter((u) => formationNodeDistance(formationNode(u), vehicleMove) > 1).map((u) => u.name) } : {}), preview: previewAttackWithEnvironment(battle, attack, known), weaponName: attack.weaponOverride?.name,
    ...(approach ? { approach, reactions: denialSources(battle, actor,approach,known).map(u=>u.name) } : {}), ...(order.type === 'volley' && target && mountedShotDestination(battle, actor, target, known) ? { withdrawal: mountedShotDestination(battle, actor, target, known) } : {}), ...(landing ? { landing: approach ?? landing, extraFatigue: 1 } : {}) };
}
