import { pointBlankModifier, weaponTargetReason } from '../actions.js';
import { isAirborne, sameLayer } from '../aerial.js';
import { armsWeaponReason } from '../arms.js';
import { combatHostile, controlCondition } from '../battle-control.js';
import { type AttackOpts, penetrationContext, previewAttack } from '../damage.js';
import { baseMechanism, diceAvg } from '../data/weapons.js';
import { batchWeapons, weaponCapacity, weaponForMode, weaponModeFor } from '../equipment-batches.js';
import { engagementWidth, sharedParticipants } from '../exposure.js';
import { rangedScreen, rangedScreenReason } from '../guard-screen.js';
import { isRangedWeapon, meleeWeapon, steadyMovingShot, weaponReloadKey } from '../loadout.js';
import { MEMBER_HEALTH_MODEL } from '../member-health.js';
import { moraleAttackMods } from '../morale.js';
import { canSpot, concealedUnit } from '../observation.js';
import { straightGridPath } from '../phase2-traits.js';
import { combatWeapon } from '../power-anchors.js';
import { fatiguePenalty } from '../resources.js';
import { counterMod } from '../rules.js';
import { situationalTraitMods } from '../situational-traits.js';
import { skillAttack } from '../skill-attack.js';
import { targetWidthLimit } from '../target-width.js';
import { activeConditionIds } from '../trait-sources.js';
import type { Combatant, Side } from '../types.js';
import { hasVehicleSize, isVehicleBody } from '../vehicle-size.js';
import { conditionMap, exposedUnits, gridPaths } from './battle-runtime.js';
import type { SmallAttackOpts, SmallBattle } from './battle.js';
import { heightDefense, standingTerrain, unitHeight } from './height-map.js';
import { intactStructure, meleeContact, meleeHeightReason, structureDefense } from './layers.js';
import { type GridPath, canOccupy, meleeLineBlocker, neighbors, unitLineOfSight } from './spatial.js';
import { gridWeapon } from './weapon-range.js';

/** AI 估算假想落点时的观测：某个单位、或某阵营的已知单位，能否看见站在那里的目标。 */
export interface HypotheticalSight { sees(observer: Combatant, target: Combatant): boolean; side(side: Side, target: Combatant): boolean }

export interface WeaponContext {
  weapon: Combatant['weapon'];
  ranged: boolean;
  useSidearm: boolean;
  reason?: string;
  pointBlankPenalty: number;
  landing?: boolean;
}

export function environmentContext<T extends Omit<AttackOpts, 'rng'>>(battle: SmallBattle, opts: T): T {

  opts={...opts,moved: opts.moved ?? (battle.movedThisTurn.has(opts.attacker.id) || opts.attacker.movedDuringActivation),...(battle.battlefield.spatialRulesVersion===2?{heightRules:true,attackerHeight:unitHeight(battle.battlefield,opts.attacker),defenderHeight:unitHeight(battle.battlefield,opts.defender),heightAdvantage:heightDefense(battle.battlefield,opts.defender,opts.attacker)}:{})};
  const units = exposedUnits(battle).map((u) => u.id === opts.attacker.id ? opts.attacker : u.id === opts.defender.id ? opts.defender : u), context = battle.observationContext(units);
  const situational = situationalTraitMods(context, opts.attacker, opts.defender, { ambush: (opts as { ambush?: boolean }).ambush ?? concealedUnit(context, opts.attacker),
    magic: opts.abilityDamage?.delivery === 'magic', ranged: !!opts.ranged, weapon: opts.weaponOverride ?? opts.attacker.weapon,
    flanked: () => units.some((u) => !combatHostile(u, opts.attacker, units) && u.id !== opts.attacker.id && u.status === 'ready' && meleeContact(battle.battlefield, u, opts.defender) && battle.dist(u, opts.defender) <= (1)) });
  return { ...opts, extraMods: [...(opts.extraMods ?? []), ...moraleAttackMods(context, opts.attacker, battle.traitRegistry, battle.observationContext()), ...situational], localTerrain: !!battle.battlefield.layerVersion, defenderMods: [...(opts.defenderMods ?? []), ...(battle.battlefield.layerVersion ? [{ source: 'stance' as const, sourceId: 'structure:def', stackGroup: 'posture:def', category: 'cover' as const, name: '阵地掩护', kind: 'def' as const, type: 'flat' as const, value: structureDefense(battle.battlefield, opts.defender, opts.attacker, !!opts.ranged) }] : [])], fieldTags: battle.fieldTags, attackerTerrain: standingTerrain(battle.battlefield, opts.attacker), defenderTerrain: standingTerrain(battle.battlefield, opts.defender), distance: battle.dist(opts.attacker, opts.defender),
    defenderEngaged: exposedUnits(battle).some((u) => combatHostile(u, opts.defender, units) && u.status === 'ready' && meleeContact(battle.battlefield, u, opts.defender) && battle.dist(u, opts.defender) <= (1)) };
}

