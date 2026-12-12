import { spendAbility } from '../ability-state.js';
import { abilityTargetReason, abilityUsabilityReason } from '../actions.js';
import { isAirborne } from '../aerial.js';
import { applyWeaponConditions } from '../afflictions.js';
import { ZONE_NAMES, canAnchorArea, placeZone, zoneTarget } from '../area-effects.js';
import { prepareArmsModel } from '../arms.js';
import { barrierSourceKey, grantBarrier } from '../barrier.js';
import { controlPolicy } from '../battle-control.js';
import { healingYield, prepareCombatModel } from '../combat-model.js';
import type { AttackResolution } from '../damage.js';
import { rollDice } from '../dice.js';
import { displayNumber } from '../display-number.js';
import { startBatchReload } from '../equipment-batches.js';
import { healingEffectGroups } from '../healing.js';
import { prepareItemModel } from '../item-model.js';
import { itemUseLog } from '../item-use-log.js';
import { quickItemAction } from '../items.js';
import { isRangedWeapon, weaponReloadKey, weaponReloadTurns } from '../loadout.js';
import { memberHealth } from '../member-health.js';
import { changeMorale, moraleProfile } from '../morale.js';
import { revealContacts, revealUnit } from '../observation.js';
import { applyRecovery, beginLifestealRound } from '../recovery.js';
import { abilityCost, prepareResourceModel, resourceRound, skillExertion } from '../resources.js';
import { prepareRevivalBattle } from '../revival.js';
import {
  applyDispel, applyPush, applySkillCondition, applySkillTrait, dispelCandidates, isPositiveCondition,
  prepareCondition, pushPreview,
} from '../skill-effects.js';
import { prepareSkillModel } from '../skill-model.js';
import { type MoveMode, effectiveMoveReach, moveEffects, movementOnlySkill } from '../skill-movement.js';
import { conjureSkillUnit, conjuredTemplate, skillResourceChange, skillWeapon, summonedMemberLife } from '../skill-runtime.js';
import { upgradeCombatSkills } from '../skill-upgrade.js';
import { addTacticalEffort } from '../tactics.js';
import { prepareTraitLevelModel } from '../trait-level-model.js';
import { prepareTraitModel } from '../trait-model.js';
import type { Combatant, EffectOp } from '../types.js';
import { grantEntryWornBarrier, resetWornBarrier } from '../worn-barrier.js';
import { nonSkillActionAvailable, spendAction, usingHaste } from './action-cost.js';
import { skillAttackOptions } from './attack-context.js';
import { resolveAttackWithEnvironment } from './attack.js';
import { checkDeath, checkGridObjective, checkInjury, resolveFlightStates, settleAreaEffects } from './battle-effects.js';
import { recordEvent } from './battle-events.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { AbilityUseResult, SmallBattle } from './battle.js';
import { walkPath } from './battlefield-movement.js';
import { reportsHeights, surfaceHeightAt } from './height-map.js';
import { terrainExposure } from './layers.js';
import { gridAbility } from './skill-range.js';
import { abilityDamageTargets, skillPaths, skillTargetReason, skillTargetReasonAt, summonReason } from './skill-targets.js';
import { type GridPath, canOccupy, cellLabel, neighbors, reportPlaceLabel } from './spatial.js';

/** 执行技能位移：突进/后撤沿路线逐格走（后撤不触发近战借机），闪现直接落位；返回战报短句。
 *  phase 标在移动记录上：出手前的位移由战报并入其后的技能行，出手后的后撤照常排在技能之后。 */
