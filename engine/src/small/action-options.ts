import {
  type ActionOption, abilityHeightReach, abilityRangeDistance, abilityUsabilityReason, fallbackAbilityRange,
  weaponRangeSpec,
} from '../actions.js';
import { rangedTargetDistance } from '../aerial.js';
import { canAnchorArea, zoneTarget } from '../area-effects.js';
import { attackHostile, combatHostile, controlPolicy } from '../battle-control.js';
import { healingYield } from '../combat-model.js';
import { isRangedCapable } from '../damage.js';
import { diceAvg } from '../data/weapons.js';
import {
  type WeaponMode, allocateVolley, availableCopies, batchWeapons, optionWeaponMode, readyCopies,
  volleyLabels, volleyModes, weaponForMode, weaponModeFor,
} from '../equipment-batches.js';
import { hasteAttackScale } from '../haste.js';
import { quickItemAction } from '../items.js';
import { isRangedWeapon, steadyMovingShot } from '../loadout.js';
import { MEMBER_HEALTH_MODEL, memberHealth } from '../member-health.js';
import { moraleChangePreview } from '../morale.js';
import { straightGridPath } from '../phase2-traits.js';
import { recoveryCapacity } from '../recovery.js';
import { abilityCost } from '../resources.js';
import { areaSkillEffectLines, skillEffectLines } from '../skill-effects.js';
import { movementOnlySkill } from '../skill-movement.js';
import type { Combatant } from '../types.js';
import { usingHaste } from './action-cost.js';
import {
  type WeaponContext, attackModifiers, batteryPriority, canVolley, chargePath, previewAttackWithEnvironment,
  skillAttackOptions, volleyFrontage, weaponContext,
} from './attack-context.js';
import { sprayVictims, sprays } from './attack.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { moveReason } from './battlefield-movement.js';
import { abilityFlightPreview } from './flight.js';
import { heightReach } from './height-map.js';
import { gridAbility } from './skill-range.js';
import { abilityDamageTargets, skillLandingCells, skillTargetReason, summonReason } from './skill-targets.js';
import { reportPlaceLabel, retreatCells } from './spatial.js';
import { gridWeapon } from './weapon-range.js';

function volleyOptions(battle: SmallBattle, actor: Combatant, weaponFoes: Combatant[], options: ActionOption[], previews: boolean): ActionOption[] {
  const groups: ActionOption[] = [];
  const singles = options.filter(o => o.kind === 'weapon').flatMap(option => {
    const weapon = weaponForMode(actor,optionWeaponMode(option.id));
    const copies = availableCopies(actor,weapon?.id);
    return weapon && Number.isFinite(copies) && copies > 0 ? [{option,weapon,copies,ranged:isRangedWeapon(weapon)}] : [];
  });
  const byMode = new Map<keyof typeof volleyLabels,NonNullable<ActionOption['targets']>>();
  for (const [index,target] of weaponFoes.entries()) {
    const ready = singles.filter(row => row.option.targets?.[index]?.enabled);
    if (ready.length < 2) continue;
    const widths = new Map<boolean,number>();
    const rows = ready.map(row => {
      if (!widths.has(row.ranged)) widths.set(row.ranged,volleyFrontage(battle, actor,target,row.ranged));
      return {...row,frontage:widths.get(row.ranged)!,priority:batteryPriority(battle, actor,target,row.weapon)};
    });
    const estimates = new Map<string,NonNullable<ActionOption['preview']>>();
    const attacking = actor.tacticalPose ? {...actor,tacticalPose:undefined} : actor;
    for (const mode of volleyModes) {
      const shares = allocateVolley(rows,mode);
      if (!shares.length) continue;
      const effects = shares.map(({weapon,count}) => weapon.weapon.name + ' ×' + count);
      const preview: NonNullable<ActionOption['preview']> = {effects};
      if (previews) {
        let miss = 1, expected = 0;
        for (const {weapon:row,count} of shares) {
          const key = row.option.id + '/' + count;
          let part = estimates.get(key);
          if (!part && attacking === actor && count >= Math.min(row.copies,row.frontage)) {
            part = row.option.targets![index]!.preview;
          }
          if (!part) {
            const context = weaponContext(battle, actor,target,{weaponMode:optionWeaponMode(row.option.id)});
            const arrival = context.landing ? {...attacking,airborne:false} : attacking;
            part = weaponTargetPreview(battle, arrival,target,context,count);
            estimates.set(key,part);
          }
          miss *= 1 - Math.min(1,part.anyHitChance ?? part.hitChance!);
          expected += part.expectedDamage!;
        }
        const chance = 1 - miss;
        const damageOnHit = chance > 0 ? Math.min(memberHealth(target),expected / chance) : 0;
        Object.assign(preview,{anyHitChance:chance,damageOnHit,expectedDamage:chance * damageOnHit,damageModel:'member-health'});
      }
      const targets = byMode.get(mode) ?? [];
      targets.push({targetId:target.id,enabled:true,distance:battle.dist(actor,target),preview});
      byMode.set(mode,targets);
    }
  }
  for (const mode of volleyModes) {
    const targets = byMode.get(mode);
    if (targets) groups.push({id:mode,kind:'weapon',label:volleyLabels[mode],enabled:true,targets});
  }
  return groups;
}

