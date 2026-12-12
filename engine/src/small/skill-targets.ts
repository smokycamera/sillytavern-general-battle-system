import { abilityTargetReason, fallbackAbilityRange } from '../actions.js';
import { isAirborne, sameLayer } from '../aerial.js';
import { areaTargets, canAnchorArea } from '../area-effects.js';
import { combatHostile, controlCondition, controlPolicy } from '../battle-control.js';
import { weaponModeFor } from '../equipment-batches.js';
import { itemUseAbility } from '../items.js';
import { isRangedWeapon } from '../loadout.js';
import { canSpot } from '../observation.js';
import { fatiguePenalty } from '../resources.js';
import { chargedAction } from '../skill-attack.js';
import { pushPreview } from '../skill-effects.js';
import { type MoveEffect, type MoveMode, effectiveMoveReach, moveBlockReason, moveEffects, movementOnlySkill } from '../skill-movement.js';
import { conjuredTemplate, skillWeapon } from '../skill-runtime.js';
import type { Combatant, EffectOp } from '../types.js';
import { sightReason, weaponContext } from './attack-context.js';
import type { SmallBattle } from './battle.js';
import { intactStructure, meleeHeightReason, terrainExposure } from './layers.js';
import { gridAbility } from './skill-range.js';
import { type GridPath, canOccupy, gridDistance, movementStepCost, neighbors, reachableGridPaths, retreatCells, unitLineOfSight } from './spatial.js';

export function summonReason(battle: SmallBattle, actor: Combatant, ability: Combatant['abilities'][number]): string | undefined {
  if (actor.rulesVersion !== 'v2' || !ability.effects.some((e) => e.op === 'summon')) return undefined;
  if ((!battle.summonUnit && ability.effects.some((e) => e.op === 'summon' && !conjuredTemplate(e.templateId)))) return '当前战场缺少召唤落点适配';
  const count = ability.effects.reduce((sum, e) => sum + (e.op === 'summon' ? e.count : 0), 0);
  const alive = battle.combatants.filter((u) => u.summonerId === actor.id && u.status === 'ready').length;
  if (!Number.isInteger(count) || count < 1 || count > 2 || alive + count > 2) return '召唤在场上限为2，不能超额创建';
  if (!neighbors(battle.battlefield, actor.pos!).some((cell) => canOccupy(battle.battlefield, battle.combatants, actor, cell))) return '没有合法召唤落点';
  return undefined;
}

/** 技能目标是否可选；带突进/闪现的技能在原位够不着时，以位移后的落点判断。只有位移的技能选择落点。 */
export function skillTargetReason(battle: SmallBattle, actor: Combatant, ability: Combatant['abilities'][number], target: Combatant): string | undefined {

  if (['blinded','charmed','confused'].some(id => controlCondition(actor, id)) && target.id !== actor.id && !canSpot(battle.observationContext(), actor, target)) return '必须以自身感知直接观测目标';
  if (movementOnlySkill(ability)) return skillLandingReason(battle, actor, ability, target);
  const direct = skillTargetReasonAt(battle, actor, ability, target);
  if (!direct || !moveEffects(ability).before) return direct;
  const plan = battle.skillMovePlan(actor, ability, target);
  return plan.reason ? direct + '；' + plan.reason : undefined;
}

/** 沿可走路线在 reach 格内可到的位置（只看本阵营已知单位；执行时逐格按实际占位走）。 */
export function skillPaths(battle: SmallBattle, actor: Combatant, reach: number): GridPath[] {
  if (!battle.platforms.canMoveIndependently(actor)) return [];
  const field = battle.battlefield, known = battle.visibleCombatants(actor.side);
  if (actor.escapeStepRound === battle.round) return [];
  if (terrainExposure(field,actor.pos,actor)) reach = Math.min(reach,battle.movementLeft(actor.id));
  return reachableGridPaths(field, actor.pos!, reach, (n) => canOccupy(field, known, actor, n), (n, from) => movementStepCost(field, n, actor, battle.fieldTags, from), actor);
}

