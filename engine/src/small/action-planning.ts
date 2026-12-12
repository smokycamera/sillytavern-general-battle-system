import { abilityUsabilityReason, fallbackAbilityRange, weaponTargetReason } from '../actions.js';
import { flightCapabilityReason, isAirborne, sameLayer } from '../aerial.js';
import { denialModifiers, denialReady } from '../arms.js';
import { combatHostile, combatSide } from '../battle-control.js';
import { cloneData } from '../clone.js';
import { healingYield } from '../combat-model.js';
import { COORDINATED_CONTROLS, commandAttacked, commandCohesion, commandProfile, commandQuality } from '../command-v2.js';
import { type AttackOpts, beginPreviewScope, endPreviewScope, resolveAttack } from '../damage.js';
import { baseMechanism, diceAvg } from '../data/weapons.js';
import { entrenched } from '../entrenchment.js';
import { allocateVolley, availableCopies, batchWeapons, volleyModes, weaponModeFor } from '../equipment-batches.js';
import { killProbability } from '../fire-budget.js';
import { rangedScreen } from '../guard-screen.js';
import { hasteAttackScale } from '../haste.js';
import { healingEffectGroups } from '../healing.js';
import { itemsV15 } from '../item-model.js';
import { ITEM_EMERGENCY_DISCOUNT, itemEmergency, quickItemAction } from '../items.js';
import { agileDisengage, isRangedWeapon, meleeWeapon, mountedShooting, steadyMovingShot, weaponReloadKey } from '../loadout.js';
import { MEMBER_HEALTH_MODEL, hasMemberHealth, memberHealth } from '../member-health.js';
import { moraleChangePreview, moraleRisk } from '../morale.js';
import { type ObservationContext, canReconceal, canSpot } from '../observation.js';
import { straightGridPath } from '../phase2-traits.js';
import { recoveryCapacity } from '../recovery.js';
import { SeededRng } from '../rng.js';
import { tacticalRestValue, tacticalSkillCost } from '../skill-economy.js';
import { conditionChance, pushPreview, skillEffectValue, summonValue } from '../skill-effects.js';
import { effectiveMoveReach, hasSkillMovement, moveBlockReason, moveEffects, movementOnlySkill } from '../skill-movement.js';
import { actionPotential } from '../skill-tactics.js';
import { bracePose, movementPoints } from '../tactics.js';
import { traitsV13 } from '../trait-model.js';
import { activeTraitIds } from '../trait-sources.js';
import type { Combatant, EffectOp } from '../types.js';
import { hasVehicleSize } from '../vehicle-size.js';
import { nonSkillActionAvailable, usingHaste } from './action-cost.js';
import {
  type HypotheticalSight, attackModifiers, batteryPriority, canVolley, chargePath, environmentContext,
  previewAttackWithEnvironment, sightReason, skillAttackOptions, volleyFrontage, weaponContext,
} from './attack-context.js';
import { sprayVictims, sprays } from './attack.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { findDenialSources } from './battlefield-movement.js';
import { abilityFlightPreview } from './flight.js';
import { knownIntentTargets } from './intent-execution.js';
import { groundBlocked, intactStructure, isElevated, meleeContact } from './layers.js';
import { type GridPlan, chooseGridPlan } from './plan-choice.js';
import { gridAbility } from './skill-range.js';
import { abilityDamageTargets, skillBlinkCells, skillPaths, skillTargetReasonAt, summonReason } from './skill-targets.js';
import {
  type GridPath, canOccupy, deploymentDepth, findGridPath, gridCostsToGoals, gridDistance, movementQuery,
  movementStepCost, neighbors, reachableGridPaths, terrainTacticalValue, unitLineOfSight,
} from './spatial.js';
import { holdOverwatchValue, holdSortie, huntPlan, platformTargetBonus, presumedFoes, scoreTeamPlans, visibleLoads } from './tactical-evaluation.js';
import { intentOrder, regionalOrder } from './team-tactics.js';
import { gridWeapon, gridWeaponRange } from './weapon-range.js';

/** 走回上次出发格的额外代价，约等于少前进一格（位置评分里每格路程 1.5）。 */
const BACKTRACK_COST = 1.5;

/** 候选估值只读战场。行动之前释放本次查询的观测、路径与预览缓存。 */
export function chooseAutoAction(battle: SmallBattle, unit: Combatant, reconsidered: boolean, failedAbilities: ReadonlySet<string>) {
  const boundedForecasts = !!battle.battlefield.layerVersion && battle.rules.attackPreviewModel === 'exact-sequence-v1';
  battle[runtime].observationMemo = new Map();
  battle[runtime].gridPathsMemo = new WeakMap();
  beginPreviewScope(true, boundedForecasts);
  try {
    return evaluateActions(battle, unit, reconsidered, failedAbilities, boundedForecasts);
  } finally {
    battle[runtime].observationMemo = undefined;
    battle[runtime].gridPathsMemo = undefined;
    endPreviewScope();
  }
}

