import { conditionDamage, conditionDamageSources, poisonFactor } from '../afflictions.js';
import { beginArmsActivation, shieldUsable } from '../arms.js';
import {
  ACTIVATION_CONTROLS, beginControlActivation, breakCharmOnDamage, controlPolicy, finishControlActivation,
  reconcileBattleControls,
} from '../battle-control.js';
import { BattleFeedback } from '../battle-feedback.js';
import { assertBattleCapacity } from '../battle-limits.js';
import { collectMods, resolveStack } from '../bonus.js';
import { initialXpStrength } from '../casualty-xp.js';
import { beginCommandRound, commandOpening } from '../command-v2.js';
import { rollDice } from '../dice.js';
import { displayNumber } from '../display-number.js';
import { expireRoundEffects } from '../effect-expiry.js';
import { entrench, entrenched } from '../entrenchment.js';
import { advanceBatchReload } from '../equipment-batches.js';
import { weaponReloadKey } from '../loadout.js';
import { hasMemberHealth, memberHealth } from '../member-health.js';
import { changeMorale, decideMorale, recoverEntryMorale } from '../morale.js';
import { canSpot, revealContacts, settleConcealment } from '../observation.js';
import { unitCount, validateRides } from '../platforms.js';
import { roundDamage } from '../probability.js';
import { applyCombatDamage, applyHealthLoss, beginLifestealRound, regenerationAmount, settleRegeneration } from '../recovery.js';
import { isEnduranceModel, recoverSp } from '../resources.js';
import { prepareRevivalBattle } from '../revival.js';
import { SeededRng } from '../rng.js';
import { movementFraction, movementPoints, settleFatigue } from '../tactics.js';
import type { Combatant } from '../types.js';
import { grantEntryWornBarrier, resetWornBarrier } from '../worn-barrier.js';
import { weaponContext } from './attack-context.js';
import { checkDeath, checkGridObjective, resolveFlightStates, settleAreaEffects, settleExposure } from './battle-effects.js';
import { beginFeedbackActivation, captureFeedback, feedbackUnits, recordEvent } from './battle-events.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { terrainExposure } from './layers.js';
import {
  type GridPath, canOccupy, cellLabel, deploymentDepth, gridCostsToGoals, movementStepCost,
  prepareGridDeployment, reachableGridPaths, reportPlaceLabel, retreatCells,
} from './spatial.js';
import { planTransportDeployment } from './transport-groups.js';

