import { hasFlightAbility, isAirborne, sameLayer } from '../aerial.js';
import { denialModifiers, denialReady } from '../arms.js';
import { barrierSourceKey, grantBarrier } from '../barrier.js';
import { combatHostile, combatSide, controlPolicy } from '../battle-control.js';
import { healingYield } from '../combat-model.js';
import { COMMAND_STYLES, COORDINATED_CONTROLS, DEFAULT_COMMAND, commandProfile, commandQuality, commandScores, styleActive } from '../command-v2.js';
import { previewAttack, resolveAttack } from '../damage.js';
import { diceAvg } from '../data/weapons.js';
import { engagementWidth, sharedParticipants } from '../exposure.js';
import { killProbability } from '../fire-budget.js';
import { rangedScreen } from '../guard-screen.js';
import { hasteMagnitude } from '../haste.js';
import { healingEffectGroups } from '../healing.js';
import { liveClues, liveTraces } from '../intel.js';
import { itemsV15 } from '../item-model.js';
import { ITEM_EMERGENCY_DISCOUNT, itemEmergency, quickItemAction } from '../items.js';
import { isRangedWeapon, meleeWeapon, weaponReloadKey } from '../loadout.js';
import { formationWeaponRange, meleeReach } from '../melee.js';
import { memberHealth } from '../member-health.js';
import { moraleChangePreview, moraleRisk } from '../morale.js';
import { canReconceal, canSpot } from '../observation.js';
import { recoveryCapacity } from '../recovery.js';
import { fatiguePenalty } from '../resources.js';
import { SeededRng } from '../rng.js';
import { tacticalRestValue, tacticalSkillCost } from '../skill-economy.js';
import { applySkillCondition, applySkillTrait, conditionChance, pushPreview, skillEffectValue, summonValue } from '../skill-effects.js';
import { movementOnlySkill } from '../skill-movement.js';
import { bracePose, fatigueAfter } from '../tactics.js';
import type { Ability, Combatant, EffectOp } from '../types.js';
import {
  abilityFlightPreview, environmentContext, orderAttackOptions, previewAttackWithEnvironment,
  rangedWeaponFor, skillAttackOptions,
} from './attack-context.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import { massCommandFeatures } from './command-features.js';
import { FORMATION_NODES, type FormationNode, formationDistance, formationNode, formationNodeDistance } from './formation.js';
import { denialSources, maneuverDestination, takeoffThreats } from './movement-options.js';
import { braceThreat, orderReason, planningUnits } from './order-rules.js';
import { skillMoveNode, supportTargets } from './skill-targets.js';

export function recommendOrder(battle: MassBattle, unitId: string, allowAbilities = true, hasteOnly = false): Order | undefined {
  return battle.withReadOnlyQueries(() => buildRecommendation(battle, unitId, allowAbilities, hasteOnly));
}