export function previewAttackWithEnvironment(battle: SmallBattle, opts: Parameters<typeof previewAttack>[0]) { return previewAttack(environmentContext(battle, opts)); }

/** sight：AI 估算假想落点时由调用方判断谁能在那里看见目标（只用已知单位）；缺省按此刻的实际观测。 */
export function sightReason(battle: SmallBattle, actor: Combatant, target: Combatant, indirect = false, sight?: HypotheticalSight): string | undefined {
  if (sight) {
    // 攻击者自己看得见就同时满足“阵营已观测”；直射看不见即不能打，只有曲射才需要别的观察者。
    const own = !combatHostile(actor, target, battle.combatants) || sight.sees(actor, target);
    if (!own && !indirect) return '当前单位无法观测目标';
    if (!own && !sight.side(actor.side, target)) return '间接火力缺少可见目标的观察者';
  } else {
    const context = battle.observationContext();
    if (combatHostile(actor, target, battle.combatants) && !battle.visibleCombatants(actor.side).some((u) => u.id === target.id)) return '尚未观测到目标';
    if (combatHostile(actor, target, battle.combatants) && !canSpot(context, actor, target) && !indirect) return '当前单位无法观测目标';
    if (indirect && !context.units.some((u) => !combatHostile(u, actor, battle.combatants) && u.status === 'ready' && canSpot(context, u, target))) return '间接火力缺少可见目标的观察者';
  }
  if (unitLineOfSight(battle.battlefield, actor, target)) return undefined;
  if (indirect && battle.combatants.some((u) => !combatHostile(u, actor, battle.combatants) && u.status === 'ready' && unitLineOfSight(battle.battlefield, u, target))) return undefined;
  return indirect ? '间接火力缺少可见目标的观察者' : '硬遮挡阻断视线';
}

export function chargePath(battle: SmallBattle, actor: Combatant, target: Combatant): GridPath | undefined {
  const field = battle.battlefield;
  if (field.layerVersion && !isAirborne(actor) && (meleeHeightReason(field, actor, target) || ['deep_water', 'shallow_water', 'swamp'].includes(field.tiles[actor.pos!]!))) return undefined;
  const known = battle.visibleCombatants(actor.side), budget = battle.movementLeft(actor.id, false);
  // Validate charging terrain after the normal shortest-route search, preserving its ties.
  const paths = gridPaths(battle, actor, budget).byCell;
  return neighbors(field, target.pos!).map(cell => paths.get(cell))
    .filter((p): p is GridPath => !!p && (!field.layerVersion || isAirborne(actor) || p.cells.every(n => !['deep_water', 'shallow_water', 'swamp'].includes(field.tiles[n]!) && !field.overlays?.[n]?.includes('rubble') && intactStructure(field, n)?.kind !== 'fortification')) && p.cost + (isAirborne(actor) && !isAirborne(target) ? 1 : 0) <= budget && (sameLayer(actor, target) || canOccupy(field, known, { ...actor, airborne: false }, p.cells.at(-1)!)))
    .sort((a, b) => a.cost - b.cost || a.cells.at(-1)! - b.cells.at(-1)!)[0];
}