export function startSmallBattle(battle: SmallBattle): void {
  if (battle[runtime].started) return;
  for (const unit of battle.combatants) {
    delete unit.regenerationRemainder;
    prepareRevivalBattle(unit, true);
    resetWornBarrier(unit);
  }
  assertBattleCapacity(battle.combatants, 'small');
  if (battle[runtime].hasPlatforms) validateRides(battle.combatants,true);
  const plan = battle[runtime].hasPlatforms ? planTransportDeployment(battle.combatants) : undefined;
  const deployed = plan?.deployed ?? battle.combatants;
  {
    const prepared = prepareGridDeployment(battle.battlefield, deployed, battle.seed, battle.conditions, true, battle);
    deployed.forEach((c, i) => { c.pos = prepared[i]!.pos; c.elevation = prepared[i]!.elevation; if (prepared[i]!.airborne !== undefined) c.airborne = prepared[i]!.airborne; });
  }
  if (plan?.overflow.length) {
    for (const {rider,foot} of plan.overflow) {
      const original = battle.byId(rider.id);
      Object.assign(original,rider);
      if (foot === rider) {
        delete original.ride;
        if (rider.pos === undefined) delete original.pos;
        if (rider.elevation === undefined) delete original.elevation;
        if (rider.airborne === undefined) delete original.airborne;
      } else {
        battle.combatants.push(foot);
        if (battle.allyAiControl.has(rider.id)) battle.allyAiControl.set(foot.id,battle.allyAiControl.get(rider.id)!);
      }
    }
    battle.xpMinimum = initialXpStrength(battle.combatants,true);
  }
  battle[runtime].started = true;
  for (const u of battle.combatants) if (u.shield && !shieldUsable(u) && u.shieldDurability?.remaining !== 0) recordEvent(battle, {round:1,kind:'condition',participants:[u.id],text:u.name+'的'+(u.shield.name??'盾牌')+'挂在背上'});
  battle.round = 1;
  for (const {foot,carrierId} of plan?.overflow ?? []) {
    const carrier = battle.byId(carrierId);
    battle.logTransport(foot,carrier.name+'座位不足，'+unitCount(foot)+'人步行部署',carrier);
  }
  for (const unit of battle.combatants) { const text = grantEntryWornBarrier(unit, battle.rules); if (text) recordEvent(battle, {round:1,kind:'condition',participants:[unit.id],text}); }
  for (const unit of battle.combatants) beginLifestealRound(unit, battle.round, true);
  for (const unit of battle.combatants) {
    const restored = recoverEntryMorale(unit);
    if (restored) recordEvent(battle, { round: 1, kind: 'morale', participants: [unit.id], text: `${unit.name} 开战前整顿，士气 0→${displayNumber(restored)}` });
  }
  if (battle[runtime].hasPlatforms) {
    battle.platforms.restore();
    for (const rider of battle.combatants) {
      const carrier = battle.platforms.carrier(rider);
      if (carrier && rider.hp > 0) battle.logTransport(rider,'部署时装载至'+carrier.name+'，人数'+unitCount(rider),carrier);
    }
  }
  revealContacts(battle.observationContext());
  // V13 工事：开战位置即阵地。
  for (const unit of battle.combatants) entrench(unit, 'small');
  const attached = new Set(battle.combatants.flatMap(u => u.hp > 0 && u.ride?.mode === 'mount' ? [u.ride.platformId] : []));
  const ready = battle.combatants.filter(c => c.status === 'ready' && !attached.has(c.id));
  {
    // A seeded permutation gives every ready unit a unique tie rank. Stable sorting below
    // keeps it only for exact ties. The combat RNG still supplies exactly one d20 per unit.
    ready.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const lottery = new SeededRng(JSON.stringify(['initiative-ties-v1', battle.seed]));
    for (let i = ready.length - 1; i > 0; i--) {
      const j = lottery.d(i + 1) - 1;
      [ready[i], ready[j]] = [ready[j]!, ready[i]!];
    }
  }
  const rolls = ready
    .map((c) => {
      const r = rollDice('1d20', battle.rng);
      const mover = battle.platforms.mover(c);
      const speed = mover.rulesVersion === 'v2' ? resolveStack(collectMods(mover, { fieldTags: battle.fieldTags }, conditionMap(battle), [], battle.traitRegistry), 'spd', {}).flatTotal : 0;
      const init = r.total + mover.base.spd + speed;
      return { id: c.id, init, die: r.kept[0] ?? 0 };
    })
    .sort((a, b) => b.init - a.init || b.die - a.die);
  battle.turnOrder = rolls.map((r) => r.id);
  battle.turnIndex = 0;
  { battle[runtime].feedback = new BattleFeedback(battle.round, feedbackUnits(battle)); beginFeedbackActivation(battle); }
  recordEvent(battle, {
    round: 1,
    kind: 'initiative', participants: battle.combatants.map((u) => u.id),
    text: `先攻顺序：${rolls.map((r) => `${battle.byId(r.id).name} ${r.init}`).join(' > ')}`,
  });
  recordEvent(battle, {
    round: 1,
    kind: 'move',
    participants: battle.combatants.map((u) => u.id), text: `布阵：${battle.combatants
      .filter((c) => c.status !== 'dead')
      .map((c) => (c.pos !== undefined) ? `${c.name} ${reportPlaceLabel(battle.battlefield, c.pos, c)}` : `${c.name}@${c.pos ?? '?'}`)
      .join('，')}`,
  });
  {
    battle[runtime].commandRounds = beginCommandRound([], 1, battle.combatants, u => u.pos);
    for (const text of commandOpening(battle.commanderProfiles, [...new Set(battle.combatants.map(u => u.side))])) recordEvent(battle, { round: 1, kind: 'rule', text });
  }
  advanceToNextActor(battle);
  if (battle.turnIndex >= battle.turnOrder.length && !battle.isOver()) battle.endTurn();
}

