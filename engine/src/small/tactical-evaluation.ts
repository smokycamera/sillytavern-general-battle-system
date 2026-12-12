import { sameLayer } from '../aerial.js';
import { denialModifiers, denialReady } from '../arms.js';
import { combatHostile, combatSide, controlReactionAllowed } from '../battle-control.js';
import { commandAttackers, commandQuality } from '../command-v2.js';
import type { CommanderProfile } from '../commander-profile.js';
import { batchWeapons, weaponModeFor } from '../equipment-batches.js';
import { hasteAttackScale } from '../haste.js';
import { CLUE_RANGE, SPREAD_ROUNDS, liveClues, liveTraces } from '../intel.js';
import { isRangedWeapon, meleeWeapon } from '../loadout.js';
import { memberHealth } from '../member-health.js';
import { unitCount } from '../platforms.js';
import { movementPoints } from '../tactics.js';
import type { Combatant, Side } from '../types.js';
import { usingHaste } from './action-cost.js';
import { type HypotheticalSight, attackModifiers, previewAttackWithEnvironment, weaponContext } from './attack-context.js';
import { conditionMap, gridPaths, makeCombatant, runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { coordinatedScores } from './coordinated-scores.js';
import { groundBlocked } from './layers.js';
import type { GridPlan } from './plan-choice.js';
import {
  type GridPath, canOccupy, gridCostsToGoals, gridDistance, movementStepCost, reachableGridPaths,
  retreatCells, unitLineOfSight,
} from './spatial.js';
import { gridWeaponRange } from './weapon-range.js';

export function visibleLoads(units: Combatant[]): Map<string,number> {
  const loads = new Map<string,number>();
  for (const u of units) if (u.ride && u.hp > 0 && !u.ride.stranded)
    loads.set(u.ride.platformId,(loads.get(u.ride.platformId) ?? 0) + unitCount(u));
  return loads;
}

export function platformTargetBonus(target: Combatant, damage: number, loads: Map<string,number>): number {
  const passengers = loads.get(target.id);
  if (!passengers || !target.platform || damage <= 0) return 0;
  const occupancy = Math.min(1,passengers / ((target.seats ?? 1)*unitCount(target)));
  return 4 * occupancy * Math.min(1,damage / Math.max(1,memberHealth(target) / unitCount(target)));
}

/** V19 守点出击：防区活动范围内的单位被射手攻击过（本轮或上一轮），从活动范围内哪一格都打不到它，而且敌方近战一次激活内都打不到防区时，
 *  去打两次激活内够得到的那名射手，返回能攻击它的落点；射手倒下、看不见或敌方近战逼近时回到防区。 */
export function holdSortie(battle: SmallBattle, unit: Combatant, zone: number[], area: number[], foes: Combatant[], known: Combatant[]): number[] | undefined {
  const field = battle.battlefield, side = combatSide(unit, battle.combatants), arms = battle.rules.armsModel;
  const reach = Math.max(0,...batchWeapons(unit).map(w=>gridWeaponRange(w,true,arms)));
  if (!reach || foes.some(f => f.status === 'ready' && !isRangedWeapon(f.weapon) && !!meleeWeapon(f)
    && zone.some(cell => gridDistance(field, cell, f.pos!) <= movementPoints(f, battle.fieldTags) + gridWeaponRange(meleeWeapon(f), true, arms)))) return undefined;
  const shooters = commandAttackers(battle[runtime].commandRounds, side), allowed = (cell: number) => canOccupy(field, known, unit, cell);
  let best: { cells: number[]; cost: number } | undefined;
  for (const shooter of foes.filter(f => shooters.has(f.id) && isRangedWeapon(f.weapon) && area.every(cell => gridDistance(field, cell, f.pos!) > reach)).sort((a, b) => a.id.localeCompare(b.id))) {
    const cells = field.tiles.flatMap((_, cell) => gridDistance(field, cell, shooter.pos!) <= reach && allowed(cell) && !weaponContext(battle, { ...unit, pos: cell }, shooter).reason ? [cell] : []);
    const cost = cells.length ? gridCostsToGoals(field, cells, allowed, (cell, from) => movementStepCost(field, cell, unit, battle.fieldTags, from), unit).get(unit.pos!) : undefined;
    if (cost !== undefined && cost <= 2 * battle.movementBudget(unit.id) && (!best || cost < best.cost)) best = { cells, cost };
  }
  return best?.cells;
}

/** V19：§2.2 配合预判、§3 风格行为项、§2.3 大师方案比较。只读估值，不消耗战斗随机数。 */
/** One possible reaction against an observed enemy's legal next move; never sum several shots. */
export function holdOverwatchValue(battle: SmallBattle, actor: Combatant, foes: Combatant[], known: Combatant[], sight: HypotheticalSight): number {
  if (battle.overwatch.has(actor.id) || battle.overwatchReason(actor.id)) return 0;
  const field = battle.battlefield, defs = conditionMap(battle);
  const reach = Math.max(0,...batchWeapons(actor).map(w=>gridWeaponRange(w,true,battle.rules.armsModel)));
  const threats = foes.filter(foe => foe.status === 'ready' && !foe.conditions.some(c => c.dur > 0 && (defs.get(c.id)?.skipTurn || defs.get(c.id)?.preventMove))
    && battle.dist(actor, foe) <= reach + movementPoints(foe, battle.fieldTags))
    .sort((a, b) => battle.dist(actor, a) - battle.dist(actor, b) || a.id.localeCompare(b.id)).slice(0, 3);
  let value = 0;
  for (const foe of threats) {
    const paths = reachableGridPaths(field, foe.pos!, movementPoints(foe, battle.fieldTags), cell => canOccupy(field, known, foe, cell),
      (cell, from) => movementStepCost(field, cell, foe, battle.fieldTags, from), foe)
      .filter(path => path.cost > 0 && gridDistance(field, actor.pos!, path.cells.at(-1)!) <= reach)
      .sort((a, b) => a.cost - b.cost || a.cells.at(-1)! - b.cells.at(-1)!);
    for (const path of paths) {
      const target = { ...foe, pos: path.cells.at(-1)!, tacticalPose: undefined, entrenchedAt: undefined, movedDuringActivation: true };
      if (!controlReactionAllowed(actor, target, known, battle.dist(actor, target))) continue;
      const context = weaponContext(battle, actor, target, {}, known, sight);
      if (context.reason || context.landing) continue;
      const denial = denialReady(actor, defs) && battle.dist(actor, foe) > 2 && battle.dist(actor, target) <= 2 && sameLayer(actor, target);
      const mods = attackModifiers(battle, actor, target, context);
      const options = { attacker: actor, defender: target, rules: battle.rules, conditionDefs: defs, traitRegistry: battle.traitRegistry,
        weaponOverride: context.weapon, ranged: context.ranged, actionDamageScale: usingHaste(battle, actor.id) ? hasteAttackScale(actor) : 1, ...mods };
      const watched = previewAttackWithEnvironment(battle, { ...options, extraMods: [...mods.extraMods, ...(denial ? denialModifiers(target, false, true) : [])] }).expectedDamage;
      // Entering a pike's reach already permits automatic denial; credit only the extra benefit.
      const automatic = denial ? previewAttackWithEnvironment(battle, { ...options, actionDamageScale: 1, extraMods: [...mods.extraMods, ...denialModifiers(target, false, false)] }).expectedDamage : 0;
      battle.aiTrace?.({ stage: 'overwatch-preview', unitId: actor.id, targetId: target.id, cell: target.pos, watched, automatic });
      value = Math.max(value, Math.min(memberHealth(target), watched) - Math.min(memberHealth(target), automatic));
      break;
    }
  }
  return value * .5;
}

export function scoreTeamPlans(battle: SmallBattle,
  unit: Combatant, candidates: GridPlan[], profile: CommanderProfile, quality: ReturnType<typeof commandQuality>, turnKey: string,
  foes: Combatant[], known: Combatant[], sight: HypotheticalSight, incomingAt: (cell: number) => number, trace?: (event: object) => void): number[] {
  const field = battle.battlefield, own = combatSide(unit, battle.combatants);
  // 本轮尚未行动的己方单位，按先攻顺序。
  const pending = battle.turnOrder.slice(battle.turnIndex + 1).flatMap(id => {
    const ally = known.find(u => u.id === id);
    return ally && ally.status === 'ready' && ally.pos !== undefined && combatSide(ally, battle.combatants) === own && !ally.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.skipTurn) ? [ally] : [];
  });
  const budget = 3 * (foes.length + 1); let previews = 0;
  const routes = new Map<string, GridPath[]>(), none = { value: 0, damage: 0, condition: 0 };
  // §2.2 f(友军, 目标)：原地能打就用原地，否则本次激活可达、能合法攻击、路径代价最小的一格（同代价取格号小的），在那里预览一次。
  const followUp = (ally: Combatant, target: Combatant) => {
    let options = routes.get(ally.id);
    if (!options) {
      const movement = ally.conditions.some(c => c.dur > 0 && battle.conditions.get(c.id)?.preventMove) ? 0 : battle.movementBudget(ally.id);
      options = [...gridPaths(battle, ally, movement).paths].sort((a, b) => a.cost - b.cost || a.cells.at(-1)! - b.cells.at(-1)!);
      routes.set(ally.id, options);
    }
    const weapons = batchWeapons(ally), modes = weapons.map(w=>weaponModeFor(ally,w));
    const reach = Math.max(0,...weapons.map(w=>gridWeaponRange(w,true,battle.rules.armsModel)));
    for (const route of options) {
      const cell = route.cells.at(-1)!;
      if (gridDistance(field, cell, target.pos!) > reach) continue;
      const at = route.cost ? { ...ally, pos: cell, movedDuringActivation: true } : ally;
      for (const weaponMode of modes) {
        const context = weaponContext(battle, at, target, { weaponMode }, known, sight);
        if (context.reason) continue;
        // 预算用完时不再预览，相关候选不加分。
        if (previews >= budget) return undefined;
        previews++;
        const preview = previewAttackWithEnvironment(battle, { attacker: at, defender: target, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry, weaponOverride: context.weapon, ranged: context.ranged, ...attackModifiers(battle, at, target, context) });
        return { value: Math.min(memberHealth(target), preview.expectedDamage) + (preview.conditionValue ?? 0), damage: preview.expectedDamage, condition: preview.conditionValue ?? 0 };
      }
    }
    return none;
  };
  const scores = coordinatedScores(candidates, {
    unit, foes, pending, profile, quality, turnKey, trace, layered: !!field.layerVersion, preview: followUp,
    context: () => ({
      field, unit, foes, side: own, rounds: battle[runtime].commandRounds, incomingAt,
      friends: known.filter(u => u.status === 'ready' && u.pos !== undefined && combatSide(u, battle.combatants) === own),
      movement: battle.movementBudget(unit.id), health: memberHealth(unit),
      range: Math.max(0, ...batchWeapons(unit).map(w => gridWeaponRange(w, true, battle.rules.armsModel))),
      reach: foe => gridWeaponRange(meleeWeapon(foe), true, battle.rules.armsModel),
    }),
  });
  battle.aiTrace?.({ stage: 'command-previews', mode: 'small', unitId: unit.id, round: battle.round, ability: profile.ability, previews, budget });
  return scores;
}

