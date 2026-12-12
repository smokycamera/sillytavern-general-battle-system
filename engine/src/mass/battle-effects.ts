import { fallDamage, flightMaintenanceReason, isAirborne, sameLayer } from '../aerial.js';
import { applyWeaponConditions } from '../afflictions.js';
import { noteArmsFire, spendSprayerFuel } from '../arms.js';
import { breakCharmOnDamage } from '../battle-control.js';
import { collectMods, fieldModsFor, getTrait, resolveStack } from '../bonus.js';
import { casualtyXp } from '../casualty-xp.js';
import { type AttackOpts, type AttackResolution, resolveAttack } from '../damage.js';
import { rollDice } from '../dice.js';
import { displayNumber } from '../display-number.js';
import { hasMemberHealth } from '../member-health.js';
import { MAX_RALLY_ATTEMPTS, changeMorale, decideMorale, moraleProfile } from '../morale.js';
import { concealedUnit, revealUnit } from '../observation.js';
import { applyCombatDamage, lifestealRecovery, settleWoundedOnDeath } from '../recovery.js';
import { tryRevive } from '../revival.js';
import { sprayerFear, sprayerTank } from '../sprayer.js';
import { formationMarchSteps, movementFraction } from '../tactics.js';
import { activeConditionIds, activeTraitIds } from '../trait-sources.js';
import type { Combatant } from '../types.js';
import { environmentContext } from './attack-context.js';
import { recordEvent } from './battle-events.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { MassBattle } from './battle.js';
import { FORMATION_NODES, formationCanOccupy, formationDistance, formationNode, formationNodeDistance, setFormation } from './formation.js';
import { landingOutcome } from './movement-options.js';

export function resolveAttackWithEnvironment(battle: MassBattle, opts: AttackOpts) {
  // 偷袭看出手前是否仍在潜伏，出手即暴露。
  const ambush = concealedUnit(battle.observationContext(), battle.byId(opts.attacker.id));
  if (!(ambush && (opts.weaponOverride ?? opts.attacker.weapon)?.recipe?.mechanism === 'crossbow')) revealUnit(battle.observationContext(), battle.byId(opts.attacker.id));
  const result = resolveAttack(environmentContext(battle, { ...opts, ambush } as AttackOpts));
  if (!opts.abilityDamage || opts.abilityDamage.weaponBased) noteArmsFire(battle.byId(opts.attacker.id), opts.weaponOverride ?? opts.attacker.weapon);
  if ((result.finalDamage > 0)) revealUnit(battle.observationContext(), battle.byId(opts.defender.id));
  return result;
}

export function syncPassenger(battle: MassBattle, host: Combatant): void {
  const hero = battle.combatants.find((u) => u.id === battle.attached.get(host.id)); if (!hero) return;
  if (host.formationPosition !== undefined) hero.formationPosition = host.formationPosition;
  else setFormation(hero, formationNode(host));
}

function applyFlightLoss(battle: MassBattle, unit: Combatant, source?: Combatant): number {
  const damage=fallDamage(unit)*(hasMemberHealth(unit)?unit.formation!.memberHp:1),loss=applyCombatDamage(unit,damage,unit.hp);
  defeatUnit(battle, unit, source); return loss;
}