function buildRecommendation(battle: MassBattle, unitId: string, allowAbilities: boolean, hasteOnly: boolean): Order | undefined {
  const u = battle.combatants.find((u) => u.id === unitId);
  if (!u || u.status !== 'ready' || battle.isAttached(u.id) || u.bornRound === battle.round || battle.isOver()) return undefined;
  const side = u.side, planning = battle.visibleCombatants(side).filter(t => !['charmed','confused'].includes(controlPolicy(u) ?? '') || t.id === u.id || canSpot(battle.observationContext(),u,t));
  // V19 §1、§2：按当前作战阵营取指挥档案；来袭估值系数乘在拒止与离场反应估值上（常规为 1）。
  const profile = commandProfile(battle.commanderProfiles, u, battle.combatants);
  const quality = commandQuality(profile.ability), threat = quality.incoming;
  const remembered = battle.previousOrders.get(u.id);
  if (allowAbilities && remembered && !remembered.automatic && !orderReason(battle, remembered, planning)) {
    battle.aiTrace?.(structuredClone({ stage: 'remembered', mode: 'mass', unitId, round: battle.round, order: remembered }));
    return { ...remembered };
  }
  const destinations = new Map<string, { node: typeof FORMATION_NODES[number]; airborne: boolean } | undefined>();
  const destinationOf = (order: Order) => {
    const key = JSON.stringify(order);
    if (!destinations.has(key)) {
      const preview = battle.orderPreview(order), actor = battle.byId(order.unitId);
      const node = preview.destination ?? preview.approach ?? preview.landing ?? preview.vehicleMove ?? preview.withdrawal;
      destinations.set(key, node ? { node, airborne: order.type === 'takeoff' || isAirborne(actor) && order.type !== 'land' && !preview.landing } : undefined);
    }
    return destinations.get(key);
  };
  // 已下达的己方任务可协调落点，不读取敌方尚未执行的军令。
  const canReserve = (order: Order) => {
    const destination = destinationOf(order); if (!destination) return true;
    const occupants = planning.filter(other => other.id !== unitId && other.status === 'ready' && !battle.isAttached(other.id)).filter(other => {
      const assigned = !hasteOnly && other.side === side ? battle.orders.get(other.id) : undefined;
      const future = assigned ? destinationOf(assigned) : undefined;
      return (future?.node ?? formationNode(other)).id === destination.node.id && (future?.airborne ?? isAirborne(other)) === destination.airborne;
    });
    return occupants.length < (battle.formationSlots ?? 3) && !occupants.some(other => other.side !== side);
  };
  const foes = planning.filter((t) => combatHostile(u,t,planning) && ['ready', 'routing'].includes(t.status) && !battle.isAttached(t.id));
  const committed = new Map<string, { expectedDamage: number; variance?: number }[]>();
  for (const order of hasteOnly ? [] : battle.orders.values()) {
    if (order.unitId === unitId || !['attack', 'volley', 'charge'].includes(order.type) || battle.byId(order.unitId).side !== side || orderReason(battle, order, planning)) continue;
    const preview = battle.orderPreview(order).preview;
    if (preview) committed.set(order.targetId!, [...(committed.get(order.targetId!) ?? []), preview]);
  }
  const candidates: { order: Order; score: number; preview?: { expectedDamage: number; variance?: number } }[] = foes.flatMap((target) => (['volley', 'attack', 'charge'] as const).map((type) => ({ unitId: u.id, type, targetId: target.id, ...(hasteOnly ? { haste: true } : {}) })))
    .flatMap((order) => {
      const result = battle.orderPreview(order);
      if (!result.preview) {
        battle.aiTrace?.(structuredClone({ stage: 'generation-filter', mode: 'mass', unitId, round: battle.round, order, reason: result.reason ?? 'no-attack-preview' }));
        return [];
      }
      const target = foes.find((foe) => foe.id === order.targetId)!;
      const survival = 1 - killProbability(committed.get(target.id) ?? [], memberHealth(target));
      let score=(Math.min(memberHealth(target),result.preview.expectedDamage)+(result.preview.conditionValue??0))*survival;
      if (result.approach) {
        const holders = denialSources(battle, u,result.approach,planning);
        for(const holder of holders)score-=threat*previewAttackWithEnvironment(battle, {attacker:holder,defender:{...u,formationPosition:result.approach.id},weaponOverride:meleeWeapon(holder),ranged:false,rules:battle.rules,conditionDefs:conditionMap(battle),traitRegistry:battle.traitRegistry,extraMods:denialModifiers(u,order.type==='charge')},planning).expectedDamage;
        if(holders.length && order.type==='charge'){const base=orderAttackOptions(battle, order,planning);score-=Math.max(0,result.preview.expectedDamage-previewAttackWithEnvironment(battle, {...base,charge:false},planning).expectedDamage);}
      }
      if (result.vehicleMove) {
        const threats=takeoffThreats(battle, u,planning).filter(foe=>formationNodeDistance(formationNode(foe),result.vehicleMove!)>1);
        if (threats.length) {
          let benefit=0,loss=0;
          for(let sample=0;sample<8;sample++) {
            const actor=structuredClone(u),rng=new SeededRng('departure-risk:'+sample);
            for(const foe of threats) {
              if(actor.hp<=0)break;
              resolveAttack(environmentContext(battle, {attacker:structuredClone(foe),defender:actor,weaponOverride:meleeWeapon(foe),ranged:false,rng,rules:battle.rules,conditionDefs:conditionMap(battle),traitRegistry:battle.traitRegistry,
                participants:sharedParticipants(foe,planning.filter(other=>sameLayer(foe,other)&&formationNode(other).id===formationNode(foe).id),engagementWidth(foe,actor,false,undefined,battle.fieldTags),actor,false)},planning));
            }
            loss+=memberHealth(u)-memberHealth(actor);
            if(actor.hp>0) {
              actor.formationPosition=result.vehicleMove.id;
              const world=planning.map(other=>other.id===actor.id?actor:other);
              const hit=previewAttackWithEnvironment(battle, orderAttackOptions(battle, order,world),world);
              const morale=moraleRisk(battle.observationContext(world),actor,battle.rules.morale.breakAt,battle.traitRegistry);
              benefit+=(Math.min(memberHealth(target),hit.expectedDamage)+(hit.conditionValue??0))*(1-morale.breakChance);
            }
          }
          score=(benefit*survival-threat*loss*1.5)/8;
        }
      }
      battle.aiTrace?.(structuredClone({ stage: 'attack-value', mode: 'mass', unitId, round: battle.round, order, score, expectedDamage: result.preview.expectedDamage, conditionValue: result.preview.conditionValue ?? 0, targetHealth: memberHealth(target), vehicleMove: result.vehicleMove }));
      return [{ order, score, preview: result.preview }];
    });
  if (u.shield && !orderReason(battle, { unitId, type: 'brace' }, planning)) {
    const guard = { ...u, tacticalPose: bracePose(u, braceThreat(battle, u, planning), 'mass') };
    const before = planning.map(other => {
      if (other.id === u.id) return { ...u, tacticalPose: undefined };
      const assigned = !hasteOnly && other.side === side ? battle.orders.get(other.id) : undefined;
      if (!assigned || orderReason(battle, assigned, planning)) return other;
      return { ...other, tacticalPose: assigned.type === 'brace' ? bracePose(other, braceThreat(battle, other, planning), 'mass') : undefined };
    });
    const after = before.map(other => other.id === u.id ? guard : other);
    let protectedDamage = 0, supportingDamage = 0;
    const supportingAttacks = new Map<string, number>();
    for (const foe of foes) {
      let saved = 0;
      for (const ally of planning.filter(other => other.side === side && other.id !== u.id && other.status === 'ready' && !battle.isAttached(other.id))) {
        const weapon = rangedWeaponFor(battle, foe, ally, before);
        if (!weapon || rangedScreen(foe, ally, weapon, after, { mode: 'mass' }, conditionMap(battle))?.id !== u.id) continue;
        if (!supportingAttacks.has(ally.id)) {
          const value = Math.max(0, ...foes.flatMap(target => (['attack', 'volley'] as const).map(type => {
            const order: Order = { unitId: ally.id, type, targetId: target.id };
            return orderReason(battle, order, before) ? 0 : Math.min(memberHealth(target), previewAttackWithEnvironment(battle, orderAttackOptions(battle, order, before), before).expectedDamage);
          })));
          supportingAttacks.set(ally.id, value);
        }
        supportingDamage = Math.max(supportingDamage, supportingAttacks.get(ally.id)!);
        const attack = orderAttackOptions(battle, { unitId: foe.id, type: 'volley', targetId: ally.id }, before, false, weapon);
        saved = Math.max(saved, previewAttackWithEnvironment(battle, attack, before).expectedDamage);
      }
      protectedDamage += saved;
    }
    // 架盾只为队友争取实际输出窗口；全队同等火力时主动攻击优于互相固守。
    const protectionValue = Math.min(protectedDamage * 0.5, supportingDamage * 0.35);
    if (protectionValue > 0) candidates.push({ order: { unitId, type: 'brace' }, score: protectionValue });
  }
  // 只观察当前公开事实；不读取另一方尚未执行的军令。
  const reservedHealing = new Map<string, number>();
  const reservedSupport = new Map<string, Combatant>();
  for (const assigned of hasteOnly ? [] : battle.orders.values()) {
    if (assigned.unitId === unitId || assigned.type !== 'ability') continue;
    const source = planning.find(other => other.id === (assigned.abilityActorId ?? assigned.unitId) && other.side === side);
    if (!source || orderReason(battle, assigned, planning)) continue;
    const actor = battle.effectiveUnit(source, planning), ability = actor.abilities.find(a => a.id === assigned.abilityId)!;
    const target = ability.target === 'self' ? actor : planning.find(other => other.id === assigned.targetId) ?? actor;
    for (const effect of healingEffectGroups(ability)) if (effect.op === 'trait' || effect.op === 'barrier' || effect.op === 'condition' && !effect.onHit && !effect.onDamage && effect.saveDC === undefined) {
      for (const affected of supportTargets(battle, actor, ability, target, planning).filter(u => u.side === side)) {
        const projected = reservedSupport.get(affected.id) ?? structuredClone(affected);
        if (effect.op === 'barrier') grantBarrier(projected, effect.amount, effect.dur, actor.id, effect.defensePower ?? ability.power, barrierSourceKey(actor.id, ability));
        else if (effect.op === 'trait') applySkillTrait(actor, projected, ability, effect, 'preview');
        else applySkillCondition(projected, { id: effect.conditionId, dur: effect.dur, potency: effect.potency, magnitude: effect.magnitude, defensePower: effect.defensePower });
        reservedSupport.set(affected.id, projected);
      }
    }
    for (const effect of healingEffectGroups(ability)) if (effect.op === 'heal') for (const affected of supportTargets(battle, actor, ability, target, planning)) {
      const amount = healingYield(actor, affected, effect.amount ?? diceAvg(effect.dice!), !!ability.itemSourceId, effect.power);
      reservedHealing.set(affected.id, Math.min(recoveryCapacity(affected), (reservedHealing.get(affected.id) ?? 0) + amount));
    }
  }
  const reloadHelps = [u.weapon, u.sidearm].some(w => { const left = battle.reloadCd.get(weaponReloadKey(u, w)) ?? 0; return left > 1 || left === 1 && !hasteOnly && hasteMagnitude(u) > 0; });
  if (reloadHelps && !orderReason(battle, { unitId, type: 'reload' }, planning)) candidates.push({ order: { unitId, type: 'reload' }, score: Math.max(1, ...candidates.map(c => c.score)) * 0.4 });
  const skillContext = battle.observationContext(planning.map(u => reservedSupport.get(u.id) ?? u));
  const sources = allowAbilities || hasteOnly ? [u, ...planning.filter((hero) => hero.id === battle.attached.get(u.id))].map((actor) => battle.effectiveUnit(actor, planning)) : [];
  for (const actor of sources) for (const listedAbility of actor.abilities) {
    const ability = listedAbility;
    if (hasteOnly && !quickItemAction(actor, ability) || movementOnlySkill(ability)) continue;
    const targets = ability.target === 'zone' ? planning.filter(u=>u.status==='ready') : ability.target === 'self' ? [actor] : ability.target === 'ally' ? planning.filter((t) => !combatHostile(actor,t,planning)
      && (['ready', 'routing'].includes(t.status) || t.status === 'dying' && ability.effects.some((e) => e.op === 'heal'))) : foes;
    for (const target of targets) {
      const order: Order = { unitId: u.id, type: 'ability', abilityActorId: actor.id, abilityId: listedAbility.id, targetId: target.id };
      if (orderReason(battle, order, planning)) continue;
      // V15 编队用道具按件数折算；与实际执行同一份派生行动。
      const itemUse = battle.itemUse(actor, listedAbility, target, planning);
      if (itemUse.reason) continue;
      const ability = itemUse.ability;
      // 带突进/闪现的技能从位移后的阵位估算；召唤仍落在原翼预备阵位。
      const move = skillMoveNode(battle, actor, ability, target, planning), caster = move.node ? { ...actor, formationPosition: move.node.id } : actor, charge = !!move.charge;
      let score = 0, expectedDamage = 0, mainPreview: { expectedDamage: number; variance?: number } | undefined;
      const plannedHealing = new Map(reservedHealing);
      const damageForControl = ability.effects.find((e) => e.op === 'damage');
      const controlPreviews = new Map<string, ReturnType<typeof previewAttackWithEnvironment>>();
      const controlChance = (affected: Combatant, needsDamage: boolean) => {
        if (!damageForControl) return 1;
        if (!controlPreviews.has(affected.id)) controlPreviews.set(affected.id, previewAttackWithEnvironment(battle, { attacker: caster, defender: affected, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, planning, caster, affected, ability, damageForControl, charge && affected.id === target.id) }));
        const preview = controlPreviews.get(affected.id)!;
        return needsDamage ? preview.damageChance ?? (preview.expectedDamage > 0 ? preview.hitChance : 0) : preview.anyHitChance ?? preview.hitChance;
      };
      for (const effect of healingEffectGroups(ability)) {
        if (effect.op === 'damage') for (const t of supportTargets(battle, caster, ability, target, planning)) {
          const preview = previewAttackWithEnvironment(battle, { attacker: caster, defender: t, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, planning, caster, t, ability, effect, charge && t.id === target.id) });
          score += preview.expectedDamage + (preview.conditionValue ?? 0);
          if (combatHostile(t, actor, battle.combatants)) expectedDamage += preview.expectedDamage;
          if (t.id === target.id) mainPreview ??= preview;
        }
        if (effect.op === 'heal') for (const affected of supportTargets(battle, caster, ability, target, planning)) {
          const reserved = plannedHealing.get(affected.id) ?? 0;
          const amount = Math.min(Math.max(0, recoveryCapacity(affected) - reserved), healingYield(actor, affected, effect.amount ?? diceAvg(effect.dice!), !!ability.itemSourceId, effect.power));
          score += amount; plannedHealing.set(affected.id, reserved + amount);
        }
        if (effect.op === 'morale') for (const affected of supportTargets(battle, caster, ability, target, planning)) score += moraleChangePreview({ ...battle.observationContext(planning), units: planning }, affected, effect.amount, battle.rules.morale.breakAt, battle.traitRegistry, ability.effects.flatMap((e) => e.op === 'condition' ? [{ id: e.conditionId, dur: e.dur }] : [])).value * (!combatHostile(affected,actor,planning) ? 1 : -1);
        if (effect.op === 'zone' || effect.op === 'barrier' || effect.op === 'push' || effect.op === 'dispel' || effect.op === 'trait') for (const affected of supportTargets(battle, caster, ability, target, planning)) score += skillEffectValue(skillContext, caster, reservedSupport.get(affected.id) ?? affected, { ...ability, effects: [effect] }, controlChance(affected, false));
        if (effect.op === 'summon') {
          const node = FORMATION_NODES.find((n) => n.side === actor.side && n.wing === formationNode(actor).wing && n.rank === 'reserve')!;
          const occupied = planning.filter((c) => c.status === 'ready' && !battle.isAttached(c.id) && formationNode(c).id === node.id).length;
          const owned = planning.filter((c) => c.status === 'ready' && c.summonerId === actor.id).length;
          if (occupied + effect.count <= (battle.formationSlots ?? 3) && owned + effect.count <= 2) score += summonValue(skillContext, actor, ability, effect);
        }
      }
      for (const affected of supportTargets(battle, caster, ability, target, planning)) score += skillEffectValue(skillContext, caster, reservedSupport.get(affected.id) ?? affected, { ...ability, effects: ability.effects.filter(e => e.op === 'condition') }, controlChance(affected, false), controlChance(affected, true)) * Math.max(0, 1 - (controlPreviews.get(affected.id)?.expectedDamage ?? 0) / Math.max(1, memberHealth(affected)));
      const falling = abilityFlightPreview(battle, caster, target, ability, planning); if (falling) score += falling.fallDamage * (falling.fallChance ?? 1);
      for (const affected of supportTargets(battle, caster, ability, target, planning)) score += skillEffectValue(skillContext, caster, reservedSupport.get(affected.id) ?? affected, { ...ability, effects: ability.effects.filter(e => e.op === 'resource') });
      // V15：治疗品对濒死或伤重的目标放开使用。
      const benefitBeforeCost = score;
      const resourceCost = tacticalSkillCost(skillContext, actor, ability, expectedDamage)
        * (ability.itemSourceId && itemsV15(actor) && ability.effects.some((e) => e.op === 'heal') && itemEmergency(target) ? ITEM_EMERGENCY_DISCOUNT : 1);
      score -= resourceCost;
      battle.aiTrace?.(structuredClone({ stage: 'ability-value', mode: 'mass', unitId, round: battle.round, order, benefit: benefitBeforeCost, resourceCost, netScore: score }));
      // V19 §2.2 配合预判：控制生效后，本轮能合法攻击它、后续攻击最大的己方编队多打出的部分。
      if (quality?.cooperation && combatHostile(target, actor, battle.combatants)) score += quality.cooperation * massCoordination(battle, u, target, ability, planning, controlChance);
      if (score > 0) candidates.push({ order, score: score - 0.25, ...(mainPreview ? { preview: mainPreview } : {}) });
      else battle.aiTrace?.(structuredClone({ stage: 'ability-filter', mode: 'mass', unitId, round: battle.round, order, score, reason: 'nonpositive-benefit-minus-resource' }));
    }
  }
  const known = planning, currentRisk = moraleRisk({ ...battle.observationContext(planning), units: known }, u, battle.rules.morale.breakAt, battle.traitRegistry).breakChance;
  if (currentRisk > 0) for (const type of ['rank-back', 'shift-left', 'shift-right'] as const) {
    const order: Order = { unitId: u.id, type }; if (orderReason(battle, order, planning)) continue;
    const future = { ...u, formationPosition: maneuverDestination(battle, order, planning).id };
    const after = moraleRisk({ ...battle.observationContext(planning), units: known.map((x) => x.id === u.id ? future : x) }, future, battle.rules.morale.breakAt, battle.traitRegistry);
    candidates.push({ order, score: (currentRisk - after.breakChance) * 12 - 1 });
  }
  const focus = [...foes].sort((a, b) => formationDistance(u, a) - formationDistance(u, b) || a.id.localeCompare(b.id)).slice(0, 4);
  const futureValue = (future: Combatant) => {
      // 火力展开同样按己方已预留落点估算，避免全队都把同一空阵位当成独占位置。
      const world = planning.map(c => {
        if (c.id === u.id) return future;
        const assigned = !hasteOnly && c.side === side ? battle.orders.get(c.id) : undefined;
        const destination = assigned ? destinationOf(assigned) : undefined;
        return destination ? { ...c, formationPosition: destination.node.id, airborne: destination.airborne } : c;
      });
      return Math.max(0, ...focus.flatMap((target) => (['attack', 'volley'] as const).map((type) => {
        const order: Order = { unitId: u.id, type, targetId: target.id };
        return orderReason(battle, order, world) ? 0 : Math.min(memberHealth(target),previewAttackWithEnvironment(battle, orderAttackOptions(battle, order, world), world).expectedDamage);
      })));
  };
  if (fatiguePenalty(u) > 0 || u.resourceModel && !hasteOnly) {
    const rested = { ...u, fatigue: fatigueAfter(u, 0) };
    const context = { ...battle.observationContext(planning), units: known };
    const gain = u.resourceModel ? tacticalRestValue(context, u) : (futureValue(rested) - futureValue(u)) * 1.5;
    if (gain > 0) candidates.push({ order: { unitId: u.id, type: 'hold' }, score: gain });
  }
  if (hasFlightAbility(u, battle) || isAirborne(u) || isRangedWeapon(u.weapon) || isRangedWeapon(u.sidearm)) {
    const pinnedRanged = isRangedWeapon(u.weapon) && foes.some(target => {
      const volley: Order = { unitId: u.id, type: 'volley', targetId: target.id };
      return orderReason(battle, volley, planning)?.includes('牵制');
    });
    for (const type of ['rank-forward', 'rank-back', 'shift-left', 'shift-right'] as const) {
      const order: Order = { unitId: u.id, type }; if (orderReason(battle, order, planning)) continue;
      const destination = maneuverDestination(battle, order, planning);
      const fire = futureValue({ ...u, formationPosition: destination.id, fatigue: fatigueAfter(u, 1) });
      // 被贴身压制的远程单位应优先脱离到后排重新建立射界；横移作为后排被堵时的次选。
      const disengage = pinnedRanged && fire > 0 ? (type === 'rank-back' ? 2 : type.startsWith('shift-') ? 1 : 0) : 0;
      candidates.push({ order, score: fire * 0.6 - 0.5 + disengage });
    }
    const transition: Order = { unitId: u.id, type: isAirborne(u) ? 'land' : 'takeoff' };
    if (!orderReason(battle, transition, planning)) {
      const future = { ...u, airborne: !isAirborne(u), formationPosition: formationNode(u).id, fatigue: fatigueAfter(u, 1) };
      let score = futureValue(future) * 0.6 - 0.5;
      if (transition.type === 'land' && formationNode(u).rank === 'front') score = Math.max(score, 2);
      if (transition.type === 'takeoff') score -= focus.filter((f) => !isAirborne(f) && formationDistance(u, f) <= 1 && !!meleeWeapon(f)).length * 2;
      candidates.push({ order: transition, score });
    }
  }
  // 单纯位移技能按机动估值（同 rank/shift 机动口径），再减去技能消耗；随队人物不能独立位移。
  for (const actor of sources) if (actor.id === u.id && !hasteOnly) for (const listed of actor.abilities) {
    if (!movementOnlySkill(listed)) continue;
    const itemUse = battle.itemUse(actor, listed);
    if (itemUse.reason) continue;
    const ability = itemUse.ability;
    for (const node of FORMATION_NODES) {
      const order: Order = { unitId: u.id, type: 'ability', abilityActorId: actor.id, abilityId: ability.id, targetId: 'zone:' + node.id };
      if (orderReason(battle, order, planning)) continue;
      candidates.push({ order, score: futureValue({ ...u, formationPosition: node.id, fatigue: fatigueAfter(u, 1) }) * 0.6 - 0.5 - tacticalSkillCost(skillContext, actor, ability) });
    }
  }
  if (canReconceal(battle.observationContext(planning), u)) candidates.push({ order: { unitId: u.id, type: 'hold' }, score: 4 });
  const tactic = u.side === 'ally' ? battle.allyTactic : 'balanced';
  if (tactic === 'aggressive') for (const candidate of candidates) if (['attack','volley','charge'].includes(candidate.order.type)) candidate.score += candidate.order.type === 'charge' ? 3 : 1.5;
  const eligible = tactic === 'defensive' ? candidates.filter(c => { const p = battle.orderPreview(c.order); return !p.approach && !p.destination && !p.vehicleMove && !p.withdrawal && !['charge','rank-forward','rank-back','shift-left','shift-right','takeoff','land'].includes(c.order.type); }) : candidates;
  if (tactic === 'defensive' && !eligible.some(c => c.score > 0)) {
    const order: Order = {unitId:u.id,type:orderReason(battle, {unitId:u.id,type:'brace'},planning)?'hold':'brace',automatic:true};
    battle.aiTrace?.(structuredClone({ stage: 'decision', mode: 'mass', unitId, side, round: battle.round, tactic, candidates, eligible, legal: [], best: order, reason: 'defensive-no-positive' }));
    return order;
  }
  const legal = eligible.filter(c => c.score > 0 && canReserve(c.order));
  const choice = (c: typeof legal[number]) => ({
    key: JSON.stringify(c.order), score: c.score,
    attack: ['attack', 'volley', 'charge'].includes(c.order.type) || c.order.type === 'ability' && !!c.order.targetId && battle.byId(c.order.targetId).side !== side,
    ranged: c.order.type === 'volley' || c.order.type === 'ability' && (sources.find(a => a.id === (c.order.abilityActorId ?? c.order.unitId))?.abilities.find(a => a.id === c.order.abilityId)?.range?.max ?? 0) > 1, move: !!destinationOf(c.order) || c.order.type === 'charge',
    defend: c.order.type === 'brace' || c.order.type === 'hold' || c.order.type === 'ability' && !!sources.find(a => a.id === (c.order.abilityActorId ?? c.order.unitId))?.abilities.find(a => a.id === c.order.abilityId)?.effects.some(e => e.op === 'barrier' || e.op === 'heal' || e.op === 'dispel' && e.polarity === 'negative' || e.op === 'condition' && ['blessed','encouraged'].includes(e.conditionId)),
  });
  const scoreTrace = battle.aiTrace ? (event: object) => battle.aiTrace!({ stage: 'scores', mode: 'mass', unitId, round: battle.round, ...event }) : undefined;
  // V19 §3：风格行为项；会战按 §3.3 换算距离。均衡的行为项全为 0，不计算特征。
  const own = combatSide(u, battle.combatants) === 'ally' ? 'ally' : 'enemy', style = COMMAND_STYLES[profile.style];
  const node = (c: Combatant) => formationNode(battle.effectiveUnit(c)), exposures = new Map<string, number>();
  const incomingAt = (at: FormationNode) => {
    if (style.exposure !== 'mid' && style.exposure !== 'low') return 0;
    if (!exposures.has(at.id)) {
      const world = planning.map(c => c.id === u.id ? { ...u, formationPosition: at.id } : c);
      exposures.set(at.id, threat * foes.reduce((sum, foe) => sum + Math.max(0, ...(['attack', 'volley'] as const).map(type => {
        const attack: Order = { unitId: foe.id, type, targetId: u.id };
        return orderReason(battle, attack, world) ? 0 : Math.min(memberHealth(u), previewAttackWithEnvironment(battle, orderAttackOptions(battle, attack, world), world).expectedDamage);
      })), 0));
    }
    return exposures.get(at.id)!;
  };
  const features = styleActive(profile.style) ? massCommandFeatures({ unit: u, node, foes, side: own, rounds: battle[runtime].commandRounds, incomingAt, health: memberHealth(u),
    friends: planning.filter(c => c.status === 'ready' && !battle.isAttached(c.id) && combatSide(c, battle.combatants) === own),
    range: Math.max(formationWeaponRange(u.weapon), formationWeaponRange(u.sidearm), meleeReach(meleeWeapon(u))), reach: foe => meleeReach(meleeWeapon(foe)),
    doomed: target => killProbability(committed.get(target.id) ?? [], memberHealth(target)) >= .95 }) : undefined;
  const commandScoresList = commandScores(legal.map(c => {
    const option = choice(c), target = c.order.targetId ? foes.find(f => f.id === c.order.targetId) : undefined;
    return { ...option, ...(features ? { features: features({ destination: destinationOf(c.order)?.node ?? node(u), attack: option.attack, ranged: option.ranged, stay: c.order.type === 'hold' || c.order.type === 'brace',
      target, killChance: target && c.preview ? killProbability([c.preview], memberHealth(target)) : 0 }) } : {}) };
  }), profile!, `${battle.seed}:${battle.round}:${u.id}`, scoreTrace);
  const ranked = new Map(legal.map((c, i) => [c, commandScoresList[i]!]));
  const best = legal.sort((a, b) => ranked.get(b)! - ranked.get(a)! || JSON.stringify(a.order).localeCompare(JSON.stringify(b.order)))[0];
  let order: Order = best?.order ?? { unitId: u.id, type: formationNode(u).rank !== 'front' ? 'rank-forward' : 'brace' };
  const lead = !best && !foes.length ? intelLead(battle, u, planning) : undefined;
  if (!best && !foes.length && formationNode(u).rank === 'front') {
    // 先去本阵营最后目击或受击的一翼；没有线索才沿三翼巡视。不读取未发现敌军的位置，也不永远在中军空等。
    const searchWing = lead?.x ?? [0, 1, 2, 1][(battle.round - 1) % 4]!;
    const dx = searchWing - formationNode(u).x;
    if (dx) order = { unitId: u.id, type: dx < 0 ? 'shift-left' : 'shift-right' };
  }
  if (!best && formationNode(u).rank === 'front' && foes.length) {
    const nearest = [...foes].sort((a, b) => formationDistance(u, a) - formationDistance(u, b) || a.id.localeCompare(b.id))[0]!;
    // 选择共同接战翼，避免双方同时向对方旧位置移动而反复换位。
    const meeting = Math.floor((formationNode(nearest).x + formationNode(u).x) / 2);
    const dx = meeting - formationNode(u).x;
    if (dx) order = { unitId: u.id, type: dx < 0 ? 'shift-left' : 'shift-right' };
  }
  if (!best && (isAirborne(u) || u.formationPosition !== undefined)) {
    const patrol = [...FORMATION_NODES].sort((a, b) => a.y - b.y || (a.y % 2 ? b.x - a.x : a.x - b.x));
    const destination = foes.length ? formationNode([...foes].sort((a, b) => formationDistance(u, a) - formationDistance(u, b))[0]!) : lead ?? patrol[(battle.round - 1) % patrol.length]!;
    const moves = (['rank-forward', 'rank-back', 'shift-left', 'shift-right'] as const).map((type) => ({ unitId: u.id, type }))
      .filter((o) => !orderReason(battle, o, planning) && canReserve(o)).sort((a, b) => formationNodeDistance(maneuverDestination(battle, a, planning), destination) - formationNodeDistance(maneuverDestination(battle, b, planning), destination));
    if (isRangedWeapon(u.weapon) && (u.weapon?.range ?? 0) > 2 && foes.length) {
      // 装填或暂时无射界时仍保持射距，不能按近战巡逻逻辑主动挤向敌人。
      const desired = Math.min(u.weapon!.range ?? 3, 4);
      const spacing = (candidate: Order) => {
        const future = candidate.type === 'hold' ? u : { ...u, formationPosition: maneuverDestination(battle, candidate, planning).id };
        const distance = Math.min(...foes.map((foe) => formationDistance(future, foe)));
        return Math.abs(distance - desired) + Math.max(0, 2 - distance) * 2;
      };
      order = [{ unitId: u.id, type: 'hold' } as Order, ...moves].sort((a, b) => spacing(a) - spacing(b))[0]!;
      if (order.type === 'hold' && !orderReason(battle, { unitId: u.id, type: 'brace' }, planning)) order.type = 'brace';
    } else if (foes.length && !isAirborne(u)) {
      const from = formationNode(u), to = destination;
      // 两军分别趋向相邻会合点，不能同时穿过对方旧前线再反向追逐。
      const horizontal = Math.abs(from.x - to.x) >= Math.abs(from.y - to.y);
      const low = Math.floor(((horizontal ? from.x + to.x : from.y + to.y) - 1) / 2);
      const own = (horizontal ? from.x < to.x : from.y < to.y) ? low : low + 1;
      const meeting = horizontal ? { x: own, y: Math.floor((from.y + to.y) / 2) } : { x: Math.floor((from.x + to.x) / 2), y: own };
      const distance = (node: typeof from) => Math.abs(node.x - meeting.x) + Math.abs(node.y - meeting.y);
      const approach = moves.filter(move => distance(maneuverDestination(battle, move, planning)) < distance(from))
        .sort((a, b) => distance(maneuverDestination(battle, a, planning)) - distance(maneuverDestination(battle, b, planning)))[0];
      order = formationNodeDistance(from, to) <= 1 || !approach ? { unitId: u.id, type: 'brace' } : approach;
    } else order = moves[0] ?? { unitId: u.id, type: 'hold' };
  }
  const finalReason = orderReason(battle, order, planning) || (!canReserve(order) ? 'reservation-full' : undefined);
  battle.aiTrace?.(structuredClone({ stage: 'decision', mode: 'mass', unitId, side, round: battle.round, tactic, hasteOnly,
    known: planning.map(c => ({ id: c.id, side: c.side, hp: c.hp, status: c.status, formationPosition: c.formationPosition })),
    resources: u.resources, plannedFriendly: [...battle.orders.values()].filter(o => battle.byId(o.unitId).side === side),
    candidates: candidates.map(c => ({ ...c, eligible: eligible.includes(c), positive: c.score > 0, candidate: ranked.has(c), finalScore: ranked.get(c) })),
    selectedScored: best?.order, best: order, finalReason }));
  return finalReason ? undefined : { ...order, automatic: true };
}