/** 闪现落点：reach 格内、施术者视线可及、按自身空地层可落脚的位置；不跨平台层。 */
export function skillBlinkCells(battle: SmallBattle, actor: Combatant, reach: number): number[] {
  if (!battle.platforms.canMoveIndependently(actor)) return [];
  const field = battle.battlefield, known = battle.visibleCombatants(actor.side);
  if (actor.escapeStepRound === battle.round) return [];
  if (terrainExposure(field,actor.pos,actor)) reach = Math.min(reach,battle.movementLeft(actor.id));
  return field.tiles.flatMap((_tile, cell) => cell !== actor.pos && gridDistance(field, actor.pos!, cell) <= reach && canOccupy(field, known, actor, cell)
    && unitLineOfSight(field, actor, { ...actor, pos: cell }) ? [cell] : []);
}

export function skillMovePlan(battle: SmallBattle, actor: Combatant, ability: Combatant['abilities'][number], target: Combatant): { reason?: string; move?: { mode: MoveMode; to: number; path?: GridPath; charge: boolean } } {
  const effect = moveEffects(ability).before;
  if (!effect || !skillTargetReasonAt(battle, actor, ability, target)) return {};
  const field = battle.battlefield;
  if (actor.pos === undefined) return { reason: '位移技能需要二维战场' };
  const blocked = moveBlockReason(actor, battle.conditions); if (blocked) return { reason: blocked };
  const reach = effectiveMoveReach(actor, ability, effect, battle.conditions);
  // 只检查技能射程附近的落点；接触技能只看目标身边。
  const span = fallbackAbilityRange(actor, gridAbility(ability, actor.armsModel), true).max + 2;
  const near = (cell: number) => gridDistance(field, cell, target.pos!) <= span;
  const candidates: GridPath[] = effect.mode === 'dash' ? skillPaths(battle, actor, reach).filter((p) => p.cost > 0 && near(p.cells.at(-1)!))
    : skillBlinkCells(battle, actor, reach).filter(near).map((cell) => ({ cells: [actor.pos!, cell], cost: gridDistance(field, actor.pos!, cell) }));
  const best = candidates.sort((a, b) => a.cost - b.cost || a.cells.at(-1)! - b.cells.at(-1)!)
    .find((p) => !skillTargetReasonAt(battle, { ...actor, pos: p.cells.at(-1)! }, ability, target));
  if (!best) return { reason: (effect.mode === 'dash' ? '突进' : '闪现') + reach + '格内没有能对目标出手的落点' };
  // 以实际近战武器从非接触距离突进接敌、路线没有涉水碎石等阻滞，且未疲劳/受压制/减速，按冲锋结算。
  const weapon = ability.damageBasis === 'weapon' ? skillWeapon(actor, ability) : undefined;
  const clearRun = !field.layerVersion || isAirborne(actor) || best.cells.every((n) => !['deep_water', 'shallow_water', 'swamp'].includes(field.tiles[n]!)
    && !field.overlays?.[n]?.includes('rubble') && intactStructure(field, n)?.kind !== 'fortification');
  const charge = effect.mode === 'dash' && !!weapon && !isRangedWeapon(weapon) && combatHostile(target, actor, battle.combatants) && battle.dist(actor, target) >= 2 && clearRun
    && !fatiguePenalty(actor) && !actor.suppression && !actor.conditions.some((c) => c.dur > 0 && c.id === 'slowed');
  return { move: { mode: effect.mode, to: best.cells.at(-1)!, ...(effect.mode === 'dash' ? { path: best } : {}), charge } };
}