/** 看不见敌军时的去向，只用本阵营已知事实：最后目击 → 未定位来袭的方向 → 朝敌方来向扫视近两轮没看过的地格；
 *  白天开阔地全图在望仍无敌踪时，才回到两格近距搜查潜伏者。 */
export function huntPlan(battle: SmallBattle, unit: Combatant, known: Combatant[]): { goals: number[]; focus: number; lead: boolean } {
  const field = battle.battlefield, side = unit.side;
  // 每次盲区决策照旧刷新两格搜查记录（地图上的已搜索标记）；它的目标只在最后一档使用。
  const close = searchDestination(battle, unit, known), view = battle.visibleCells(side);
  const memory = battle[runtime].intel[side] ??= { traces: [], clues: [] };
  const viewed = memory.viewed?.length === view.length ? memory.viewed : memory.viewed = Array<number>(view.length).fill(0);
  view.forEach((seen, cell) => { if (seen) viewed[cell] = battle.round; });
  const reach = gridCostsToGoals(field, [unit.pos!], (cell) => canOccupy(field, known, unit, cell), (cell, from) => movementStepCost(field, cell, unit, battle.fieldTags, from), unit);
  const cost = (cell: number) => reach.get(cell) ?? 1000 + gridDistance(field, unit.pos!, cell);
  const unseen = (cell: number) => !view[cell] && !groundBlocked(field, cell);
  const fresh = (cell: number) => unseen(cell) && viewed[cell]! <= Math.max(0, battle.round - 2);
  const nearest = (cells: number[], score = cost) => cells.reduce((best, cell) => score(cell) < score(best) || score(cell) === score(best) && cell < best ? cell : best);
  const leads: { focus: number; age: number }[] = [];
  for (const trace of liveTraces(battle[runtime].intel, side, battle.round, new Set(known.map((u) => u.id)))) {
    if (trace.cell === undefined) continue;
    const age = battle.round - trace.round, origin = trace.cell;
    // 最后目击点一旦亲眼查过没人就记下，之后不再因它暂时出了视野而折回。
    if (view[origin]) trace.checked = true;
    if (!trace.checked) { leads.push({ focus: origin, age }); continue; }
    if (age > SPREAD_ROUNDS) continue;
    // 查过无人：搜它这几轮走得到、近两轮又没看过的地方，离目击点越近越先查。
    const radius = (age + 1) * Math.max(1, trace.mp ?? 3);
    const cells = field.tiles.flatMap((_, cell) => fresh(cell) && gridDistance(field, origin, cell) <= radius ? [cell] : []);
    if (cells.length) leads.push({ focus: nearest(cells, (cell) => gridDistance(field, origin, cell) + cost(cell) / 2), age });
  }
  for (const clue of liveClues(battle[runtime].intel, side, battle.round)) {
    if (clue.cell === undefined) continue;
    const victim = makeCombatant({ id: '', name: '', side, pos: clue.cell, airborne: false });
    const cells = field.tiles.flatMap((_, cell) => unseen(cell) && cell !== clue.cell && gridDistance(field, cell, clue.cell!) <= CLUE_RANGE
      && unitLineOfSight(field, { ...victim, pos: cell, side: side === 'enemy' ? 'ally' : 'enemy' }, victim) ? [cell] : []);
    if (cells.length) leads.push({ focus: nearest(cells), age: battle.round - clue.round });
  }
  // 新线索优先：每旧一轮相当于多走两格。
  const lead = leads.sort((a, b) => cost(a.focus) + a.age * 2 - cost(b.focus) - b.age * 2 || a.focus - b.focus)[0];
  if (lead) return { goals: [lead.focus], focus: lead.focus, lead: true };
  // 敌方从其撤离边一侧进场，每轮至多推进约三格：先扫它们此时可能已到达、近两轮又没看过的地格。
  const edge = [...new Set(battle.combatants.filter(u => u.side !== side).flatMap(u => retreatCells(field, u.side)))];
  const edgeDistance = new Map<number, number>(), fromEdge = (cell: number) => {
    if (!edge.length) return 0;
    if (!edgeDistance.has(cell)) edgeDistance.set(cell, Math.min(...edge.map((p) => gridDistance(field, cell, p))));
    return edgeDistance.get(cell)!;
  };
  const open = [...reach.keys()].filter(fresh);
  const likely = open.filter((cell) => fromEdge(cell) <= 3 * (battle.round + 1));
  const sweep = likely.length ? likely : open;
  if (!sweep.length) return { goals: [close], focus: close, lead: false };
  const focus = nearest(sweep, (cell) => cost(cell) + fromEdge(cell) / 2);
  return { goals: [focus], focus, lead: false };
}

