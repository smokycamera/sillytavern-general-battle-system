import { abilityUsabilityReason } from '../actions.js';
import { isAirborne } from '../aerial.js';
import { combatHostile, controlPolicy } from '../battle-control.js';
import { isVolleyMode } from '../equipment-batches.js';
import { meleeWeapon } from '../loadout.js';
import { canReconceal } from '../observation.js';
import { unitCount } from '../platforms.js';
import { isEnduranceModel } from '../resources.js';
import { movementOnlySkill } from '../skill-movement.js';
import type { Combatant } from '../types.js';
import { nonSkillActionAvailable } from './action-cost.js';
import { chooseAutoAction } from './action-planning.js';
import { weaponContext } from './attack-context.js';
import { recordEvent } from './battle-events.js';
import { runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { followIntent, knownIntentTargets } from './intent-execution.js';
import { terrainExposure } from './layers.js';
import { skillTargetReasonAt } from './skill-targets.js';
import { canOccupy, findGridPath, gridCostsToGoals, gridDistance, movementStepCost, neighbors } from './spatial.js';
import { type UnitIntent, intentOrder } from './team-tactics.js';
import { executeConfusedAction } from './turns.js';

export function runAutoAction(battle: SmallBattle, unitId: string, intent?: UnitIntent): void {
  if (battle.isTurnOf(unitId) && battle.byId(unitId).status !== 'ready') { battle.endTurn(); return; }
  battle[runtime].actionIntent = intent;
  battle[runtime].intentUseDone = false;
  // A task that became impossible during the round must not release movement back to the city AI.
  const referenced = intent && (intent.mode === 'attack' && !intent.targetId && intent.cell !== undefined ? !!battle.battlefield.structures?.[intent.cell]
    : ['attack', 'use_ability'].includes(intent.mode) ? battle.combatants.some(u => u.id === intent.targetId)
    : intent.mode === 'support' ? battle.combatants.some(u => u.id === intent.supportId && u.side === battle.byId(unitId).side)
    : ['open_gate', 'close_gate'].includes(intent.mode) && intent.cell !== undefined && battle.battlefield.structures?.[intent.cell]?.kind === 'gate');
  battle[runtime].intentActive = (!!referenced || !!intentOrder(battle.battlefield, battle.byId(unitId), intent, intent ? knownIntentTargets(battle, battle.byId(unitId)) : []));
  try {
    let dispersionUnit = battle.byId(unitId);
    const field = battle.battlefield;
    if (battle.isTurnOf(unitId) && !controlPolicy(dispersionUnit) && terrainExposure(field,dispersionUnit.pos,dispersionUnit)) {
      const lift = battle.platforms.options(dispersionUnit).find(o => o.kind === 'board' && o.maxCount === unitCount(dispersionUnit));
      if (lift) { battle.platforms.act(dispersionUnit,'board',lift.id); battle.endTurn(); return; }
      const known = battle.visibleCombatants(dispersionUnit.side), allowed = (p:number) => canOccupy(field,known,dispersionUnit,p);
      const safe = field.tiles.flatMap((_,p) => !terrainExposure(field,p,dispersionUnit) && allowed(p) ? [p] : []);
      const costs = gridCostsToGoals(field,safe,allowed,(p,from) => movementStepCost(field,p,dispersionUnit,battle.fieldTags,from),dispersionUnit);
      const best = battle.reachableCells(unitId).map(path => path.cells.at(-1)!)
        .filter(p => (costs.get(p) ?? Infinity) < (costs.get(dispersionUnit.pos!) ?? Infinity))
        .sort((a,b) => costs.get(a)! - costs.get(b)! || a-b)[0];
      if (best !== undefined) battle.moveTo(unitId,best);
      if (!battle.isTurnOf(unitId) || battle.isOver()) return;
    }
    if (battle[runtime].hasPlatforms && battle.isTurnOf(unitId) && !intent && !controlPolicy(dispersionUnit)) {
      const choices = battle.platforms.options(dispersionUnit);
      const alternate = choices.find(a => a.kind === 'select');
      const regroup = choices.find(a => a.kind === 'merge');
      const boarding = choices.filter(a => a.kind === 'board');
      const needsTargets = !!alternate || !!regroup || boarding.length > 0;
      const visible = needsTargets ? battle.visibleCombatants(dispersionUnit.side).filter(u => u.status === 'ready' && combatHostile(u,dispersionUnit,battle.combatants)) : [];
      const canFire = (u: Combatant) => visible.some(target => !weaponContext(battle, u,target).reason || u.abilities.some(a => abilityUsable(u,a) && !skillTargetReasonAt(battle, u,a,target)));
      const hasShot = needsTargets && !battle.platforms.sheltered(dispersionUnit) && canFire(dispersionUnit);
      if (regroup && !hasShot) {
        battle.platforms.act(dispersionUnit,'merge',regroup.id);
        return;
      }
      if (alternate && !hasShot && canFire(battle.byId(alternate.id))) {
        battle.platforms.act(dispersionUnit,'select',alternate.id);
        unitId = alternate.id; dispersionUnit = battle.byId(unitId);
      } else if (!dispersionUnit.ride && !hasShot) {
        const lift = boarding.find(a => a.maxCount === unitCount(dispersionUnit)
          && battle.byId(a.id).base.spd > dispersionUnit.base.spd && visible.every(target => battle.dist(dispersionUnit,target) > (4)));
        if (lift) battle.platforms.act(dispersionUnit,'board',lift.id);
      }
    }
    if (battle.platforms.sheltered(dispersionUnit) && battle.isTurnOf(unitId)) {
      const leave = battle.platforms.options(dispersionUnit).find(a => a.kind === 'leave');
      if (leave && battle.distToNearestFoe(dispersionUnit) <= (4)) battle.platforms.act(dispersionUnit,'leave',unitId);
      else { battle.endTurn(); return; }
    }
    if (!dispersionUnit.looseChoiceLocked) battle.chooseLooseFormation(unitId, battle.combatants.some(u => combatHostile(u, dispersionUnit, battle.combatants) && u.status === 'ready' && battle.dist(dispersionUnit, u) <= 1) ? 'closed' : 'loose');
    const current = battle.byId(unitId);
    if (controlPolicy(current) === 'confused') { battle[runtime].controlledExecution.add(unitId); try { executeConfusedAction(battle, current); } finally { battle[runtime].controlledExecution.delete(unitId); } return; }
    if (controlPolicy(current) === 'charmed' && !battle[runtime].controlledExecution.has(unitId)) { battle[runtime].controlledExecution.add(unitId); try { battle.autoAction(unitId); } finally { battle[runtime].controlledExecution.delete(unitId); } return; }
    if (battle.isTurnOf(unitId) && current.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn)) { recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unitId], text: current.name + ' 眩晕，跳过回合' }); battle.endTurn(); return; }
    autoGridAction(battle, unitId);
  } finally { battle[runtime].actionIntent = undefined; battle[runtime].intentActive = false; battle[runtime].intentUseDone = false; }
}

