import { isAirborne, sameLayer } from '../aerial.js';
import { areaTargets } from '../area-effects.js';
import { isSprayer, noteArmsFire, spendSprayerFuel } from '../arms.js';
import { breakCharmOnDamage, controlPolicy } from '../battle-control.js';
import { type AttackOpts, type AttackResolution, resolveAttack } from '../damage.js';
import { displayNumber } from '../display-number.js';
import { allocateVolley, availableCopies, batchWeapons, isVolleyMode, startBatchReload, volleyLabels, weaponModeFor } from '../equipment-batches.js';
import { hasteAttackScale } from '../haste.js';
import { isRangedWeapon, weaponReloadKey, weaponReloadTurns } from '../loadout.js';
import { hasMemberHealth } from '../member-health.js';
import { concealedUnit, revealUnit } from '../observation.js';
import { straightGridPath } from '../phase2-traits.js';
import { lifestealRecovery } from '../recovery.js';
import { sprayerFear, sprayerTank } from '../sprayer.js';
import { addTacticalEffort } from '../tactics.js';
import type { BattleLogEntry, Combatant } from '../types.js';
import { hasVehicleSize } from '../vehicle-size.js';
import { tbWeaponShortName } from '../weapon-name.js';
import { nonSkillActionAvailable, spendAction, usingHaste } from './action-cost.js';
import {
  type WeaponContext, attackModifiers, batteryPriority, canVolley, chargePath, environmentContext,
  volleyFrontage, weaponContext,
} from './attack-context.js';
import { applyOnHitTraits, checkDeath, checkInjury, resolveFlightStates } from './battle-effects.js';
import { recordEvent } from './battle-events.js';
import { conditionMap, exposedUnits, runtime } from './battle-runtime.js';
import type { SmallAttackOpts, SmallBattle } from './battle.js';
import { reportsHeights, unitHeight } from './height-map.js';

export function resolveAttackWithEnvironment(battle: SmallBattle, opts: AttackOpts) {
  // 偷袭看出手前是否仍在潜伏，出手即暴露。
  const ambush = concealedUnit(battle.observationContext(), battle.byId(opts.attacker.id));
  if (!(ambush && (opts.weaponOverride ?? opts.attacker.weapon)?.recipe?.mechanism === 'crossbow')) revealUnit(battle.observationContext(), battle.byId(opts.attacker.id));
  const result = resolveAttack(environmentContext(battle, { ...opts, ambush, casualtyRolls: battle[runtime].casualtyRolls } as AttackOpts)), field = battle.battlefield;
  const weapon = opts.weaponOverride ?? opts.attacker.weapon;
  if (opts.defender.platform?.kind === 'transport' && result.hpAfter < result.hpBefore &&
      (result.ammunition === 'he' || (result.splashDamage ?? 0) > 0 || ((!opts.abilityDamage || opts.abilityDamage.weaponBased) && ['rocket','demolition'].includes(weapon?.recipe?.mechanism ?? '')))) battle[runtime].explosiveLoss.add(opts.defender);
  if (!opts.abilityDamage || opts.abilityDamage.weaponBased) noteArmsFire(battle.byId(opts.attacker.id), opts.weaponOverride ?? opts.attacker.weapon);
  breakCharmOnDamage(battle.combatants, opts.defender, opts.attacker, result.hpBefore - result.hpAfter);
  if (reportsHeights(field) && opts.attacker.pos !== undefined && opts.defender.pos !== undefined && !isAirborne(opts.attacker) && !isAirborne(opts.defender))
    Object.assign(result, { attackerHeight: unitHeight(field, opts.attacker), defenderHeight: unitHeight(field, opts.defender) });
  if ((result.finalDamage > 0)) revealUnit(battle.observationContext(), battle.byId(opts.defender.id));
  if (result.hit) applyLifesteal(battle, battle.byId(opts.attacker.id), opts.defender, result.hpBefore - result.hpAfter);
  if (result.spray && result.hpBefore > result.hpAfter) { const fear = sprayerFear(battle.observationContext(), opts.defender, result.spray, opts.attacker.id, battle.rng); if (fear) result.text += '；' + fear; }
  if (result.hit && result.crit && !opts.autoHit) { const tank = ruptureTank(battle, opts.defender, battle.byId(opts.attacker.id)); if (tank) result.text += '；' + tank; }
  return result;
}