export function skillWithdrawPath(battle: SmallBattle, actor: Combatant, ability: Combatant['abilities'][number], effect: MoveEffect, cell?: number): { reason?: string; path?: GridPath } {
  const field = battle.battlefield;
  if (actor.pos === undefined) return { reason: '位移技能需要二维战场' };
  const blocked = moveBlockReason(actor, battle.conditions); if (blocked) return { reason: blocked };
  const paths = skillPaths(battle, actor, effectiveMoveReach(actor, ability, effect, battle.conditions)).filter((p) => p.cost > 0);
  if (cell !== undefined) { const path = paths.find((p) => p.cells.at(-1) === cell); return path ? { path } : { reason: '后撤可走范围内到不了这里' }; }
  const foes = battle.visibleCombatants(actor.side).filter((u) => combatHostile(u, actor, battle.combatants) && u.status === 'ready' && u.pos !== undefined);
  if (!foes.length) return {};
  const nearest = (at: number) => Math.min(...foes.map((f) => gridDistance(field, at, f.pos!)));
  const adjacent = (at: number) => foes.filter((f) => gridDistance(field, at, f.pos!) <= 1).length;
  // 同样远时朝己方后方撤，而不是横移到侧翼。
  const edge = retreatCells(field, actor.side), home = (at: number) => edge.length ? Math.min(...edge.map((c) => gridDistance(field, at, c))) : 0;
  const best = paths.sort((a, b) => nearest(b.cells.at(-1)!) - nearest(a.cells.at(-1)!) || adjacent(a.cells.at(-1)!) - adjacent(b.cells.at(-1)!)
    || home(a.cells.at(-1)!) - home(b.cells.at(-1)!) || a.cost - b.cost || a.cells.at(-1)! - b.cells.at(-1)!)[0];
  return best && nearest(best.cells.at(-1)!) > nearest(actor.pos) ? { path: best } : {};
}

/** 只有位移的技能：落点须在本技能的位移方式与格数之内。 */
function skillLandingReason(battle: SmallBattle, actor: Combatant, ability: Combatant['abilities'][number], target: Combatant): string | undefined {
  if (actor.ride) return '骑乘期间请由平台移动或先离开平台';
  const { before, after } = moveEffects(ability), effect = before ?? after!;
  if (actor.pos === undefined || target.pos === undefined || !/^cell:\d+$/.test(target.id)) return '请在二维战场上指定落点';
  const blocked = moveBlockReason(actor, battle.conditions); if (blocked) return blocked;
  const reach = effectiveMoveReach(actor, ability, effect, battle.conditions);
  if (effect.mode === 'blink') return skillBlinkCells(battle, actor, reach).includes(target.pos) ? undefined : '闪现只能落到' + reach + '格内视线可及的落脚处';
  return effect.mode === 'withdraw' ? battle.skillWithdrawPath(actor, ability, effect, target.pos).reason
    : skillPaths(battle, actor, reach).some((p) => p.cost > 0 && p.cells.at(-1) === target.pos) ? undefined : '突进可走' + reach + '格内到不了这里';
}

/** 只有位移的技能可选的落点。 */
export function skillLandingCells(battle: SmallBattle, actor: Combatant, ability: Combatant['abilities'][number]): number[] {
  const { before, after } = moveEffects(ability), effect = before ?? after!;
  if ((actor.pos === undefined) || moveBlockReason(actor, battle.conditions)) return [];
  const reach = effectiveMoveReach(actor, ability, effect, battle.conditions);
  return effect.mode === 'blink' ? skillBlinkCells(battle, actor, reach) : skillPaths(battle, actor, reach).filter((p) => p.cost > 0).map((p) => p.cells.at(-1)!);
}