/** 执行意图与选出的动作，移动中发现新单位时可重新规划。 */
function autoGridAction(battle: SmallBattle, unitId: string, reconsidered = false, failedAbilities = new Set<string>()): void {
  const unit = battle.byId(unitId); const field = battle.battlefield;
  const actionBefore = `${battle.actedThisTurn.has(unitId)}:${battle.hasteSpent.get(unitId)}`;
  if (!battle.isTurnOf(unitId) || unit.status !== 'ready' || battle.isOver()) return;
  if (battle[runtime].intentActive) followIntent(battle, unit, battle[runtime].actionIntent!);
  if (!battle.isTurnOf(unitId) || unit.status !== 'ready' || battle.isOver()) { if (!battle.isOver() && battle.isTurnOf(unitId)) battle.endTurn(); return; }
  if (battle[runtime].intentActive && battle[runtime].actionIntent!.mode === 'attack' && !battle[runtime].actionIntent!.targetId) { battle.endTurn(); return; }
  if (battle[runtime].intentActive && battle[runtime].actionIntent!.mode === 'use_ability') {
    if (!battle[runtime].intentUseDone || !nonSkillActionAvailable(battle, unitId)) { battle.endTurn(); return; }
    // The explicit use is one action. Spend any legal remainder in place without repeating it.
    failedAbilities.add(battle[runtime].actionIntent!.abilityId!);
  }
  if (!battle[runtime].intentActive && !isAirborne(unit) && !battle.flightReason(unitId, true)) {
    // 地面绕行明显更贵时先升空；歼灭战以最近已知敌人的邻格为目标（扑击前保持机动优势）
    const known = battle.visibleCombatants(unit.side);
    const nearestFoe = field.objective.kind === 'annihilation'
      ? known.filter((u) => combatHostile(u, unit, battle.combatants) && ['ready', 'routing'].includes(u.status))
          .sort((a, b) => gridDistance(field, unit.pos!, a.pos!) - gridDistance(field, unit.pos!, b.pos!) || a.id.localeCompare(b.id))[0]
      : undefined;
    const goalCells = field.objective.kind === 'annihilation' ? (nearestFoe ? neighbors(field, nearestFoe.pos!) : []) : [field.objective.cell];
    if (goalCells.length && !goalCells.includes(unit.pos!)) {
      const air = { ...unit, airborne: true };
      const cheapest = (actor: Combatant) => Math.min(...goalCells.map((g) => findGridPath(field, unit.pos!, g, (n) => canOccupy(field, known, actor, n), (n, from) => movementStepCost(field, n, actor, battle.fieldTags, from), actor)?.cost ?? Infinity));
      if (!battle.flightRisks(unitId,true).length && cheapest(air) + 1 < cheapest(unit)) battle.changeFlight(unitId, true);
    }
    if (unit.status !== 'ready') { if (!battle.isOver()) battle.endTurn(); return; }
  }
  const { best, knownUnits } = chooseAutoAction(battle, unit, reconsidered, failedAbilities);
  if (best) {
    if (best.kind === 'haste-move' || best.kind === 'haste-flight') battle.selectHaste(unitId, true);
    if (best.path.cost > 0 && best.kind !== 'charge') {
      battle.moveTo(unitId, best.path.cells.at(-1)!);
      const changed = unit.pos !== best.path.cells.at(-1) || battle.visibleCombatants(unit.side).some(other => !knownUnits.some(known => known.id === other.id));
      if (changed && !reconsidered && unit.status === 'ready' && !battle.isOver() && !battle.actedThisTurn.has(unitId)) {
        autoGridAction(battle, unitId, true, failedAbilities); return;
      }
    }
    if (unit.status === 'ready' && !battle.isOver()) {
      if (best.kind === 'structure' && best.cell !== undefined && !battle.structurePreview(unitId, best.cell, best.structureMode).reason) battle.attackStructure(unitId, best.cell, best.structureMode);
      else if (best.kind === 'climb' && best.cell !== undefined && !battle.climbReason(unitId, best.cell)) battle.climb(unitId, best.cell);
      else if (best.kind === 'gate' && best.cell !== undefined && !battle.gateReason(unitId, best.cell)) battle.toggleGate(unitId, best.cell);
      else if (best.kind === 'weapon' && best.targetId && (isVolleyMode(best.weaponMode) || !weaponContext(battle, unit, battle.byId(best.targetId), { weaponMode: best.weaponMode }).reason)) battle.attack(unitId, best.targetId, { weaponMode: best.weaponMode });
      else if (best.kind === 'charge' && best.targetId) battle.attack(unitId, best.targetId, { charge: true });
      else if (best.kind === 'ability' && best.abilityId) {
        const result = battle.useAbility(unitId, best.abilityId, best.targetId);
        if (!result.ok && !battle.actedThisTurn.has(unitId)) {
          failedAbilities.add(best.abilityId);
          autoGridAction(battle, unitId, reconsidered, failedAbilities); return;
        }
        // 单纯位移不占移动点：落位后照常用剩余移动点走位。
        if (result.ok && movementOnlySkill(unit.abilities.find(a => a.id === best.abilityId) ?? { effects: [] }) && unit.status === 'ready' && !battle.isOver() && battle.movementLeft(unitId) > 0) {
          autoGridAction(battle, unitId, true, failedAbilities); return;
        }
      }
      else if (best.kind === 'haste-move') { /* 额外机动已在上方执行。 */ }
      else if (best.kind === 'haste-flight') battle.changeFlight(unitId, !isAirborne(unit));
      else if (best.kind === 'reload') battle.reloadWeapon(unitId, best.weaponMode==='auto'?false:best.weaponMode);
      else if (best.kind === 'land' && !battle.flightReason(unitId, false)) battle.changeFlight(unitId, false);
      else if (best.kind === 'brace' && !battle.braceReason(unitId)) battle.brace(unitId);
      else if (best.kind === 'overwatch' && !battle.overwatchReason(unitId)) battle.setOverwatch(unitId);
      else if (!(isEnduranceModel(unit.resourceModel) && best.kind === 'hold') && !(best.path.cost === 0 && canReconceal(battle.observationContext(), unit)) && !battle.overwatchReason(unitId)) battle.setOverwatch(unitId);
    }
  }
  // 扑击脱离：落地后仍贴近持械地面近战且还能起飞时升空规避（起飞借机是已知代价）
  if (!battle[runtime].intentActive && best?.kind !== 'land' && !(unit.resourceModel && best?.kind === 'hold') && !isAirborne(unit) && unit.status === 'ready' && !battle.isOver() && !battle.flightReason(unitId, true)
    && battle.visibleCombatants(unit.side).some((foe) => combatHostile(foe, unit, battle.combatants) && foe.status === 'ready' && !isAirborne(foe) && !!meleeWeapon(foe) && battle.dist(unit, foe) === 1)) {
    battle.changeFlight(unitId, true);
  }
  if (!battle.isOver() && unit.status === 'ready' && nonSkillActionAvailable(battle, unitId) && actionBefore !== `${battle.actedThisTurn.has(unitId)}:${battle.hasteSpent.get(unitId)}`) { autoGridAction(battle, unitId, true, failedAbilities); return; }
  if (!battle.isOver()) battle.endTurn();
}

/** 技能可用性：冷却/每战次数/资源三重门禁 */
function abilityUsable(u: Combatant, a: Combatant['abilities'][number]): boolean {
  return !abilityUsabilityReason(u, a);
}
