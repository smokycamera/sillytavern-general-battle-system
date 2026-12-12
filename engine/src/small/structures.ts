import { spendAbility } from '../ability-state.js';
import { abilityUsabilityReason, fallbackAbilityRange, weaponRangeSpec } from '../actions.js';
import { isAirborne, sameLayer } from '../aerial.js';
import { armsWeaponReason, noteArmsFire, spendSprayerFuel } from '../arms.js';
import { combatHostile, controlActionReason, controlCondition, controlReactionAllowed } from '../battle-control.js';
import { baseMechanism } from '../data/weapons.js';
import { displayNumber } from '../display-number.js';
import { bonusMultiplier } from '../enhancements.js';
import { type WeaponMode, startBatchReload, weaponForMode, weaponModeFor } from '../equipment-batches.js';
import { rangedScreen, rangedScreenReason } from '../guard-screen.js';
import { hasteAttackScale } from '../haste.js';
import { isRangedWeapon, meleeWeapon, weaponReloadKey, weaponReloadTurns } from '../loadout.js';
import { MEMBER_HEALTH_MODEL } from '../member-health.js';
import { canSpot, revealContacts, revealUnit } from '../observation.js';
import { stackingRevision } from '../progression.js';
import { abilityCost, resourceRound, skillExertion } from '../resources.js';
import { independentSkillDamageScale, singleWeaponSkillScale } from '../skill-model.js';
import { skillWeapon } from '../skill-runtime.js';
import { addTacticalEffort } from '../tactics.js';
import type { Combatant } from '../types.js';
import { nonSkillActionAvailable, spendAction, usingHaste } from './action-cost.js';
import { attackModifiers, weaponContext } from './attack-context.js';
import { resolveAttackWithEnvironment, sprayVictims, sprays } from './attack.js';
import { applyOnHitTraits, checkDeath, checkGridObjective, resolveFlightStates, resolveGroundStates, settleAreaEffects } from './battle-effects.js';
import { recordEvent } from './battle-events.js';
import { conditionMap } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { reportsHeights, unitHeight } from './height-map.js';
import {
  STRUCTURE_NAMES, canClimbFrom, damageStructure, intactStructure, isElevated, meleeContact,
  structureDurability, structureTraitMultiplier, weaponBreachBudget,
} from './layers.js';
import { gridAbility } from './skill-range.js';
import { canOccupy, cellLabel, gridDistance, meleeLineBlocker } from './spatial.js';
import { gridWeapon } from './weapon-range.js';

function knownStructureObserver(battle: SmallBattle, actor: Combatant, cell: number): boolean { return battle.visibleCombatants(actor.side).some(u => !combatHostile(u, actor, battle.combatants) && u.status === 'ready' && canSpot(battle.observationContext(), u, { ...u, side: actor.side === 'enemy' ? 'ally' : 'enemy', traits: [], traitSources: [], pos: cell, elevation: undefined, airborne: false })); }

