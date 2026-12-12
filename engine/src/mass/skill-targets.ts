import { abilityTargetReason } from '../actions.js';
import { areaTargets, canAnchorArea } from '../area-effects.js';
import { combatHostile, controlPolicy } from '../battle-control.js';
import { rangedScreen, rangedScreenReason } from '../guard-screen.js';
import { isRangedWeapon, weaponReloadKey } from '../loadout.js';
import { fatiguePenalty } from '../resources.js';
import { pushPreview } from '../skill-effects.js';
import { type MoveMode, effectiveMoveReach, massMoveReach, moveBlockReason, moveEffects } from '../skill-movement.js';
import { skillWeapon } from '../skill-runtime.js';
import { activeConditionIds } from '../trait-sources.js';
import type { Ability, Combatant, EffectOp } from '../types.js';
import { conditionMap } from './battle-runtime.js';
import type { MassBattle } from './battle.js';
import {
  FORMATION_NODES, type FormationNode, RANKS, formationCanOccupy, formationDistance, formationNode,
  formationNodeDistance, formationScreened, formationShotReason,
} from './formation.js';

/** 不考虑技能位移、按施术者当前阵位判断目标是否可选。 */
export function abilityTargetCheck(battle: MassBattle, actor: Combatant, ability: Ability, target: Combatant | undefined, units: Combatant[]): string | undefined {
  const areaAnchor = !!target && canAnchorArea(ability, battle.rules);
  const reason = abilityTargetReason({ space: 'mass', actor, ability, target, units, areaAnchor, controlAreaIds: target && controlPolicy(actor) === 'taunted' && (ability.area || ability.shape === 'burst' || ability.effects.some(e => e.op === 'damage' && e.shape === 'burst')) ? supportTargets(battle, actor, ability, target, units).map(t => t.id) : undefined, distance: target ? formationDistance(actor, target) : undefined });
  if (reason) return reason;
  if (ability.weaponUse && target) {
    const weapon = skillWeapon(actor, ability, formationDistance(actor, target));
    if (weapon && !isRangedWeapon(weapon) && formationScreened(actor, target, units)) return '目标受到前线掩护';
    if (weapon && isRangedWeapon(weapon)) {
      if ((battle.reloadCd.get(weaponReloadKey(actor, weapon)) ?? 0) > 0) return '实际武器仍在装填';
      const shot = formationShotReason({ ...actor, weapon }, target, battle.visibleCombatants(actor.side, units)); if (shot) return shot;
      const guard = rangedScreen(actor, target, weapon, battle.visibleCombatants(actor.side, units).filter(u => !battle.isAttached(u.id)), { mode: 'mass' }, conditionMap(battle));
      if (guard) return rangedScreenReason(guard);
    }
  }
  if (areaAnchor && !supportTargets(battle, actor, ability, target!, units).length) return '范围内没有可生效的目标';
  if (!areaAnchor && ability.effects.every((e) => e.op === 'push') && target) {
    const effect = ability.effects[0] as Extract<EffectOp, { op: 'push' }>;
    const push = pushPreview(battle.observationContext(units), actor, target, effect); if (push.reason) return push.reason;
  }
  return undefined;
}

/** 技能自带位移的共同前提：随队人物随所属编队行动，定身与失能不能位移。 */
function skillMoveBlock(battle: MassBattle, actor: Combatant): string | undefined {
  return battle.isAttached(actor.id) ? '随队人物随所属编队行动，不能独立位移' : moveBlockReason(actor, battle.conditions);
}

/** 出手前突进/闪现：原位已能出手则不动；否则取最近的、能对目标出手的阵位。突进一个阵位，闪现至多两层。
 *  以实际近战武器从相隔一个阵位处突进接敌、且未疲劳/受压制/减速，按冲锋结算。 */
export function skillMoveNode(battle: MassBattle, actor: Combatant, ability: Ability, target: Combatant, units: Combatant[]): { reason?: string; node?: FormationNode; mode?: MoveMode; charge?: boolean } {
  const effect = moveEffects(ability).before;
  if (!effect || !abilityTargetCheck(battle, actor, ability, target, units)) return {};
  const blocked = skillMoveBlock(battle, actor); if (blocked) return { reason: blocked };
  const from = formationNode(actor), reach = massMoveReach({ ...effect, reach: effectiveMoveReach(actor, ability, effect, battle.conditions) });
  const node = FORMATION_NODES.filter((n) => n.id !== from.id && formationNodeDistance(from, n) <= reach && formationCanOccupy(units, actor, n, battle.attached, battle.formationSlots ?? 3))
    .sort((a, b) => formationNodeDistance(from, a) - formationNodeDistance(from, b) || Math.abs(a.x - from.x) - Math.abs(b.x - from.x) || a.y - b.y || a.x - b.x)
    .find((n) => !abilityTargetCheck(battle, { ...actor, formationPosition: n.id }, ability, target, units));
  if (!node) return { reason: (effect.mode === 'dash' ? '突进' : '闪现') + reach + '个阵位内没有能对目标出手的位置' };
  const weapon = ability.damageBasis === 'weapon' ? skillWeapon(actor, ability) : undefined;
  const charge = effect.mode === 'dash' && !!weapon && !isRangedWeapon(weapon) && combatHostile(target, actor, battle.combatants) && formationDistance(actor, target) >= 2
    && !fatiguePenalty(actor) && !actor.suppression && !activeConditionIds(actor).includes('slowed');
  return { node, mode: effect.mode, charge };
}