export function resolveFlightStates(battle: MassBattle): void {
  const fallen: Combatant[] = [];
  for (const unit of [...battle.combatants].sort((a, b) => a.id.localeCompare(b.id)).filter(isAirborne)) {
    const reason = flightMaintenanceReason(unit, battle.conditions, battle); if (!reason) continue;
    const outcome = landingOutcome(battle, unit), source = battle.combatants.find((u) => u.id === battle[runtime].flightCauses.get(unit.id));
    unit.formationPosition ??= formationNode(unit).id; unit.airborne = false; delete unit.tacticalPose;
    if (outcome.landing) setFormation(unit, outcome.landing);
    const members=unit.hp, revivalUses=unit.revivalState?.used, damage = applyFlightLoss(battle, unit, source);
    const lostMembers = revivalUses !== unit.revivalState?.used ? members : members - unit.hp;
    if (!outcome.landing && unit.hp > 0) unit.status = 'fled';
    syncPassenger(battle, unit); revealUnit(battle.observationContext(), unit); fallen.push(unit);
    const hero = battle.combatants.find((u) => u.id === battle.attached.get(unit.id));
    if (hero && unit.hp > 0 && hero.status === 'ready') {
      const loss = applyFlightLoss(battle, hero, source); if (!outcome.landing && hero.hp > 0) hero.status = 'fled'; fallen.push(hero);
      recordEvent(battle, { round: battle.round, kind: 'condition', participants: [hero.id], damage:{sourceId:source?.id,targetId:hero.id,amount:loss,cause:'坠落'}, text: `${hero.name} 随运输平台迫降，损失${displayNumber(loss)}` });
    }
    const location = outcome.landing ? `${outcome.landing.side === 'ally' ? '我方' : '敌方'}${outcome.landing.wing}${{ front: '前线', rear: '支援', reserve: '预备' }[outcome.landing.rank]}` : '附近无落点，紧急迫降离场';
    recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unit.id], damage:{sourceId:source?.id,targetId:unit.id,amount:damage,cause:'坠落',...(hasMemberHealth(unit)?{unit:'life' as const,members:lostMembers}:{})}, text: `${unit.name} ${reason}，迫降：${location}，坠落损失${displayNumber(damage)}${hasMemberHealth(unit)?'生命':''}` });
  }

}

export function settleMorale(battle: MassBattle): void {
  const units = structuredClone(battle.combatants), context = battle.observationContext(units);
  const decisions = [...units].sort((a, b) => a.id.localeCompare(b.id)).map((u) => ({ id: u.id, decision: decideMorale(context, u, battle.round, battle.rng, battle.rules.morale.breakAt, battle.traitRegistry) }));
  for (const { id, decision } of decisions) {
    if (decision.kind === 'none') continue;
    const unit = battle.byId(id); if (decision.state) unit.moraleState = decision.state;
    if (decision.kind === 'routed' || decision.kind === 'failed') {
      unit.status = 'routing'; delete unit.tacticalPose;
      const immobilized = activeConditionIds(unit).some(id => battle.conditions.get(id)?.skipTurn || battle.conditions.get(id)?.preventMove);
      const routSteps = formationMarchSteps(unit, battle.fieldTags);
      if (unit.numericModel && !battle.isAttached(id) && !immobilized) unit.marchRemainder = movementFraction(routSteps);
      if (!battle.isAttached(id) && !immobilized) for (let step = 0; step < Math.floor(routSteps + 1e-9); step++) {
        const from = formationNode(unit), to = FORMATION_NODES.find((n) => n.x === from.x && n.y === from.y + (unit.side === 'ally' ? 1 : -1));
        if (to && (to.side === unit.side || unit.formationPosition !== undefined) && formationCanOccupy(battle.combatants, unit, to, battle.attached, battle.formationSlots ?? 3)) {
          unit.formationPosition ??= from.id; setFormation(unit, to); syncPassenger(battle, unit);
        } else break;
      }
    } else if (decision.kind === 'fled') { unit.status = 'fled'; delete unit.tacticalPose; }
    else if (decision.kind === 'rallied') {
      const from = formationNode(unit), candidates = FORMATION_NODES.filter((n) => formationNodeDistance(from, n) <= 1 && (n.side === unit.side || unit.formationPosition !== undefined))
        .sort((a, b) => formationNodeDistance(from, a) - formationNodeDistance(from, b) || a.y - b.y || a.x - b.x);
      const destination = battle.isAttached(id) ? from : candidates.find((n) => formationCanOccupy(battle.combatants, unit, n, battle.attached, battle.formationSlots ?? 3));
      if (!destination) {
        if (unit.moraleState!.attempts >= MAX_RALLY_ATTEMPTS) unit.status = 'fled';
        recordEvent(battle, { round: battle.round, kind: 'morale', participants: [id], text: `${unit.name} 无处重整，${unit.status === 'fled' ? '撤离战场' : '仍在溃退'}` }); continue;
      }
      unit.status = 'ready'; if (destination.id !== from.id) { unit.formationPosition ??= from.id; setFormation(unit, destination); syncPassenger(battle, unit); }
      changeMorale(unit, Math.max(0, battle.rules.morale.breakAt + 15 - (decision.effective ?? 0)));
    }
    if (decision.text) recordEvent(battle, { round: battle.round, kind: 'morale', participants: [id], text: decision.text });
  }
  if (battle.commanderId) checkCommanderLost(battle, battle.byId(battle.commanderId));
}