export function finishTurn(battle: SmallBattle, afterSettlement?: () => void): void {
  if (!battle[runtime].started) throw new Error('战斗尚未开始');
  if (battle.rules.resourceModel && battle.isOver()) return;
  const ended = battle.active;
  if (ended?.status === 'ready' && !battle.platforms.sheltered(ended) && ['charmed','confused'].includes(controlPolicy(ended) ?? '') && !battle[runtime].controlledExecution.has(ended.id)) { battle.autoAction(ended.id); return; }
  const settling = battle[runtime].activationPair.length ? battle[runtime].activationPair.map(id => battle.byId(id)) : ended ? [ended] : [];
  for (const unit of settling) if (unit.status === 'ready' || unit.status === 'routing') settleUnit(battle, unit);
  battle[runtime].activationPair = []; battle[runtime].platformActor = undefined;
  afterSettlement?.();
  captureFeedback(battle);
  battle[runtime].feedback?.finishActivation();

  battle.turnIndex += 1;
  advanceToNextActor(battle);
  while (battle.turnIndex >= battle.turnOrder.length && !battle.isOver()) {
    settleExposure(battle);
    settleAreaEffects(battle, true); checkGridObjective(battle, true);
    for (const unit of battle.combatants) for (const text of expireRoundEffects(unit)) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unit.id], text });
    resolveFlightStates(battle);
    captureFeedback(battle);
    if (battle.objectiveWinner) return;
    battle.round += 1;
    battle[runtime].commandRounds = beginCommandRound(battle[runtime].commandRounds, battle.round, battle.combatants, u => u.pos);
    for (const unit of battle.combatants) beginLifestealRound(unit, battle.round);
    const attached = new Set(battle.combatants.flatMap(u => u.hp > 0 && u.ride?.mode === 'mount' ? [u.ride.platformId] : []));
    battle.turnOrder = battle.turnOrder.filter(id => !attached.has(id));
    for (const unit of battle.combatants) {
      const eligible = unit.platform || unit.bornRound !== undefined && unit.bornRound < battle.round || (unit.transportReadyRound ?? Infinity) <= battle.round;
      if (eligible && unit.hp > 0 && !attached.has(unit.id) && !battle.turnOrder.includes(unit.id)) battle.turnOrder.push(unit.id);
    }
    recordEvent(battle, { round: battle.round, kind: 'round', text: `—— 第 ${battle.round} 回合 ——` });
    battle.turnIndex = 0;
    advanceToNextActor(battle);
  }
}

function confusedWeaponPlan(battle: SmallBattle, actor: Combatant, target: Combatant): GridPath | undefined {
  if (target.hp <= 0 || ['dead','fled'].includes(target.status)) return undefined;
  if (!weaponContext(battle, actor, target).reason) return { cells: [actor.pos!], cost: 0 };

  return battle.reachableCells(actor.id).filter(p => !weaponContext(battle, { ...actor, pos: p.cells.at(-1)!, movedDuringActivation: p.cost > 0 }, target).reason).sort((a,b) => a.cost - b.cost)[0];
}

export function executeConfusedAction(battle: SmallBattle, actor: Combatant): void {
  if (actor.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn)) { battle.endTurn(); return; }
  const target = battle.combatants.find(u => u.id === actor.controlActivation?.targetId);
  const plan = target && confusedWeaponPlan(battle, actor, target);
  if (target && plan && canSpot(battle.observationContext(), actor, target)) {
    if (plan.cost > 0) battle.moveTo(actor.id, plan.cells.at(-1)!);
    if (actor.status === 'ready' && !weaponContext(battle, actor, target).reason) {
      battle.attack(actor.id, target.id);
      if (battle.hasteAvailable(actor.id) && target.hp > 0 && !weaponContext(battle, actor, target).reason) { battle.hasteSelected.add(actor.id); battle.attack(actor.id, target.id); }
    }
  }
  if (battle.isTurnOf(actor.id)) battle.endTurn();
}