export function structurePreview(battle: SmallBattle, actorId: string, cell: number, mode = 'primary', from?: number | Pick<Combatant, 'pos' | 'elevation' | 'airborne'>): { reason?: string; damage: number; coefficient?: number; actions?: number } {
  const actor = { ...battle.byId(actorId), ...(typeof from === 'number' ? { pos: from } : from) }, field = battle.battlefield;
  const fail = (reason: string) => ({ reason, damage: 0 });
  if (!field.layerVersion || actor.pos === undefined || !battle.isTurnOf(actorId) || actor.status !== 'ready' || battle.isOver() || !nonSkillActionAvailable(battle, actorId)) return fail('当前没有可用的破障行动');
  if (mode !== 'primary' && mode !== 'sidearm' && !mode.startsWith('batch:') && !mode.startsWith('ability:')) return fail('未知破障方式');
  const controlled = controlActionReason(actor,undefined,battle.combatants,'weapon'); if (controlled) return fail(controlled);
  if (controlCondition(actor,'blinded') && battle.dist(actor,{...actor,pos:cell}) > 1) return fail('致盲只能直接选择1格内目标');
  const target = intactStructure(field, cell); if (!target) return fail('此格没有完好的可破坏结构');
  const ability = mode.startsWith('ability:') ? actor.abilities.find(a => a.id === mode.slice(8)) : undefined;
  if (mode.startsWith('ability:') && !ability) return fail('技能不存在');
  const usesWeapon = !ability || ability.damageBasis === 'weapon';
  const weapon = ability ? usesWeapon ? skillWeapon(actor, ability) : undefined : weaponForMode(actor,mode as WeaponMode);
  if (usesWeapon && !weapon) return fail('没有可用武器');
  const weaponReason = usesWeapon && armsWeaponReason(actor, weapon); if (weaponReason) return fail(weaponReason);
  if (actor.conditions.some(c => c.dur > 0 && (battle.conditions.get(c.id)?.skipTurn
    || usesWeapon && baseMechanism(weapon) !== 'natural' && battle.conditions.get(c.id)?.preventAttack
    || ability?.delivery === 'magic' && battle.conditions.get(c.id)?.preventMagic))) return fail('当前状态禁止攻击结构');
  const probe: Combatant = { ...actor, id: '@structure', traits: [], traitSources: [], side: actor.side === 'enemy' ? 'ally' : 'enemy', pos: cell, elevation: undefined, airborne: false };
  const distance = gridDistance(field, actor.pos, cell);
  const ranged = usesWeapon ? isRangedWeapon(weapon) : ability?.delivery !== 'melee';
  if (!ranged && (isElevated(actor) || isAirborne(actor))) return fail('高处近战破障须先下至合法地面');
  let budget = 0, coefficient = 1;
  if (usesWeapon) {
    const adapted = gridWeapon(weapon, battle.rules.combatModel === MEMBER_HEALTH_MODEL, battle.rules.armsModel);
    const range = weaponRangeSpec(adapted, ranged);
    if (distance < range.min || distance > range.max) return fail('结构不在武器射程内');
    if ((battle.reloadCd.get(weaponReloadKey(actor, weapon)) ?? 0) > 0) return fail('武器尚在装填');
    const breakdown = weaponBreachBudget(actor, weapon, {ranged, skillDelivery:ability?.delivery, moved:battle.movedThisTurn.has(actorId), fieldTags:battle.fieldTags, localTerrain:true, terrain:field.tiles[actor.pos!], damageChannel:ability?.channel ?? weapon?.channel}); budget = breakdown.damage; coefficient = breakdown.coefficient;
  }
  if (ability) {
    if (!ability.effects.some(e => e.op === 'damage') || ability.target === 'self' || ability.target === 'ally' || ability.damageBasis === 'shield') return fail('此技能没有可用于破障的直接伤害');
    if (battle.actedThisTurn.has(actorId) || battle.hasteSelected.has(actorId)) return fail('破障施法需要未使用的主行动');
    const reason = abilityUsabilityReason(actor, ability); if (reason) return fail(reason);
    const range = fallbackAbilityRange(actor, gridAbility(ability, actor.armsModel), true);
    if (range && (distance < range.min || distance > range.max)) return fail('结构不在技能射程内');
    const level = ability.power ?? ability.recipe?.power ?? 1;
    if (usesWeapon) {
      // A low-tier technique cannot amplify a high-tier weapon without its tier cap.
      // Generated weaponDamageMult already contains generic signed enhancements.
      const cap = Math.min(1, structureDurability('wall', level) / structureDurability('wall', weapon!.level ?? weapon!.recipe?.power ?? 1));
      const channel = bonusMultiplier(ability.bonuses, 'damage', weapon?.channel) / bonusMultiplier(ability.bonuses, 'damage');
      const single = singleWeaponSkillScale(actor, ability, battle.rules);
      budget *= cap * (ability.weaponDamageMult ?? bonusMultiplier(ability.bonuses, 'damage')) * channel * single;
    } else {
      coefficient = ability.channel === 'thermal' ? .65 : 1;
      budget = structureDurability('wall', level) / 5 * coefficient * bonusMultiplier(ability.bonuses, 'damage', ability.channel) * independentSkillDamageScale(actor, ability, battle.rules);
    }
  } else budget *= usingHaste(battle, actorId) ? hasteAttackScale(actor) : 1;
  if (stackingRevision(actor) && !usesWeapon) budget *= structureTraitMultiplier(actor,undefined,{ranged,skillDelivery:ability?.delivery,fieldTags:battle.fieldTags,localTerrain:true,terrain:field.tiles[actor.pos!],damageChannel:ability?.channel});
  if (!canSpot(battle.observationContext(), actor, probe)) {
    if (!(usesWeapon && weapon?.indirect && knownStructureObserver(battle, actor, cell))) return fail('障碍阻断结构射线');
  }
  const known = battle.visibleCombatants(actor.side).filter(u => isElevated(u) === isElevated(actor));
  if (usesWeapon && ranged) {
    const screen = rangedScreen(actor, probe, weapon, known, { mode: 'small', width: field.width, battlefield: field }, conditionMap(battle));
    if (screen) return fail(rangedScreenReason(screen));
    if (weapon?.pointBlankPolicy === 'forbid' && known.some(u => combatHostile(u, actor, battle.combatants) && u.status === 'ready' && meleeContact(field, u, actor) && gridDistance(field, actor.pos!, u.pos!) <= 1)) return fail('被相邻敌军牵制，无法展开重火力');
  } else if (!ranged) {
    const blocker = meleeLineBlocker(field, actor, probe, known);
    if (blocker) return fail('近战破障被' + blocker.name + '阻挡');
  }
  if (!Number.isFinite(budget) || Math.round(budget) <= 0) return fail('当前攻击不足以造成结构损伤');
  // Deterministic action budget, no unit casualty rolls, criticals, afflictions or structure XP.
  return { damage: Math.min(target.hp, Math.round(budget)), coefficient, actions: Math.ceil(target.hp / Math.round(budget)) };
}