/** R16 喷射扇形：主目标在前，按扇形几何取同阵营单位，最多6个；烟幕不阻挡波及。 */
export function sprayVictims(battle: SmallBattle, attacker: Combatant, target: Combatant, units = exposedUnits(battle)): Combatant[] {
  const cone = { area: { shape: 'cone', radius: 2, maxTargets: 6 } } as Combatant['abilities'][number];
  return areaTargets({ ...battle.observationContext(), units }, attacker, target, cone, u => u.id !== attacker.id && sameLayer(u, target));
}

export function sprays(weapon?: Combatant['weapon']): boolean { return isSprayer(weapon); }

/** R16 油箱爆炸：英雄对自己和1格内所有单位（含友军）结算一次本武器伤害，燃料清零；编队对自身另外波及3个名额，燃料−1。 */
function ruptureTank(battle: SmallBattle, holder: Combatant, cause: Combatant): string | undefined {
  const tank = sprayerTank(holder, battle.round); if (!tank) return undefined;
  holder.tankRupturedRound = battle.round;
  spendSprayerFuel(holder, tank, holder.scale === 'hero' ? Infinity : 1);
  const victims = holder.scale === 'hero' ? exposedUnits(battle).filter(u => u.hp > 0 && ['ready', 'dying', 'routing'].includes(u.status) && sameLayer(u, holder) && battle.dist(u, holder) <= 1) : [holder];
  const texts = [holder.name + '的燃料罐被击穿爆炸'];
  for (const victim of victims) {
    const blast = resolveAttack(environmentContext(battle, { casualtyRolls: battle[runtime].casualtyRolls, attacker: holder, defender: victim, weaponOverride: tank, ranged: true, autoHit: true, ...(holder.scale === 'hero' ? {} : { participants: 3 }),
      rng: battle.rng, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry }));
    texts.push(blast.text); checkDeath(battle, victim, cause,true);
  }
  return texts.join('；');
}

function applyLifesteal(battle: SmallBattle, attacker: Combatant, target: Combatant, lifeDamage: number): void {
  const restored = lifestealRecovery(attacker, target, lifeDamage, battle.round);
  if (restored) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [attacker.id], text: `${attacker.name} 吸血，回复${displayNumber(restored)}${hasMemberHealth(attacker) || attacker.scale === 'hero' ? '生命' : '名可救伤兵'}` });
}

