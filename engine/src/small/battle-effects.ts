import { fallDamage, flightMaintenanceReason, isAirborne } from '../aerial.js';
import { applyWeaponConditions } from '../afflictions.js';
import { type BattleZone, settleZones, zoneEndText } from '../area-effects.js';
import { breakCharmOnDamage } from '../battle-control.js';
import { smallBattleResult } from '../battle-result.js';
import { casualtyXp } from '../casualty-xp.js';
import type { AttackResolution } from '../damage.js';
import { displayNumber } from '../display-number.js';
import { hasMemberHealth, memberHealth, memberHealthMax } from '../member-health.js';
import { revealUnit } from '../observation.js';
import { applyCombatDamage, settleWoundedOnDeath } from '../recovery.js';
import { tryRevive } from '../revival.js';
import type { BattleLogEntry, Combatant } from '../types.js';
import { recordEvent } from './battle-events.js';
import { exposedUnits, runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { unitHeight } from './height-map.js';
import { groundBlocked, intactStructure, isElevated, terrainExposure } from './layers.js';
import { canOccupy, cellLabel, gridDistance, reachableGridPaths } from './spatial.js';

export function landingOutcome(battle: SmallBattle, unit: Combatant, units = battle.combatants) {
  const field = battle.battlefield, origin = unit.pos!, grounded = { ...unit, airborne: false, elevation: undefined };
  const cell = field.tiles.map((_, n) => n).filter((n) => gridDistance(field, origin, n) <= 2 && canOccupy(field, units, grounded, n))
    .sort((a, b) => gridDistance(field, origin, a) - gridDistance(field, origin, b) || a - b)[0];
  return { fallDamage: fallDamage(unit), landingCell: cell, forcedExit: cell === undefined };
}

export function resolveFlightStates(battle: SmallBattle): void {
  const field = battle.battlefield;
  if (battle[runtime].hasPlatforms) battle.platforms.syncLayers();
  for (const unit of battle.combatants.filter(u => !u.ride && isAirborne(u))) {
    const reason = flightMaintenanceReason(unit, battle.conditions, battle); if (!reason) continue;
    const { landingCell: cell, fallDamage: damage } = landingOutcome(battle, unit);
    const alreadyDefeated = unit.status === 'dead' || unit.status === 'dying' || unit.hp <= 0;
    unit.airborne = false; delete unit.tacticalPose;
    if (alreadyDefeated) { if (cell !== undefined) unit.pos = cell; revealUnit(battle.observationContext(), unit); continue; }
    const hp = memberHealth(unit), members = unit.hp; applyCombatDamage(unit,damage*(hasMemberHealth(unit)?unit.formation!.memberHp:1),unit.hp,undefined,battle[runtime].casualtyRolls);
    const lostHealth = hp - memberHealth(unit), lostMembers = members - unit.hp;
    if (cell !== undefined) unit.pos = cell;
    if (lostHealth > 0) checkDeath(battle, unit, battle.combatants.find((u) => u.id === battle[runtime].flightCauses.get(unit.id)));
    if (cell === undefined && unit.hp > 0) unit.status = 'fled';
    revealUnit(battle.observationContext(), unit);
    recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unit.id], damage: {sourceId:battle[runtime].flightCauses.get(unit.id),targetId:unit.id,amount:lostHealth,cause:'坠落',...(hasMemberHealth(unit)?{unit:'life' as const,members:lostMembers}:{})}, text: `${unit.name} ${reason}，${cell === undefined ? '附近无落点，紧急迫降离场' : '迫降至' + cellLabel(field, cell)}，坠落损失${displayNumber(lostHealth)}${hasMemberHealth(unit)?'生命':''}` });
  }
  if (battle[runtime].hasPlatforms) battle.platforms.syncLayers();
  battle[runtime].flightCauses.clear();
}