export function attackStructure(battle: SmallBattle, actorId: string, cell: number, mode = 'primary'): void {
  const preview = battle.structurePreview(actorId, cell, mode); if (preview.reason) throw Error(preview.reason);
  const field = battle.battlefield, actor = battle.byId(actorId), target = intactStructure(field, cell)!;
  const ability = mode.startsWith('ability:') ? actor.abilities.find(a => a.id === mode.slice(8)) : undefined;
  const weapon = ability ? ability.damageBasis === 'weapon' ? skillWeapon(actor, ability) : undefined : weaponForMode(actor,mode as WeaponMode);
  const label = STRUCTURE_NAMES[target.kind], before = target.hp;
  if (ability) {
    const cost = abilityCost(actor, ability);
    if (cost) actor.resources[cost.resource] = resourceRound((actor.resources[cost.resource] ?? 0) - cost.amount);
    spendAbility(actor, ability);
    addTacticalEffort(actor, skillExertion(actor, ability)); spendAction(battle, actorId, false);
  } else { addTacticalEffort(actor, 1); spendAction(battle, actorId); }
  if (weapon && (!ability || ability.damageBasis === 'weapon') && isRangedWeapon(weapon) && weaponReloadTurns(weapon) && !startBatchReload(actor,weapon,weaponBreachBudget(actor,weapon).frontage,weaponReloadTurns(weapon)+1)) battle.reloadCd.set(weaponReloadKey(actor, weapon), weaponReloadTurns(weapon) + 1);
  if (weapon && (!ability || ability.damageBasis === 'weapon')) { spendSprayerFuel(actor, weapon); noteArmsFire(actor, weapon); }
  const result = damageStructure(field, cell, preview.damage);
  revealUnit(battle.observationContext(), actor); delete actor.tacticalPose;
  recordEvent(battle, { round: battle.round, kind: ability ? 'ability' : 'attack', participants: [actorId],
    structure: { cell, kind: target.kind, level: target.level, hpBefore: before, hpAfter: target.hp, hpMax: target.hpMax, destroyed: result.destroyed },
    text: `${actor.name} ${ability ? '使用【' + ability.name + '】' : '破障'}→${cellLabel(field, cell)} ${label} L${target.level}：结构耐久 ${displayNumber(before)}→${displayNumber(target.hp)}${result.destroyed ? '，形成突破口' : ''}` });
  resolveGroundStates(battle, actor);
  revealContacts(battle.observationContext()); checkGridObjective(battle, false);
}