/** 不考虑技能位移、按施术者当前位置判断目标是否可选。 */
export function skillTargetReasonAt(battle: SmallBattle, actor: Combatant, ability: Combatant['abilities'][number], target: Combatant, recipient = false): string | undefined {
  if (battle.platforms.sheltered(actor) || battle.platforms.sheltered(target)) return '乘员在封闭载具内';
  const areaAnchor = !recipient && canAnchorArea(ability, battle.rules);
  const areaRecipient = recipient && !ability.weaponUse && ability.requires !== 'melee' && ability.requires !== 'shield';
  if (battle.battlefield.layerVersion && ability.delivery === 'melee') { const height = meleeHeightReason(battle.battlefield, actor, target); if (height) return height; }
  ability = gridAbility(ability, actor.armsModel);
  if (ability.target === 'zone') return !battle.cellVisible(actor.side,target.pos!) ? '请指定可见的地面位置' : abilityTargetReason({actor,ability,target,distance:battle.dist(actor,target),field:battle.battlefield}) ?? (unitLineOfSight(battle.battlefield,actor,target) ? undefined : '这里被障碍物遮挡');
  const controlAreaIds = !recipient && controlPolicy(actor) === 'taunted' && (ability.area || ability.shape === 'burst' || ability.effects.some(e => e.op === 'damage' && e.shape === 'burst')) ? abilityDamageTargets(battle, actor, target, ability, true).map(u => u.id) : undefined;
  const reason = abilityTargetReason({ actor, ability, target, distance: battle.dist(actor, target), field: battle.battlefield, units: battle.combatants, controlAreaIds, controlRecipient: recipient, areaRecipient, areaAnchor })
    ?? (!ability.weaponUse && !areaRecipient ? sightReason(battle, actor, target) : undefined);
  if (reason) return reason;
  if (!areaAnchor && target.status === 'dying' && ability.effects.some(e => e.op === 'heal')
    && !canOccupy(battle.battlefield, battle.visibleCombatants(actor.side), target, target.pos!)) return '濒死单位所在格没有起身空间，请先让出救援位置';
  if (ability.weaponUse) {
    const weapon = skillWeapon(actor, ability, battle.dist(actor, target));
    const context = weaponContext(battle, actor, target, { weaponMode: weaponModeFor(actor,weapon), controlRecipient: true });
    if (context.reason) return context.reason;
  }
  if (areaAnchor && !abilityDamageTargets(battle, actor, target, ability, true).length) return '范围内没有可生效的目标';
  if (!areaAnchor && ability.effects.every((e) => e.op === 'push')) return pushPreview({ ...battle.observationContext(), units: battle.visibleCombatants(actor.side) }, actor, target, ability.effects[0] as Extract<EffectOp, { op: 'push' }>).reason;
  return undefined;
}

export function itemUse(battle: SmallBattle, actor: Combatant, ability: Combatant['abilities'][number], target?: Combatant): ReturnType<typeof itemUseAbility> {
  const healingTargets = target && ability.itemSourceId && (ability.area || ability.shape === 'burst') && ability.effects.every(e => e.op === 'heal')
    ? abilityDamageTargets(battle, actor, target, ability, true) : undefined;
  return itemUseAbility(actor, chargedAction(battle.observationContext(),actor,target,ability), target, healingTargets);
}

export function abilityDamageTargets(battle: SmallBattle, actor: Combatant, target: Combatant, ability: Combatant['abilities'][number], burst: boolean): Combatant[] {
  if (ability.area) return areaTargets({ ...battle.observationContext(), units: battle.visibleCombatants(actor.side) },actor,target,ability,u=>!skillTargetReasonAt(battle, actor,ability,u,true));
  if (!burst) return [target];
  ability = gridAbility(ability, actor.armsModel);
  const pivot = ability.recipe?.category === 'physical-area' && ability.damageBasis && !isRangedWeapon(skillWeapon(actor, ability)) ? actor : target;
  const primary = !skillTargetReasonAt(battle, actor, ability, target, true) ? [target] : [];
  return [...primary, ...battle.visibleCombatants(actor.side).filter((u) => u.id !== target.id && !combatHostile(u, target, battle.combatants)
    && (u.status === 'ready' || (ability.target === 'ally') && u.status === 'dying' && ability.effects.some(e => e.op === 'heal')) && battle.dist(u, pivot) <= 1
    && ((sameLayer(pivot, u) && unitLineOfSight(battle.battlefield, pivot, u))) && !skillTargetReasonAt(battle, actor, ability, u, true))
    .sort((a, b) => a.id.localeCompare(b.id))].slice(0, 2);
}
