import { spendAbility } from '../ability-state.js';
import { isAirborne } from '../aerial.js';
import { ZONE_NAMES, placeZone, zoneTarget } from '../area-effects.js';
import { prepareArmsModel } from '../arms.js';
import { barrierSourceKey, grantBarrier } from '../barrier.js';
import { healingYield, prepareCombatModel } from '../combat-model.js';
import { type AttackResolution, applyResolutionDamage, formatResolution, recordAppliedDamage } from '../damage.js';
import { rollDice } from '../dice.js';
import { displayNumber } from '../display-number.js';
import { startBatchReload } from '../equipment-batches.js';
import { healingEffectGroups } from '../healing.js';
import { prepareItemModel } from '../item-model.js';
import { type ItemUseLog, captureItemEffects, itemUseLog } from '../item-use-log.js';
import { isRangedWeapon, weaponReloadKey, weaponReloadTurns } from '../loadout.js';
import { memberHealth } from '../member-health.js';
import { changeMorale } from '../morale.js';
import { revealUnit } from '../observation.js';
import { applyRecovery, beginLifestealRound, recoveryCapacity } from '../recovery.js';
import { abilityCost, prepareResourceModel, resourceRound, skillExertion, spCapacity } from '../resources.js';
import { prepareRevivalBattle } from '../revival.js';
import { applyDispel, applySkillCondition, applySkillTrait, dispelCandidates, prepareCondition, pushPreview, pushStrength } from '../skill-effects.js';
import { prepareSkillModel } from '../skill-model.js';
import { moveEffects, movementOnlySkill } from '../skill-movement.js';
import { conjureSkillUnit, conjuredTemplate, skillResourceChange, skillWeapon, summonedMemberLife } from '../skill-runtime.js';
import { upgradeCombatSkills } from '../skill-upgrade.js';
import { bracePose } from '../tactics.js';
import { prepareTraitLevelModel } from '../trait-level-model.js';
import { prepareTraitModel } from '../trait-model.js';
import type { Combatant } from '../types.js';
import { grantEntryWornBarrier, resetWornBarrier } from '../worn-barrier.js';
import { skillAttackOptions } from './attack-context.js';
import { recordAttack, resolveAttackWithEnvironment, resolveFlightStates, syncPassenger } from './battle-effects.js';
import { orderReceipt, recordEvent } from './battle-events.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import { FORMATION_NODES, type FormationNode, formationDistance, formationNode, setFormation } from './formation.js';
import { pruneArrivals } from './maneuvers.js';
import { nodeLabel } from './movement-options.js';
import { braceThreat, orderReason } from './order-rules.js';
import { recommendOrder } from './planning.js';
import { skillMoveNode, skillWithdrawNode, supportTargets } from './skill-targets.js';