function weaponTargetPreview(battle: SmallBattle, actor: Combatant, target: Combatant, context: WeaponContext, operatorLimit?: number) {
  return previewAttackWithEnvironment(battle, { attacker:actor, defender:target, rules:battle.rules,
    conditionDefs:conditionMap(battle), traitRegistry:battle.traitRegistry, weaponOverride:context.weapon,
    ranged:context.ranged, actionDamageScale:usingHaste(battle, actor.id) ? hasteAttackScale(actor) : 1,
    ...attackModifiers(battle, actor,target,context), operatorLimit });
}

/** 当前公开属性下的无随机数攻击预览；实际结算仍走 resolveAttack。 */
function weaponPreview(battle: SmallBattle, actor: Combatant, target: Combatant, context: WeaponContext): NonNullable<ActionOption['preview']> {
  const arrival = context.landing ? { ...actor, airborne: false } : actor;
  const preview = (defender: Combatant) => weaponTargetPreview(battle, arrival,defender,context);
  // R16 喷射：列出扇形内各目标及各自的预览。
  const cone = sprays(context.weapon) ? sprayVictims(battle, arrival, target, battle.visibleCombatants(actor.side)) : [];
  return { ...preview(target), ...(context.landing ? { movementCost: 1, lands: true } : {}),
    ...(cone.length > 1 ? { areaTargets: cone.map(u => u.name), areaTargetIds: cone.map(u => u.id), areaPreviews: cone.map(u => ({ targetId: u.id, ...preview(u) })) } : {}) };
}