/** 出手后后撤：相邻可占阵位中离已知敌军最远者，同样远时朝本方纵深；拉不开距离就不动。 */
export function skillWithdrawNode(battle: MassBattle, actor: Combatant, units: Combatant[]): FormationNode | undefined {
  if (skillMoveBlock(battle, actor)) return undefined;
  const from = formationNode(actor), foes = battle.visibleCombatants(actor.side, units).filter((u) => combatHostile(u, actor, battle.combatants) && u.status === 'ready' && !battle.isAttached(u.id));
  if (!foes.length) return undefined;
  const nearest = (n: FormationNode) => Math.min(...foes.map((f) => formationNodeDistance(n, formationNode(f))));
  const depth = (n: FormationNode) => n.side === actor.side ? RANKS.indexOf(n.rank) : -1 - RANKS.indexOf(n.rank);
  const best = FORMATION_NODES.filter((n) => formationNodeDistance(from, n) === 1 && formationCanOccupy(units, actor, n, battle.attached, battle.formationSlots ?? 3))
    .sort((a, b) => nearest(b) - nearest(a) || depth(b) - depth(a) || Math.abs(a.x - from.x) - Math.abs(b.x - from.x) || a.x - b.x)[0];
  return best && nearest(best) > nearest(from) ? best : undefined;
}

/** 只有位移的技能：选定阵位须在位移方式的阵位范围内、可以占用；后撤须拉开与敌军的距离。 */
export function skillLandingNodeReason(battle: MassBattle, actor: Combatant, ability: Ability, target: Combatant | undefined, units: Combatant[]): string | undefined {
  const { before, after } = moveEffects(ability), effect = (before ?? after)!;
  if (!target || target.formationPosition === undefined) return '请指定阵位';
  const blocked = skillMoveBlock(battle, actor); if (blocked) return blocked;
  const from = formationNode(actor), to = formationNode(target), reach = massMoveReach({ ...effect, reach: effectiveMoveReach(actor, ability, effect, battle.conditions) });
  if (to.id === from.id) return '已在该阵位';
  if (formationNodeDistance(from, to) > reach) return (effect.mode === 'blink' ? '闪现' : effect.mode === 'dash' ? '突进' : '后撤') + '只能到' + reach + '个阵位内';
  if (!formationCanOccupy(units, actor, to, battle.attached, battle.formationSlots ?? 3)) return '该阵位容量不足或有敌军';
  if (effect.mode === 'withdraw') {
    const foes = battle.visibleCombatants(actor.side, units).filter((u) => combatHostile(u, actor, battle.combatants) && u.status === 'ready' && !battle.isAttached(u.id));
    const nearest = (n: FormationNode) => Math.min(Infinity, ...foes.map((f) => formationNodeDistance(n, formationNode(f))));
    if (foes.length && nearest(to) <= nearest(from)) return '后撤须拉开与敌军的距离';
  }
  return undefined;
}

export function supportTargets(battle: MassBattle, actor: Combatant, ability: Ability, primary: Combatant, units: Combatant[]): Combatant[] {
  const valid = (u: Combatant) => !battle.isAttached(u.id)
    && !abilityTargetReason({ space: 'mass', actor, ability, target: u, units, controlRecipient: true, areaRecipient: !ability.weaponUse && ability.requires !== 'melee' && ability.requires !== 'shield', distance: formationDistance(actor, u) })
    && (!ability.effects.every(e => e.op === 'push') || !pushPreview(battle.observationContext(units), actor, u, ability.effects[0] as Extract<EffectOp, { op: 'push' }>).reason)
    && (!ability.weaponUse || isRangedWeapon(skillWeapon(actor, ability)) || !formationScreened(actor, u, units))
    && (!ability.weaponUse || !rangedScreen(actor, u, skillWeapon(actor, ability, formationDistance(actor, u)), units.filter(c => !battle.isAttached(c.id)), { mode: 'mass' }, conditionMap(battle)));
  if (ability.area) return areaTargets({ ...battle.observationContext(units), units: battle.visibleCombatants(actor.side, units) }, actor, primary, ability, valid);
  if (ability.shape !== 'burst' && !ability.effects.some((e) => e.op === 'damage' && e.shape === 'burst')) return [primary];
  const pivot = ability.recipe?.category === 'physical-area' && ability.damageBasis && !isRangedWeapon(skillWeapon(actor, ability)) ? actor : primary;
  const selected = valid(primary) ? [primary] : [];
  return [...selected, ...battle.visibleCombatants(actor.side, units).filter((u) => u.id !== primary.id && !combatHostile(u, primary, units)
    && (u.status === 'ready' || (ability.target === 'ally') && u.status === 'dying' && ability.effects.some(e => e.op === 'heal'))
    && formationDistance(pivot, u) <= 1 && valid(u))
    .sort((a, b) => a.id.localeCompare(b.id))].slice(0, 2);
}