/** V19 §2.2 会战配合预判：本轮能合法攻击目标、后续攻击 f 最大的己方编队，控制生效后多打出的部分 × 生效概率。 */
function massCoordination(battle: MassBattle, u: Combatant, target: Combatant, ability: Ability, planning: Combatant[], chance: (affected: Combatant, needsDamage: boolean) => number): number {
  const conditions = ability.effects.filter((e): e is Extract<EffectOp, { op: 'condition' }> => e.op === 'condition' && COORDINATED_CONTROLS.has(e.conditionId));
  const push = conditions.length ? undefined : ability.effects.find((e): e is Extract<EffectOp, { op: 'push' }> => e.op === 'push');
  const landing = push ? pushPreview(battle.observationContext(planning), u, target, push).nodeId : undefined;
  const holders = planning.filter(c => c.id !== u.id && c.side === u.side && !battle.isAttached(c.id) && denialReady(c, conditionMap(battle)));
  if (!conditions.length && (!landing || !holders.some(h => formationNodeDistance(formationNode(h), FORMATION_NODES.find(n => n.id === landing)!) <= meleeReach(meleeWeapon(h))))) return 0;
  const first = conditions[0];
  const p = first ? conditionChance(target, first) * (first.onDamage ? chance(target, true) : first.onHit ? chance(target, false) : 1) : push!.onHit ? chance(target, false) : 1;
  const after = { ...target, conditions: target.conditions.map(c => ({ ...c })), ...(landing ? { formationPosition: landing } : {}) };
  for (const e of conditions) applySkillCondition(after, { id: e.conditionId, dur: e.dur, sourceId: u.id, potency: e.potency, magnitude: e.magnitude, defensePower: e.defensePower });
  const world = planning.map(c => c.id === target.id ? after : c);
  const follow = (ally: Combatant, units: Combatant[], victim: Combatant) => Math.max(0, ...(['attack', 'volley'] as const).map(type => {
    const order: Order = { unitId: ally.id, type, targetId: victim.id };
    if (orderReason(battle, order, units)) return 0;
    const preview = previewAttackWithEnvironment(battle, orderAttackOptions(battle, order, units), units);
    return Math.min(memberHealth(victim), preview.expectedDamage) + (preview.conditionValue ?? 0);
  }));
  let ally: Combatant | undefined, before = 0;
  for (const other of planning.filter(c => c.id !== u.id && c.side === u.side && c.status === 'ready' && !battle.isAttached(c.id)).sort((a, b) => a.id.localeCompare(b.id))) {
    const value = follow(other, planning, target);
    if (value > before) { before = value; ally = other; }
  }
  return ally ? p * (follow(ally, world, after) - before) : 0;
}