export function gateReason(battle: SmallBattle, actorId: string, cell: number): string | undefined {
  const field = battle.battlefield, actor = battle.byId(actorId), door = intactStructure(field, cell);
  if (!field.layerVersion || !door || door.kind !== 'gate') return '此处没有可操作的门';
  if (!battle.isTurnOf(actorId) || battle.isOver() || actor.status !== 'ready' || !nonSkillActionAvailable(battle, actorId)) return '开关门需要主行动';
  if (actor.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn)) return '失能状态不能操作门';
  return gatePositionReason(battle, actor, cell, battle.visibleCombatants(actor.side), battle.combatants);
}

/** Topological access is also used for future route steps; action availability stays in gateReason. */
export function gatePositionReason(battle: SmallBattle, actor: Combatant, cell: number, known: Combatant[], occupants = known): string | undefined {
  const field = battle.battlefield, door = intactStructure(field, cell);
  if (!field.layerVersion || door?.kind !== 'gate') return '此处没有可操作的门';
  if (isAirborne(actor) || isElevated(actor) || actor.pos === undefined || gridDistance(field, actor.pos, cell) > 1) return '须在门旁地面操作';
  // Inner-side capture may take control; the exterior cannot remotely unlock a defended closed gate.
  // Between two walls each gate's inner side is where its stairs are: the passage for the outer gate, the town for the inner one.
  const innerSide = field.city?.terrace?.length && door.access?.length ? door.access : field.city?.inside;
  if (field.generation?.scene !== 'interior' && door.owner !== undefined && door.owner !== actor.side && !innerSide?.includes(actor.pos)) return '须从内部夺取门控位置';
  if (known.some(u => combatHostile(u, actor, battle.combatants) && u.status === 'ready' && !isAirborne(u) && !isElevated(u) && gridDistance(field, u.pos!, cell) <= 1)) return '门区仍有敌军争夺，无法操作';
  if (door.gateState === 'open' && occupants.map(u => u.id === actor.id ? actor : u).some(u => u.pos === cell && !isAirborne(u) && !isElevated(u) && u.hp > 0 && ['ready', 'routing'].includes(u.status))) return '门洞有人，不能关门';
  return undefined;
}

export function toggleGate(battle: SmallBattle, actorId: string, cell: number): void {
  const reason = battle.gateReason(actorId, cell); if (reason) throw Error(reason);
  const field = battle.battlefield, door = intactStructure(field, cell)!, actor = battle.byId(actorId);
  door.gateState = door.gateState === 'open' ? 'closed' : 'open'; door.owner = actor.side;
  field.terrainRevision = (field.terrainRevision ?? 0) + 1; spendAction(battle, actorId);
  recordEvent(battle, { round: battle.round, kind: 'move', participants: [actorId], gate: { cell, state: door.gateState }, text: `${actor.name} ${door.gateState === 'open' ? '打开' : '关闭'} ${cellLabel(field, cell)}门，消耗主行动` });
  revealContacts(battle.observationContext());
}

export function climbReason(battle: SmallBattle, actorId: string, cell: number, from?: number): string | undefined {
  if (battle.byId(actorId).ride) return '乘员离开后可独立攀登';
  const field = battle.battlefield, actor = { ...battle.byId(actorId), ...(from === undefined ? {} : { pos: from }) };
  if (!field.layerVersion || !battle.isTurnOf(actorId) || actor.status !== 'ready' || battle.isOver() || !nonSkillActionAvailable(battle, actorId)) return '攀登需要主行动';
  if (battle.movementLeft(actorId) < battle.climbMovementCost(actorId)) return `攀登需要${battle.climbMovementCost(actorId)}点移动`;
  if (!canClimbFrom(field, actor, cell)) return '须沿梯道，或具备登城特质从墙外攀登';
  const arrival: Combatant = { ...actor, pos: cell, elevation: isElevated(actor) ? undefined : 1 };
  if (!canOccupy(field, battle.visibleCombatants(actor.side), arrival, cell)) return '落点被敌军占据或容量不足；须先清除守军';
  return undefined;
}