/** Wall/bridge collapse and expiring movement traits cannot leave a unit in an impossible cell. */
export function resolveGroundStates(battle: SmallBattle, source?: Combatant): void {
  const field = battle.battlefield; if (!field.layerVersion) return;
  for (const unit of battle.combatants.filter(u => !u.ride && !isAirborne(u))) {
    if (isElevated(unit) && !intactStructure(field,unit.pos!)?.top && terrainExposure(field,unit.pos,{...unit,elevation:undefined})) {
      delete unit.elevation;
    }
    if (!groundBlocked(field, unit.pos!, unit)) continue;
    // 伤亡与已撤离单位不再结算落地伤害，但不能继续引用已经塌毁的平台。
    if (unit.hp <= 0 || !['ready', 'routing'].includes(unit.status)) { delete unit.elevation; continue; }
    const originalHeight=unitHeight(field,unit);
    const origin = unit.pos!, ground = { ...unit, elevation: undefined };
    // Rescue can traverse nearby water, never teleport through an intact wall, cliff or enemy.
    const rescue = { ...ground, traits: [...ground.traits, 'water-crossing'] };
    const candidates = reachableGridPaths(field, origin, 2, n => canOccupy(field, battle.combatants, rescue, n), () => 1, rescue)
      .filter(path => canOccupy(field, battle.combatants, ground, path.cells.at(-1)!)&&(field.spatialRulesVersion!==2||unitHeight(field,{...ground,pos:path.cells.at(-1)!})<=originalHeight))
      .sort((a, b) => a.cost - b.cost || a.cells.at(-1)! - b.cells.at(-1)!).map(path => path.cells.at(-1)!);
    const wasHigh = isElevated(unit); unit.elevation = undefined;
    if (candidates.length) unit.pos = candidates[0];
    else { unit.status = 'fled'; recordEvent(battle, { round: battle.round, kind: 'move', participants: [unit.id], text: unit.name + ' 失去立足点，无法就近落地，退出本次战斗' }); continue; }
    const drop=field.spatialRulesVersion===2?Math.max(1,originalHeight-unitHeight(field,unit)):1;
    const loss = applyCombatDamage(unit, Math.max(1, Math.round(memberHealth(unit) * (wasHigh ? Math.min(.4,.15*drop) : .1))), hasMemberHealth(unit) ? unit.hp : 1, undefined, battle[runtime].casualtyRolls);
    recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unit.id], text: `${unit.name} ${wasHigh ? '随结构塌落' : '落水撤向近岸'}至${cellLabel(field, unit.pos!)}，损失${displayNumber(loss)}生命` });
    checkDeath(battle, unit, source);
  }
}

function recordControlObjective(battle: SmallBattle, next: NonNullable<BattleLogEntry['objective']>): void {
  const previous = battle[runtime].controlReport;
  battle[runtime].controlReport = next;
  if (previous && previous.cell === next.cell && previous.side === next.side && previous.contested === next.contested && previous.progress === next.progress && previous.required === next.required) return;
  if (!previous && !next.side && !next.contested && !next.progress) return;
  const point = cellLabel(battle.battlefield, next.cell) + '目标点';
  const side = next.side === 'ally' ? '我方' : next.side === 'enemy' ? '敌方' : '第三方';
  const progress = `连续控制${next.progress}/${next.required}轮`;
  const text = next.contested ? `${point}发生争夺，${next.side ? '暂停计时，' + side + progress : '占领中断，进度重置为0/' + next.required + '轮'}`
    : next.side ? `${side}${previous?.contested ? '恢复控制' : previous?.side === next.side ? '控制' : '开始占领'}${point}，${progress}`
    : `${point}失去占领，进度重置为0/${next.required}轮`;
  recordEvent(battle, { round: battle.round, kind: 'objective', objective: next, text });
}

