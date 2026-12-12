import { pointBlankModifier } from '../actions.js';
import { flightMaintenanceReason, isAirborne, sameLayer } from '../aerial.js';
import { armsWeaponReason } from '../arms.js';
import { combatHostile } from '../battle-control.js';
import { type AttackOpts, previewAttack } from '../damage.js';
import { macroTerrain } from '../environment.js';
import { batchWeapons } from '../equipment-batches.js';
import { engagementWidth, sharedParticipants } from '../exposure.js';
import { rangedScreen } from '../guard-screen.js';
import { healingEffectGroups } from '../healing.js';
import { isRangedWeapon, meleeWeapon, mobileRangedWeapon, mountedShooting, vehicleShooting, weaponReloadKey } from '../loadout.js';
import { moraleAttackMods } from '../morale.js';
import { concealedUnit } from '../observation.js';
import { counterMod } from '../rules.js';
import { situationalTraitMods } from '../situational-traits.js';
import { skillAttack } from '../skill-attack.js';
import { applyDispel, conditionChance, dispelCandidates } from '../skill-effects.js';
import { activeConditionIds } from '../trait-sources.js';
import type { Ability, Combatant } from '../types.js';
import { conditionMap } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import { FORMATION_NODES, formationCanOccupy, formationDistance, formationNode, formationNodeDistance, formationShotReason } from './formation.js';
import { chargeDestination, diveDestination, landingOutcome } from './movement-options.js';

export function environmentContext<T extends Omit<AttackOpts, 'rng'>>(battle: MassBattle, opts: T, world = battle.combatants): T {

  const terrain = macroTerrain(battle.fieldTags);
  const units = world.map((u) => u.id === opts.attacker.id ? opts.attacker : u.id === opts.defender.id ? opts.defender : u), context = battle.observationContext(units);
  const situational = situationalTraitMods(context, opts.attacker, opts.defender, { ambush: (opts as { ambush?: boolean }).ambush ?? concealedUnit(context, opts.attacker),
    magic: opts.abilityDamage?.delivery === 'magic', ranged: !!opts.ranged, weapon: opts.weaponOverride ?? opts.attacker.weapon,
    flanked: () => units.some((u) => !combatHostile(u, opts.attacker, units) && u.id !== opts.attacker.id && u.status === 'ready' && !battle.isAttached(u.id) && sameLayer(u, opts.defender) && formationDistance(u, opts.defender) <= 1) });
  return { ...opts, extraMods: [...(opts.extraMods ?? []), ...moraleAttackMods(context, opts.attacker, battle.traitRegistry, battle.observationContext(world)), ...situational], macroEnvironment: true, fieldTags: battle.fieldTags, attackerTerrain: isAirborne(opts.attacker) ? 'open' : terrain, defenderTerrain: isAirborne(opts.defender) ? 'open' : terrain, distance: formationDistance(opts.attacker, opts.defender),
    defenderEngaged: sameLayer(opts.attacker, opts.defender) && formationDistance(opts.attacker, opts.defender) <= 1 || units.some((u) => combatHostile(u, opts.defender, units) && u.status === 'ready' && !battle.isAttached(u.id) && sameLayer(u, opts.defender) && formationDistance(u, opts.defender) <= 1) };
}

export function previewAttackWithEnvironment(battle: MassBattle, opts: Parameters<typeof previewAttack>[0], world = battle.visibleCombatants(opts.attacker.side)) { return previewAttack(environmentContext(battle, opts, world)); }

