import { abilityUsabilityReason } from '../actions.js';
import { aerialTargetReason, isAirborne } from '../aerial.js';
import { zoneTarget } from '../area-effects.js';
import { armsWeaponReason } from '../arms.js';
import { attackHostile, combatHostile, controlActionReason, controlCondition, controlPolicy } from '../battle-control.js';
import { baseMechanism } from '../data/weapons.js';
import { displayNumber } from '../display-number.js';
import { batchWeapons } from '../equipment-batches.js';
import { rangedScreen, rangedScreenReason } from '../guard-screen.js';
import { chargeCapable } from '../item-model.js';
import { quickItemAction } from '../items.js';
import { isRangedWeapon, meleeWeapon, weaponReloadKey } from '../loadout.js';
import { meleeReach } from '../melee.js';
import { canSpot } from '../observation.js';
import { fatigueLimit, fatiguePenalty } from '../resources.js';
import { moveEffects, movementOnlySkill } from '../skill-movement.js';
import { conjuredTemplate } from '../skill-runtime.js';
import { formationMarchSteps, movementPoints } from '../tactics.js';
import { activeConditionIds, activeTraitIds } from '../trait-sources.js';
import type { Combatant } from '../types.js';
import { mountedShotDestination, rangedWeaponFor, vehicleShotDestination } from './attack-context.js';
import { conditionMap } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import { formationDistance, formationNode, formationScreened, formationShotReason } from './formation.js';
import { chargeDestination, diveDestination, flightOrderReason, maneuverDestination } from './movement-options.js';
import { abilityTargetCheck, skillLandingNodeReason, skillMoveNode, supportTargets } from './skill-targets.js';

/** 固定规划时已知占位；阶段执行仍以当时真实快照校验。 */
export function planningUnits(battle: MassBattle, order: Pick<Order, 'unitId'>): Combatant[] {
  const actor = battle.combatants.find((u) => u.id === order.unitId);
  return actor ? battle.visibleCombatants(actor.side) : [];
}