export function checkGridObjective(battle: SmallBattle, roundEnd: boolean): void {
  const goal = battle.battlefield.objective; if (!goal || battle.objectiveWinner) return;
  if (goal.kind === 'escape') {
    const unit = battle.combatants.find((u) => u.id === goal.unitId);
    if (unit?.status === 'ready' && !unit.ride?.stranded && !isAirborne(unit) && unit.pos === goal.cell) battle.objectiveWinner = unit.side === 'enemy' ? 'enemy' : 'ally';
    else if (goal.defenderWins && unit && (unit.status === 'dead' || unit.status === 'fled' || hasRescuableSurvivors(battle, unit) && unit.hp <= 0 || roundEnd && battle.round >= goal.limit)) {
      battle.objectiveWinner = unit.side === 'enemy' ? 'ally' : 'enemy';
    }
  } else if (goal.kind === 'control' && goal.cells && goal.attackingSide && battle.battlefield.layerVersion) {
    const occupants = exposedUnits(battle).filter(u => u.status === 'ready' && !isAirborne(u) && !isElevated(u) && goal.cells!.includes(u.pos!) && !u.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn));
    const attacker = goal.attackingSide ?? 'ally', hasAttacker = occupants.some(u => u.side === attacker), contested = occupants.some(u => u.side !== attacker);
    if (!hasAttacker) { battle.controlRounds = { ally: 0, enemy: 0, neutral: 0 }; battle.controlHold = undefined; }
    else {
      if (!battle.controlHold || battle.controlHold.side !== attacker) battle.controlHold = { side: attacker, sinceRound: battle.round };
      if (roundEnd && !contested && battle.round > battle.controlHold.sinceRound && battle.controlHold.lastCountedRound !== battle.round) {
        battle.controlRounds[attacker]++; battle.controlHold.lastCountedRound = battle.round;
        if (battle.controlRounds[attacker] >= goal.rounds) battle.objectiveWinner = attacker;
      }
    }
    recordControlObjective(battle, { cell: goal.cell, side: hasAttacker ? attacker : undefined, contested: hasAttacker && contested, progress: battle.controlRounds[attacker], required: goal.rounds });
  } else if (goal.kind === 'control') {
    const cells = goal.cells ?? [goal.cell];
    const eligible = exposedUnits(battle).filter(u=>u.status==='ready'&&!isAirborne(u)&&!isElevated(u)&&!u.conditions.some(c=>c.dur>0&&battle.conditions.get(c.id)?.skipTurn));
    const occupants = eligible.filter(u=>cells.includes(u.pos!));
    const sides = new Set(eligible.filter(u=>cells.some(p=>gridDistance(battle.battlefield,u.pos!,p)<=1)).map(u=>u.side));
    const owner = (['ally', 'enemy', 'neutral'] as const).find((side) => (!goal.attackingSide || goal.attackingSide === side)
      && occupants.some((u) => u.side === side) && sides.size === 1 && sides.has(side));
    if (!owner) { battle.controlRounds = { ally: 0, enemy: 0, neutral: 0 }; battle.controlHold = undefined; }
    else {
      if (battle.controlHold?.side !== owner) {
        battle.controlRounds = { ally: 0, enemy: 0, neutral: 0 }; battle.controlHold = { side: owner, sinceRound: battle.round };
      }
      // 占点当轮不足完整一轮；按全体单位轮末计一次，保存恢复不重置或补算。
      if (roundEnd && battle.round > battle.controlHold.sinceRound && battle.controlHold.lastCountedRound !== battle.round) {
        battle.controlRounds[owner]++; battle.controlHold.lastCountedRound = battle.round;
        if (battle.controlRounds[owner] >= goal.rounds) battle.objectiveWinner = owner;
      }
    }
    recordControlObjective(battle, { cell: goal.cell, side: owner, contested: occupants.length > 0 && sides.size > 1
      && (!goal.attackingSide || occupants.some(u => u.side === goal.attackingSide)), progress: owner ? battle.controlRounds[owner] : 0, required: goal.rounds });
  }
  if (roundEnd && battle.round >= goal.limit && !battle.objectiveWinner) battle.objectiveWinner = goal.kind === 'control' && goal.attackingSide
    ? goal.attackingSide === 'ally' ? 'enemy' : 'ally' : 'draw';
  if (battle.objectiveWinner) recordEvent(battle, { round: battle.round, kind: 'battle-end', text: smallBattleResult(battle) ?? `任务结束：${battle.objectiveWinner}` });
}

export function settleExposure(battle: SmallBattle): void {
  const field = battle.battlefield;
  if (!field.exposureRules) return;
  // Freeze exposure before resolving casualties: passengers ejected by this tick get until next round.
  const exposed = battle.combatants.map(unit => ({unit, hazard:terrainExposure(field,unit.pos,unit)}))
    .filter(({unit,hazard}) => hazard && unit.hp > 0 && (unit.status === 'ready' || unit.status === 'routing'));
  for (const {unit,hazard} of exposed) {
    const members = hasMemberHealth(unit) ? unit.hp : 1;
    const life = hasMemberHealth(unit) ? unit.formation!.memberHp : unit.base.hpMax;
    const lost = applyCombatDamage(unit, Math.max(1,Math.ceil(life / 10)) * members, members, undefined, battle[runtime].casualtyRolls);
    recordEvent(battle, {round:battle.round, kind:'condition', participants:[unit.id], damage:{targetId:unit.id,amount:lost,cause:hazard!,
      ...(hasMemberHealth(unit) ? {unit:'life' as const,members:members-unit.hp} : {})}, text:unit.name+' '+hazard+'，损失'+displayNumber(lost)+'生命'});
    checkDeath(battle, unit);
  }
}