/** 推进 turnIndex 直到落在可行动单位上（回合开始效果在此结算） */
function advanceToNextActor(battle: SmallBattle): void {
  while (battle.turnIndex < battle.turnOrder.length) {
    const u = battle.active;
    if (!u) break;
    if (u.ride?.stranded) {
      battle.platforms.reconcile(battle.platforms.carrier(u)!);
      if (u.ride?.stranded) { battle.turnIndex++; continue; }
    }
    if (u.status === 'ready' || u.status === 'routing') beginFeedbackActivation(battle);
    if (u.status !== 'ready' && u.status !== 'routing') {
      captureFeedback(battle); battle[runtime].feedback?.finishActivation();
      battle.turnIndex += 1;
      continue;
    }
    const carrier = u.ride?.mode === 'mount' ? battle.platforms.carrier(u) : undefined;
    beginTurn(battle, u);
    if (carrier && (carrier.status === 'ready' || carrier.status === 'routing')) beginTurn(battle, carrier);
    if (carrier?.status === 'fled') battle.platforms.reconcile(carrier);
    if (carrier?.status === 'routing' || carrier?.status === 'ready' && u.status !== 'ready') settleUnit(battle, carrier);
    if (carrier?.status === 'ready' && u.status === 'ready') {
      battle[runtime].activationPair = [u.id,carrier.id];
      if (!controlPolicy(u) && (battle.platforms.sheltered(u) || controlPolicy(carrier))) battle[runtime].platformActor = carrier.id;
    }
    captureFeedback(battle);
    if (u.status !== 'ready') {
      if (u.status === 'routing') settleUnit(battle, u);
      battle[runtime].activationPair = []; battle[runtime].platformActor = undefined;
      battle[runtime].feedback?.finishActivation();
      battle.turnIndex += 1;
      continue;
    }
    const stunned = u.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn);
    if (stunned) {
      recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 眩晕，跳过回合` });
      settleUnit(battle, u);
      if (carrier && battle[runtime].activationPair.length) settleUnit(battle, carrier);
      battle[runtime].activationPair = []; battle[runtime].platformActor = undefined;
      captureFeedback(battle); battle[runtime].feedback?.finishActivation();
      battle.turnIndex += 1;
      continue;
    }
    break;
  }
}

export function settleMorale(battle: SmallBattle, unit: Combatant): void {

  const decision = decideMorale(battle.observationContext(), unit, battle.round, battle.rng, battle.rules.morale.breakAt, battle.traitRegistry);
  if (decision.kind === 'none') return;
  if (decision.state) unit.moraleState = decision.state;
  if (decision.kind === 'routed' || decision.kind === 'failed') {
    unit.status = 'routing'; delete unit.tacticalPose; battle.overwatch.delete(unit.id); battle.reactionSpent.add(unit.id);
  } else if (decision.kind === 'fled') { unit.status = 'fled'; delete unit.tacticalPose; battle.overwatch.delete(unit.id); }
  else if (decision.kind === 'rallied') { unit.status = 'ready'; changeMorale(unit, Math.max(0, battle.rules.morale.breakAt + 15 - (decision.effective ?? 0))); }
  if (decision.text) recordEvent(battle, { round: battle.round, kind: 'morale', participants: [unit.id], text: decision.text });
  if (decision.kind === 'routed' || decision.kind === 'failed') moveRoutingUnit(battle, unit);
}

/** Each failed rally grants one retreat move; repeated settlements in a round grant none. */
function moveRoutingUnit(battle: SmallBattle, unit: Combatant): void {
  const field = battle.battlefield, start = unit.pos;
  if (start === undefined || unit.conditions.some(c => {
    const def = battle.conditions.get(c.id); return c.dur > 0 && (def?.skipTurn || def?.preventMove);
  })) return;
  const allowed = (cell: number) => cell === start || canOccupy(field, battle.combatants, unit, cell);
  const cost = (cell: number, from: number) => movementStepCost(field, cell, unit, battle.fieldTags, from);
  const goals = retreatCells(field, unit.side);
  const remaining = gridCostsToGoals(field, goals, allowed, cost, unit);
  const distance = (cell: number) => remaining.get(cell) ?? deploymentDepth(field, unit.side, cell) * 2;
  if (unit.escapeStepRound === battle.round) return;
  const escaping = terrainExposure(field,start,unit);
  const path = reachableGridPaths(field, start, escaping ? 1 : battle.movementBudget(unit.id), allowed, cost, unit)
    .filter(p => distance(p.cells.at(-1)!) < distance(start))
    .sort((a, b) => distance(a.cells.at(-1)!) - distance(b.cells.at(-1)!) || a.cost - b.cost)[0];
  if (!path) return;
  if (escaping) unit.escapeStepRound = battle.round;
  unit.pos = path.cells.at(-1)!; unit.movedDuringActivation = true; battle.movedThisTurn.add(unit.id);
  recordEvent(battle, { round: battle.round, kind: 'morale', participants: [unit.id], text: `${unit.name} 溃退：${cellLabel(field, start)}→${cellLabel(field, unit.pos)}` });
}

/** 回合开始效果：清移动标记、装填递减、持续伤害与死亡判定 */
function beginTurn(battle: SmallBattle, u: Combatant): void {
  const previous = battle[runtime].activationStarts.get(u.id);
  if (u.pos !== undefined) battle[runtime].activationStarts.set(u.id, { at: u.pos, ...(previous ? { before: previous.at } : {}) });
  delete u.tacticalPose;
  delete u.tacticalEffort;
  battle.movementSpent.delete(u.id); battle.reactionSpent.delete(u.id); battle.overwatch.delete(u.id); battle.hasteOverwatch.delete(u.id);
  delete u.chargeInterrupted; delete u.chargeDistance;
  for (const batch of u.equipmentBatches ?? []) advanceBatchReload(batch);
  beginArmsActivation(u);
  battle.movedThisTurn.delete(u.id); delete u.movedDuringActivation; delete u.looseChoiceLocked;
  battle.actedThisTurn.delete(u.id); battle.hasteSelected.delete(u.id); battle.hasteMovement.delete(u.id);
  for (const key of new Set([u.id, weaponReloadKey(u, u.sidearm)])) {
    const rl = battle.reloadCd.get(key) ?? 0;
    if (rl > 0) {
      if (rl <= 1) battle.reloadCd.delete(key);
      else battle.reloadCd.set(key, rl - 1);
    }
  }
  let dotSource: Combatant | undefined;
  for (const c of conditionDamageSources(u)) {
    if ((c.id === 'poisoned') && !poisonFactor(u)) { u.conditions = u.conditions.filter((condition) => condition !== c); continue; }
    const def = battle.conditions.get(c.id);
    if (def?.dot) {
      const r = rollDice(def.dot.dice, battle.rng);
      let damage = roundDamage(conditionDamage(u,r.total,c),battle.rng);
      const members=u.hp,lost=hasMemberHealth(u)?applyCombatDamage(u,damage,c.affectedMembers??10,undefined,battle[runtime].casualtyRolls):applyHealthLoss(u, damage, true,undefined,false,battle[runtime].casualtyRolls); damage=lost;
      breakCharmOnDamage(battle.combatants, u, battle.combatants.find(source=>source.id===c.sourceId), lost);
      recordEvent(battle, {
        round: battle.round,
        kind: 'condition',
        damage: {sourceId:c.sourceId,targetId:u.id,amount:lost,cause:def.dot.label ?? def.name,...(hasMemberHealth(u)?{unit:'life' as const,members:members-u.hp}:{})},
        participants: [u.id], text: `${u.name} ${def.dot.label ?? def.name} -${displayNumber(damage)} → ${hasMemberHealth(u)?'总生命':'HP'} ${displayNumber(memberHealth(u))}`,
      });
      checkDeath(battle, u, battle.combatants.find(source=>source.id===c.sourceId));
      if (u.hp <= 0) { dotSource = battle.combatants.find((source) => source.id === c.sourceId); break; }
    }
  }
  if (u.hp <= 0) checkDeath(battle, u, dotSource);
  resolveFlightStates(battle);
  settleMorale(battle, u);
  reconcileBattleControls(battle.combatants);
  beginControlActivation(u, battle.rng, () => u.status !== 'ready' || u.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn) ? [] : battle.combatants.filter(t => t.id !== u.id && canSpot(battle.observationContext(), u, t) && confusedWeaponPlan(battle, u, t)).map(t => t.id));
}

/** 回合结束效果：状态时长递减/过期、冷却递减、再生 */
function settleUnit(battle: SmallBattle, u: Combatant): void {
  const movement = movementPoints(u, battle.fieldTags);
  const remainder = u.numericModel ? movement > 0 ? movementFraction(movement + (u.movementRemainder ?? 0)) : 0 : undefined;
  const regeneration = regenerationAmount(u, battle.traitRegistry, conditionMap(battle));
  if (settleConcealment(battle.observationContext(), u, !battle.actedThisTurn.has(u.id) && !battle.movedThisTurn.has(u.id))) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 在掩护中休整，重新潜伏` });
  const modernResources = isEnduranceModel(u.resourceModel);
  const incapacitated = u.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn);
  const fullRest = !incapacitated && !u.suppression && battle.hasteSpent.get(u.id) !== battle.round && !battle.actedThisTurn.has(u.id) && !battle.movedThisTurn.has(u.id) && !battle.reactionSpent.has(u.id) && !(u.tacticalEffort ?? 0);
  if ((u.rulesVersion === 'v2')) {
    const moveLimit = modernResources ? Math.max(1, battle.movementBudget(u.id)) : Math.max(4, battle.movementBudget(u.id));
    const moved = battle.movementSpent.get(u.id) ?? 0;
    const effort = (u.tacticalEffort ?? 0) + (modernResources ? Math.floor(moved / moveLimit) : Number(moved >= moveLimit));
    if (!modernResources || u.status === 'ready') settleFatigue(u, effort, fullRest);
    delete u.tacticalEffort;
  }
  recoverSp(u, fullRest, incapacitated);
  if (remainder !== undefined) u.movementRemainder = remainder;
  // V13 工事：离开阵地（或开战时没能构筑）后原地完整休整一轮，在所在位置构筑。
  const firstWorks = u.entrenchedAt === undefined;
  if (fullRest && !entrenched(u) && entrench(u, 'small')) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 原地休整，${firstWorks ? '' : '重新'}构筑工事` });
  if (u.suppression) u.suppression = Math.max(0, u.suppression - 1);
  const beforeConditions = new Set(u.conditions.filter(c => c.dur > 0).map(c => c.id));
  for (const c of [...u.conditions]) {
    if (c.effectSourceId) continue;
    if (ACTIVATION_CONTROLS.has(c.id)) continue;
    if (c.skipNextDecay) { delete c.skipNextDecay; continue; }
    c.dur -= 1;
    if (c.dur <= 0) {
      u.conditions = u.conditions.filter((x) => x !== c);
    }
  }
  finishControlActivation(u);
  const expired = [...beforeConditions].filter(id => !u.conditions.some(c => c.id === id && c.dur > 0)).map(id => battle.conditions.get(id)?.name ?? id);
  if (expired.length) {
    recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 状态结束：${expired.join('、')}` });
  }
  for (const s of u.abilityState) if (s.cdLeft > 0) s.cdLeft -= 1;
  const regen = regeneration;
  const restored = settleRegeneration(u, regen);
  if (restored > 0) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 再生 +${displayNumber(restored)} → ${u.scale === 'hero' ? '生命' : '人数'} ${displayNumber(u.hp)}${u.scale !== 'hero' && u.rulesVersion === 'v2' ? `，剩余可救伤兵${u.recoverableWounded ?? 0}` : ''}` });
}