export function buildActionOptions(battle: SmallBattle, actorId: string, previews: boolean): ActionOption[] {
  const actor = battle.byId(actorId);
  const economy = battle.getTurnEconomy(actorId);
  const actorReason = battle.platforms.sheltered(actor) ? '乘员在封闭载具内' : controlPolicy(actor)==='charmed' && !battle[runtime].controlledExecution.has(actorId) ? '魅惑期间由受约束AI行动' : actor.status !== 'ready'
    ? actor.name + ' 无法行动（' + actor.status + '）'
    : battle[runtime].started && !battle.isTurnOf(actorId)
      ? '现在不是 ' + actor.name + ' 的回合'
      : undefined;
  const foes = battle.visibleCombatants(actor.side).filter((c) => combatHostile(c, actor, battle.combatants) && c.status !== 'dead' && c.status !== 'fled');
  const weaponFoes = battle.visibleCombatants(actor.side).filter(c => attackHostile(actor,c,battle.combatants) && !['dead','fled'].includes(c.status));
  const weaponTargets = (mode: WeaponMode) => weaponFoes.map((target) => {
    const context = weaponContext(battle, actor, target, { weaponMode: mode });
    const reason = actorReason ?? (!economy.actionAvailable ? '本回合主行动已使用' : undefined) ?? context.reason;
    return {
      targetId: target.id,
      enabled: !reason,
      ...(reason ? { reason } : {}),
      distance: battle.dist(actor, target),
      rangeDistance: context.ranged ? rangedTargetDistance(actor, target, battle.dist(actor, target)) : battle.dist(actor, target),
      ...(context.ranged && heightReach(battle.battlefield, actor, target) ? { heightReach: heightReach(battle.battlefield, actor, target) } : {}),
      ...(previews && !context.reason ? { preview: weaponPreview(battle, actor, target, context) } : {}),
    };
  });
  const attackTargets = weaponTargets('primary');
  const sidearmTargets = actor.sidearm ? weaponTargets('sidearm') : [];
  const chargeTargets = foes.map((target) => {
    const context = weaponContext(battle, actor, target, { charge: true });
    const reason = actorReason
      ?? (!economy.actionAvailable ? '本回合主行动已使用' : undefined)
      ?? (!economy.moveAvailable ? '本回合移动额度已使用' : undefined)
      ?? context.reason;
    const path = previews && !reason ? chargePath(battle, actor, target) : undefined;
    const arrival = path ? { ...actor, pos: path.cells.at(-1)!, ...(context.landing ? { airborne: false } : {}) } : actor;
    const preview = previews && !reason ? previewAttackWithEnvironment(battle, { attacker: arrival, defender: target, rules: battle.rules,
      conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, weaponOverride: context.weapon, ranged: false, charge: true, actionDamageScale: usingHaste(battle, actorId) ? hasteAttackScale(actor) : 1,
      ...attackModifiers(battle, arrival, target, context, { charge: true, ...({chargeDistance:path ? path.cells.length-1 : battle.dist(actor,target), chargeStraight:path ? straightGridPath(path.cells,battle.battlefield.width) : true}) }) }) : undefined;
    return { targetId: target.id, enabled: !reason, ...(reason ? { reason } : {}), distance: battle.dist(actor, target), ...(preview ? { preview: { ...preview, movementCost: (path?.cost ?? 0) + Number(!!context.landing), lands: context.landing } } : {}) };
  });
  const label = (weapon?: Combatant['weapon']) => {
    const batch = actor.equipmentBatches?.find(b=>b.id===weapon?.id);
    return batch && weapon ? weapon.name+' · 可用 '+availableCopies(actor,batch.id)+'／持有 '+batch.qty+(batch.reloading?.some(r=>r.count) ? ' · 就绪 '+readyCopies(actor,batch)+'，装填 '+batch.reloading.reduce((sum,r)=>sum+r.count,0) : '') : weapon?.name ?? '武器攻击';
  };
  const options: ActionOption[] = [
    {
      id: 'weapon', kind: 'weapon', label: label(actor.weapon),
      enabled: attackTargets.some((target) => target.enabled),
      ...(!attackTargets.some((target) => target.enabled) ? { reason: attackTargets[0]?.reason ?? actorReason ?? '没有合法目标' } : {}),
      targets: attackTargets,
      range: weaponRangeSpec(gridWeapon(actor.weapon, battle.rules.combatModel === MEMBER_HEALTH_MODEL, battle.rules.armsModel), isRangedCapable(actor)),
      preview: {
        ...(battle.movedThisTurn.has(actor.id) && isRangedCapable(actor) && !(actor.rulesVersion === 'v2' && steadyMovingShot(actor, actor.weapon)) ? { movePenalty: -2 } : {}),
      },
    },
    ...(actor.sidearm ? [{
      id: 'weapon:sidearm', kind: 'weapon' as const, label: label(actor.sidearm),
      enabled: sidearmTargets.some((target) => target.enabled),
      ...(!sidearmTargets.some((target) => target.enabled) ? { reason: sidearmTargets[0]?.reason ?? actorReason ?? '没有合法目标' } : {}),
      targets: sidearmTargets,
      range: weaponRangeSpec(gridWeapon(actor.sidearm, battle.rules.combatModel === MEMBER_HEALTH_MODEL, battle.rules.armsModel), isRangedWeapon(actor.sidearm)),
    }] : []),
    {
      id: 'charge', kind: 'charge', label: '冲锋',
      enabled: chargeTargets.some((target) => target.enabled),
      ...(!chargeTargets.some((target) => target.enabled) ? { reason: chargeTargets[0]?.reason ?? actorReason ?? '没有合法目标' } : {}),
      targets: chargeTargets,
    },
  ];
  for (const weapon of actor.equipmentBatches ? batchWeapons(actor) : []) {
    const mode = weaponModeFor(actor,weapon);
    if (!mode.startsWith('batch:')) continue;
    const targets = weaponTargets(mode);
    options.push({id:mode,kind:'weapon',label:label(weapon),enabled:targets.some(t=>t.enabled),targets,
      range:weaponRangeSpec(gridWeapon(weapon,battle.rules.combatModel === MEMBER_HEALTH_MODEL,battle.rules.armsModel),isRangedWeapon(weapon))});
  }
  if (canVolley(actor)) options.push(...volleyOptions(battle, actor,weaponFoes,options,previews));
  for (const listedAbility of actor.abilities) {
    const ability = listedAbility;
    const usability = abilityUsabilityReason(actor, ability) ?? summonReason(battle, actor, ability);
    const candidates = ability.target === 'enemy'
      ? foes
      : ability.target === 'ally'
        ? battle.combatants.filter((c) => !combatHostile(c, actor, battle.combatants) && c.status !== 'dead' && c.status !== 'fled')
        : ability.target === 'self'
          ? [actor]
          : movementOnlySkill(ability) ? (() => { const context = battle.observationContext(); return skillLandingCells(battle, actor, ability).flatMap((cell) => { const at = zoneTarget(context, actor, 'cell:' + cell); return at ? [at] : []; }); })()
          : ability.effects.some(e=>e.op==='zone') ? (() => { const context=battle.observationContext(), view=battle.visibleCells(actor.side); return battle.battlefield.tiles.flatMap((_tile,cell)=>{ const at=view[cell]&&zoneTarget(context,actor,'cell:'+cell); return at?[at]:[]; }); })() : [];
    const targets = candidates.map((target) => {
      // V15 编队用道具按件数折算；预览与实际使用同一份派生行动。
      const itemUse = battle.itemUse(actor, listedAbility, target), ability = itemUse.ability;
      const targetReason = skillTargetReason(battle, actor, ability, target);
      const reason = actorReason ?? (quickItemAction(actor, ability) ? !economy.actionAvailable ? '本回合行动已使用' : undefined : battle.hasteSelected.has(actorId) ? ability.itemSourceId ? '加速动作只能使用喝、敷类道具' : '加速动作不能使用技能' : battle.actedThisTurn.has(actorId) ? '本回合主行动已使用' : undefined) ?? usability ?? targetReason ?? itemUse.reason;
      if (!previews) return { targetId: target.id, enabled: !reason, ...(reason ? {reason} : {}) };
      const damage = ability.effects.find((e) => e.op === 'damage');
      const healing = ability.effects.find((e) => e.op === 'heal');
      const moraleEffect = ability.effects.find((e) => e.op === 'morale');
      const landing = !reason ? abilityFlightPreview(battle, actor, target, ability) : undefined;
      // 带突进/闪现的技能从落点出手：预览、范围与描述都按到位后的施术者计算。
      const move = !reason && !movementOnlySkill(ability) ? battle.skillMovePlan(actor, ability, target).move : undefined;
      const caster = move ? { ...actor, pos: move.to } : actor;
      const area = (ability.area || (damage?.shape ?? ability.shape) === 'burst') && !reason ? abilityDamageTargets(battle, caster, target, ability, true) : [];
      const supportArea = canAnchorArea(ability, battle.rules) && area.length > 0 && !damage;
      const effects = !reason ? [...(move ? [(move.mode === 'dash' ? '先突进至' : '先闪现至') + reportPlaceLabel(battle.battlefield, move.to, actor) + (move.charge ? '，以冲锋接敌' : '')] : []),
        ...(supportArea ? areaSkillEffectLines({ ...battle.observationContext(), units: battle.visibleCombatants(actor.side) }, caster, area, ability)
          : skillEffectLines({ ...battle.observationContext(), units: battle.visibleCombatants(actor.side) }, caster, target, ability))] : [];
      const preview = !reason && damage ? previewAttackWithEnvironment(battle, { attacker: caster, defender: target, rules: battle.rules,
        conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ranged: damage.tag === 'ranged' ? true : undefined,
        ...skillAttackOptions(battle, caster, target, ability, damage, !!move, move?.charge) })
        : healing && !reason ? { healing: (supportArea ? area : [target]).reduce((sum, affected) => sum + Math.min(recoveryCapacity(affected), healingYield(actor, affected, healing.amount ?? diceAvg(healing.dice!), !!ability.itemSourceId, healing.power)), 0) } : moraleEffect && !reason ? moraleChangePreview({ ...battle.observationContext(), units: battle.visibleCombatants(actor.side) }, target, moraleEffect.amount, battle.rules.morale.breakAt, battle.traitRegistry, ability.effects.flatMap((e) => e.op === 'condition' ? [{ id: e.conditionId, dur: e.dur }] : [])) : undefined;
      const areaPreviews = damage ? area.map((affected) => ({
        targetId: affected.id, ...previewAttackWithEnvironment(battle, { attacker: caster, defender: affected, rules: battle.rules,
          conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, caster, affected, ability, damage, !!move, move?.charge && affected.id === target.id) }),
      })) : [];
      return { targetId: target.id, enabled: !reason, ...(reason ? { reason } : {}), distance: battle.dist(actor, target), rangeDistance: abilityRangeDistance(actor, gridAbility(ability, actor.armsModel), target, battle.dist(actor, target)), ...(abilityHeightReach(actor, ability, target, battle.dist(actor, target), battle.battlefield) ? { heightReach: abilityHeightReach(actor, ability, target, battle.dist(actor, target), battle.battlefield) } : {}), ...(preview || landing || effects.length ? { preview: { ...preview, ...landing, ...(effects.length ? { effects } : {}), ...(area.length ? { areaTargets: area.map((u) => u.name), areaTargetIds: area.map((u) => u.id), areaPreviews } : {}) } } : {}) };
    });
    const targetlessReason = actorReason ?? (quickItemAction(actor, ability) ? !economy.actionAvailable ? '本回合行动已使用' : undefined : battle.hasteSelected.has(actorId) ? ability.itemSourceId ? '加速动作只能使用喝、敷类道具' : '加速动作不能使用技能' : battle.actedThisTurn.has(actorId) ? '本回合主行动已使用' : undefined) ?? usability;
    const enabled = candidates.length ? targets.some((target) => target.enabled) : !targetlessReason;
    options.push({
      id: ability.id,
      kind: 'ability',
      label: ability.name,
      enabled,
      ...(!enabled ? { reason: targets[0]?.reason ?? targetlessReason ?? '没有合法目标' } : {}),
      ...(targets.length ? { targets } : {}),
      range: fallbackAbilityRange(actor, gridAbility(ability, actor.armsModel), true),
      ...(ability.cost
        ? { preview: { resource: { name: ability.itemSourceId ? '物品' : ability.cost.resource, cost: abilityCost(actor, ability)!.amount, available: actor.resources[ability.cost.resource] ?? 0 } } }
        : {}),
    });
  }
  const movementReason = actorReason ?? (!economy.moveAvailable ? '本回合移动额度已使用' : undefined) ?? moveReason(battle, actor);
  const retreatDistance = battle.distToNearestFoe(actor);
  const retreatReason = actorReason
    ?? (!economy.actionAvailable ? '本回合主行动已使用' : undefined)
    ?? (retreatDistance < 2 ? '距离不足，先脱离接触再撤离' : undefined)
    ?? (!retreatCells(battle.battlefield, actor.side).includes(actor.pos!) ? '先移动到己方地图边缘再撤离' : undefined);
  options.push(
    { id: 'advance', kind: 'move', label: '前进', enabled: !movementReason, ...(movementReason ? { reason: movementReason } : {}) },
    { id: 'withdraw', kind: 'move', label: '后撤', enabled: !movementReason, ...(movementReason ? { reason: movementReason } : {}) },
    { id: 'retreat', kind: 'retreat', label: '撤离', enabled: !retreatReason, ...(retreatReason ? { reason: retreatReason } : {}) },
    { id: 'end-turn', kind: 'end-turn', label: '结束回合', enabled: !actorReason, ...(actorReason ? { reason: actorReason } : {}) },
  );
  {
    const reason = battle.braceReason(actorId);
    options.push({ id: 'brace', kind: 'brace', label: '固守', enabled: !reason, ...(reason ? { reason } : {}) });
  }
  return options;
}