export function executeAttack(battle: SmallBattle, attackerId: string, targetId: string, opts: SmallAttackOpts = {}): AttackResolution {
  const attacker = battle.byId(attackerId);
  const target = battle.byId(targetId);
  if (controlPolicy(attacker) === 'charmed' && !battle[runtime].controlledExecution.has(attackerId)) throw Error('魅惑期间由受约束AI行动');
  if (!opts.bypassTurn && battle[runtime].started && !battle.isTurnOf(attackerId)) {
    throw new Error(`现在不是 ${attacker.name} 的回合`);
  }
  if (attacker.status !== 'ready') throw new Error(`${attacker.name} 无法行动（${attacker.status}）`);
  if (!opts.bypassTurn && !nonSkillActionAvailable(battle, attackerId)) throw new Error('本回合主行动已使用');

  const hasteAction = !opts.bypassTurn && usingHaste(battle, attackerId);
  const hasteScale = hasteAction ? hasteAttackScale(attacker) : 1;

  const volley = isVolleyMode(opts.weaponMode) ? opts.weaponMode : undefined;
  const frontages = new Map<boolean,number>();
  const groups = volley && !opts.charge && canVolley(attacker) ? allocateVolley(batchWeapons(attacker)
    .flatMap(w => {
      const ranged = isRangedWeapon(w), mode = weaponModeFor(attacker,w);
      if (volley !== 'volley:all' && ranged !== (volley === 'volley:ranged')) return [];
      const copies = availableCopies(attacker,w.id);
      if (!Number.isFinite(copies) || copies <= 0) return [];
      const context = weaponContext(battle, attacker,target,{...opts,weaponMode:mode});
      if (context.reason) return [];
      if (!frontages.has(ranged)) frontages.set(ranged,volleyFrontage(battle, attacker,target,ranged));
      return [{mode,ranged,context,copies,frontage:frontages.get(ranged)!,priority:batteryPriority(battle, attacker,target,w)}];
    }),volley) : [];
  if (volley && !groups.length) throw Error('没有可协同攻击此目标的武器');
  const context = groups[0]?.weapon.context ?? weaponContext(battle, attacker, target, opts);
  if (context.reason) throw new Error(context.reason);
  delete attacker.tacticalPose;
  if ((attacker.rulesVersion === 'v2') && !opts.bypassTurn) addTacticalEffort(attacker, opts.charge ? 2 : 1);
  if (opts.charge) {
    delete attacker.chargeInterrupted;
    const path = chargePath(battle, attacker, target)!;
    opts = { ...opts, chargeDistance: path.cells.length-1, chargeStraight: straightGridPath(path.cells, battle.battlefield.width) };
    battle.moveTo(attacker.id, path.cells.at(-1)!, true);
    if (attacker.status !== 'ready' || battle.dist(attacker, target) > 1 || attacker.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn)) {
      spendAction(battle, attacker.id, hasteAction);
      return { attackerId: attacker.id, defenderId: target.id, attackerName: attacker.name, defenderName: target.name,
        hit: false, crit: false, netAtk: 0, targetDef: target.base.def, atkDetail: '', drPercent: 0, baseAfterDR: 0, apTotal: 0,
        dmgMult: 1, wardMult: 1, finalDamage: 0, hpBefore: target.hp, hpAfter: target.hp, defenderStatus: target.status, text: '冲锋途中被反应中断，未发生攻击' };
    }
  }
  if (!volley && context.landing && isAirborne(attacker)) battle.changeFlight(attacker.id, false, true);
  let result: AttackResolution;
  if (volley) {
    const results: AttackResolution[] = [], used = new Set<string>();
    const finishing = target.status === 'dying', action = battle.log.length;
    for (const group of groups) {
      if (results.length && (attacker.status !== 'ready' || ['dead','fled'].includes(target.status) || !finishing && target.status === 'dying')) break;
      const shotOpts = {...opts,weaponMode:group.weapon.mode};
      const live = results.length ? weaponContext(battle, attacker,target,shotOpts) : group.weapon.context;
      if (live.reason) continue;
      if (live.landing && isAirborne(attacker)) battle.changeFlight(attacker.id,false,true);
      const weapon = live.weapon!.name;
      results.push(fireWeapon(battle, attacker,target,live,shotOpts,hasteScale,group.count,{action,mode:volley,weapon}));
      used.add(weapon);
    }
    const summary = sumShots(attacker,target,results);
    result = {...summary,text:`［${volleyLabels[volley]}·${[...used].join('、')}］${summary.text}`,
      participants:results.reduce((sum,shot) => sum + (shot.participants ?? 0),0)};
  } else result = fireWeapon(battle, attacker,target,context,opts,hasteScale);
  if (!opts.bypassTurn) spendAction(battle, attackerId,hasteAction);
  return result;
}

