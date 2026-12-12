import { conditionDamage, conditionDamageSources, poisonFactor } from '../afflictions.js';
import { type BattleZone, settleZones, zoneEndText } from '../area-effects.js';
import { beginArmsActivation } from '../arms.js';
import {
  ACTIVATION_CONTROLS, beginControlActivation, breakCharmOnDamage, combatHostile, controlPolicy,
  finishControlActivation, reconcileBattleControls,
} from '../battle-control.js';
import { BattleFeedback } from '../battle-feedback.js';
import { beginCommandRound } from '../command-v2.js';
import { rollDice } from '../dice.js';
import { displayNumber } from '../display-number.js';
import { expireRoundEffects } from '../effect-expiry.js';
import { entrench, entrenched } from '../entrenchment.js';
import { advanceBatchReload } from '../equipment-batches.js';
import { hasteMagnitude } from '../haste.js';
import { weaponReloadKey } from '../loadout.js';
import { hasMemberHealth } from '../member-health.js';
import { canSpot, revealContacts, settleConcealment } from '../observation.js';
import { roundDamage } from '../probability.js';
import { applyCombatDamage, applyHealthLoss, beginLifestealRound, regenerationAmount, settleRegeneration } from '../recovery.js';
import { recoverSp, resourceRound } from '../resources.js';
import { tryRevive } from '../revival.js';
import { bracePose, settleFatigue } from '../tactics.js';
import type { Combatant } from '../types.js';
import { resolveAttacks } from './attack-phase.js';
import { checkCommanderLost, defeatUnit, resolveFlightStates, settleMorale, syncPassenger } from './battle-effects.js';
import { beginPhase, captureFeedback, feedbackUnits, orderReceipt, recordEvent } from './battle-events.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import type { MassPhase } from './feedback.js';
import { formationNode } from './formation.js';
import { executeManeuvers, updateFrontControl } from './maneuvers.js';
import { braceThreat, confusedOrder, orderReason } from './order-rules.js';
import { planOrders, recommendOrder } from './planning.js';
import { resolveSupport } from './support-phase.js';

function reloadOrder(battle: MassBattle, actor: Combatant): void {
  const batch = actor.equipmentBatches?.find(b=>b.reloading?.length);
  if (batch) { advanceBatchReload(batch); return; }
  const weapon = [actor.weapon, actor.sidearm].filter(w => w && (battle.reloadCd.get(weaponReloadKey(actor, w)) ?? 0) > 0)
    .sort((a,b) => (battle.reloadCd.get(weaponReloadKey(actor, b)) ?? 0) - (battle.reloadCd.get(weaponReloadKey(actor, a)) ?? 0))[0];
  if (!weapon) return;
  const key = weaponReloadKey(actor, weapon); battle.reloadCd.set(key, Math.max(0, battle.reloadCd.get(key)! - 1));
  recordEvent(battle, { round: battle.round, kind: 'condition', participants: [actor.id], text: actor.name + ' 主动装填，剩余装填时间减少1轮' });
}

function finishPhase(battle: MassBattle, phase: MassPhase): void {
  const expired: BattleZone[] = [];
  for(const result of settleZones(battle.observationContext(),battle.round,phase==='重整',battle.rng, zone => expired.push(zone))) { breakCharmOnDamage(battle.combatants,result.target,result.source,result.damage); if(result.control&&result.source)battle[runtime].flightCauses.set(result.target.id,result.source.id); recordEvent(battle, {round:battle.round,kind:'condition',participants:[result.target.id],text:result.text}); defeatUnit(battle, result.target,result.source); }
  for (const zone of expired) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [zone.ownerId], text: zoneEndText(zone) });
  if (!battle[runtime].feedback || !battle[runtime].pendingReport) return;
  captureFeedback(battle); battle[runtime].feedback.finishActivation();
  const summary = battle[runtime].feedback.activation();
  battle[runtime].pendingReport.phases.push({ round: battle[runtime].pendingReport.round, phase, changes: summary?.changes ?? [] });
}