export function abilityFlightPreview(battle: MassBattle, actor: Combatant, target: Combatant, ability: Ability, units = battle.combatants) {
  if (!isAirborne(target) || battle.isAttached(target.id)) return undefined;
  const affected = structuredClone(target), controls = ability.effects.filter((e): e is Extract<Ability['effects'][number], { op: 'condition' }> =>
    e.op === 'condition' && !!(battle.conditions.get(e.conditionId)?.skipTurn || battle.conditions.get(e.conditionId)?.preventMove) && conditionChance(target, e) > 0);
  for (const effect of healingEffectGroups(ability)) if (effect.op === 'dispel') applyDispel(affected, dispelCandidates(affected, effect));
  const dispelled = !!flightMaintenanceReason(affected, battle.conditions, battle);
  affected.conditions.push(...controls.map((e) => ({ id: e.conditionId, dur: e.dur })));
  if (!flightMaintenanceReason(affected, battle.conditions, battle)) return undefined;
  const damage = ability.effects.find((e) => e.op === 'damage');
  const known = battle.visibleCombatants(actor.side, units);
  const preview = damage ? previewAttackWithEnvironment(battle, { attacker: actor, defender: target, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, known, actor, target, ability, damage) }, known) : undefined;
  const hit = preview?.anyHitChance ?? preview?.hitChance ?? 1;
  const fallChance = dispelled ? 1 : 1 - controls.reduce((chance, e) => chance * (1 - conditionChance(target, e) * (e.onDamage ? preview?.damageChance ?? 0 : e.onHit ? hit : 1)), 1);
  const result = landingOutcome(battle, affected, battle.visibleCombatants(actor.side, units));
  return { forcedLanding: result.landing, fallDamage: result.fallDamage, forcedExit: result.forcedExit, fallChance };
}

export function rangedWeaponFor(battle: MassBattle, actor: Combatant, target: Combatant, units = battle.combatants, mobileOnly: false | 'riding' | 'vehicle' = false) {
  const weapons = batchWeapons(actor).filter((weapon) =>
    isRangedWeapon(weapon) && !armsWeaponReason(actor,weapon) && (!mobileOnly || (mobileOnly === 'riding' ? mobileRangedWeapon(weapon) : vehicleShooting(actor, weapon))) && !(battle.reloadCd.get(weaponReloadKey(actor, weapon)) ?? 0)
    && !formationShotReason({ ...actor, weapon }, target, units.filter((u) => !battle.isAttached(u.id)))
    && !rangedScreen(actor, target, weapon, units.filter(u => !battle.isAttached(u.id)), { mode: 'mass' }, conditionMap(battle)));
  if (weapons.length < 2) return weapons[0];
  const world = units.map(unit => unit.id === actor.id ? actor : unit.id === target.id ? target : unit);
  // 两槽都能射击时按当前目标的实际收益选武器，不能固定优先主槽的弱武器。
  return weapons.map(weapon => {
    const options = orderAttackOptions(battle, { unitId: actor.id, type: 'volley', targetId: target.id }, world, false, weapon);
    const preview = previewAttackWithEnvironment(battle, options, world);
    return { weapon, score: preview.expectedDamage + (preview.conditionValue ?? 0) };
  }).sort((a, b) => b.score - a.score)[0]!.weapon;
}

export function mountedShotDestination(battle: MassBattle, actor: Combatant, target: Combatant, units = battle.combatants) {
  if (!mountedShooting(actor) || formationDistance(actor, target) > 1 || !sameLayer(actor, target)
    || activeConditionIds(actor).some((id) => battle.conditions.get(id)?.preventMove)) return undefined;
  const from = formationNode(actor), node = FORMATION_NODES.find((n) => n.x === from.x && n.y === from.y + (actor.side === 'enemy' ? -1 : 1));
  if (!node || !formationCanOccupy(units, actor, node, battle.attached, battle.formationSlots ?? 3)) return undefined;
  const future = { ...actor, formationPosition: node.id };
  return rangedWeaponFor(battle, future, target, units, 'riding') ? node : undefined;
}

export function vehicleShotDestination(battle: MassBattle, actor: Combatant, target: Combatant, units = battle.combatants) {
  if (!vehicleShooting(actor) || activeConditionIds(actor).some((id) => id === 'slowed' || battle.conditions.get(id)?.preventMove)) return undefined;
  // 已有合法射击就保持阵位；只有稳定装置允许在同一主任务内短移找射界。
  if (rangedWeaponFor(battle, actor, target, units)) return undefined;
  const from = formationNode(actor), to = formationNode(target);
  return FORMATION_NODES.filter((n) => formationNodeDistance(from, n) === 1 && (n.side === actor.side || actor.formationPosition !== undefined)
    && formationCanOccupy(units, actor, n, battle.attached, battle.formationSlots ?? 3) && rangedWeaponFor(battle, { ...actor, formationPosition: n.id }, target, units, 'vehicle'))
    .sort((a, b) => formationNodeDistance(a, to) - formationNodeDistance(b, to) || a.y - b.y || a.x - b.x)[0];
}