/** V19 §2.3 大师改派：贪心分配完后，按得分从高到低最多取 10 条攻击军令 A→X，找另一编队 B 和另一目标 Y 换成 A→Y、B→X；
 *  总价值 Σ（击倒概率 × 目标生命 + 期望伤害）提高就保留。额外预览不超过 3 ×（可见敌人数 + 1）次。 */
function masterReassign(battle: MassBattle, side: 'ally' | 'enemy'): void {
  const attackTypes = ['attack', 'volley', 'charge'];
  const own = () => [...battle.orders.values()].filter(o => !o.haste && battle.byId(o.unitId).side === side);
  const planning = battle.visibleCombatants(side), foes = planning.filter(t => t.side !== side && t.status === 'ready' && !battle.isAttached(t.id));
  const budget = 3 * (foes.length + 1); let previews = 0;
  const cache = new Map<string, ReturnType<typeof previewAttack> | undefined>();
  const preview = (order: Order) => {
    const key = JSON.stringify([order.unitId, order.type, order.targetId]);
    if (!cache.has(key)) { previews++; cache.set(key, battle.orderPreview(order).preview); }
    return cache.get(key);
  };
  const health = (id: string) => memberHealth(battle.byId(id));
  const score = (order: Order) => { const p = preview(order); return p ? Math.min(health(order.targetId!), p.expectedDamage) + (p.conditionValue ?? 0) : 0; };
  const total = (orders: Order[]) => {
    const byTarget = new Map<string, { expectedDamage: number; variance?: number }[]>();
    for (const order of orders) if (attackTypes.includes(order.type) && order.targetId) { const p = preview(order); if (p) byTarget.set(order.targetId, [...(byTarget.get(order.targetId) ?? []), p]); }
    return [...byTarget].reduce((sum, [id, list]) => sum + killProbability(list, health(id)) * health(id) + Math.min(health(id), list.reduce((n, p) => n + p.expectedDamage, 0)), 0);
  };
  const attacks = own().filter(o => !o.externalCommand && attackTypes.includes(o.type) && o.targetId).map(order => ({ order, value: score(order) }))
    .sort((a, b) => b.value - a.value || a.order.unitId.localeCompare(b.order.unitId)).slice(0, 10);
  for (const { order: a, value } of attacks) {
    const current = own(), before = total(current);
    let best: { after: number; orders: Order[] } | undefined;
    for (const host of battle.readyUnits(side).filter(b => b.id !== a.unitId && !battle.isAttached(b.id)).sort((x, y) => x.id.localeCompare(y.id))) {
      const old = battle.orders.get(host.id);
      if (old?.externalCommand) continue;
      if (old && attackTypes.includes(old.type) && old.targetId && score(old) >= value) continue;
      for (const y of foes.filter(t => t.id !== a.targetId).sort((p, q) => p.id.localeCompare(q.id))) {
        if (previews + 2 > budget) break;
        const moved: Order = { ...a, targetId: y.id, automatic: true };
        const relieved = (['volley', 'attack'] as const).map((type): Order => ({ unitId: host.id, type, targetId: a.targetId, automatic: true }))
          .find(order => !orderReason(battle, order, planningUnits(battle, order)));
        if (!relieved || orderReason(battle, moved, planningUnits(battle, moved))) continue;
        const orders = [...current.filter(o => o.unitId !== a.unitId && o.unitId !== host.id), moved, relieved], after = total(orders);
        if (after > before && (!best || after > best.after)) best = { after, orders: [moved, relieved] };
      }
    }
    if (best) for (const order of best.orders) battle.orders.set(order.unitId, order);
  }
  battle.aiTrace?.({ stage: 'command-previews', mode: 'mass', side, round: battle.round, previews, budget });
}