export function executeRound(battle: MassBattle, expectedRound: number): void {
  if (!battle[runtime].started || battle[runtime].locked || battle.isOver() || expectedRound !== battle.round || battle.resolvedRounds.has(expectedRound)) throw new Error('回合已结束、已执行或计划版本过期');
  reconcileBattleControls(battle.combatants);
  for (const unit of battle.combatants.filter(u => u.status === 'ready')) {
    beginControlActivation(unit, battle.rng, () => battle.combatants.filter(t => t.id !== unit.id && canSpot(battle.observationContext(), unit, t) && confusedOrder(battle, unit, t)).map(t => t.id));
    if (controlPolicy(unit) === 'confused') { const target = battle.combatants.find(t => t.id === unit.controlActivation?.targetId); battle.orders.set(unit.id, target && confusedOrder(battle, unit, target) || { unitId: unit.id, type: 'hold', automatic: true }); }
    else if (controlPolicy(unit) === 'charmed') battle.orders.set(unit.id, { ...(battle.recommendedOrder(unit.id) ?? { unitId: unit.id, type: 'hold' }), automatic: true });
  }
  planOrders(battle, 'enemy');
  // 缺少我方军令时保持原地；面板自动军令开关决定是否补齐进攻任务。
  for (const u of battle.readyUnits('ally')) if (!battle.isAttached(u.id) && !battle.orders.has(u.id)) battle.orders.set(u.id, { unitId: u.id, type: 'hold', automatic: true });
  // V19 §1：军令在执行前定好，本轮记录从执行开始；下一轮定军令时看到的是这一轮和上一轮。
  battle[runtime].commandRounds = beginCommandRound(battle[runtime].commandRounds, battle.round, battle.combatants, u => formationNode(battle.effectiveUnit(u)).id);
  const plans = [...battle.orders.values()].sort((a, b) => a.unitId.localeCompare(b.unitId));
  battle[runtime].pendingReport = { round: battle.round, total: { round: battle.round, changes: [] }, phases: [],
    orders: plans.filter((p) => battle.byId(p.unitId).side === 'ally').map((order) => ({ order: { ...order }, phase: '计划锁定', status: 'locked' })),
    frontBefore: { ...battle.frontControl }, frontAfter: {} };
  battle[runtime].feedback = new BattleFeedback(battle.round, feedbackUnits(battle)); beginPhase(battle, '计划锁定');
  battle[runtime].locked = true; battle.lastPhases = ['计划锁定']; battle.damageTaken.clear();
  const exertion = new Map<string, number>(), reactions = new Set<string>(); battle[runtime].flightCauses.clear();
  for (const unit of battle.combatants) {
    if (!battle[runtime].hasteBraced.has(unit.id)) delete unit.tacticalPose;
    if (plans.some((p) => p.unitId === unit.id && p.type === 'brace' && !orderReason(battle, p))) unit.tacticalPose = bracePose(unit, braceThreat(battle, unit), 'mass');
  }
  battle[runtime].hasteBraced.clear();
  for (const order of plans.filter((p) => ['hold', 'brace'].includes(p.type))) { const reason = orderReason(battle, order); orderReceipt(battle, order, '计划锁定', reason ? 'blocked' : 'executed', reason); }
  finishPhase(battle, '计划锁定');
  try {
    battle.lastPhases.push('支援'); beginPhase(battle, '支援');
    resolveSupport(battle, plans, exertion);
    finishPhase(battle, '支援');
    battle.lastPhases.push('机动'); beginPhase(battle, '机动');
    for (const order of plans.filter(p => p.type === 'reload')) { const reason = orderReason(battle, order); if (!reason) reloadOrder(battle, battle.byId(order.unitId)); orderReceipt(battle, order, '机动', reason ? 'blocked' : 'executed', reason); }
    executeManeuvers(battle, plans, exertion, reactions);
    revealContacts(battle.observationContext());
    finishPhase(battle, '机动');
    battle.lastPhases.push('交战'); beginPhase(battle, '交战');
    resolveAttacks(battle, '交战', plans.filter((p) => ['attack', 'charge', 'volley'].includes(p.type)), exertion, reactions);
    resolveFlightStates(battle);
    finishPhase(battle, '交战');
    // 主任务后的独立额外行动：同轮新获得加速也能使用，不能再施法。
    const hastePlans: Order[] = [];
    for (const actor of battle.combatants.filter(u => u.status === 'ready' && !battle.isAttached(u.id) && u.bornRound !== battle.round && hasteMagnitude(u) > 0)) {
      const confusedTarget = battle.combatants.find(t => t.id === actor.controlActivation?.targetId);
      const chosen = controlPolicy(actor) === 'confused' ? confusedTarget && confusedOrder(battle, actor, confusedTarget) : battle.hasteOrders.get(actor.id) ?? recommendOrder(battle, actor.id, false, true);
      if (chosen) hastePlans.push({ ...chosen, haste: true });
    }
    const mainExertion = new Map(exertion);
    if (battle.rules.resourceModel) exertion.clear();
    if (hastePlans.length) {
      battle.lastPhases.push('加速'); beginPhase(battle, '加速');
      const valid: Order[] = [];
      for (const order of hastePlans) {
        const reason = orderReason(battle, order), actor = battle.byId(order.unitId);
        if (actor.side === 'ally') battle[runtime].pendingReport?.orders.push({ order, phase: '加速', status: reason ? 'blocked' : 'locked', reason });
        if (reason) { recordEvent(battle, { round: battle.round, kind: 'condition', participants: [actor.id], text: actor.name + ' 加速任务未执行：' + reason }); continue; }
        valid.push(order);
        recordEvent(battle, { round: battle.round, kind: 'condition', participants: [actor.id], text: actor.name + ' 执行加速任务' });
        if (order.type === 'brace') { actor.tacticalPose = bracePose(actor, braceThreat(battle, actor), 'mass'); battle[runtime].hasteBraced.add(actor.id); }
        if (order.type === 'reload') reloadOrder(battle, actor);
        if (['brace','hold','reload'].includes(order.type)) orderReceipt(battle, order, '加速', 'executed');
      }
      resolveSupport(battle, plans, exertion, valid);
      executeManeuvers(battle, valid, exertion, reactions);
      resolveAttacks(battle, '加速', valid.filter(p => ['attack','volley','charge'].includes(p.type)), exertion, reactions);
      resolveFlightStates(battle); finishPhase(battle, '加速');
    }
    if (battle.rules.resourceModel) for (const [id, amount] of mainExertion) exertion.set(id, resourceRound((exertion.get(id) ?? 0) + amount));
    battle.lastPhases.push('重整'); beginPhase(battle, '重整');
    settleMorale(battle);
    for (const u of battle.combatants) {
      if (settleConcealment(battle.observationContext(), u, plans.some((p) => p.unitId === u.id && p.type === 'hold') && !exertion.get(u.id) && !battle.damageTaken.get(u.id))) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 在掩护中休整，重新潜伏` });
      const incapacitated = u.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn);
      const fullRest = !incapacitated && !u.suppression && !reactions.has(u.id) && !exertion.get(u.id)
        && plans.some(p => p.unitId === u.id && p.type === 'hold')
        && !hastePlans.some(p => p.unitId === u.id && p.type !== 'hold');
      if (!u.resourceModel || u.status === 'ready' && u.bornRound !== battle.round) settleFatigue(u, exertion.get(u.id) ?? 0, fullRest);
      for (const s of u.abilityState) s.cdLeft = Math.max(0, s.cdLeft - 1);
      for (const condition of conditionDamageSources(u)) {
        if (condition.id === 'poisoned' && !poisonFactor(u)) { condition.dur = 0; continue; }
        const dot = battle.conditions.get(condition.id)?.dot;
        if (dot && u.status === 'ready') {
          const rolled = rollDice(dot.dice, battle.rng).total;
          let damage = roundDamage(conditionDamage(u,rolled,condition),battle.rng);
          const members=u.hp,lost=hasMemberHealth(u)?applyCombatDamage(u,damage,condition.affectedMembers??10):applyHealthLoss(u,damage); damage=lost;
          breakCharmOnDamage(battle.combatants,u,battle.combatants.find(source=>source.id===condition.sourceId),lost);
          recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], damage: {sourceId:condition.sourceId,targetId:u.id,amount:lost,cause:dot.label ?? battle.conditions.get(condition.id)!.name,...(hasMemberHealth(u)?{unit:'life' as const,members:members-u.hp}:{})}, text: `${u.name} ${dot.label}损失${displayNumber(damage)}${hasMemberHealth(u)?'生命':''}` });
          defeatUnit(battle, u, battle.combatants.find((source) => source.id === condition.sourceId));
        }
      }
      if (u.bornRound !== battle.round) recoverSp(u, fullRest, incapacitated);
      // V13 工事：离开阵地（或开战时没能构筑）后原地完整休整一轮，在所在阵位构筑。
      const firstWorks = u.entrenchedAt === undefined;
      if (fullRest && !entrenched(u) && !battle.isAttached(u.id) && entrench(u, 'mass')) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 原地休整，${firstWorks ? '' : '重新'}构筑工事` });
      const regeneration = regenerationAmount(u, battle.traitRegistry, conditionMap(battle));
      const beforeConditions = new Set(u.conditions.filter(c => c.dur > 0).map(c => c.id));
      for (const condition of u.conditions) if (!condition.effectSourceId && condition.dur !== undefined && !ACTIVATION_CONTROLS.has(condition.id)) condition.dur--;
      finishControlActivation(u);
      u.conditions = u.conditions.filter((c) => c.dur === undefined || c.dur > 0);
      const expired = [...beforeConditions].filter(id => !u.conditions.some(c => c.id === id && c.dur > 0)).map(id => battle.conditions.get(id)?.name ?? id);
      if (expired.length) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 状态结束：${expired.join('、')}` });
      {
        const restored = settleRegeneration(u, regeneration);
        if (restored) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [u.id], text: `${u.name} 再生 +${displayNumber(restored)} → ${u.scale === 'hero' ? '生命' : '人数'} ${displayNumber(u.hp)}${u.scale !== 'hero' ? `，剩余可救伤兵${u.recoverableWounded ?? 0}` : ''}` });
      }
      checkCommanderLost(battle, u);
    }
    for (const [hostId, heroId] of battle.attached) {
      const host = battle.byId(hostId), hero = battle.byId(heroId);
      if (host.status === 'ready' || hero.hp <= 0 || hero.status === 'dead' || battle.exposedHeroes.has(heroId)) continue;
      if (host.status === 'routing') { syncPassenger(battle, host); continue; }
      if (host.status === 'fled') { hero.status = 'fled'; continue; }
      battle.exposedHeroes.add(heroId);
      const retreat = battle.combatants.some((u) => u.id !== hostId && !combatHostile(u, hero, battle.combatants) && !battle.isAttached(u.id) && u.status === 'ready' && battle.rankOf(u) === 'reserve');
      const hpBefore=hero.hp;
      hero.hp = retreat ? Math.max(1, Math.floor(hero.hp * 0.75)) : 0;
      if (retreat) hero.status = 'fled';
      recordEvent(battle, { round: battle.round, kind: 'death', participants: [hero.id], damage:{targetId:hero.id,amount:hpBefore-hero.hp,cause:'随队暴露'}, text: `${hero.name} 随队暴露：${retreat ? '预备队掩护，受伤撤出' : battle.nonLethal ? '无退路，濒死失能' : '无退路，阵亡'}` });
      if (!retreat) {
        const revival = tryRevive(hero);
        if (revival) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [hero.id], text: revival });
        else hero.status = battle.nonLethal ? 'dying' : 'dead';
      }
    }
    for (const [id, left] of battle.reloadCd) { if (left <= 1) battle.reloadCd.delete(id); else battle.reloadCd.set(id, left - 1); }
    battle.previousOrders = new Map(plans.filter((p) => !['ability', 'takeoff', 'land'].includes(p.type)).map((p) => [p.unitId, p]));
    for (const unit of battle.combatants) {
      delete unit.chargeInterrupted; delete unit.chargeDistance; delete unit.looseChoiceLocked; delete unit.movedDuringActivation;
      for (const text of expireRoundEffects(unit)) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unit.id], text });
    }
    resolveFlightStates(battle); updateFrontControl(battle); finishPhase(battle, '重整');
    if (battle[runtime].pendingReport && battle[runtime].feedback) {
      battle[runtime].pendingReport.total = battle[runtime].feedback.rounds()[0]!;
      battle[runtime].pendingReport.frontAfter = { ...battle.frontControl };
      for (const receipt of battle[runtime].pendingReport.orders) if (receipt.status === 'locked') {
        receipt.status = 'blocked'; receipt.phase = receipt.order.type === 'ability' ? '支援' : ['attack', 'volley', 'charge'].includes(receipt.order.type) ? '交战' : '机动';
        receipt.reason = orderReason(battle, receipt.order) ?? '前序阶段后路线或落点受阻';
      }
      battle[runtime].lastReport = structuredClone(battle[runtime].pendingReport);
    }
    battle.orders.clear(); battle.hasteOrders.clear(); battle.resolvedRounds.add(battle.round); battle.round++; for (const unit of battle.combatants) { for (const batch of unit.equipmentBatches ?? []) advanceBatchReload(batch); beginArmsActivation(unit); }
    for (const unit of battle.combatants) beginLifestealRound(unit, battle.round);
    battle.refreshCp();
    recordEvent(battle, { round: battle.round - 1, kind: 'round', text: battle.lastPhases.join(' → ') });
  } finally { battle[runtime].locked = false; battle[runtime].feedback = undefined; battle[runtime].pendingReport = undefined; }
}