function evaluateActions(battle: SmallBattle, unit: Combatant, reconsidered: boolean, failedAbilities: ReadonlySet<string>, boundedForecasts: boolean) {
  const unitId = unit.id, field = battle.battlefield;
  const plans: GridPlan[] = [];
  const knownUnits = battle.visibleCombatants(unit.side), loads = visibleLoads(knownUnits);
  // Price ongoing effects against the observed board once. Range, hit chance and
  // displacement still use the caster's proposed position for each candidate.
  const forecastWorld = boundedForecasts ? { ...battle.observationContext(), units: knownUnits } : undefined;
  // V19 §1、§2：按当前作战阵营取指挥档案；来袭估值系数乘在来袭、反应与工事估值上（常规为 1）。
  const profile = commandProfile(battle.commanderProfiles, unit, battle.combatants);
  const quality = commandQuality(profile.ability), threat = quality.incoming;
  const objective = field.objective;
  const escorted = !battle[runtime].intentActive && objective.kind === 'escape' && objective.unitId !== unitId
    ? knownUnits.find((u) => u.id === objective.unitId && !combatHostile(u, unit, battle.combatants)) : undefined;
  const escortPath = escorted ? findGridPath(field, escorted.pos!, objective.cell,
    (n) => canOccupy(field, knownUnits.filter((u) => u.id !== unitId), escorted, n), (n, from) => movementStepCost(field, n, escorted, battle.fieldTags, from), escorted) : undefined;
  const escortCorridor = new Set(escorted ? [objective.cell, ...(escortPath?.cells.slice(1) ?? [])] : []);
  const foes = knownUnits.filter((u) => combatHostile(u, unit, battle.combatants) && ['ready', 'routing'].includes(u.status));
  const hasFear = foes.some((u) => activeTraitIds(u).some((id) => battle.traitRegistry.get(id)?.effects.some((e) => e.kind === 'moraleAura' && e.scope === 'enemySide')));
  const weapons = batchWeapons(unit), weaponModes = weapons.map(w => weaponModeFor(unit,w));
  const mixed = canVolley(unit);
  const weaponCopies = new Map(weapons.map(w => [w.id,availableCopies(unit,w.id)]));
  // Body, installed weapons and target protection stay fixed while scoring candidate cells.
  const priorities = mixed && hasVehicleSize(unit.body) ? new Map(foes.map(target =>
    [target.id,new Map(weapons.map(weapon => [weapon.id,batteryPriority(battle, unit,target,weapon)]))])) : undefined;
  const rangedReach = Math.max(0,...weapons.filter(w=>isRangedWeapon(w) && availableCopies(unit,w.id)>0).map(w=>gridWeaponRange(w,true,battle.rules.armsModel)));
  const rangedRole = rangedReach > 2;
  const meleeThreats = foes.filter((foe) => foe.status === 'ready' && meleeWeapon(foe) && (meleeContact(field, unit, foe) || isAirborne(foe)));
  const safeDistance = Math.min(gridWeaponRange(unit.weapon, true, battle.rules.armsModel), meleeThreats.length
    ? Math.max(4, ...meleeThreats.map((foe) => movementPoints(foe, battle.fieldTags) + 2)) : gridWeaponRange(unit.weapon, true, battle.rules.armsModel));
  const mover = battle.platforms.mover(unit);
  const { allowed, cost: stepCost } = movementQuery(field,knownUnits,mover,battle.fieldTags);
  const lastOrigin = battle[runtime].activationStarts.get(unitId)?.before;
  const hunt = !battle[runtime].intentActive && objective.kind === 'annihilation' && !foes.length ? huntPlan(battle, unit, knownUnits) : undefined;
  // 刚看见的敌人多半还在原处：追索时把它们算进落点危险，避免冲上去一看又退回来。
  const presumed = hunt ? presumedFoes(battle, unit.side, knownUnits) : [];
  // V13 工事：据守单位离开阵地就失去工事。离开的代价按威胁最大的已知敌人（含刚失去视线的）打它一次时工事挡下的伤害估；
  // F1 看不见敌人时照常搜索；离开阵地的代价只在有已知或刚失联的敌人时计入。被压制时不计这项代价。
  const onWorks = traitsV13(unit) && entrenched(unit);
  const outgunned = onWorks && foes.some((foe) => foe.status === 'ready' && !weaponContext(battle, foe, unit).reason)
    && !foes.some((foe) => weaponModes.some(weaponMode => !weaponContext(battle, unit, foe, { weaponMode }).reason));
  const worksValue = onWorks && !outgunned ? [...foes, ...presumed].filter((foe) => foe.status === 'ready').reduce((best, foe) => {
    const weapon = foe.weapon ?? foe.sidearm, opts = { attacker: foe, defender: unit, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, weaponOverride: weapon, ranged: isRangedWeapon(weapon) };
    return Math.max(best, previewAttackWithEnvironment(battle, { ...opts, defender: { ...unit, entrenchedAt: undefined } }).expectedDamage - previewAttackWithEnvironment(battle, opts).expectedDamage);
  }, 0) * threat : 0;
  const worksCost = (cell: number) => worksValue > 0 && cell !== unit.entrenchedAt ? worksValue : 0;
  // 射手追线索时停在两三格外、看得到线索格的位置，由视野先确认，不直接踩进最后目击点。
  const lookout = (cell: number) => unitLineOfSight(field, { ...unit, pos: cell, airborne: false, elevation: undefined }, { ...unit, side: unit.side === 'enemy' ? 'ally' : 'enemy', pos: hunt!.focus, airborne: false, elevation: undefined });
  const standoff = hunt?.lead && rangedRole ? field.tiles.flatMap((_, cell) => [2, 3].includes(gridDistance(field, cell, hunt.focus)) && allowed(cell) && lookout(cell) ? [cell] : []) : [];
  const huntGoals = standoff.length ? standoff : hunt?.goals ?? [unit.pos!];
  // 估算自己在假想落点会不会挨打时，看已知敌人能否在那里看见自己；此刻藏在暗处不代表走过去也看不见。
  const sightContext = battle.observationContext(), seen = new Map<string, boolean>(), spotters = [...knownUnits, ...presumed];
  const place = (u: Combatant) => `${u.pos}:${isAirborne(u) ? 'air' : isElevated(u) ? 'top' : 'ground'}`;
  const sightAt: HypotheticalSight = {
    sees: (observer, target) => {
      const key = `${observer.id}@${place(observer)}>${target.id}@${place(target)}${target.tacticalRevealed ? ':revealed' : ''}`;
      if (!seen.has(key)) seen.set(key, canSpot(sightContext, observer, target));
      return seen.get(key)!;
    },
    side: (side, target) => spotters.some((o) => o.side === side && o.status === 'ready' && sightAt.sees(o, target)),
  };
  const intentKnown = battle[runtime].actionIntent ? knownIntentTargets(battle, unit) : knownUnits;
  const intended = intentOrder(field, unit, battle[runtime].actionIntent, intentKnown, rangedRole);
  let order = intended ?? (battle[runtime].intentActive ? undefined : regionalOrder(field, unit, knownUnits, profile));
  if (!intended && order && field.city?.defender === unit.side && objective.kind === 'control'
    && Object.entries(battle.controlRounds).some(([side, rounds]) => side !== unit.side && rounds > 0)) {
    order.goals = objective.cells ?? [objective.cell]; order.role = 'core'; order.phase = 'core-threat';
  }
  // V19 守点：防区是锚点不是笼子。驻守、占据的防区和夺点目标（守方）周围一次激活能回到的格子都算防区内，位置不因离开防区扣分；
  // 敌人站上防区格时取消这段活动范围，必须上点争夺或把它打下来；被够不着的射手攻击时出击（见 holdSortie）。对称夺点仍要站在点上。
  if (!order && objective.kind === 'control' && objective.attackingSide && combatSide(unit, battle.combatants) === (objective.attackingSide === 'ally' ? 'enemy' : 'ally'))
    order = { role: rangedRole ? 'fire' : 'front', goals: objective.cells ?? [objective.cell], hold: true, phase: 'intact' };
  const zone = !battle[runtime].intentActive && order?.hold && !isElevated(unit) && !isAirborne(unit) ? order.goals : undefined;
  const contested = !!zone && foes.some(foe => zone.includes(foe.pos!));
  const zoneCosts = zone && !contested ? gridCostsToGoals(field, zone, allowed, stepCost, mover) : undefined;
  const area = zoneCosts ? field.tiles.flatMap((_, cell) => (zoneCosts.get(cell) ?? Infinity) <= battle.movementBudget(unitId) ? [cell] : []) : [];
  const sortie = area.includes(unit.pos!) ? holdSortie(battle, unit, zone!, area, foes, knownUnits) : undefined;
  if (sortie) order = { role: 'front', goals: sortie, phase: 'sortie' };
  const holdLeash = zoneCosts && !sortie ? battle.movementBudget(unitId) : 0;
  const elevatedActor: Combatant = { ...unit, elevation: 1 };
  const firingPositions = !battle[runtime].intentActive && rangedRole && unit.side === field.city?.defender ? field.tiles.flatMap((_,pos) => {
    if (!intactStructure(field,pos)?.top || !canOccupy(field,knownUnits,elevatedActor,pos)) return [];
    const actor={...elevatedActor,pos};
    const hasFire = foes.length ? foes.some(target=>weaponModes.some(weaponMode=>!weaponContext(battle, actor,target,{weaponMode}).reason))
      : field.tiles.some((_,cell)=>!field.city!.inside.includes(cell)&&!field.city!.frontline.includes(cell)&&!groundBlocked(field,cell)
        && gridDistance(field,pos,cell)<=rangedReach&&unitLineOfSight(field,actor,{...actor,pos:cell,elevation:undefined,side:unit.side==='ally'?'enemy':'ally'}));
    return hasFire?[pos]:[];
  }) : [];
  const wallRoutes = gridCostsToGoals(field,firingPositions,p=>canOccupy(field,knownUnits,elevatedActor,p),(p,from)=>movementStepCost(field,p,elevatedActor,battle.fieldTags,from),elevatedActor);
  const climbApproaches = isElevated(unit) ? firingPositions : [...wallRoutes.keys()].flatMap(p=>neighbors(field,p).filter(n=>canOccupy(field,knownUnits,unit,n)&&!battle.climbReason(unitId,p,n)));
  const goals = !battle[runtime].intentActive && climbApproaches.length && !order?.phase.includes('threat') ? climbApproaches : order ? order.goals : objective.kind !== 'annihilation' ? [objective.cell]
    : foes.length ? field.tiles.flatMap((_, cell) => {
      if (!allowed(cell)) return [];
      const actor = { ...unit, pos: cell };
      return foes.some(target => rangedRole
        ? weapons.some(weapon => isRangedWeapon(weapon) && availableCopies(actor,weapon.id) > 0 && !weaponTargetReason({ actor, target,
            weapon: gridWeapon(weapon, battle.rules.combatModel === MEMBER_HEALTH_MODEL, battle.rules.armsModel), ranged: true, distance: battle.dist(actor, target), field }) && !sightReason(battle, actor, target, weapon?.indirect)
          && !rangedScreen(actor, target, weapon, knownUnits, { mode: 'small', width: field.width, battlefield: field }, conditionMap(battle)))
        : battle.dist(actor, target) <= gridWeaponRange(meleeWeapon(actor), battle.rules.combatModel === MEMBER_HEALTH_MODEL, battle.rules.armsModel)
          && !sightReason(battle, actor, target) && (meleeContact(field, actor, target) || isAirborne(actor))) ? [cell] : [];
    }) : huntGoals;
  const routeCosts = gridCostsToGoals(field, goals, allowed, stepCost, mover);
  const allies = knownUnits.filter(u => !combatHostile(u, unit, battle.combatants) && u.id !== unitId && u.status === 'ready' && sameLayer(unit, u));
  const positionParts = battle.aiTrace ? new Map<GridPath, Record<string, number>>() : undefined;
  const positionScore = (path: GridPath) => {
    const cell = path.cells.at(-1)!;
    const destinationDistance = order ? Math.min(...goals.map(p => gridDistance(field, cell, p))) : objective.kind === 'annihilation'
      ? foes.length ? Math.min(...foes.map((foe) => gridDistance(field, cell, foe.pos!))) : Math.min(...huntGoals.map((p) => gridDistance(field, cell, p)))
      : gridDistance(field, cell, objective.cell);
    const nearest = foes.length ? Math.min(...foes.map((foe) => gridDistance(field, cell, foe.pos!))) : Infinity;
    // 远程保持有效射程；近战逼近、占领与护送仍以各自目标为准。
    const route = routeCosts.get(cell);
    const cohesion = field.layerVersion ? (commandCohesion(profile)) : 2;
    const coordination = field.layerVersion && allies.length ? -(cohesion - 2) * .35 * Math.min(6, Math.max(0, Math.min(...allies.map(u => gridDistance(field, cell, u.pos!))) - 2))
      - Math.max(0, cohesion - 1) * .2 * allies.filter(u => u.pos === cell).length : 0;
    const spacing = rangedRole && foes.length && objective.kind === 'annihilation'
      ? -Math.abs(nearest - safeDistance) * 1.5 - Math.max(0, (route ?? destinationDistance) - holdLeash) * 2
      : -Math.max(0, (route ?? destinationDistance) - holdLeash) * 1.5;
    const exposure = rangedRole ? meleeThreats.reduce((sum, foe) => sum + Math.max(0, movementPoints(foe, battle.fieldTags) + 2 - gridDistance(field, cell, foe.pos!)) * 2, 0) : 0;
    // 走回上次激活出发的格子要多付约一格进度的代价：真有威胁照样后撤，分差很小的来回踱步被压住。
    const backtrack = field.layerVersion && cell === lastOrigin && cell !== unit.pos ? BACKTRACK_COST : 0;
    // Old frozen maps/replays keep their previous positional tie-breaker.
    const terrain = field.layerVersion || field.generation?.version === 4 ? terrainTacticalValue(field, cell, unit, foes) : field.tiles[cell] === 'cover' ? .5 : 0;
    const travel = path.cost * 0.1;
    const departure = (field.layerVersion ? meleeThreats.filter(f => gridDistance(field, unit.pos!, f.pos!) <= 1 && gridDistance(field, cell, f.pos!) > 1).length : battle.pathPreview(unitId, cell).risks.length) * 2;
    const fear = hasFear ? moraleRisk({ ...battle.observationContext(), units: knownUnits.map((u) => u.id === unit.id ? { ...unit, pos: cell } : u) }, { ...unit, pos: cell }, battle.rules.morale.breakAt, battle.traitRegistry).breakChance * 6 : 0;
    positionParts?.set(path, { spacing, exposure, backtrack, coordination, terrain, travel, departure, fear });
    return spacing - exposure - backtrack + coordination + terrain - travel - departure - fear;
  };
  const riskBudget = knownUnits.length >= 8 && weapons.length > 2 ? {riskEstimate:true} : {};
  const incomingReduction = (before: Combatant, after: Combatant) => {
    const threats = foes.filter((f) => !sightReason(battle, before, f))
      .sort((a, b) => battle.dist(before, a) - battle.dist(before, b) || a.id.localeCompare(b.id)).slice(0, 3);
    let reduction = 0;
    for (const foe of threats) {
      let best = 0;
      for (const charge of [false, true]) {
        const context = weaponContext(battle, foe, before, { charge }, undefined, sightAt); if (context.reason) continue;
        const path = charge ? chargePath(battle, foe, before) : undefined;
        const attacker = path ? { ...foe, pos: path.cells.at(-1)! } : foe;
        const params = { ...riskBudget, attacker, defender: before, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ranged: context.ranged, charge, weaponOverride: context.weapon, ...attackModifiers(battle, attacker, before, context, { charge }) };
        best = Math.max(best, previewAttackWithEnvironment(battle, params).expectedDamage - previewAttackWithEnvironment(battle, { ...params, defender: after }).expectedDamage);
      }
      reduction += best;
    }
    return reduction * threat;
  };
  // 闪现与后撤不触发近战借机：退回位置评分里离开接触的估计代价（与 positionScore 同一口径）。
  const leaveRefund = (cell: number) => (field.layerVersion ? meleeThreats.filter(f => gridDistance(field, unit.pos!, f.pos!) <= 1 && gridDistance(field, cell, f.pos!) > 1).length
    : battle.pathPreview(unitId, cell).risks.length) * 2;
  const incoming = (actor: Combatant): number => threat * [...foes, ...presumed].reduce((total,foe) => {
    const context = weaponContext(battle, foe,actor,{},undefined,sightAt);
    if (context.reason) return total;
    return total + Math.min(memberHealth(actor),previewAttackWithEnvironment(battle, {...riskBudget,attacker:foe,defender:actor,rules:battle.rules,conditionDefs:conditionMap(battle),traitRegistry:battle.traitRegistry,
      weaponOverride:context.weapon,ranged:context.ranged,...attackModifiers(battle, foe,actor,context)}).expectedDamage);
  },0);
  const arrivals = new Map<string | GridPath, {actor:Combatant; loss:number; survival:number}>();
  const arrivalAfterReactions = (path: GridPath, charging = false) => {
    const key = (path.cells.join(',') + charging);
    const cached=arrivals.get(key);if(cached)return cached;
    if (!path.cost || !foes.length) return {actor:{...cloneData(unit),pos:path.cells.at(-1)!},loss:0,survival:1};
    const results: Combatant[]=[];let loss=0,alive=0;
    for(let sample=0;sample<8;sample++) {
      const copy=cloneData(unit), spent=new Set(battle.reactionSpent),rng=new SeededRng('route-risk:'+sample);
      copy.pos=path.cells[0]!;
      for(const cell of path.cells.slice(1)) {
        const previous=copy.pos!;copy.pos=cell;delete copy.tacticalPose;
        for(const foe of foes) {
          if(copy.hp<=0||spent.has(foe.id)||foe.status!=='ready'||foe.suppression||foe.conditions.some(c=>c.dur>0&&(battle.conditions.get(c.id)?.skipTurn||battle.conditions.get(c.id)?.preventAttack&&baseMechanism(meleeWeapon(foe))!=='natural')))continue;
          const weapon=meleeWeapon(foe),ridingAway=agileDisengage(copy)||mountedShooting(copy)&&deploymentDepth(field,copy.side,cell)<deploymentDepth(field,copy.side,previous);
          const opportunity=!ridingAway&&weapon&&meleeContact(field,foe,{...copy,pos:previous})&&gridDistance(field,foe.pos!,previous)===1&&(gridDistance(field,foe.pos!,cell)>1||!meleeContact(field,foe,copy));
          const watching=battle.overwatch.has(foe.id)&&!weaponContext(battle, foe,copy,{},undefined,sightAt).reason;
          const denial=findDenialSources(battle, copy,path.cells[0]!,previous,cell,spent,foes).some(u=>u.id===foe.id);
          if(!opportunity&&!watching&&!denial)continue;
          spent.add(foe.id);
          const context=weaponContext(battle, foe,copy,{weaponMode:opportunity||denial?weaponModeFor(foe,weapon):'auto'},undefined,sightAt);
          const beforeLoss=copy.scale==='hero'?memberHealth(copy):copy.hp;
          resolveAttack(environmentContext<AttackOpts>(battle, {attacker:cloneData(foe),defender:copy,rng,rules:battle.rules,conditionDefs:conditionMap(battle),traitRegistry:battle.traitRegistry,
            weaponOverride:opportunity||denial?weapon:context.weapon,ranged:!opportunity&&!denial&&context.ranged,actionDamageScale:!opportunity?battle.hasteOverwatch.get(foe.id)??1:1,...attackModifiers(battle, foe,copy,context),extraMods:[...attackModifiers(battle, foe,copy,context).extraMods,...(denial?denialModifiers(copy,charging,battle.overwatch.has(foe.id)):[])]}));
          if(denial&&charging&&(copy.scale==='hero'?memberHealth(copy)<beforeLoss:copy.hp<beforeLoss))copy.chargeInterrupted=true;
        }
        if(copy.hp<=0)break;
      }
      copy.pos=path.cells.at(-1)!; if((path.cost>0))copy.movedDuringActivation=true;loss+=memberHealth(unit)-memberHealth(copy);alive+=Number(copy.hp>0);results.push(copy);
    }
    results.sort((a,b)=>memberHealth(a)-memberHealth(b));
    const result={actor:results[Math.floor(results.length/2)]!,loss:threat*loss/8,survival:alive/8};arrivals.set(key,result);return result;
  };
  const supportingAttacks = new Map<string, number>();
  const supportingAttackValue = (ally: Combatant) => {
    if (!supportingAttacks.has(ally.id)) {
      let value = 0;
      const modes = batchWeapons(ally).map(w=>weaponModeFor(ally,w));
      for (const target of foes) for (const weaponMode of modes) {
        const context = weaponContext(battle, ally, target, { weaponMode }); if (context.reason) continue;
        const preview = previewAttackWithEnvironment(battle, { attacker: ally, defender: target, rules: battle.rules,
          conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, weaponOverride: context.weapon,
          ranged: context.ranged, ...attackModifiers(battle, ally, target, context) });
        value = Math.max(value, Math.min(memberHealth(target), preview.expectedDamage));
      }
      supportingAttacks.set(ally.id, value);
    }
    return supportingAttacks.get(ally.id)!;
  };
  const shieldProtectionValue = (guard: Combatant) => {
    if (!guard.shield) return 0;
    const before = knownUnits.map(other => other.id === unitId ? { ...guard, tacticalPose: undefined } : other);
    const after = knownUnits.map(other => other.id === unitId ? guard : other);
    let value = 0, supportingDamage = 0;
    for (const foe of foes) {
      let protectedDamage = 0;
      for (const ally of knownUnits.filter(other => !combatHostile(other, unit, battle.combatants) && other.id !== unitId && other.status === 'ready')) {
        for (const weaponMode of batchWeapons(foe).map(w=>weaponModeFor(foe,w))) {
          const context = weaponContext(battle, foe, ally, { weaponMode }, before);
          if (context.reason || !context.ranged || rangedScreen(foe, ally, context.weapon, after, { mode: 'small', width: field.width, battlefield: field }, conditionMap(battle))?.id !== unitId) continue;
          supportingDamage = Math.max(supportingDamage, supportingAttackValue(ally));
          protectedDamage = Math.max(protectedDamage, previewAttackWithEnvironment(battle, { attacker: foe, defender: ally, rules: battle.rules,
            conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, weaponOverride: context.weapon, ranged: true, ...attackModifiers(battle, foe, ally, context) }).expectedDamage);
        }
      }
      value += protectedDamage;
    }
    // 掩护的价值受队友可兑现的火力限制，不能把多名敌人的潜在伤害全算成架盾收益。
    return Math.min(value * 0.5, supportingDamage * 0.35);
  };
  // V19 §2.2 配合预判的对象：眩晕、定身、致盲、缴械、混乱、魅惑、嘲讽、破绽、易伤，或把目标推拉进己方拒止范围。
  const holders = quality?.cooperation ? knownUnits.filter(u => u.id !== unitId && !combatHostile(u, unit, battle.combatants) && denialReady(u, conditionMap(battle))) : [];
  const coordinatedControl = (context: ObservationContext, caster: Combatant, target: Combatant, ability: Combatant['abilities'][number], chance: (affected: Combatant, needsDamage: boolean) => number) => {
    const conditions = ability.effects.filter((e): e is Extract<EffectOp, { op: 'condition' }> => e.op === 'condition' && COORDINATED_CONTROLS.has(e.conditionId));
    const push = conditions.length ? undefined : ability.effects.find((e): e is Extract<EffectOp, { op: 'push' }> => e.op === 'push');
    const cell = push ? pushPreview(context, caster, target, push).cell : undefined;
    if (!conditions.length && (cell === undefined || !holders.some(h => gridDistance(field, h.pos!, cell) <= 2))) return undefined;
    const first = conditions[0];
    const p = first ? conditionChance(target, first) * (first.onDamage ? chance(target, true) : first.onHit ? chance(target, false) : 1) : push!.onHit ? chance(target, false) : 1;
    return { p, conditions: conditions.map(e => ({ id: e.conditionId, dur: e.dur, sourceId: caster.id, potency: e.potency, magnitude: e.magnitude, defensePower: e.defensePower })), ...(cell === undefined ? {} : { cell }) };
  };
  let restValue = 0;
  if (unit.resourceModel && !battle.actedThisTurn.has(unitId) && !battle.movedThisTurn.has(unitId) && battle.hasteSpent.get(unitId) !== battle.round) {
    const context = { ...battle.observationContext(), units: knownUnits };
    if (!battle.reactionSpent.has(unitId)) restValue = tacticalRestValue(context, unit);
  }
  const overwatchValue = order?.hold || unit.side === 'ally' && battle.allyTactic === 'defensive'
    ? holdOverwatchValue(battle, unit, foes, knownUnits, sightAt) : 0;
  const reachable = battle[runtime].intentActive || unit.ride?.mode === 'aboard' ? [{ cells: [unit.pos!], cost: 0 }] : battle.reachableCells(unitId);
  // Stage 1: cheap regional/position scoring; stage 2: costly damage/skill previews at bounded locations.
  const scored = field.layerVersion ? new Map(reachable.map(path => [path, positionScore(path)])) : undefined;
  const shortlist = field.layerVersion ? [...reachable].sort((a, b) => scored!.get(b)! - scored!.get(a)! || a.cost - b.cost).slice(0, 12) : reachable;
  if (field.layerVersion && !shortlist.some(p => p.cost === 0)) shortlist.push(reachable.find(p => p.cost === 0)!);
  const tracePositions: Record<string, unknown>[] | undefined = battle.aiTrace ? [] : undefined;
  for (const path of shortlist.filter(Boolean)) {
    const projected = arrivalAfterReactions(path), actor = projected.actor;
    if (actor.hp <= 0 || projected.survival < .5) {
      battle.aiTrace?.(structuredClone({ stage: 'generation-filter', mode: 'small', unitId, round: battle.round, path, reason: 'arrival-survival', hp: actor.hp, survival: projected.survival }));
      continue;
    }
    const skillContext = { ...battle.observationContext(), units: knownUnits.map(u => u.id === actor.id ? actor : u) };
    // 协同单位在通路旁支援，不用自身占位堵住己方护送对象；敌方仍可拦截。
    if (!battle[runtime].intentActive && escortCorridor.has(actor.pos!)) continue;
    const positionValue = scored?.get(path) ?? positionScore(path), incomingValue = incoming(actor), worksPenalty = worksCost(actor.pos!);
    const baseScore = positionValue - projected.loss * 1.5 - threat*(1-projected.survival)*memberHealth(unit) - incomingValue*.3 - worksPenalty;
    tracePositions?.push({ path: structuredClone(path), positionValue, positionComponents: positionParts?.get(path), reactionLoss: projected.loss, survival: projected.survival, incoming: incomingValue, worksPenalty, baseScore });
    if (!battle[runtime].intentActive && field.layerVersion && nonSkillActionAvailable(battle, unitId)) {
      const structural = [...new Set([...(order?.breach === undefined ? [] : [order.breach]), ...neighbors(field, actor.pos!).filter(p => {
        const structure = intactStructure(field, p);
        return !!structure && structure.kind !== 'bridge' && structure.owner !== unit.side
          && (structure.kind === 'building' || !field.city || unit.side !== field.city.defender);
      })])];
      for (const cell of structural) {
        const structure = intactStructure(field, cell); if (!structure) continue;
        const assigned = cell === order?.breach;
        const enemyCover = ['cover', 'fortification'].includes(structure.kind) && foes.some(f => f.pos === cell && !isAirborne(f));
        const beyond = Math.min(...neighbors(field, cell).filter(p => p !== actor.pos && allowed(p)).map(p => routeCosts.get(p) ?? Infinity));
        const routeGain = (routeCosts.get(actor.pos!) ?? Infinity) - (beyond + Math.min(2, battle.movementBudget(unitId)));
        if (!assigned && !enemyCover && !(routeGain > 2)) continue;
        const modes = [...batchWeapons(unit).map(w=>weaponModeFor(unit,w)), ...unit.abilities.filter(a => a.effects.some(e => e.op === 'damage')).map(a => 'ability:' + a.id)];
        for (const mode of modes) {
          const preview = battle.structurePreview(unitId, cell, mode, actor.pos);
          if (preview.reason || preview.damage <= 0) continue;
          // A shortcut must repay its attack actions; do not demolish random city blocks.
          if (!assigned && !enemyCover && routeGain <= (preview.actions ?? Infinity) * battle.movementBudget(unitId)) continue;
          const priority = assigned ? 18 : 3;
          const coefficient = 1 + ((profile?.preferences?.breach ?? 2) - 2) * .15;
          const progress = Math.min(1, preview.damage / structure.hpMax);
          plans.push({ kind: 'structure', path, cell, structureMode: mode, offensive: true, score: baseScore + coefficient * (priority + progress * 32 + (preview.damage >= structure.hp ? 12 : 0)) - (mode.startsWith('ability:') ? tacticalSkillCost(skillContext, actor, unit.abilities.find(a => a.id === mode.slice(8))!) : 0) });
        }
      }
      if (path.cost + battle.climbMovementCost(unitId) <= battle.movementLeft(unitId)) for (const cell of neighbors(field, actor.pos!)) {
        if (battle.climbReason(unitId, cell, actor.pos)) continue;
        const goalDistance = Math.min(...goals.map(p => gridDistance(field, cell, p)));
        const currentDistance = Math.min(...goals.map(p => gridDistance(field, actor.pos!, p)));
        const assault = unit.side !== field.city?.defender && !isElevated(unit) && cell === order?.breach;
        const fireRoute = !isElevated(unit) && wallRoutes.has(cell);
        if (fireRoute || assault || goalDistance < currentDistance || isElevated(unit) && !foes.some(f => unitLineOfSight(field, unit, f))) plans.push({ kind: 'climb', path, cell, score: baseScore + (fireRoute ? 16-Math.min(8,wallRoutes.get(cell)!) : assault ? 32 : 8) + currentDistance - goalDistance });
      }
      if (path.cost === 0) for (const cell of neighbors(field, actor.pos!)) {
        const door = intactStructure(field, cell);
        if (!door || battle.gateReason(unitId, cell)) continue;
        if (door.gateState === 'closed' && unit.side !== field.city?.defender) plans.push({ kind: 'gate', path, cell, score: baseScore + 15 });
        else if (door.gateState === 'open' && unit.side === field.city?.defender && !knownUnits.some(u => !combatHostile(u, unit, battle.combatants) && !field.city?.inside.includes(u.pos!) && gridDistance(field, u.pos!, cell) <= 2)) plans.push({ kind: 'gate', path, cell, score: baseScore + 12 });
      }
    }
    if (isAirborne(unit) && path.cost + 1 <= battle.movementLeft(unitId) && canOccupy(field, battle.visibleCombatants(unit.side), { ...actor, airborne: false }, actor.pos!)) plans.push({ score: baseScore + (objective.kind !== 'annihilation' && actor.pos === field.objective.cell ? 6 : 0.1), path, kind: 'land' });
    plans.push({ score: baseScore + (path.cost === 0 ? restValue : 0) + (foes.length && path.cost === 0 && canReconceal(battle.observationContext(), unit) ? 4 : 0), path, kind: 'hold' });
    if (!nonSkillActionAvailable(battle, unitId)) continue;
    if (path.cost === 0 && overwatchValue > 0) plans.push({ score: baseScore + overwatchValue, path, kind: 'overwatch' });
    if (!battle.braceReason(unitId)) {
      const threats = foes.filter((f) => !sightReason(battle, actor, f)).sort((a, b) => battle.dist(actor, a) - battle.dist(actor, b) || a.id.localeCompare(b.id)).slice(0, 3);
      const braced = { ...actor, tacticalPose: bracePose(actor, threats[0], 'small', field.width,field.height) };
      const avoided = incomingReduction(actor, braced);
      const protectedDamage = shieldProtectionValue(braced);
      if (avoided > 0 || protectedDamage > 0) plans.push({ score: baseScore + avoided * 0.3 + protectedDamage, selfDefenseScore: avoided * 0.3, path, kind: 'brace' });
    }
    for (const target of foes) {
      const coordinated: {ranged:boolean; copies:number; frontage:number; priority?:number; damage:number; extra:number; variance:number}[] = [];
      for (const weaponMode of weaponModes) {
        const context = weaponContext(battle, actor, target, { weaponMode });
        if (context.reason || context.landing && path.cost + 1 > battle.movementLeft(unitId)) {
          battle.aiTrace?.(structuredClone({ stage: 'generation-filter', mode: 'small', unitId, round: battle.round, kind: 'weapon', path, targetId: target.id, weaponMode, reason: context.reason ?? 'landing-movement' }));
          continue;
        }
        const arrival = context.landing ? { ...actor, airborne: false } : actor;
        const mods = attackModifiers(battle, arrival, target, context);
        if (path.cost > 0 && context.ranged && !battle.movedThisTurn.has(unitId) && !steadyMovingShot(actor, context.weapon)) mods.extraMods.push({ source: 'stance', category: 'movement' as const, name: '移动射击', kind: 'atk', type: 'flat', value: -2 });
        const preview = previewAttackWithEnvironment(battle, { attacker: arrival, defender: target, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, weaponOverride: context.weapon, ranged: context.ranged, actionDamageScale: usingHaste(battle, unitId) ? hasteAttackScale(unit) : 1, ...mods });
        // 预览已经包含整轮速射；再次乘段数会高估自动武器并压低技能的选择机会。
        // R16 喷射：以这名敌人为扇形方向，价值是扇形内各目标的预览期望伤害之和（只看可见单位）。
        const sprayDamage = sprays(context.weapon) ? sprayVictims(battle, arrival, target, knownUnits).filter(v => v.id !== target.id).reduce((sum, v) => {
          const victimMods = attackModifiers(battle, arrival, v, context);
          if (path.cost > 0 && context.ranged && !battle.movedThisTurn.has(unitId) && !steadyMovingShot(actor, context.weapon)) victimMods.extraMods.push({ source: 'stance', category: 'movement' as const, name: '移动射击', kind: 'atk', type: 'flat', value: -2 });
          return sum + Math.min(memberHealth(v), previewAttackWithEnvironment(battle, { attacker: arrival, defender: v, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, weaponOverride: context.weapon, ranged: context.ranged, actionDamageScale: usingHaste(battle, unitId) ? hasteAttackScale(unit) : 1, ...victimMods }).expectedDamage);
        }, 0) : 0;
        const volleyDamage = Math.min(memberHealth(target), preview.expectedDamage) + sprayDamage;
        plans.push({ score: baseScore + platformTargetBonus(target,preview.expectedDamage,loads) + volleyDamage + (preview.conditionValue ?? 0) + 4 * killProbability([preview],memberHealth(target)), offensive: volleyDamage + (preview.conditionValue ?? 0) > 0, path, targetId: target.id, weaponMode, kind: 'weapon', preview });
        const copies = weaponCopies.get(context.weapon?.id ?? '');
        if (mixed && copies && Number.isFinite(copies)) coordinated.push({ranged:context.ranged,copies,priority:priorities?.get(target.id)?.get(context.weapon!.id),frontage:volleyFrontage(battle, actor,target,context.ranged,mods.participants),
          damage:preview.expectedDamage,extra:sprayDamage+(preview.conditionValue ?? 0),variance:preview.variance ?? 0});
      }
      if (coordinated.length < 2) continue;
      for (const weaponMode of volleyModes) {
        if (weaponMode === 'volley:all' && coordinated.every(row => row.ranged === coordinated[0]!.ranged)) continue;
        const shares = allocateVolley(coordinated,weaponMode);
        if (!shares.length) continue;
        let expectedDamage = 0, extra = 0, variance = 0;
        for (const {weapon,count} of shares) {
          const weight = count / Math.min(weapon.frontage,weapon.copies);
          expectedDamage += weight * weapon.damage;
          extra += weight * weapon.extra;
          variance += weight * weight * weapon.variance;
        }
        const preview = {expectedDamage,variance};
        const value = Math.min(memberHealth(target),expectedDamage) + extra;
        plans.push({score:baseScore + platformTargetBonus(target,expectedDamage,loads) + value
          + 4 * killProbability([preview],memberHealth(target)),offensive:value > 0,path,targetId:target.id,
          kind:'weapon',weaponMode,preview});
      }
    }
    for (const listedAbility of actor.abilities) {
      const ability = listedAbility;
      if (battle[runtime].intentActive && hasSkillMovement(ability)) continue;
      if (!quickItemAction(actor, ability) && (battle.actedThisTurn.has(unitId) || battle.hasteSelected.has(unitId))) continue;
      if (failedAbilities.has(ability.id) || abilityUsabilityReason(actor, ability) || summonReason(battle, actor, ability)) continue;
      if (movementOnlySkill(ability)) continue;
      const candidates = ability.target === 'zone' ? battle.visibleCombatants(actor.side).filter(u=>u.status==='ready') : ability.target === 'self' ? [actor] : ability.target === 'enemy' ? foes : battle.combatants.filter((target) => !combatHostile(target, actor, battle.combatants)
        && (['ready', 'routing'].includes(target.status) || target.status === 'dying' && ability.effects.some((e) => e.op === 'heal')));
      const withdraw = moveEffects(ability).after, retreats = new Map<number, number>();
      // 出手后后撤：按后撤落点与原地的位置评分、受击估计之差计入（与是否值得用这招一起比较）。
      const retreatValue = (from: Combatant): number => {
        if (!withdraw) return 0;
        if (!retreats.has(from.pos!)) {
          const landing = battle.skillWithdrawPath(from, ability, withdraw).path?.cells.at(-1);
          retreats.set(from.pos!, landing === undefined ? 0 : positionScore({ cells: [from.pos!, landing], cost: 0 }) + leaveRefund(landing) - incoming({ ...from, pos: landing }) * .3 - worksCost(landing)
            - (positionScore({ cells: [from.pos!], cost: 0 }) - incoming(from) * .3 - worksCost(from.pos!)));
        }
        return retreats.get(from.pos!)!;
      };
      for (const target of candidates) {
        // V15 编队用道具按件数折算；与实际使用同一份派生行动。
        const itemUse = battle.itemUse(actor, listedAbility, target);
        if (itemUse.reason) continue;
        const ability = itemUse.ability;
        // 突进/闪现只从当前位置估算：从落点出手，计入途中反应、落点受击与冲锋。
        let caster = actor, moveScore: number | undefined, move: ReturnType<SmallBattle['skillMovePlan']>['move'];
        if (skillTargetReasonAt(battle, actor, ability, target)) {
          // 突进/闪现：先走到这个位置、再从这里位移出手；只看位移加射程够得着的目标。
          const before = moveEffects(ability).before;
          if (!before || gridDistance(field, actor.pos!, target.pos!) > before.reach + fallbackAbilityRange(actor, gridAbility(ability, actor.armsModel), true).max + 1) continue;
          move = battle.skillMovePlan(actor, ability, target).move; if (!move) continue;
          const dash = move.path ? arrivalAfterReactions(move.path,move.charge) : { actor: { ...cloneData(unit), pos: move.to }, loss: 0, survival: 1 };
          const survival = projected.survival * dash.survival;
          if (dash.actor.hp <= 0 || survival < .5) continue;
          // 编队的人数与成员生命分组须取自同一份副本，不能只换人数：取两段路线里伤得更重的那一份。
          caster = hasMemberHealth(actor) ? { ...(memberHealth(dash.actor) < memberHealth(actor) ? dash.actor : actor), pos: move.to }
            : { ...actor, hp: Math.min(actor.hp, dash.actor.hp), pos: move.to };
          moveScore = positionScore({ cells: [unit.pos!, move.to], cost: path.cost }) + (move.mode === 'blink' && path.cost === 0 ? leaveRefund(move.to) : 0) - (projected.loss + dash.loss) * 1.5
            - threat * (1 - survival) * memberHealth(unit) - incoming(caster) * .3 - worksCost(move.to);
        }
        const moved = path.cost > 0 || !!move, casterContext = move ? { ...skillContext, units: skillContext.units.map(u => u.id === caster.id ? caster : u) } : skillContext;
        let benefit = 0, expectedDamage = 0, mainPreview: ReturnType<typeof previewAttackWithEnvironment> | undefined;
        const damageForControl = ability.effects.find((e) => e.op === 'damage');
        const controlPreviews = new Map<string, ReturnType<typeof previewAttackWithEnvironment>>();
        const controlChance = (affected: Combatant, needsDamage: boolean) => {
          if (!damageForControl) return 1;
          if (!controlPreviews.has(affected.id)) controlPreviews.set(affected.id, previewAttackWithEnvironment(battle, { attacker: caster, defender: affected, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, caster, affected, ability, damageForControl, moved, !!move?.charge && affected.id === target.id) }));
          const preview = controlPreviews.get(affected.id)!;
          return needsDamage ? preview.damageChance ?? (preview.expectedDamage > 0 ? preview.hitChance : 0) : preview.anyHitChance ?? preview.hitChance;
        };
        for (const effect of healingEffectGroups(ability)) {
          if (effect.op === 'damage') for (const affected of abilityDamageTargets(battle, caster, target, ability, effect.shape === 'burst')) {
            const preview = previewAttackWithEnvironment(battle, { attacker: caster, defender: affected, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, ...skillAttackOptions(battle, caster, affected, ability, effect, moved, !!move?.charge && affected.id === target.id) });
            benefit += preview.expectedDamage + (preview.conditionValue ?? 0);
            if (affected.side !== actor.side) expectedDamage += preview.expectedDamage;
            if (affected.id === target.id) mainPreview ??= preview;
          }
          if (effect.op === 'heal') for (const affected of abilityDamageTargets(battle, caster, target, ability, ability.shape === 'burst')) benefit += Math.min(recoveryCapacity(affected), healingYield(actor, affected, effect.amount ?? diceAvg(effect.dice!), !!ability.itemSourceId, effect.power));
          if (effect.op === 'summon') benefit += summonValue(casterContext, caster, ability, effect);
          if (effect.op === 'zone' || effect.op === 'barrier' || effect.op === 'push' || effect.op === 'dispel' || effect.op === 'trait') {
            const world = effect.op === 'barrier' || effect.op === 'trait' ? forecastWorld ?? casterContext : casterContext;
            for (const affected of abilityDamageTargets(battle, caster, target, ability, ability.shape === 'burst')) benefit += skillEffectValue(world, caster, affected, { ...ability, effects: [effect] }, controlChance(affected, false));
          }
          if (effect.op === 'morale') for (const affected of abilityDamageTargets(battle, caster, target, ability, ability.shape === 'burst')) benefit += moraleChangePreview({ ...battle.observationContext(), units: battle.visibleCombatants(actor.side) }, affected, effect.amount, battle.rules.morale.breakAt, battle.traitRegistry, ability.effects.flatMap((e) => e.op === 'condition' ? [{ id: e.conditionId, dur: e.dur }] : [])).value * (affected.side === actor.side ? 1 : -1);
        }
        for (const affected of abilityDamageTargets(battle, caster, target, ability, ability.shape === 'burst')) benefit += skillEffectValue(forecastWorld ?? casterContext, caster, affected, { ...ability, effects: ability.effects.filter(e => e.op === 'condition') }, controlChance(affected, false), controlChance(affected, true)) * Math.max(0, 1 - (controlPreviews.get(affected.id)?.expectedDamage ?? 0) / Math.max(1, memberHealth(affected)));
        const landing = abilityFlightPreview(battle, caster, target, ability);
        if (landing) benefit += Math.min(target.hp, landing.fallDamage) * (landing.fallChance ?? 1);
        for (const affected of ability.recipe || ability.itemSourceId || ability.equipmentSourceId ? abilityDamageTargets(battle, caster, target, ability, ability.shape === 'burst') : [caster]) benefit += skillEffectValue(casterContext, caster, affected, { ...ability, effects: ability.effects.filter(e => e.op === 'resource') });
        // V15：治疗品对濒死或伤重的目标放开使用。
        const cost = tacticalSkillCost(skillContext, actor, ability, expectedDamage)
          * (ability.itemSourceId && itemsV15(actor) && ability.effects.some((e) => e.op === 'heal') && itemEmergency(target) ? ITEM_EMERGENCY_DISCOUNT : 1);
        battle.aiTrace?.({ stage: 'ability-value', mode: 'small', unitId, round: battle.round, abilityId: ability.id, targetId: target.id, cell: actor.pos, benefit, cost, generated: benefit > cost });
        const control = quality?.cooperation && combatHostile(target, actor, battle.combatants) ? coordinatedControl(casterContext, caster, target, ability, controlChance) : undefined;
        if (benefit > cost) plans.push({ score: (moveScore ?? baseScore) + benefit - cost + retreatValue(caster), offensive: combatHostile(target, actor, battle.combatants), path, targetId: target.id, abilityId: ability.id, kind: 'ability',
          ...(mainPreview ? { preview: mainPreview } : {}), ...(move ? { landing: move.to } : {}), ...(control ? { control } : {}) });
      }
    }
    // 单纯位移技能：只从当前位置估算；先按位置评分粗筛，再对少数落点计算途中反应与落点受击。用后仍可走剩余移动点。
    if (!battle[runtime].intentActive && path.cost === 0 && !battle.actedThisTurn.has(unitId) && !battle.hasteSelected.has(unitId)) for (const listed of actor.abilities) {
      if (!movementOnlySkill(listed) || failedAbilities.has(listed.id)) continue;
      const itemUse = battle.itemUse(actor, listed);
      if (itemUse.reason || abilityUsabilityReason(actor, itemUse.ability)) continue;
      const ability = itemUse.ability;
      const { before, after } = moveEffects(ability), effect = (before ?? after)!;
      const reach = effectiveMoveReach(actor, ability, effect, battle.conditions);
      if (!reach || moveBlockReason(actor, battle.conditions)) continue;
      const landings = effect.mode === 'blink' ? skillBlinkCells(battle, actor, reach).map((cell) => ({ cell, route: undefined as GridPath | undefined }))
        : skillPaths(battle, actor, reach).filter((p) => p.cost > 0).map((p) => ({ cell: p.cells.at(-1)!, route: p as GridPath | undefined }));
      const cost = tacticalSkillCost(skillContext, actor, ability);
      const shortlist = landings.map((l) => ({ ...l, pre: positionScore({ cells: [actor.pos!, l.cell], cost: 0 }) + (effect.mode === 'dash' ? 0 : leaveRefund(l.cell)) - worksCost(l.cell) }))
        .filter((l) => !escortCorridor.has(l.cell)).sort((a, b) => b.pre - a.pre || a.cell - b.cell).slice(0, 6);
      for (const landing of shortlist) {
        // 后撤只受警戒射击，按无借机估算；突进途中照常估算借机与警戒。
        const projected = effect.mode === 'dash' && landing.route ? arrivalAfterReactions(landing.route,true) : { actor: { ...cloneData(unit), pos: landing.cell }, loss: 0, survival: 1 };
        if (projected.actor.hp <= 0 || projected.survival < .5) continue;
        const score = landing.pre - projected.loss * 1.5 - threat * (1 - projected.survival) * memberHealth(unit) - incoming({ ...projected.actor, pos: landing.cell }) * .3 - cost;
        plans.push({ score, path, targetId: 'cell:' + landing.cell, abilityId: ability.id, kind: 'ability', landing: landing.cell });
      }
    }
  }
  if (!battle[runtime].intentActive && nonSkillActionAvailable(battle, unitId)) for (const target of foes) {
    const context = weaponContext(battle, unit, target, { charge: true });
    const path = context.reason ? undefined : chargePath(battle, unit, target);
    if (!path) continue;
    const projected=arrivalAfterReactions(path,true);
    if(projected.actor.hp<=0||projected.survival<.5)continue;
    const arrival = { ...projected.actor, pos: path.cells.at(-1)!, ...(context.landing ? { airborne: false } : {}) };
    if (escortCorridor.has(arrival.pos)) continue;
    const preview = previewAttackWithEnvironment(battle, { attacker: arrival, defender: target, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry,
      weaponOverride: context.weapon, ranged: false, charge: true, actionDamageScale: usingHaste(battle, unitId) ? hasteAttackScale(unit) : 1, ...attackModifiers(battle, arrival, target, context, { charge: true, ...({chargeDistance:path.cells.length-1, chargeStraight:straightGridPath(path.cells,field.width)}) }) });
    plans.push({ score: positionScore(path) - projected.loss*1.5 - threat*(1-projected.survival)*memberHealth(unit) - incoming(arrival)*.3 - worksCost(arrival.pos!) + Math.min(memberHealth(target), preview.expectedDamage) + (preview.expectedDamage >= memberHealth(target) ? 4 : 0), offensive: preview.expectedDamage > 0, path, targetId: target.id, kind: 'charge', preview });
  }
  if (nonSkillActionAvailable(battle, unitId)) {
    const stay: GridPath = { cells: [unit.pos!], cost: 0 };
    for (const weapon of batchWeapons(unit)) if (!battle.reloadReason(unitId, weaponModeFor(unit,weapon))) {
      const wait = unit.equipmentBatches?.find(b=>b.id===weapon.id)?.reloading;
      if (Math.max(battle.reloadCd.get(weaponReloadKey(unit,weapon)) ?? 0,...(wait ?? []).map(r=>r.turns)) <= 1 && (battle.actedThisTurn.has(unitId) || !battle.hasteAvailable(unitId))) continue;
      const reload = new Map(battle.reloadCd); reload.delete(weaponReloadKey(unit,weapon));
      const value = actionPotential({ ...battle.observationContext(), units: knownUnits, reload }, unit, undefined, true);
      plans.push({ kind: 'reload', weaponMode: weaponModeFor(unit,weapon), path: stay, score: positionScore(stay) + value * 0.5 });
    }
    if (!battle[runtime].intentActive && battle.actedThisTurn.has(unitId) && battle.hasteAvailable(unitId)) {
      const extraPaths = reachableGridPaths(field, unit.pos!, battle.movementLeft(unitId) + battle.movementBudget(unitId), allowed, stepCost, mover);
      for (const path of extraPaths.filter(p => p.cost > battle.movementLeft(unitId))) plans.push({ kind: 'haste-move', path, score: positionScore(path) - 0.25 - worksCost(path.cells.at(-1)!) });
      const flying = { ...unit, airborne: !isAirborne(unit) };
      if ((isAirborne(unit) || !flightCapabilityReason(unit, battle.conditions, battle)) && canOccupy(field, knownUnits, flying, flying.pos!)) {
        const value = incomingReduction(unit, flying) * 0.5 + (isAirborne(unit) && objective.kind !== 'annihilation' && unit.pos === field.objective.cell ? 6 : 0);
        if (value > 0) plans.push({ kind: 'haste-flight', path: stay, score: positionScore(stay) + value - worksValue });
      }
    }
  }
  const tactic = unit.side === 'ally' ? battle.allyTactic : 'balanced';
  // After two quiet rounds, a healthy attacker can commit through one affordable
  // reaction. Charging it as a recurring loss otherwise makes mutual denial an
  // endless wait. Keep the sampled survival penalty and the damaged arrival.
  if (battle.round >= 3 && tactic !== 'defensive' && !order?.hold
    && !battle.actedThisTurn.has(unitId) && !commandAttacked(battle[runtime].commandRounds, combatSide(unit, battle.combatants)).size)
    for (const plan of plans) if (plan.offensive && plan.targetId && plan.path.cost > 0 && (plan.preview?.expectedDamage ?? 0) > 0) {
      const arrival = arrivalAfterReactions(plan.path, plan.kind === 'charge');
      if (arrival.survival >= .875 && arrival.loss <= memberHealth(unit) * .35)
        plan.score += arrival.loss * 1.5;
    }
  // 逃脱任务的防守方若已经占住出口，不应为了普通位置评分主动让路。
  // 仍保留原地攻击/固守/警戒；若出口上的动作全部非法，再回退到普通候选。
  const defendsEscape = objective.kind === 'escape'
    && battle.combatants.some(other => other.id === objective.unitId && combatHostile(other, unit, battle.combatants));
  const turnKey = `${battle.seed}:${battle.round}:${unitId}`;
  const scoreTrace = battle.aiTrace ? (event: object) => battle.aiTrace!({ stage: 'scores', mode: 'small', unitId, round: battle.round, ...event }) : undefined;
  const { best, eligible, ranked } = chooseGridPlan(plans, {
    unit, objective, tactic, defendsEscape, acted: battle.actedThisTurn.has(unitId),
    focusId: battle[runtime].intentActive ? battle[runtime].actionIntent?.targetId : undefined,
    score: candidates => scoreTeamPlans(battle, unit, candidates, profile, quality, turnKey, foes, knownUnits, sightAt, cell => incoming({ ...unit, pos: cell }), scoreTrace),
  });
  battle.aiTrace?.(structuredClone({ stage: 'decision', mode: 'small', unitId, side: unit.side, round: battle.round, reconsidered,
    tactic, known: knownUnits.map(u => ({ id: u.id, side: u.side, pos: u.pos, hp: u.hp, status: u.status })),
    resources: unit.resources, movementLeft: battle.movementLeft(unitId), acted: battle.actedThisTurn.has(unitId),
    onWorks, worksValue, huntGoals, goals, regionalOrder: order, reachable: reachable.length, shortlist: shortlist.map(p => p.cells),
    positions: tracePositions, plans: plans.map(p => ({ ...p, eligible: eligible.includes(p), candidate: ranked.has(p), finalScore: ranked.get(p) })), best }));
  return { best, knownUnits };
}