/** 死亡与经验入账 */
export function settleAreaEffects(battle: SmallBattle, boundary=false): void {
  resolveGroundStates(battle);
  if (battle[runtime].hasPlatforms) {
    for (const carrier of battle.combatants) if (carrier.platform) battle.platforms.reconcile(carrier);
    battle.platforms.syncLayers();
  }
  const expired: BattleZone[] = [];
  for (const result of settleZones(battle.observationContext(),battle.round,boundary,battle.rng, zone => expired.push(zone), battle[runtime].casualtyRolls)) {
    breakCharmOnDamage(battle.combatants, result.target, result.source, result.damage);
    if(result.control&&result.source)battle[runtime].flightCauses.set(result.target.id,result.source.id);
    recordEvent(battle, {round:battle.round,kind:'condition',participants:[result.target.id,...(result.source?[result.source.id]:[])],text:result.text});
    checkDeath(battle, result.target,result.source); checkInjury(battle, result.target,result.damage);
  }
  for (const zone of expired) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [zone.ownerId], text: zoneEndText(zone, battle.battlefield) });
}

export function hasRescuableSurvivors(battle: SmallBattle, unit: Combatant): boolean {
  return !!unit.recoverableWounded && !!battle[runtime].casualtyRolls?.retainsWounded(unit);
}

export function checkDeath(battle: SmallBattle, unit: Combatant, killer?: Combatant, blast = false): void {
  blast = battle[runtime].explosiveLoss.delete(unit) || blast;
  {
    const earned=casualtyXp(unit,battle.xpMinimum,true);
    if(unit.side==='enemy'||unit.side==='neutral'&&killer?.side==='ally')battle.xpGained+=earned;
    const owner=killer?.summonerId??killer?.transportOrigin??killer?.id;
    if(owner&&earned&&killer?.side!==unit.side) {
      battle.xpByUnit.set(owner,(battle.xpByUnit.get(owner)??0)+earned);
    }
  }
  const revival = tryRevive(unit);
  if (revival) {
    recordEvent(battle, { round: battle.round, kind: 'condition', participants: [unit.id], text: revival });
    return;
  }
  if (battle[runtime].hasPlatforms) battle.platforms.reconcile(unit,blast,killer);
  const survivors = hasRescuableSurvivors(battle, unit);
  if (unit.hp > 0 || unit.status === 'dead' || (battle.nonLethal || survivors) && unit.status === 'dying') return;
  battle.defeatedIds.add(unit.id);
  unit.status = battle.nonLethal || survivors ? 'dying' : 'dead';
  settleWoundedOnDeath(unit);
  recordEvent(battle, {
    round: battle.round,
    kind: 'death',
    participants: [unit.id, ...(killer ? [killer.id] : [])], text: `${unit.name} ${battle.nonLethal ? '濒死，非致命失能' : survivors ? '失去战斗力，可救伤兵' + unit.recoverableWounded + '人' : unit.scale === 'hero' ? '阵亡' : '被击败'}${killer ? `（${killer.name}）` : ''}`,
  });

  checkGridObjective(battle, false);
}

/** 单发重击判定：单击伤害 ≥ maxHP×规则包阈值 → 挂「重伤」（攻-2/速-1，3回合）。
 *  濒死/已重伤不重复挂；持续伤害不触发（只认单次命中）。 */
export function checkInjury(battle: SmallBattle, target: Combatant, dmg: number): void {
  if (target.status !== 'ready' || dmg <= 0) return;
  if (target.conditions.some((c) => c.id === 'wounded')) return;
  const threshold = Math.ceil(memberHealthMax(target) * (battle.rules.injuryThreshold ?? 0.4));
  if (dmg >= threshold) {
    target.conditions.push({ id: 'wounded', dur: 3 });
    recordEvent(battle, {
      round: battle.round,
      kind: 'condition',
      participants: [target.id], text: `${target.name} 被重创，陷入【重伤】`,
    });
  }
}

export function applyOnHitTraits(battle: SmallBattle, attacker: Combatant, target: Combatant, result?: AttackResolution): void {
  applyWeaponConditions(target, result?.onHitConditions);
  if (result?.onHitConditions?.some((c) => battle.conditions.get(c.id)?.skipTurn || battle.conditions.get(c.id)?.preventMove)) battle[runtime].flightCauses.set(target.id, attacker.id);
  return;
}