export function executeSkillMove(battle: SmallBattle, actor: Combatant, mode: MoveMode, cell: number, path: GridPath | undefined, phase: 'before' | 'after'): string {
  const field = battle.battlefield, from = actor.pos!;
  if (mode === 'dash') { delete actor.chargeInterrupted; actor.chargeDistance = path ? path.cells.length-1 : 0; }
  if (mode !== 'blink') {
    if (!path) return '位移路线已失效，原地出手';
    walkPath(battle, actor.id, path, { spend: false, haste: false, opportunity: mode === 'dash', charging: mode === 'dash', skill: { verb: mode === 'dash' ? '突进' : '后撤', phase } });
    return actor.pos === from ? '位移受阻，未能离开原位' : (mode === 'dash' ? '突进' : '后撤') + '至' + reportPlaceLabel(field, actor.pos!, actor);
  }
  if (!canOccupy(field, battle.combatants, actor, cell)) return '闪现落点已被占据，未能位移';
  const heights = reportsHeights(field) && !isAirborne(actor);
  const fromHeight = heights ? surfaceHeightAt(field, from, actor) : undefined;
  if (terrainExposure(field,from,actor)) actor.escapeStepRound = battle.round;
  delete actor.tacticalPose; actor.pos = cell; actor.movedDuringActivation = true; battle.movedThisTurn.add(actor.id);
  const toHeight = heights ? surfaceHeightAt(field, cell, actor) : undefined;
  recordEvent(battle, { round: battle.round, kind: 'move', participants: [actor.id], move: { from, to: cell, ...(heights ? { fromHeight, toHeight } : {}), skill: phase },
    text: `${actor.name} 闪现 ${cellLabel(field, from)}${fromHeight !== toHeight ? '(高度' + fromHeight + ')' : ''}→${reportPlaceLabel(field, cell, actor)}` });
  settleAreaEffects(battle); checkGridObjective(battle, false);
  revealContacts(battle.observationContext());
  return '闪现至' + reportPlaceLabel(field, cell, actor);
}