// F2 推定敌人只沿用离开视野时的属性。
export function presumedFoes(battle: SmallBattle, side: Side, known: Combatant[]): Combatant[] {
  return liveTraces(battle[runtime].intel, side, battle.round, new Set(known.map((u) => u.id))).flatMap((trace) => {
    const unit = trace.cell === undefined || trace.checked || trace.routing || battle.round - trace.round > 1 ? undefined : trace.seen;
    return unit ? [{ ...unit, pos: trace.cell, status: 'ready' as const, airborne: trace.layer === 'air', elevation: trace.layer === 'top' ? 1 : undefined }] : [];
  });
}

function searchDestination(battle: SmallBattle, unit: Combatant, known: Combatant[]): number {
  const field = battle.battlefield;
  const coverage = battle[runtime].searchCoverage[unit.side] ??= Array(field.tiles.length).fill(0);
  const observers = known.filter(other => !combatHostile(other, unit, battle.combatants) && other.status === 'ready');
  for (let cell = 0; cell < field.tiles.length; cell++) {
    // 两格内才足以排查潜伏者；远处看得见地形不等于排除了伏兵。
    if (observers.some(observer => gridDistance(field, observer.pos!, cell) <= 2
      && unitLineOfSight(field, observer, { ...observer, pos: cell, airborne: false }))) coverage[cell] = battle.round;
  }
  const reachable = gridCostsToGoals(field, [unit.pos!], cell => canOccupy(field, known, unit, cell), (cell, from) => movementStepCost(field, cell, unit, battle.fieldTags, from), unit);
  const owner = (cell:number) => [...observers].sort((a,b)=>gridDistance(field,a.pos!,cell)-gridDistance(field,b.pos!,cell)||a.id.localeCompare(b.id))[0]?.id;
  const assigned = [...reachable.keys()].filter(p=>owner(p)===unit.id && (coverage[p]??0)<battle.round-1);
  return (assigned.length?assigned:[...reachable.keys()]).sort((a, b) => (coverage[a] ?? 0) - (coverage[b] ?? 0)
    || reachable.get(a)! - reachable.get(b)! || a - b)[0] ?? unit.pos!;
}