export function weaponContext(battle: SmallBattle,
  actor: Combatant,
  target: Combatant,
  opts: Pick<SmallAttackOpts, 'charge' | 'ranged' | 'weaponMode'> & { controlRecipient?: boolean } = {},
  shieldingUnits = battle.visibleCombatants(actor.side),
  sight?: HypotheticalSight,
): WeaponContext {
  if (battle.platforms.sheltered(actor) || battle.platforms.sheltered(target)) return {weapon:undefined,ranged:false,useSidearm:false,pointBlankPenalty:0,reason:'乘员在封闭载具内'};
  const distance = battle.dist(actor, target);
  const primaryRanged = isRangedWeapon(actor.weapon);
  const mode = opts.weaponMode ?? 'auto';
  let useSidearm = !!actor.sidearm && (
    mode === 'sidearm' || (mode === 'auto' && primaryRanged && (!!opts.charge || distance === 0))
  );
  if (mode === 'sidearm' && !actor.sidearm) {
    return { weapon: undefined, ranged: false, useSidearm: false, reason: actor.name + ' 没有副武器', pointBlankPenalty: 0 };
  }
  if ((mode === 'auto')) {
    if (opts.charge && meleeWeapon(actor)) return weaponContext(battle, actor,target,{...opts,weaponMode:weaponModeFor(actor,meleeWeapon(actor))},shieldingUnits,sight);
    else {
      const adapt = (w: Combatant['weapon']) => gridWeapon(w, battle.rules.combatModel === MEMBER_HEALTH_MODEL, battle.rules.armsModel);
      const primaryReason = armsWeaponReason(actor, actor.weapon) ?? weaponTargetReason({ actor, target, units: battle.combatants, controlRecipient: opts.controlRecipient, weapon: adapt(actor.weapon), ranged: primaryRanged, distance, reloadLeft: battle.reloadCd.get(actor.id) ?? 0, field: battle.battlefield });
      const secondaryReason = actor.sidearm && (armsWeaponReason(actor, actor.sidearm) ?? weaponTargetReason({ actor, target, units: battle.combatants, controlRecipient: opts.controlRecipient, weapon: adapt(actor.sidearm), ranged: isRangedWeapon(actor.sidearm), distance, reloadLeft: battle.reloadCd.get(weaponReloadKey(actor, actor.sidearm)) ?? 0, field: battle.battlefield }));
      useSidearm = !!actor.sidearm && !secondaryReason && (!!primaryReason || primaryRanged && !isRangedWeapon(actor.sidearm) && meleeContact(battle.battlefield, actor, target) && distance <= (1));
    }
  }
  const originalWeapon = mode === 'auto' ? (useSidearm ? actor.sidearm : actor.weapon) : weaponForMode(actor,mode);
  if (mode.startsWith('batch:') && !originalWeapon) return {weapon:undefined,ranged:false,useSidearm:false,reason:'武器已不可用',pointBlankPenalty:0};
  const weapon = gridWeapon(originalWeapon, battle.rules.combatModel === MEMBER_HEALTH_MODEL, battle.rules.armsModel);
  const ranged = isRangedWeapon(originalWeapon);
  const blocked = actor.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn || battle.conditions.get(c.id)?.preventAttack && baseMechanism(weapon) !== 'natural');
  let reason = (blocked ? '当前状态禁止武器攻击' : undefined) ?? armsWeaponReason(actor, originalWeapon) ?? weaponTargetReason({
    actor,
    target,
    weapon,
    ranged,
    distance,
    reloadLeft: battle.reloadCd.get(weaponReloadKey(actor, originalWeapon)) ?? 0,
    units: battle.combatants, controlRecipient: opts.controlRecipient,
    charge: !!opts.charge,
    field: battle.battlefield,
  });
  if ((sight ? opts.charge && !sight.sees(actor, target) && !sight.side(actor.side, target) : !battle.visibleCombatants(actor.side).some((u) => u.id === target.id))) reason = opts.charge ? '冲锋目标尚未观测到（视线或距离受限）' : '尚未观测到目标（视线或距离受限）';
  if (['blinded','charmed','confused'].some(id => controlCondition(actor, id)) && !canSpot(battle.observationContext(), actor, target)) reason = '必须以自身感知直接观测目标';
  if (!reason && !opts.charge) reason = sightReason(battle, actor, target, weapon?.indirect, sight);
  if (!reason && !ranged && !opts.charge) {
    const blocker = meleeLineBlocker(battle.battlefield, actor, target, shieldingUnits);
    if (blocker) reason = `近战攻击被${blocker.name}阻挡；长兵器可越过友军，不能越过存活敌军`;
  }
  if (!reason && !ranged) reason = meleeHeightReason(battle.battlefield, actor, target);
  if (!reason && ranged) {
    const guard = rangedScreen(actor, target, weapon, shieldingUnits, { mode: 'small', width: battle.battlefield.width, battlefield: battle.battlefield }, conditionMap(battle));
    if (guard) reason = rangedScreenReason(guard);
  }
  if (!reason && ranged && weapon?.pointBlankPolicy === 'forbid' && battle.combatants.some((u) => combatHostile(u, actor, battle.combatants) && u.status === 'ready' && meleeContact(battle.battlefield, actor, u) && battle.dist(actor, u) === 1)) reason = '被相邻敌人牵制，该武器不能抵近射击';
  if (!reason && opts.charge && (fatiguePenalty(actor) > 0 || actor.suppression || activeConditionIds(actor).some((id) => id === 'slowed' || battle.conditions.get(id)?.preventMove))) reason = '疲劳、压制、减速或定身令冲锋无法完成';
  if (!reason && opts.charge && !chargePath(battle, actor, target)) reason = '冲锋没有可用上限内的合法路径与相邻落点';
  if (reason && mode==='auto' && actor.equipmentBatches) {
    for (const candidate of batchWeapons(actor)) {
      const alternative = weaponModeFor(actor,candidate);
      if (!alternative.startsWith('batch:')) continue;
      const result = weaponContext(battle, actor,target,{...opts,weaponMode:alternative},shieldingUnits,sight);
      if (!result.reason) return result;
    }
  }
  const landing = isAirborne(actor) && !isAirborne(target) && !ranged;
  if (!reason && landing && !opts.charge && ((battle.movementLeft(actor.id) < 1) || !canOccupy(battle.battlefield, battle.visibleCombatants(actor.side), { ...actor, airborne: false }, actor.pos!))) reason = '扑击需要1点降落移动与当前格的合法地面落点';
  if (reason && mode === 'auto' && !opts.charge && actor.equipmentBatches) {
    for (const candidate of batchWeapons(actor)) {
      if (candidate.id === originalWeapon?.id) continue;
      const fallback = weaponContext(battle, actor,target,{...opts,weaponMode:weaponModeFor(actor,candidate)},shieldingUnits,sight);
      if (!fallback.reason) return fallback;
    }
  }
  return {
    weapon,
    ranged,
    useSidearm,
    landing,
    reason,
    pointBlankPenalty: pointBlankModifier(weapon, ranged, meleeContact(battle.battlefield, actor, target) && distance === 1 ? 0 : distance, actor),
  };
}