export function executeAbility(battle: SmallBattle, actorId: string, abilityId: string, targetId?: string, opts: { bypassTurn?: boolean } = {}): AbilityUseResult {
  const actor = battle.byId(actorId);
  if (battle.platforms.sheltered(actor)) return {ok:false, reason:'乘员在封闭载具内', resolutions:[], log:''};
  if (controlPolicy(actor) === 'charmed' && !battle[runtime].controlledExecution.has(actorId)) return { ok: false, reason: '魅惑期间由受约束AI行动', resolutions: [], log: '' };
  if (!opts.bypassTurn && battle[runtime].started && !battle.isTurnOf(actorId)) {
    throw new Error(`现在不是 ${actor.name} 的回合`);
  }
  if (actor.status !== 'ready') {
    return { ok: false, reason: `${actor.name} 无法行动（${actor.status}）`, resolutions: [], log: '' };
  }
  if (actor.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn))
    return { ok: false, reason: '当前状态无法行动', resolutions: [], log: '' };
  const originalAbility = actor.abilities.find((a) => a.id === abilityId);
  const listed = originalAbility && (gridAbility(originalAbility, actor.armsModel));
  if (!listed) throw new Error(`${actor.name} 没有技能 ${abilityId}`);
  if (listed.target === 'self' && targetId && targetId !== actor.id) {
    return { ok: false, reason: '该技能只能对自己施放', resolutions: [], log: '' };
  }
  const chosenTarget = listed.target === 'self'
    ? actor
    : targetId
      ? listed.target === 'zone' ? zoneTarget(battle.observationContext(),actor,targetId) : battle.byId(targetId)
      : listed.target === 'ally' ? actor : undefined;
  if (listed.target === 'zone' && !chosenTarget) return { ok:false, reason:'请指定有效地面位置', resolutions:[], log:'' };
  // V15：编队使用每人一份的道具时，按件数得到本次实际消耗与效果。
  const itemUse = battle.itemUse(actor, listed, chosenTarget);
  if (itemUse.reason) return { ok: false, reason: itemUse.reason, resolutions: [], log: '' };
  const ability = itemUse.ability;
  const usabilityReason = abilityUsabilityReason(actor, ability);
  if (usabilityReason) return { ok: false, reason: usabilityReason, resolutions: [], log: '' };
  const targetReason = chosenTarget ? skillTargetReason(battle, actor, ability, chosenTarget) : abilityTargetReason({ actor, ability });
  if (targetReason) return { ok: false, reason: targetReason, resolutions: [], log: '' };
  const summonError = summonReason(battle, actor, ability);
  if (summonError) return { ok: false, reason: summonError, resolutions: [], log: '' };
  const summons: Combatant[] = [];
  if (actor.rulesVersion === 'v2' && !canAnchorArea(ability, battle.rules) && ability.effects.every((e) => e.op === 'push') && chosenTarget) {
    const effect = ability.effects[0] as Extract<EffectOp, { op: 'push' }>; const pushed = pushPreview(battle.observationContext(), actor, chosenTarget, effect);
    if (pushed.reason) return { ok: false, reason: pushed.reason, resolutions: [], log: '' };
  }
  if ((actor.rulesVersion === 'v2')) {
    for (const effect of healingEffectGroups(ability)) {
      if (effect.op !== 'summon') continue;
      for (let i = 0; i < effect.count; i++) {
        const id = `${battle.seed}:summon:${actor.id}:${ability.definitionId ?? ability.id}:${battle.round}:${summons.length}`;
        let unit: Combatant | null | undefined;
        try { unit = conjureSkillUnit(effect.templateId, actor.side, id, 'small', ability.bonuses, battle.rules.damageModel, battle.rules.numericModel) ?? battle.summonUnit?.(effect.templateId, actor.side, id); }
        catch { return { ok: false, reason: '召唤模板生成失败，未扣费', resolutions: [], log: '' }; }
        if (!unit) return { ok: false, reason: '召唤模板不可用，未扣费', resolutions: [], log: '' };
        prepareSkillModel(unit, battle.rules); prepareCombatModel(unit, battle.rules, summonedMemberLife(unit)); upgradeCombatSkills(unit); prepareResourceModel(unit,battle.rules); prepareArmsModel(unit,battle.rules); prepareTraitModel(unit,battle.rules); prepareItemModel(unit,battle.rules); prepareTraitLevelModel(unit,battle.rules); prepareRevivalBattle(unit,true); resetWornBarrier(unit); const entryBarrier = grantEntryWornBarrier(unit,battle.rules); if(entryBarrier)recordEvent(battle, {round:battle.round,kind:'condition',participants:[unit.id],text:entryBarrier}); beginLifestealRound(unit,battle.round,true);
        unit.id = id; unit.summonerId = actor.id; unit.bornRound = battle.round;
        if (conjuredTemplate(effect.templateId)) unit.name = `${actor.name}的${unit.name}`;
        const cell = neighbors(battle.battlefield, actor.pos!).find((n) => canOccupy(battle.battlefield, [...battle.combatants, ...summons], unit, n));
        if (cell === undefined || battle.combatants.some((u) => u.id === unit.id)) return { ok: false, reason: '召唤落点或身份冲突，整次未扣费', resolutions: [], log: '' };
        unit.pos = cell; summons.push(unit);
      }
    }
  }
  if (!opts.bypassTurn && (quickItemAction(actor, ability) ? !nonSkillActionAvailable(battle, actorId) : battle.actedThisTurn.has(actorId) || battle.hasteSelected.has(actorId))) {
    return { ok: false, reason: '本回合主行动已使用', resolutions: [], log: '' };
  }
  const hasteAction = !opts.bypassTurn && quickItemAction(actor, ability) && usingHaste(battle, actorId);
  // 位移在扣费前规划：找不到落点时整次不扣费。
  const movementOnly = movementOnlySkill(ability);
  const movePlan = chosenTarget && !movementOnly ? battle.skillMovePlan(actor, ability, chosenTarget) : {};
  if (movePlan.reason) return { ok: false, reason: movePlan.reason, resolutions: [], log: '' };
  // 不位移的V38技能按扣费前的资格锁定接受者，避免支付SP后把施术者临时加入范围回能。
  const plannedTargets = chosenTarget && !movementOnly && !movePlan.move
    ? abilityDamageTargets(battle, actor, chosenTarget, ability, ability.shape === 'burst' || ability.effects.some(e => 'shape' in e && e.shape === 'burst')) : undefined;
  revealUnit(battle.observationContext(), actor);
  // 扣费与计数
  const cost = abilityCost(actor, ability);
  if (cost) actor.resources[cost.resource] = actor.resourceModel && cost.resource === 'SP' ? resourceRound((actor.resources[cost.resource] ?? 0) - cost.amount) : (actor.resources[cost.resource] ?? 0) - cost.amount;
  spendAbility(actor, ability);

  const logBits: string[] = [`${actor.name} 使用【${ability.name}】`];
  if (ability.itemSourceId && cost) logBits.push(`消耗${displayNumber(cost.amount)}件，剩余${displayNumber(actor.resources[cost.resource])}件`);
  // 出手前的突进/闪现逐格记入日志（标为技能位移，战报把它们并到技能名之后），技能本体随后记录；只有位移的技能在这里走完。
  let interrupted: string | undefined, charge = false;
  if (movementOnly && chosenTarget) {
    const { before, after } = moveEffects(ability), effect = before ?? after!;
    const moved = executeSkillMove(battle, actor, effect.mode, chosenTarget.pos!, effect.mode === 'blink' ? undefined
      : effect.mode === 'withdraw' ? battle.skillWithdrawPath(actor, ability, effect, chosenTarget.pos).path : skillPaths(battle, actor, effectiveMoveReach(actor, ability, effect, battle.conditions)).find((p) => p.cost > 0 && p.cells.at(-1) === chosenTarget.pos), 'before');
    logBits.push(moved);
  } else if (movePlan.move) {
    const move = movePlan.move, moved = executeSkillMove(battle, actor, move.mode, move.to, move.path, 'before');
    if (actor.status !== 'ready' || actor.pos !== move.to || actor.conditions.some((c) => c.dur > 0 && (battle.conditions.get(c.id)?.skipTurn || battle.conditions.get(c.id)?.preventMove && move.mode === 'dash'))) interrupted = '位移途中受阻或被反应打断，技能未生效';
    else if (chosenTarget && skillTargetReasonAt(battle, actor, ability, chosenTarget)) interrupted = '到位后目标已不可选，技能未生效';
    charge = move.charge && !interrupted;
    // 被打断时没有冲锋，日志不写“冲锋”。
    logBits.push(moved + (charge ? '，冲锋' : ''));
  }
  if (interrupted) logBits.push(interrupted);

  const castTargets = chosenTarget && !interrupted && !movementOnly ? plannedTargets ?? abilityDamageTargets(battle, actor, chosenTarget, ability, ability.shape === 'burst' || ability.effects.some((e) => 'shape' in e && e.shape === 'burst')) : [actor];
  const effectTargets = (area: boolean) => area || ability.area ? castTargets : [chosenTarget ?? actor];
  const resolutions: AttackResolution[] = [];
  let summonsSubmitted = false;
  let heal = 0;
  // 技能内部会立即产生阵亡、迫降、任务结束等派生事件；结算完成后把这些事件排在技能本体之后，保持因果顺序。
  const consequentEventStart = battle.log.length;

  for (const eff of interrupted || movementOnly ? [] : ability.effects) {
    switch (eff.op) {
      case 'move': break;
      case 'zone': { if (chosenTarget) { placeZone(battle.observationContext(),actor,chosenTarget,eff,battle.round,ability.id); logBits.push((('在'+reportPlaceLabel(battle.battlefield,chosenTarget.pos!,chosenTarget)))+'布置'+ZONE_NAMES[eff.kind]+'，持续'+eff.dur+'轮'); } break; }
      case 'barrier': {
        for (const target of effectTargets(ability.shape === 'burst')) { grantBarrier(target, eff.amount, eff.dur, actor.id, eff.defensePower ?? ability.power, barrierSourceKey(actor.id, ability)); logBits.push(`${target.name} 获得屏障，可吸收${displayNumber(target.barrier?.remaining ?? 0)}点伤害，持续${eff.dur}轮`); }
        break;
      }
      case 'damage': {
        const target = chosenTarget;
        if (!target || target.status === 'dead') break;
        {
          for (const affected of effectTargets(eff.shape === 'burst')) {
            const result = resolveAttackWithEnvironment(battle, { attacker: actor, defender: affected, rng: battle.rng, rules: battle.rules,
              conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, actor, affected, ability, eff, false, charge && affected.id === chosenTarget?.id) });
            applyWeaponConditions(affected, result.onHitConditions); resolutions.push(result); logBits.push(result.text); checkDeath(battle, affected, actor); checkInjury(battle, affected, result.finalDamage);
          }
          break;
        }
      }
      case 'heal': {
        for (const target of effectTargets(ability.shape === 'burst')) {
          if ((target.status === 'dying') && !canOccupy(battle.battlefield, battle.combatants, target, target.pos!)) {
            logBits.push(`${target.name} 所在格没有起身空间，未恢复`); continue;
          }
          const amount = healingYield(actor, target, eff.amount ?? rollDice(eff.dice!, battle.rng).total, !!ability.itemSourceId, eff.power);
          const restored=applyRecovery(target, amount);heal+=restored;
          if (target.status === 'dying' && target.hp > 0) target.status = 'ready';
          logBits.push('治疗 ' + displayNumber(restored) + ' → ' + target.name + ' 生命 ' + displayNumber((memberHealth(target)-restored)) + '→' + displayNumber(memberHealth(target)));
        }
        break;
      }
      case 'trait': {
        for (const target of effectTargets(eff.shape === 'burst')) logBits.push(applySkillTrait(actor, target, ability, eff, battle.seed + ':' + battle.round));
        break;
      }
      case 'condition': {

        for (const target of effectTargets(eff.shape === 'burst')) {
          if (eff.onDamage && !resolutions.some((r) => r.defenderId === target.id && r.finalDamage > 0)) { logBits.push(target.name + ' 未受损，持续伤害未触发'); continue; }
          if (eff.onHit && !resolutions.some((r) => r.defenderId === target.id && r.hit)) { logBits.push(target.name + ' 未被命中，附带控制未触发'); continue; }
          const outcome = prepareCondition(actor, target, eff, battle.rng, battle.combatants);
          if (outcome.condition && target.id === battle.active?.id && isPositiveCondition(eff.conditionId)) outcome.condition.skipNextDecay = true;
          applySkillCondition(target, outcome.condition); logBits.push(outcome.text);
          if (outcome.condition && (battle.conditions.get(eff.conditionId)?.skipTurn || battle.conditions.get(eff.conditionId)?.preventMove)) battle[runtime].flightCauses.set(target.id, actor.id);
        }
        break;
      }
      case 'push': {
        if (!chosenTarget) break;
        for (const target of effectTargets(ability.shape === 'burst')) {
          if (eff.onHit && !resolutions.some((r) => r.defenderId === target.id && r.hit)) continue;
          const result = applyPush(battle.observationContext(), actor, target, eff, battle[runtime].casualtyRolls);
          if(result.fallDamage){checkDeath(battle, target,actor);checkInjury(battle, target,result.fallDamage);}
          logBits.push(target.name + '：' + (result.reason ?? (eff.direction === 'towards' ? '拉至' : '推至') + result.label));
        }
        break;
      }
      case 'dispel': {
        if (!chosenTarget) break;
        for (const target of effectTargets(ability.shape === 'burst')) {
          const chosen = dispelCandidates(target, eff); applyDispel(target, chosen);
          if (chosen.length) battle[runtime].flightCauses.set(target.id, actor.id);
          logBits.push(target.name + (chosen.length ? ' 解除' + chosen.map((c) => c.name).join('、') : ' 没有可解除的效果'));
        }
        break;
      }
      case 'resource': {
        for (const target of ability.recipe || ability.itemSourceId || ability.equipmentSourceId ? effectTargets(ability.shape === 'burst') : [actor]) {
          const amount = skillResourceChange(target, eff); target.resources[eff.resource] = (target.resources[eff.resource] ?? 0) + amount;
          logBits.push(target.name + ' ' + eff.resource + (amount >= 0 ? '+' : '') + displayNumber(amount));
        }
        break;
      }
      case 'morale': {
        const targets = effectTargets(ability.shape === 'burst');
        for (const target of targets) if (target.morale !== undefined || target.rulesVersion === 'v2') {
          changeMorale(target, eff.amount);
          logBits.push(target.moraleLocked ? `${target.name} 满士气锁定，士气不变` : `${target.name} 士气${eff.amount >= 0 ? '+' : ''}${displayNumber(eff.amount)} → ${displayNumber(moraleProfile(battle.observationContext(), target, battle.traitRegistry).effective)}`);
        }
        break;
      }
      case 'summon': {
        if (actor.rulesVersion === 'v2') {
          if (!summonsSubmitted) {
            for(const unit of summons)unit.nonLethal=battle.nonLethal; battle.combatants.push(...summons);
            logBits.push('召唤 '+summons.map(unit => `${unit.name}（${reportPlaceLabel(battle.battlefield,unit.pos!,unit)}）`).join('、'));
          }
          summonsSubmitted = true;
          break;
        }
        // 召唤落地：面板注入的 summonUnit 回调生成单位并加入战斗。
        // 模板 id → 真实单位；生成单位带行动轮次与阵位，立即参战。
        const tmpl = eff.templateId;
        if (battle.summonUnit) {
          const spawned = battle.summonUnit(tmpl, actor.side);
          if (spawned) {
            const count = Math.max(1, eff.count || 1);
            for (let n = 0; n < count; n++) {
              const u = n === 0 ? spawned : battle.summonUnit(tmpl, actor.side);
              if (!u) break;
              // 召唤单位是「临场友军」：补一维阵位（贴召唤者）、进先攻轮转、状态就绪
              if (u.pos === undefined) u.pos = Math.max(0, Math.min(5, (actor.pos ?? 2) + 1));
              u.status = 'ready';
              u.nonLethal=battle.nonLethal; battle.combatants.push(u);
              // 给它插入先攻队列：位置放在当前行动者之后（本轮即可行动）
              const idx = battle.turnIndex + 1;
              battle.turnOrder.splice(Math.min(idx, battle.turnOrder.length), 0, u.id);
              logBits.push(`【召唤】${u.name} 降临战场（${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)} HP，阵位${u.pos}）`);
            }
          } else {
            logBits.push(`（召唤失败：模板 ${tmpl} 无可用单位）`);
          }
        } else {
          logBits.push(`（召唤请求：${tmpl}×${eff.count}）`);
        }
        break;
      }
    }
  }

  const usedWeapon = ability.weaponUse && chosenTarget && !interrupted ? skillWeapon(actor, ability, battle.dist(actor, chosenTarget)) : undefined;
  if (usedWeapon && isRangedWeapon(usedWeapon) && weaponReloadTurns(usedWeapon) && !startBatchReload(actor,usedWeapon,Math.max(1,...resolutions.map(r=>r.participants ?? 1)),weaponReloadTurns(usedWeapon)+1)) battle.reloadCd.set(weaponReloadKey(actor, usedWeapon), weaponReloadTurns(usedWeapon) + 1);
  settleAreaEffects(battle); resolveFlightStates(battle); battle[runtime].flightCauses.clear(); checkGridObjective(battle, false);
  const consequentEvents = battle.log.splice(consequentEventStart);
  const text = logBits.join('\n');
  const itemLog = itemUseLog(actor, ability, cost?.amount);
  if (itemLog) itemLog.effects = logBits.slice(ability.itemSourceId && cost ? 2 : 1);
  recordEvent(battle, { round: battle.round, kind: 'ability', participants: [actor.id, ...(chosenTarget ? [chosenTarget.id] : []), ...resolutions.map((r) => r.defenderId)], text, resolution: resolutions[0], resolutions, ...(itemLog ? { itemUse: itemLog } : {}) });
  battle.log.push(...consequentEvents);
  // 出手后后撤：排在技能本体之后，不触发近战借机。
  const withdraw = moveEffects(ability).after;
  if (withdraw && (!movementOnly || moveEffects(ability).before) && !interrupted && actor.status === 'ready' && !battle.isOver()) {
    const retreat = battle.skillWithdrawPath(actor, ability, withdraw);
    if (retreat.path) executeSkillMove(battle, actor, 'withdraw', retreat.path.cells.at(-1)!, retreat.path, 'after');
  }
  if ((actor.rulesVersion === 'v2') && !opts.bypassTurn) addTacticalEffort(actor, skillExertion(actor, ability) + (charge ? 1 : 0));
  if (!opts.bypassTurn) { if (quickItemAction(actor, ability)) spendAction(battle, actorId, hasteAction); else battle.actedThisTurn.add(actorId); }
  return { ok: true, resolutions, heal, log: text };
}