export function orderReason(battle: MassBattle, order: Order, units = battle.combatants): string | undefined {
  const u = units.find((c) => c.id === order.unitId);
  if (!u || u.status !== 'ready') return '单位不存在或无法行动';
  const source = units.find(c => c.id === (order.abilityActorId ?? u.id)) ?? u;
  const controlTarget = units.find(c => c.id === order.targetId);
  if (['attack','volley','charge','ability','suppress'].includes(order.type)) {
    const ability = source.abilities.find(a => a.id === order.abilityId);
    const reason = controlActionReason(source, controlTarget, battle.combatants, ['ability','charge','suppress'].includes(order.type) ? 'skill' : 'weapon', ability?.target === 'ally' || ability?.target === 'self', ability && controlTarget && (ability.area || ability.shape === 'burst' || ability.effects.some(e => e.op === 'damage' && e.shape === 'burst')) ? supportTargets(battle, source, ability, controlTarget, units).map(t => t.id) : undefined); if (reason) return reason;
    if (controlTarget && ['blinded','charmed','confused'].some(id => controlCondition(source, id)) && !canSpot(battle.observationContext(units), source, controlTarget)) return '必须以自身感知直接观测目标';
    if (ability?.effects.some(e => e.op === 'condition' && e.conditionId === 'charmed')) {
      if (controlTarget && battle.isAttached(controlTarget.id)) return '随队人物受编队掩护，不能单独魅惑';

    }
  }
  if (u.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn)) return '状态令本轮无法行动';
  if (battle.isAttached(u.id)) return '随队人物不能另获独立主任务';
  if (u.bornRound !== undefined && u.bornRound >= battle.round) return '新生单位下轮才能行动';
  const node = formationNode(u);
  if (order.type === 'reload' && u.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.preventAttack)) return '状态令当前不能装填';
  if (order.type === 'reload') return [u.weapon, u.sidearm].some(w => w && (battle.reloadCd.get(weaponReloadKey(u, w)) ?? 0) > 0) ? undefined : '武器不需要装填';
  if (order.type === 'ability') {
    const originalActor = units.find((c) => c.id === (order.abilityActorId ?? u.id));
    const actor = originalActor && battle.effectiveUnit(originalActor, units);
    if (!actor || actor.status !== 'ready' || actor.id !== u.id && battle.attached.get(u.id) !== actor.id) return '技能来源不属于此编队';
    // R25 被魅惑的宿主编队不能动用未受魅惑的随队人物。
    if ((actor.id !== u.id) && controlPolicy(u) === 'charmed') return '随队人物未受魅惑，不替施术者行动';
    let ability = actor.abilities.find((a) => a.id === order.abilityId);
    if (!ability) return '技能不存在';
    if (order.haste && !quickItemAction(actor, ability)) return ability.itemSourceId ? '加速任务只能使用喝、敷类道具' : '加速任务不能使用技能';
    if (actor.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn)) return '技能来源本轮无法行动';
    const rawTarget = ability.target === 'self' ? actor : ability.target === 'zone' ? zoneTarget(battle.observationContext(units),actor,order.targetId) : units.find((c) => c.id === order.targetId);
    const target = rawTarget && battle.effectiveUnit(rawTarget, units);
    if (ability.target === 'zone' && !target) return '请指定地面阵位';
    if (target && ability.target !== 'zone' && !battle.visibleCombatants(actor.side, units).some((u) => u.id === target.id)) return '尚未观测到目标';
    if (target && combatHostile(target, actor, battle.combatants) && battle.isAttached(target.id)) return '随队人物受编队掩护';
    const itemUse = battle.itemUse(actor, ability, target, units);
    if (itemUse.reason) return itemUse.reason;
    ability = itemUse.ability;
    const usable = abilityUsabilityReason(actor, ability); if (usable) return usable;
    // 只有位移的技能选择阵位；带突进/闪现的技能原位够不着时，以位移后的阵位判断。
    let reason = movementOnlySkill(ability) ? skillLandingNodeReason(battle, actor, ability, target, units) : abilityTargetCheck(battle, actor, ability, target, units);
    if (reason && target && !movementOnlySkill(ability) && moveEffects(ability).before) { const plan = skillMoveNode(battle, actor, ability, target, units); reason = plan.node ? undefined : reason + (plan.reason ? '；' + plan.reason : ''); }
    if (reason) return reason;
    if (ability.effects.some((e) => e.op === 'summon' && !conjuredTemplate(e.templateId)) && !battle.summonUnit) return '召唤来源未接入';
    return undefined;
  }
  if (['takeoff', 'land'].includes(order.type)) return flightOrderReason(battle, u, order.type === 'takeoff', units);
  if (order.type === 'brace' && isAirborne(u)) return '空中不能固守地面战线';
  if (['hold', 'brace', 'retreat'].includes(order.type)) return undefined;
  if (['attack', 'charge', 'volley'].includes(order.type) && (order.type==='volley' || baseMechanism(meleeWeapon(u))!=='natural') && u.conditions.some((c) => battle.conditions.get(c.id)?.preventAttack)) return '当前状态禁止武器攻击';
  if (order.type === 'rank-forward' && u.formationPosition === undefined && node.rank === 'front') return '已在前线';
  if (order.type === 'rank-back' && u.formationPosition === undefined && node.rank === 'reserve') return '已在预备队';
  if (['shift-left', 'shift-right', 'rank-forward', 'rank-back'].includes(order.type) && activeConditionIds(u).some((id) => battle.conditions.get(id)?.preventMove)) return '定身状态不能机动';
  if (['shift-left', 'shift-right', 'rank-forward', 'rank-back'].includes(order.type)) {
    if (u.numericModel && formationMarchSteps(u, battle.fieldTags) < 1) return movementPoints(u, battle.fieldTags) > 0 && maneuverDestination(battle, order, units, 1).id !== node.id ? undefined : '当前没有可用移动额度或路线受阻';
    return maneuverDestination(battle, order, units).id === node.id ? '机动路线受阻或已到边界' : undefined;
  }
  const target = units.find((c) => c.id === order.targetId);
  if (!target && order.targetId) return '尚未观测到目标';
  if (!target || !attackHostile(u, target, battle.combatants) || !['ready', 'routing', 'dying'].includes(target.status) || battle.isAttached(target.id)) return '需要合法敌方独立编队';
  if (!battle.visibleCombatants(u.side, units).some((c) => c.id === target.id)) return '尚未观测到目标';
  const aerial = aerialTargetReason(u, target, order.type === 'volley'); if (aerial) return aerial;
  if (order.type === 'volley') {
    if (rangedWeaponFor(battle, u, target, units) || mountedShotDestination(battle, u, target, battle.visibleCombatants(u.side, units)) || vehicleShotDestination(battle, u, target, battle.visibleCombatants(u.side, units))) return undefined;
    const rangedWeapons = batchWeapons(u).filter(isRangedWeapon);
    if (rangedWeapons.length && rangedWeapons.every(w => armsWeaponReason(u,w))) return armsWeaponReason(u,rangedWeapons[0]);
    if (rangedWeapons.length && rangedWeapons.every((w) => (battle.reloadCd.get(weaponReloadKey(u, w)) ?? 0) > 0)) return '武器装填中';
    const weapon = rangedWeapons.find((w) => !armsWeaponReason(u,w) && !(battle.reloadCd.get(weaponReloadKey(u, w)) ?? 0)) ?? u.weapon;
    const guard = rangedScreen(u, target, weapon, units.filter(c => !battle.isAttached(c.id)), { mode: 'mass' }, conditionMap(battle));
    if (guard) return rangedScreenReason(guard);
    return formationShotReason({ ...u, weapon }, target, units.filter((c) => !battle.isAttached(c.id))) ?? '武器装填中';
  }
  if (order.type === 'attack' || order.type === 'charge') {
    if (!meleeWeapon(u)) return '近战任务需要实际近战武器，远程副武器不能挥砍';
    if (formationScreened(u, target, units)) return '目标受到前线掩护';
    if (isAirborne(u) && !isAirborne(target) && !diveDestination(battle, u, target, units)) return '扑击缺少相邻合法地面落点';
    if (order.type === 'charge' && (u.suppression || !chargeCapable(u, activeTraitIds(u)))) return '缺少冲锋训练或正被压制';
    if (order.type === 'charge' && fatiguePenalty(u) > 0) return `冲锋前需要重整，疲劳必须低于${displayNumber(fatigueLimit(u) / 2)}`;
    if (order.type === 'charge' && activeConditionIds(u).some((id) => id === 'slowed' || battle.conditions.get(id)?.preventMove)) return '减速或定身状态不能完成冲锋';
    if (order.type === 'charge' && formationDistance(u, target) < 2) return '已经接敌，没有冲锋助跑距离';
    if (order.type === 'charge' && !chargeDestination(battle, u, target, battle.visibleCombatants(u.side, units))) return '冲锋需要一格合法接近路线和相邻落点';
    if (formationDistance(u, target) > (order.type === 'charge' ? 2 : meleeReach(meleeWeapon(u)))) return '目标不在阵位可及范围';
    return undefined;
  }
  return '不支持的任务';
}

/** UI默认方案与自动军令共用；只读取当前可观察事实，不下令、不消耗RNG。 */
export function braceThreat(battle: MassBattle, unit: Combatant, units = battle.visibleCombatants(unit.side)): Combatant | undefined {
  return units.filter(other => combatHostile(other, unit, battle.combatants) && other.status === 'ready' && !battle.isAttached(other.id))
    .sort((a, b) => formationDistance(unit, a) - formationDistance(unit, b) || a.id.localeCompare(b.id))[0];
}

/** 下达指令（面板调用）。特殊指令消耗指挥点。 */
export function confusedOrder(battle: MassBattle, unit: Combatant, target: Combatant): Order | undefined {
  if (target.hp <= 0 || ['dead','fled'].includes(target.status)) return undefined;
  for (const type of ['attack','volley'] as const) { const order: Order = { unitId: unit.id, targetId: target.id, type, automatic: true }; if (!orderReason(battle, order)) return order; }
  return undefined;
}