export function skillAttackOptions(battle: MassBattle, units: Combatant[], actor: Combatant, target: Combatant, ability: Ability, effect: Parameters<typeof skillAttack>[4], charge = false) {
  const base = skillAttack(battle.observationContext(units), actor, target, ability, effect, battle.rules);
  if (!ability.weaponUse || !base.weaponOverride) return base;
  const close = pointBlankModifier(base.weaponOverride, !!base.ranged, sameLayer(actor, target) && formationDistance(actor, target) <= 1 ? 0 : formationDistance(actor, target), actor);
  return { ...base, extraMods: [...stanceMods(battle, actor, target, charge ? { charge } : {}), ...(close ? [{ source: 'stance' as const, name: '抵近射击', kind: 'atk' as const, type: 'flat' as const, value: close }] : [])], defenderMods: [], ...(charge ? { charge } : {}) };
}

/** 与阶段执行共享武器/展开/特质/环境；预览不读取尚未执行的敌方军令。 */
export function orderAttackOptions(battle: MassBattle, order: Order, units: Combatant[], projectMovement = true, usedWeapon?: Combatant['weapon']): Omit<AttackOpts, 'rng'> {
  const source = units.find((u) => u.id === order.unitId)!;
  const target = units.find((u) => u.id === order.targetId)!;
  const known = battle.visibleCombatants(source.side, units);
  const withdrawal = projectMovement && order.type === 'volley' ? mountedShotDestination(battle, source, target, known) : undefined;
  const vehicleMove = projectMovement && order.type === 'volley' ? vehicleShotDestination(battle, source, target, known) : undefined;
  const approach = projectMovement && order.type === 'charge' ? chargeDestination(battle, source, target, known) : withdrawal ?? vehicleMove;
  const landing = projectMovement && order.type !== 'volley' && isAirborne(source) && !isAirborne(target) ? approach ?? diveDestination(battle, source, target, known) : undefined;
  const actor = approach || landing ? { ...source, ...(landing ? { airborne: false } : {}), formationPosition: (approach ?? landing)!.id } : source;
  const ranged = order.type === 'volley';
  const weapon = usedWeapon ?? (ranged ? rangedWeaponFor(battle, actor, target, units, withdrawal ? 'riding' : vehicleMove ? 'vehicle' : false) : meleeWeapon(actor));
  const close = pointBlankModifier(weapon, ranged, sameLayer(actor, target) && formationDistance(actor, target) <= 1 ? 0 : formationDistance(actor, target), actor);
  return { attacker: actor, defender: target, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry,
    weaponOverride: weapon, ranged, ...({ moved: !!approach || !!vehicleMove || !!withdrawal || source.movedDuringActivation, chargeStraight: formationNode(source).x === formationNode(target).x }), charge: order.type === 'charge', chargeDistance: order.type === 'charge' ? 2 : undefined,
    participants: sharedParticipants(actor, units.filter((u) => sameLayer(u, actor) && formationNode(u).id === formationNode(actor).id), engagementWidth(actor, target, ranged, undefined, battle.fieldTags), target, ranged),
    extraMods: [...stanceMods(battle, actor, target, { charge: order.type === 'charge' }), ...(close ? [{ source: 'stance' as const, name: '抵近射击', kind: 'atk' as const, type: 'flat' as const, value: close }] : [])],
    defenderMods: [] };
}

/** 组装态势修正：克制矩阵、疲劳、固守反制、英雄嵌入、战场环境 */
function stanceMods(battle: MassBattle, u: Combatant, t: Combatant, o: { charge?: boolean; braced?: boolean }): import('../bonus.js').Modifier[] {
  const mods: import('../bonus.js').Modifier[] = [];
  const counter = counterMod(battle.rules, u.archetype, t.archetype);
  if (counter !== 0) {
    mods.push({ source: 'stance', name: '兵种克制', kind: 'atk', type: 'flat', value: counter });
  }
  if (o.charge && o.braced) {
    mods.push({ source: 'stance', name: '固守反制', kind: 'atk', type: 'flat', value: -2 });
  }
  const heroId = battle.attached.get(u.id);
  if (heroId && battle.byId(heroId).status === 'ready') {
    mods.push({ source: 'hero', name: `将领·${battle.byId(heroId).name}`, kind: 'atk', type: 'flat', value: 1 });
  }

  return mods;
}