export function climb(battle: SmallBattle, actorId: string, cell: number): void {
  const reason = battle.climbReason(actorId, cell); if (reason) throw Error(reason);
  const actor = battle.byId(actorId), field = battle.battlefield, climbCost = battle.climbMovementCost(actorId);
  // Hidden occupants stop entry without revealing their identity through previews.
  const arrival: Combatant = { ...actor, pos: cell, elevation: isElevated(actor) ? undefined : 1 };
  if (!canOccupy(field, battle.combatants, arrival, cell)) { spendAction(battle, actorId); battle.movementSpent.set(actorId, (battle.movementSpent.get(actorId) ?? 0) + climbCost); recordEvent(battle, { round: battle.round, kind: 'move', participants: [actorId], text: actor.name + ' 攀登遇到阻挡，未能进入' }); return; }
  spendAction(battle, actorId); battle.movementSpent.set(actorId, (battle.movementSpent.get(actorId) ?? 0) + climbCost);
  const origin = { ...actor };
  // Leaving a threatened level cannot evade an already available melee reaction.
  for (const foe of [...battle.combatants].sort((a, b) => a.id.localeCompare(b.id))) {
    if (actor.status !== 'ready') break;
    const melee = meleeWeapon(foe);
    if (!controlReactionAllowed(foe, actor, battle.combatants, battle.dist(foe,actor)) || !combatHostile(foe, actor, battle.combatants) || foe.status !== 'ready' || !melee || !sameLayer(foe, origin) || battle.dist(foe, origin) !== 1
      || battle.reactionSpent.has(foe.id) || foe.suppression) continue;
    const mode = weaponModeFor(foe,melee);
    if (weaponContext(battle, foe, actor, { weaponMode: mode }).reason) continue;
    resolveClimbReaction(battle, foe, actor, mode, false);
  }
  if (actor.status !== 'ready') return;
  actor.elevation = arrival.elevation; actor.pos = cell; actor.movedDuringActivation = true; battle.movedThisTurn.add(actorId); delete actor.tacticalPose;
  recordEvent(battle, { round: battle.round, kind: 'move', participants: [actorId], text: `${actor.name} ${isElevated(actor) ? '登上城防平台' : '下至地面'} ${cellLabel(field, cell)}${reportsHeights(field) ? '(高度' + unitHeight(field, actor) + ')' : ''}` });
  settleAreaEffects(battle); revealContacts(battle.observationContext());
  for (const foe of [...battle.combatants].sort((a, b) => a.id.localeCompare(b.id))) {
    if (actor.status !== 'ready') break;
    if (combatHostile(foe, actor, battle.combatants) && foe.status === 'ready' && !foe.suppression && battle.overwatch.has(foe.id)
      && !battle.reactionSpent.has(foe.id) && !weaponContext(battle, foe, actor).reason) resolveClimbReaction(battle, foe, actor, 'auto', true);
  }
  checkGridObjective(battle, false);
}

function resolveClimbReaction(battle: SmallBattle, foe: Combatant, actor: Combatant, weaponMode: WeaponMode | 'auto', watching: boolean): void {
  const context = weaponContext(battle, foe, actor, { weaponMode });
  if (!controlReactionAllowed(foe, actor, battle.combatants, battle.dist(foe,actor))) return;
  battle.reactionSpent.add(foe.id); battle.overwatch.delete(foe.id);
  const spray = watching && sprays(context.weapon);
  let fired = 0;
  for (const victim of spray ? sprayVictims(battle, foe, actor) : [actor]) {
    const result = resolveAttackWithEnvironment(battle, { attacker: foe, defender: victim, rng: battle.rng, rules: battle.rules,
      conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...attackModifiers(battle, foe, victim, context),
      actionDamageScale: watching ? battle.hasteOverwatch.get(foe.id) ?? 1 : 1, ranged: context.ranged, weaponOverride: context.weapon });
    fired = Math.max(fired,result.participants ?? 1);
    recordEvent(battle, { round: battle.round, kind: 'attack', text: (watching ? '警戒' : '借机') + '反应｜' + result.text, resolution: result });
    if (result.hit) applyOnHitTraits(battle, foe, victim, result);
    checkDeath(battle, victim, foe);
  }
  if (spray) spendSprayerFuel(foe, context.weapon);
  if (context.ranged && weaponReloadTurns(context.weapon) && !startBatchReload(foe,context.weapon,fired,weaponReloadTurns(context.weapon)+1)) battle.reloadCd.set(weaponReloadKey(foe, context.weapon), weaponReloadTurns(context.weapon) + 1);
  resolveFlightStates(battle);
}