function fireWeapon(battle: SmallBattle, attacker: Combatant, target: Combatant, context: WeaponContext, opts: SmallAttackOpts,
  hasteScale: number, operatorLimit?: number, volley?: BattleLogEntry['volley']): AttackResolution {
  const activeWeapon = context.weapon;
  const rangedAttack = context.ranged;

  // 多段攻击（速射武器 attacks>1）：逐段独立命中与结算，目标失去战斗力即止
  // （濒死可被补刀终结，转 dead 后停手）；多段数随实际使用的武器
  const times = Math.max(1, activeWeapon?.attacks ?? 1);
  const shots: AttackResolution[] = [];
  // R16 喷射武器一次覆盖扇形内各目标，逐个判定命中；其余武器只打主目标。
  const victims = sprays(activeWeapon) ? sprayVictims(battle, attacker, target) : [target];
  for (const victim of victims) {
    for (let i = 0; i < times; i++) {
      if (victim.status !== 'ready' && victim.status !== 'dying' && victim.status !== 'routing') break;
      if (i > 0 && weaponContext(battle, attacker, victim, { ...opts, charge: false }).reason) break;
      const { extraMods, defenderMods, participants } = attackModifiers(battle, attacker, victim, context, opts);
      const res = resolveAttackWithEnvironment(battle, {
        attacker,
        defender: victim,
        participants, operatorLimit,
        actionDamageScale: hasteScale,
        rng: battle.rng,
        rules: battle.rules,
        conditionDefs: conditionMap(battle),
        traitRegistry: battle.traitRegistry,
        extraMods,
        defenderMods,
        charge: opts.charge, chargeStraight: opts.chargeStraight, chargeDistance: opts.chargeDistance,
        ranged: rangedAttack,
        weaponOverride: context.weapon?.id !== attacker.weapon?.id ? batchWeapons(attacker).find(w=>w.id===context.weapon?.id) : undefined,
        advantage: opts.advantage,
      });
      shots.push(res);
      // 冲锋贴身：无论命中与否都冲至目标坐标

      // 命中特效特质（毒击等）
      if (res.hit) {
        applyOnHitTraits(battle, attacker, victim, res);
      }
      const counted = (attacker.scale==='company' || hasVehicleSize(attacker.body)) && attacker.equipmentBatches?.some(b=>b.id===activeWeapon?.id);
      const wpnShort = activeWeapon ? (volley ? volleyLabels[volley.mode]+'·'+volley.weapon : tbWeaponShortName(activeWeapon))+(counted && res.participants ? ' ×'+Math.ceil(res.participants) : '') : '';
      const prefix = wpnShort ? (times > 1 ? `［${wpnShort}·${i + 1}/${times}］` : `［${wpnShort}］`) : (times > 1 ? `［${i + 1}/${times}］` : '');
      recordEvent(battle, { round: battle.round, kind: 'attack', text: prefix + res.text, resolution: res, ...(volley ? {volley} : {}) });
      checkDeath(battle, victim, attacker);
      checkInjury(battle, victim, res.finalDamage); resolveFlightStates(battle);
    }
  }
  if (sprays(activeWeapon)) spendSprayerFuel(attacker, activeWeapon);

  // 发射后进入装填（+1 缓冲：抵消本回合结束后的首次递减，reload=1 即隔回合发射）；
  // 只写入实际发射的武器槽，另一槽的计时保持独立。
  const reload = weaponReloadTurns(activeWeapon);
  resolveFlightStates(battle);
  if (reload > 0 && rangedAttack && !startBatchReload(attacker,activeWeapon,Math.max(0,...shots.map(r=>r.participants ?? 1)),reload+1)) battle.reloadCd.set(weaponReloadKey(attacker, activeWeapon), reload + 1);
  if (victims.length > 1) return shots[0]!;
  return sumShots(attacker,target,shots);
}

function sumShots(attacker: Combatant, target: Combatant, shots: AttackResolution[]): AttackResolution {
  const last = shots.at(-1)!;
  if (shots.length < 2) return last;
  const first = shots[0]!, total = shots.reduce((sum,r)=>sum+r.finalDamage,0);
  return { ...last!, hit: shots.some(r=>r.hit), crit: shots.some(r=>r.crit), hpBefore: first.hpBefore, hpAfter: last!.hpAfter,
    membersBefore: first.membersBefore, membersAfter: last!.membersAfter, defenderStatus: target.status, finalDamage: total,
    directDamage: shots.reduce((s,r)=>s+(r.directDamage??0),0), splashDamage: shots.reduce((s,r)=>s+(r.splashDamage??0),0),
    barrierAbsorbed: shots.reduce((s,r)=>s+(r.barrierAbsorbed??0),0), packetCount: shots.reduce((s,r)=>s+(r.packetCount??1),0),packetHits:shots.reduce((s,r)=>s+(r.packetHits??Number(r.hit)),0),packetRolls:shots.flatMap(r=>r.packetRolls??[{hit:r.hit,crit:r.crit,damage:r.finalDamage}]),
    text: `${attacker.name}→${target.name}：${shots.length}发合计伤害${displayNumber(total)}${first.membersBefore!==undefined&&last!.membersAfter!==undefined?`，减员${first.membersBefore-last!.membersAfter}，余员${last!.membersAfter}`:''}` };
}