/** 看不见敌军时的线索阵位：最新的最后目击，其次未定位来袭时受击的阵位；己方已贴近查过的阵位不再算线索。 */
function intelLead(battle: MassBattle, unit: Combatant, known: Combatant[]): FormationNode | undefined {
  const visible = new Set(known.map((u) => u.id)), from = formationNode(unit);
  const posts = known.filter((u) => !combatHostile(u, unit, battle.combatants) && u.status === 'ready' && !battle.isAttached(u.id)).map((u) => formationNode(u));
  return [...liveTraces(battle[runtime].intel, unit.side, battle.round, visible).map((t) => ({ id: t.node, age: battle.round - t.round })),
    ...liveClues(battle[runtime].intel, unit.side, battle.round).map((c) => ({ id: c.node, age: battle.round - c.round }))]
    .flatMap((lead) => { const node = FORMATION_NODES.find((n) => n.id === lead.id); return node && !posts.some((p) => formationNodeDistance(p, node) <= 1) ? [{ node, age: lead.age }] : []; })
    .sort((a, b) => a.age - b.age || formationNodeDistance(from, a.node) - formationNodeDistance(from, b.node) || a.node.id.localeCompare(b.node.id))[0]?.node;
}

export function planOrders(battle: MassBattle, side: 'ally' | 'enemy', reserved: readonly string[] = []): number {
  let count = 0;
  const protectedUnits = new Set(reserved);
  const key = () => JSON.stringify([...battle.orders.values()].filter(order => battle.byId(order.unitId).side === side).sort((a, b) => a.unitId.localeCompare(b.unitId)));
  const previous = battle[runtime].autoOrderFailures[side];
  const skipped = new Set(previous?.round === battle.round && previous.key === key() ? previous.failed : []);
  const units = [...battle.readyUnits(side)].sort((a, b) => a.id.localeCompare(b.id));
  const failed: string[] = [];
  let retryThrough = 0;
  const issueFor = (id: string) => {
    const u = battle.byId(id);
    if (!u.looseChoiceLocked) battle.chooseLooseFormation(u.id, battle.visibleCombatants(u.side).some(t => combatHostile(u,t,battle.combatants) && t.status === 'ready' && formationDistance(u,t) <= 1) ? 'closed' : 'loose');
    const order = battle.recommendedOrder(u.id);
    if (!order || !battle.issue(order).ok) return false;
    count++;
    const preview = battle.orderPreview(order);
    if (preview.destination || preview.approach || preview.landing || preview.vehicleMove || preview.withdrawal) retryThrough = failed.length;
    return true;
  };
  for (const u of units) {
    if (battle.orders.has(u.id) || protectedUnits.has(u.id) || skipped.has(u.id)) continue;
    if (!issueFor(u.id)) failed.push(u.id);
  }
  for (const id of failed.slice(0, retryThrough)) issueFor(id);
  if (((battle.commanderProfiles[side] ?? DEFAULT_COMMAND).ability === 'master')) masterReassign(battle, side);
  battle[runtime].autoOrderFailures[side] = { round: battle.round, key: key(), failed: units.filter(u => !battle.orders.has(u.id) && !protectedUnits.has(u.id)).map(u => u.id) };
  return count;
}