export function attackModifiers(battle: SmallBattle, attacker: Combatant, target: Combatant, context: WeaponContext, opts: SmallAttackOpts = {}) {
  if (opts.charge && opts.chargeStraight === undefined) opts = { ...opts, chargeStraight: straightGridPath(chargePath(battle, attacker, target)?.cells ?? [], battle.battlefield.width) };
  const attackerId = attacker.id;
  const rangedAttack = context.ranged;
  // 克制矩阵 → 态势修正；战场环境（fieldMod 特质）攻方加值注入
  const counter = counterMod(battle.rules, attacker.archetype, target.archetype);
  const extraMods = [...(opts.extraMods ?? [])];
  if (counter !== 0) {
    extraMods.push({
      source: 'stance',
      name: '兵种克制',
      kind: 'atk',
      type: 'flat',
      value: counter,
    });
  }

  if (context.pointBlankPenalty) {
    extraMods.push({ source: 'stance', name: '抵近射击', kind: 'atk', type: 'flat', value: context.pointBlankPenalty });
  }
  const defenderMods: import('../bonus.js').Modifier[] = [];
  if (!isAirborne(target) && battle.battlefield.tiles[target.pos!] === 'cover' && battle.dist(attacker, target) > 1) defenderMods.push({ source: 'stance', category: 'cover' as const, name: '掩体', kind: 'def', type: 'flat', value: 2 });
  if (attacker.suppression) extraMods.push({ source: 'condition', name: '受压制', kind: 'atk', type: 'flat', value: -2 });
  // 移动后射击惩罚（骑射免疫）；副武器换击/冲锋近战不算射击
  if (
    rangedAttack &&
    !opts.charge &&
    battle.movedThisTurn.has(attackerId) &&
    !(steadyMovingShot(attacker, context.weapon))
  ) {
    extraMods.push({ source: 'stance', category: 'movement' as const, name: '移动射击', kind: 'atk', type: 'flat', value: -2 });
  }

  const participants = attackFrontage(battle, attacker,target,context.ranged);
  return { chargeDistance: opts.chargeDistance, chargeStraight: opts.chargeStraight, extraMods, defenderMods, participants };
}