function applyLifesteal(battle: MassBattle, attacker: Combatant, target: Combatant, lifeDamage: number): void {
  const restored = lifestealRecovery(battle.byId(attacker.id), target, lifeDamage, battle.round);
  if (restored) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [attacker.id], text: `${attacker.name} 吸血，回复${displayNumber(restored)}${hasMemberHealth(attacker) || attacker.scale === 'hero' ? '生命' : '名可救伤兵'}` });
}

export function recordAttack(battle: MassBattle, u: Combatant, t: Combatant, res: AttackResolution, label = ''): void {
  breakCharmOnDamage(battle.combatants, t, u, res.hpBefore - res.hpAfter);
  if (res.spray && res.hpBefore > res.hpAfter) { const fear = sprayerFear(battle.observationContext(), t, res.spray, u.id, battle.rng); if (fear) res.text += '；' + fear; }
  if (res.hit && res.crit) { const tank = ruptureTank(battle, t, u); if (tank) res.text += '；' + tank; }
  recordEvent(battle, {
    round: battle.round,
    kind: 'attack',
    text: `${battle.zoneOf(u)}｜${label ? `${label}｜` : ''}${res.text}`,
    resolution: res,
  });
  if (res.finalDamage > 0) {
    battle.damageTaken.set(t.id, (battle.damageTaken.get(t.id) ?? 0) + ((res.hpBefore - res.hpAfter)));
  }
  if (res.hit) applyLifesteal(battle, u, t, res.hpBefore - res.hpAfter);
  {
    applyWeaponConditions(t, res.onHitConditions);
    if (res.onHitConditions?.some((condition) => battle.conditions.get(condition.id)?.skipTurn || battle.conditions.get(condition.id)?.preventMove)) battle[runtime].flightCauses.set(t.id, u.id);
  }
  defeatUnit(battle, t, u);
}

/** R16 油箱爆炸：英雄对自己和同一阵位、同一空地层的所有单位（含友军）结算一次本武器伤害，燃料清零；编队对自身另外波及3个名额，燃料−1。 */
function ruptureTank(battle: MassBattle, holder: Combatant, cause: Combatant): string | undefined {
  const tank = sprayerTank(holder, battle.round); if (!tank) return undefined;
  holder.tankRupturedRound = battle.round;
  spendSprayerFuel(holder, tank, holder.scale === 'hero' ? Infinity : 1);
  const victims = holder.scale === 'hero' ? battle.combatants.filter(u => u.id === holder.id || u.hp > 0 && ['ready', 'routing'].includes(u.status) && !battle.isAttached(u.id) && sameLayer(u, holder) && formationDistance(u, holder) === 0) : [holder];
  const texts = [holder.name + '的燃料罐被击穿爆炸'];
  for (const victim of victims) {
    const blast = resolveAttack(environmentContext(battle, { attacker: holder, defender: victim, weaponOverride: tank, ranged: true, autoHit: true, ...(holder.scale === 'hero' ? {} : { participants: 3 }),
      rng: battle.rng, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry }));
    texts.push(blast.text); defeatUnit(battle, victim, cause);
  }
  return texts.join('；');
}