/** 支援阶段先按同一份场面计算，再集中应用。自动军令失效时将替代任务写回本轮计划。 */
export function resolveSupport(battle: MassBattle, plans: Order[], exertion: Map<string, number>, supportPlans = plans): void {
  const support = structuredClone(battle.combatants);
  const changes: (() => void)[] = [];
  const resourceDeltas = new Map<string, { unitId: string; resource: string; amount: number; capped: boolean }>();
  const pushed = new Map<string, { node: typeof FORMATION_NODES[number]; airborne: boolean; sourceId: string; force: number; itemLog?: ItemUseLog }>();
  const stagedBirths: Combatant[] = [];
  for (const order of supportPlans.filter((p) => p.type === 'ability')) {
    const reason = orderReason(battle, order, support);
    if (reason) { orderReceipt(battle, order, '支援', 'blocked', reason); recordEvent(battle, { round: battle.round, kind: 'ability', participants: [order.unitId], text: '支援未执行：' + reason }); continue; }
    let actor = battle.effectiveUnit(support.find((u) => u.id === (order.abilityActorId ?? order.unitId))!, support);
    const listed = actor.abilities.find((a) => a.id === order.abilityId)!;
    const target = listed.target === 'self' ? actor : battle.effectiveUnit((listed.target === 'zone' ? zoneTarget(battle.observationContext(support),actor,order.targetId) : support.find((u) => u.id === order.targetId)) ?? actor, support);
    // V15：编队使用每人一份的道具时按件数得到本次实际消耗与效果。
    const itemUse = battle.itemUse(actor, listed, target, support);
    if (itemUse.reason) { orderReceipt(battle, order, '支援', 'blocked', itemUse.reason); recordEvent(battle, { round: battle.round, kind: 'ability', participants: [order.unitId], text: '支援未执行：' + itemUse.reason }); continue; }
    const ability = itemUse.ability;
    const hits = new Map<string, AttackResolution>();
    const resourceTargets = new Map<string, Combatant>();
    const born: Combatant[] = [];
    let invalid = false;
    for (const effect of healingEffectGroups(ability)) if (effect.op === 'summon') {
      if (effect.count < 1 || effect.count > 2 || [...battle.combatants, ...stagedBirths, ...born].filter((u) => u.summonerId === actor.id && u.status === 'ready').length + effect.count > 2) { invalid = true; break; }
      for (let n = 0; n < effect.count; n++) {
        const id = `mass:${battle.seed}:summon:${actor.id}:${battle.round}:${born.length}`;
        let unit: Combatant | null | undefined;
        try { unit = conjureSkillUnit(effect.templateId, actor.side, id, 'mass', ability.bonuses, battle.rules.damageModel, battle.rules.numericModel) ?? battle.summonUnit?.(effect.templateId, actor.side, id); } catch { invalid = true; break; }
        const node = FORMATION_NODES.find((node) => node.side === actor.side && node.wing === formationNode(actor).wing && node.rank === 'reserve')!;
        if (!unit || [...battle.combatants, ...stagedBirths, ...born].filter((u) => !battle.isAttached(u.id) && u.status === 'ready' && formationNode(u).id === node.id).length >= (battle.formationSlots ?? 3)) { invalid = true; break; }
        prepareSkillModel(unit, battle.rules); prepareCombatModel(unit, battle.rules, summonedMemberLife(unit)); upgradeCombatSkills(unit); prepareResourceModel(unit,battle.rules); prepareArmsModel(unit,battle.rules); prepareTraitModel(unit,battle.rules); prepareItemModel(unit,battle.rules); prepareTraitLevelModel(unit,battle.rules); prepareRevivalBattle(unit,true); resetWornBarrier(unit); const entryBarrier = grantEntryWornBarrier(unit,battle.rules); if(entryBarrier)recordEvent(battle, {round:battle.round,kind:'condition',participants:[unit.id],text:entryBarrier}); beginLifestealRound(unit,battle.round,true);
        unit.id = id; unit.summonerId = actor.id; unit.bornRound = battle.round;
        if (conjuredTemplate(effect.templateId)) unit.name = `${actor.name}的${unit.name}`;
        setFormation(unit, node); born.push(unit);
      }
    }
    if (invalid) {
      orderReceipt(battle, order, '支援', 'blocked', '召唤容量或落点不足，未扣费');
      recordEvent(battle, { round: battle.round, kind: 'ability', participants: [order.unitId], text: '召唤容量或落点不足，未扣费' });
      if (order.automatic && !order.haste) {
        const fallback = recommendOrder(battle, order.unitId, false);
        if (fallback) {
          plans[plans.indexOf(order)] = fallback; battle.orders.set(order.unitId, fallback);
          const receipt = battle[runtime].pendingReport?.orders.find(p => p.order.unitId === order.unitId && !!p.order.haste === !!order.haste);
          if (receipt) receipt.order = { ...fallback };
          if (fallback.type === 'brace') battle.byId(order.unitId).tacticalPose = bracePose(battle.byId(order.unitId), braceThreat(battle, battle.byId(order.unitId)), 'mass');
          if (fallback.type === 'hold' || fallback.type === 'brace') orderReceipt(battle, fallback, '支援', 'executed');
          recordEvent(battle, { round: battle.round, kind: 'ability', participants: [order.unitId], text: `${battle.byId(order.unitId).name} 召唤失败，重新选择本轮任务` });
        }
      }
      continue;
    }
    stagedBirths.push(...born);
    orderReceipt(battle, order, '支援', 'executed');
    const actualActor = battle.byId(actor.id);
    revealUnit(battle.observationContext(), actualActor);
    const cost = abilityCost(actualActor, ability);
    if (cost) actualActor.resources[cost.resource] = actualActor.resourceModel && cost.resource === 'SP' ? resourceRound((actualActor.resources[cost.resource] ?? 0) - cost.amount) : (actualActor.resources[cost.resource] ?? 0) - cost.amount;
    spendAbility(actualActor, ability, 1);
    const itemLog = itemUseLog(actualActor, ability, cost?.amount);
    if (itemLog) recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id], itemUse: itemLog,
      text: ability.itemSourceId && cost ? `${actor.name} 使用【${ability.name}】：消耗${displayNumber(cost.amount)}件，剩余${displayNumber(actualActor.resources[cost.resource])}件` : `${actor.name} 使用充能道具【${itemLog.itemName}】` });
    const changeStart = changes.length;
    const trackEffects = () => {
      if (itemLog) for (let i = changeStart; i < changes.length; i++) {
        const apply = changes[i]!;
        changes[i] = () => captureItemEffects(battle.log, itemLog, apply);
      }
    };
    // 技能自带位移按任务顺序立即改写支援快照，后续任务看到的是到位后的阵位；实际落位与效果一起生效。
    const relocate = (node: FormationNode, verb: string) => {
      const staged = support.find((u) => u.id === actor.id)!; staged.formationPosition = node.id; delete staged.tacticalPose;
      changes.push(() => { const unit = battle.byId(actor.id); unit.movedDuringActivation = true; unit.formationPosition = node.id; delete unit.tacticalPose; syncPassenger(battle, unit); revealUnit(battle.observationContext(), unit);
        recordEvent(battle, { round: battle.round, kind: 'move', participants: [actor.id], text: `${actor.name} ${verb}至${nodeLabel(node)}` }); });
    };
    if (movementOnlySkill(ability)) {
      const { before, after } = moveEffects(ability), mode = (before ?? after)!.mode;
      relocate(formationNode(target), mode === 'dash' ? '突进' : mode === 'blink' ? '闪现' : '后撤');
      if (before && after) {
        const back = skillWithdrawNode(battle, { ...actor, formationPosition: formationNode(target).id }, support);
        if (back) relocate(back, '后撤');
      }
      exertion.set(actor.id, skillExertion(actor, ability));
      recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id], text: `${actor.name} 的【${ability.name}】占用所属编队${order.haste ? '加速任务' : '本轮主任务'}` });
      trackEffects();
      continue;
    }
    const move = skillMoveNode(battle, actor, ability, target, support);
    if (move.node) { relocate(move.node, move.mode === 'dash' ? move.charge ? '冲锋突进' : '突进' : '闪现'); actor = { ...actor, formationPosition: move.node.id }; }
    const charge = !!move.charge;
    const skillArm = ability.weaponUse ? skillWeapon(actor, ability, formationDistance(actor, target)) : undefined;

    for (const effect of healingEffectGroups(ability)) {
      if (effect.op === 'zone') { changes.push(()=>{
        const zone = placeZone(battle.observationContext(),battle.byId(actor.id),target,effect,battle.round,ability.id);
        const text = `在${nodeLabel(formationNode(target))}布置${ZONE_NAMES[zone.kind]}，持续${displayNumber(zone.remaining)}轮`;
        recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id], text: `${actor.name} 使用【${ability.name}】${text}` });
      }); }
      else if (effect.op === 'damage') for (const affected of supportTargets(battle, actor, ability, target, support)) {
        const result = resolveAttackWithEnvironment(battle, { attacker: actor, defender: structuredClone(affected), rng: battle.rng, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry,
          ...skillAttackOptions(battle, support, actor, affected, ability, effect, charge && affected.id === target.id) });
        hits.set(affected.id, result);
        changes.push(() => { const t = battle.byId(affected.id);const loss=applyResolutionDamage(t,result);recordAppliedDamage(result,loss);result.text = formatResolution(result, t); recordAttack(battle, actualActor, t, result, order.haste ? '加速' : '支援'); });
      } else if (effect.op === 'heal') for (const affected of supportTargets(battle, actor, ability, target, support)) {
        const amount = Math.min(recoveryCapacity(affected), healingYield(actor, affected, effect.amount ?? rollDice(effect.dice!, battle.rng).total, !!ability.itemSourceId, effect.power));
        // 后续治疗按已安排恢复后的伤量用药，避免同阶段重复消耗；真实生命仍在 changes 中统一提交。
        const staged = support.find(u => u.id === affected.id);
        if (staged) applyRecovery(staged, amount);
        changes.push(() => { const t = battle.byId(affected.id); if (t.hp > 0 || t.status === 'dying') {
          const before = memberHealth(t),restored=applyRecovery(t, amount);
          if (t.status === 'dying' && t.hp > 0) t.status = 'ready';
          recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id,t.id], text: `${actor.name} 使用【${ability.name}】治疗 ${displayNumber(restored)} → ${t.name} 生命 ${displayNumber(before)}→${displayNumber(memberHealth(t))}` });
        } });
      } else if (effect.op === 'barrier') for (const affected of supportTargets(battle, actor, ability, target, support)) changes.push(() => {
        const unit = battle.byId(affected.id); grantBarrier(unit, effect.amount, effect.dur, actor.id, effect.defensePower ?? ability.power, barrierSourceKey(actor.id, ability));
        recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id, unit.id], text: `${unit.name} 获得屏障，可吸收${displayNumber(unit.barrier?.remaining ?? 0)}点伤害，持续${effect.dur}轮` });
      });
      else if (effect.op === 'morale') for (const affected of supportTargets(battle, actor, ability, target, support)) changes.push(() => {
        const unit = battle.byId(affected.id), before = unit.morale;
        changeMorale(unit, effect.amount);
        recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id, unit.id], text: `${actor.name} 使用【${ability.name}】→${unit.name}，${unit.moraleLocked ? '满士气锁定，士气不变' : `士气${displayNumber(before)}→${displayNumber(unit.morale)}`}` });
      });
      else if (effect.op === 'condition') for (const affected of effect.shape === 'burst' || ability.area ? supportTargets(battle, actor, ability, target, support) : [target]) {
        const hit = hits.get(affected.id);
        if (effect.onDamage && !(hit && hit.finalDamage > 0)) continue;
        if (effect.onHit && (!hit?.hit || hit.hpAfter <= 0)) continue;
        const outcome = prepareCondition(actor, affected, effect, battle.rng, battle.combatants);
        changes.push(() => {
          const unit = battle.byId(affected.id); if(effect.onDamage && !(hits.get(affected.id)?.finalDamage ?? 0)) return; applySkillCondition(unit, outcome.condition);
          if (outcome.condition && (battle.conditions.get(effect.conditionId)?.skipTurn || battle.conditions.get(effect.conditionId)?.preventMove)) battle[runtime].flightCauses.set(unit.id, actor.id);
          recordEvent(battle, { round: battle.round, kind: 'condition', participants: [actor.id, unit.id], text: outcome.text });
        });
      } else if (effect.op === 'trait') for (const affected of supportTargets(battle, actor, ability, target, support)) {
        changes.push(() => { const unit = battle.byId(affected.id); if (unit.hp > 0) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [actor.id, unit.id], text: applySkillTrait(actor, unit, ability, effect, battle.seed + ':' + battle.round) }); });
      } else if (effect.op === 'push') for (const affected of supportTargets(battle, actor, ability, target, support)) {
        const hit = hits.get(affected.id); if (effect.onHit && (!hit?.hit || hit.hpAfter <= 0)) continue;
        const result = pushPreview(battle.observationContext(support), actor, affected, effect);
        if (result.nodeId) {
          const prior = pushed.get(affected.id), force = pushStrength(actor, effect);
          if (!prior || force > prior.force) pushed.set(affected.id, { node: FORMATION_NODES.find((n) => n.id === result.nodeId)!, airborne: isAirborne(affected), sourceId: actor.id, force, ...(itemLog ? { itemLog } : {}) });
        } else changes.push(() => recordEvent(battle, { round: battle.round, kind: 'move', participants: [actor.id, affected.id], text: affected.name + '：' + result.reason }));
      } else if (effect.op === 'dispel') for (const affected of supportTargets(battle, actor, ability, target, support)) {
        const chosen = dispelCandidates(affected, effect);
        changes.push(() => {
          const unit = battle.byId(affected.id); applyDispel(unit, chosen);
          if (chosen.length) battle[runtime].flightCauses.set(unit.id, actor.id);
          recordEvent(battle, { round: battle.round, kind: 'condition', participants: [actor.id, affected.id], text: affected.name + ' 解除' + chosen.map((c) => c.name).join('、') });
        });
      } else if (effect.op === 'resource') for (const affected of supportTargets(battle, actor, ability, target, support)) {
        if (!resourceTargets.has(affected.id)) {
          const paid = { ...affected, resources: { ...affected.resources } };
          if (affected.id === actor.id && cost) paid.resources[cost.resource] = (paid.resources[cost.resource] ?? 0) - cost.amount;
          resourceTargets.set(affected.id, paid);
        }
        const paid = resourceTargets.get(affected.id)!, amount = skillResourceChange(paid, effect);
        paid.resources[effect.resource] = (paid.resources[effect.resource] ?? 0) + amount;
        itemLog?.effects.push(`${affected.name} ${effect.resource === 'SP' ? '精力' : effect.resource}${amount >= 0 ? '+' : ''}${displayNumber(amount)}`);
        const key = JSON.stringify([affected.id, effect.resource]), prior = resourceDeltas.get(key);
        resourceDeltas.set(key, { unitId: affected.id, resource: effect.resource,
          amount: (prior?.amount ?? 0) + amount, capped: !!prior?.capped || effect.maximum === 'training' });
      }
    }
    changes.push(() => {
      for(const unit of born)unit.nonLethal=battle.nonLethal;battle.combatants.push(...born);
      if (born.length) {
        const text = '召唤 '+born.map(unit => `${unit.name}（${nodeLabel(formationNode(unit))}）`).join('、');
        recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id, ...born.map(unit => unit.id)], text: `${actor.name} 使用【${ability.name}】${text}` });
      }
    });
    // 出手后后撤一个阵位，排在本技能效果之后。
    if (moveEffects(ability).after) { const back = skillWithdrawNode(battle, actor, support); if (back) relocate(back, '后撤'); }
    exertion.set(actor.id, skillExertion(actor, ability) + (charge ? 1 : 0));
    recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id], text: `${actor.name} 的【${ability.name}】占用所属编队${order.haste ? '加速任务' : '本轮主任务'}` });
    if (skillArm && isRangedWeapon(skillArm) && weaponReloadTurns(skillArm) &&
      !startBatchReload(actualActor,skillArm,Math.max(1,...[...hits.values()].map(r=>r.participants??1)),weaponReloadTurns(skillArm)+1))
      battle.reloadCd.set(weaponReloadKey(actor,skillArm),weaponReloadTurns(skillArm)+1);
    trackEffects();
  }
  changes.forEach((apply) => apply());
  for (const delta of resourceDeltas.values()) {
    const unit = battle.byId(delta.unitId), before = unit.resources[delta.resource] ?? 0;
    unit.resources[delta.resource] = Math.max(0, Math.min(delta.capped && delta.amount > 0 ? Math.max(before, (delta.resource === 'SP' ? spCapacity(unit) : 6 + Math.floor(unit.level / 2))) : Infinity, before + delta.amount));
    recordEvent(battle, { round: battle.round, kind: 'ability', participants: [unit.id], text: unit.name + ' ' + delta.resource + ' ' + displayNumber(before) + '→' + displayNumber(unit.resources[delta.resource]) });
  }
  for (const [id] of pushed) if (battle.byId(id).hp <= 0 || battle.byId(id).status === 'fled') pushed.delete(id);
  pruneArrivals(battle, pushed);
  for (const [id, movement] of pushed) {
    const unit = battle.byId(id); unit.movedDuringActivation = true; unit.formationPosition = movement.node.id; delete unit.tacticalPose; syncPassenger(battle, unit);
    revealUnit(battle.observationContext(), unit);
    captureItemEffects(battle.log, movement.itemLog, () => recordEvent(battle, { round: battle.round, kind: 'move', participants: [movement.sourceId, id], text: unit.name + ' 被推至' + movement.node.wing + '/' + movement.node.rank + '，不触发借机或额外碰撞伤害' }));
  }
  resolveFlightStates(battle);
}