function attackFrontage(battle: SmallBattle, actor: Combatant, target: Combatant, ranged: boolean) {
  const width = engagementWidth(actor,target,ranged,battle.battlefield,battle.fieldTags);
  return sharedParticipants(actor,battle.combatants.filter(u => u.pos === actor.pos && sameLayer(u,actor)),width,target,ranged);
}

export function volleyFrontage(battle: SmallBattle, actor: Combatant, target: Combatant, ranged: boolean, frontage?: number) {
  return Math.min(weaponCapacity(actor),targetWidthLimit(target,ranged,battle.rules.targetWidthModel ?? null),
    isVehicleBody(actor.body) ? Infinity : frontage ?? attackFrontage(battle, actor,target,ranged));
}

export function batteryPriority(battle: SmallBattle, actor: Combatant, target: Combatant, weapon: NonNullable<Combatant['weapon']>) {
  if (!hasVehicleSize(actor.body)) return undefined;
  const resolved = combatWeapon(weapon,actor,target,battle.rules.weaponOverflow,battle.rules.damageModel,battle.rules.overmatch,battle.rules.overmatchCurve)!;
  const protection = penetrationContext({attacker:actor,defender:target,rules:battle.rules,weaponOverride:weapon},{weapon:resolved});
  return (diceAvg(resolved.baseDice) + (resolved.apDice ? diceAvg(resolved.apDice) : 0))
    * (resolved.damageScale ?? 1) * (resolved.attacks ?? 1) * protection.factor * (protection.overmatchMultiplier ?? 1);
}

export function canVolley(actor: Combatant) {

  if (hasVehicleSize(actor.body)) return weaponCapacity(actor) > 1 && batchWeapons(actor).length >= 2;
  return actor.scale === 'company' && (actor.equipmentBatches?.filter(b => b.mechanics.kind === 'weapon' && b.qty > 0).length ?? 0) >= 2;
}

export function skillAttackOptions(battle: SmallBattle, actor: Combatant, target: Combatant, ability: Combatant['abilities'][number], effect: Parameters<typeof skillAttack>[4], plannedMove = false, charge = false) {
  const base = skillAttack(battle.observationContext(), actor, target, ability, effect, battle.rules);
  if (!ability.weaponUse || !base.weaponOverride) return base;
  const context = weaponContext(battle, actor, target, { weaponMode: weaponModeFor(actor,base.weaponOverride) });
  const modifiers = attackModifiers(battle, actor, target, context, charge ? { charge } : {});
  if (plannedMove && context.ranged && !battle.movedThisTurn.has(actor.id) && !steadyMovingShot(actor, context.weapon)) modifiers.extraMods.push({ source: 'stance', category: 'movement' as const, name: '移动射击', kind: 'atk', type: 'flat', value: -2 });
  return { ...base, ...modifiers, ...(base.participants !== undefined && modifiers.participants !== undefined ? {participants:Math.min(base.participants,modifiers.participants)} : {}), ...(charge ? { charge } : {}) };
}