export function defeatUnit(battle: MassBattle, t: Combatant, u?: Combatant): void {
  {
    const earned=casualtyXp(t,battle.xpMinimum);
    if(t.side==='enemy')battle.xpGained+=earned;
    const owner=u?.summonerId??u?.transportOrigin??u?.id;
    if(owner&&earned&&u?.side!==t.side&&u?.side!=='neutral')battle.xpByUnit.set(owner,(battle.xpByUnit.get(owner)??0)+earned);
  }
  const revival = tryRevive(t);
  if (revival) {
    recordEvent(battle, { round: battle.round, kind: 'condition', participants: [t.id], text: revival });
    return;
  }
  if (t.hp <= 0 && t.status !== 'dead' && !(battle.nonLethal && t.status === 'dying')) {
    battle.defeatedIds.add(t.id);
    t.status = battle.nonLethal ? 'dying' : 'dead';
    settleWoundedOnDeath(t);
    recordEvent(battle, { round: battle.round, kind: 'death', participants: [t.id], text: `${t.name} ${battle.nonLethal ? '濒死，非致命失能' : (t.scale === 'hero') ? '阵亡' : '全军覆没'}` });

    checkCommanderLost(battle, t);
    for (const eid of [...t.engagedWith]) {
      const e = battle.byId(eid);
      e.engagedWith = e.engagedWith.filter((x) => x !== t.id);
    }
    t.engagedWith = [];
  }
}

/** 主指挥阵亡/溃逃：标记并施加指挥点惩罚（面板据此切换自动军令） */
export function checkCommanderLost(battle: MassBattle, u: Combatant): void {
  if (u.id !== battle.commanderId) return;
  const hostId = [...battle.attached].find(([, id]) => id === u.id)?.[0];
  battle.commanderLost = u.status !== 'ready' || !!hostId && battle.byId(hostId).status !== 'ready'; return;
}

export function moraleCheck(battle: MassBattle, u: Combatant, dc: number, cause: string): boolean {
  if (u.moraleLocked || hasTraitEffect(battle, u, 'immuneMorale')) {
    recordEvent(battle, { round: battle.round, kind: 'morale', participants: [u.id], text: `${u.name} 不溃——无视士气检定（${cause}）` });
    return false;
  }
  const flat = resolveStack(collectMods(u, {}, conditionMap(battle), [...auraModsFor(battle, u), ...fieldModsFor(u, battle.fieldTags, battle.traitRegistry)], battle.traitRegistry), 'morale', {}, { maxFlat: 100 }).flatTotal;
  const r = rollDice(`1d${displayNumber(battle.rules.morale.dieMax)}`, battle.rng);
  const total = r.total + Math.floor(Math.max(0, (u.morale ?? 0) + flat) / 10);
  if (total < dc) {
    u.status = 'routing';
    battle.routCounts.set(u.id, (battle.routCounts.get(u.id) ?? 0) + 1);
    // 溃逃折损：溃兵沿途散落，编制减员一成
    if (u.scale === 'company') u.hp = Math.max(1, Math.round(u.hp * 0.9));
    checkCommanderLost(battle, u);
    for (const eid of [...u.engagedWith]) {
      const e = battle.byId(eid);
      e.engagedWith = e.engagedWith.filter((x) => x !== u.id);
    }
    u.engagedWith = [];
    recordEvent(battle, { round: battle.round, kind: 'routing', participants: [u.id], text: `${u.name} 士气崩溃（${cause}）：d20[${r.kept.join(',')}]${flat ? (flat > 0 ? '+' : '') + flat : ''}=${total} < ${dc}，溃逃！` });
    return true;
  }
  recordEvent(battle, { round: battle.round, kind: 'morale', participants: [u.id], text: `${u.name} 顶住了（${cause}）：士气检定 ${total} ≥ ${dc}` });
  return false;
}

/** 恐惧/恐怖/统率光环对该单位的士气修正 */
function auraModsFor(battle: MassBattle, u: Combatant): import('../bonus.js').Modifier[] {
  return moraleProfile(battle.observationContext(), u, battle.traitRegistry).auraMods;
}

function hasTraitEffect(battle: MassBattle, u: Combatant, kind: string): boolean {
  for (const id of activeTraitIds(u)) {
    const t = getTrait(id, battle.traitRegistry);
    if (t?.effects.some((e) => e.kind === kind)) return true;
  }
  return false;
}
