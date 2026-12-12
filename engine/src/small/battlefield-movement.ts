import { isAirborne, sameLayer } from '../aerial.js';
import { denialModifiers, denialReady, spendSprayerFuel } from '../arms.js';
import { combatHostile, controlPolicy, controlReactionAllowed } from '../battle-control.js';
import { baseMechanism } from '../data/weapons.js';
import { startBatchReload, weaponModeFor } from '../equipment-batches.js';
import { agileDisengage, meleeWeapon, mountedShooting, weaponReloadKey, weaponReloadTurns } from '../loadout.js';
import { memberHealth } from '../member-health.js';
import { canSpot, revealContacts } from '../observation.js';
import type { Combatant } from '../types.js';
import { activateHasteMovement, nonSkillActionAvailable, spendAction } from './action-cost.js';
import { attackModifiers, weaponContext } from './attack-context.js';
import { resolveAttackWithEnvironment, sprayVictims, sprays } from './attack.js';
import { applyOnHitTraits, checkDeath, checkGridObjective, resolveFlightStates, settleAreaEffects } from './battle-effects.js';
import { recordEvent } from './battle-events.js';
import { conditionMap, runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { reportsHeights, surfaceHeightAt } from './height-map.js';
import { meleeContact, terrainExposure } from './layers.js';
import {
  type GridPath, canOccupy, cellLabel, deploymentDepth, findGridPath, gridDistance, movementNeighbors,
  movementStepCost, reportPlaceLabel, retreatCells,
} from './spatial.js';

/** 距离带名称：0=接战 1=近距 2~3=中距 4+=远距 */
export function bandLabel(d: number): string {
  if (d <= 0) return '接战';
  if (d === 1) return '近距';
  if (d <= 3) return '中距';
  return '远距';
}

/** R2 拒止：本次移动的起点与这一步的出发格都在2格外、这一步进入2格内。 */
export function findDenialSources(battle: SmallBattle, actor: Combatant, origin: number, from: number, to: number, spent = battle.reactionSpent, units = battle.visibleCombatants(actor.side)): Combatant[] {
  if (isAirborne(actor)) return [];
  const arrival = {...actor,pos:to};
  return units.filter(holder => combatHostile(holder,actor,battle.combatants) && denialReady(holder,conditionMap(battle)) && !spent.has(holder.id)
    && !(holder.denialTriggered?.round === battle.round && holder.denialTriggered.targets.includes(actor.id))
    && gridDistance(battle.battlefield,holder.pos!,origin)>2 && gridDistance(battle.battlefield,holder.pos!,from)>2 && gridDistance(battle.battlefield,holder.pos!,to)<=2 && sameLayer(holder,arrival)
    && canSpot(battle.observationContext(),holder,arrival) && !weaponContext(battle, holder,arrival,{weaponMode:weaponModeFor(holder,meleeWeapon(holder))}).reason);
}

function resolveDenials(battle: SmallBattle, actor: Combatant, origin: number, from: number, charging: boolean): void {
  for (const holder of findDenialSources(battle, actor,origin,from,actor.pos!,battle.reactionSpent,battle.combatants).sort((a,b)=>a.id.localeCompare(b.id))) {
    if (actor.status !== 'ready') break;
    const watching = battle.overwatch.has(holder.id);
    battle.reactionSpent.add(holder.id); battle.overwatch.delete(holder.id);
    if (holder.denialTriggered?.round !== battle.round) holder.denialTriggered = {round:battle.round,targets:[]};
    holder.denialTriggered!.targets.push(actor.id);
    const before = actor.scale === 'hero' ? memberHealth(actor) : actor.hp, weapon = meleeWeapon(holder)!;
    const result = resolveAttackWithEnvironment(battle, {attacker:holder,defender:actor,rng:battle.rng,rules:battle.rules,conditionDefs:conditionMap(battle),traitRegistry:battle.traitRegistry,ranged:false,weaponOverride:weapon,opportunity:true,actionDamageScale:watching?battle.hasteOverwatch.get(holder.id)??1:1,extraMods:denialModifiers(actor,charging,watching)});
    const interrupted = charging && (actor.scale === 'hero' ? result.finalDamage>0 : actor.hp<before);
    if (interrupted) actor.chargeInterrupted = true;
    recordEvent(battle, {round:battle.round,kind:'attack',participants:[holder.id,actor.id],text:(watching?'警戒拒止反应｜':'拒止反应｜')+result.text+(interrupted?'；'+actor.name+'的冲锋被拒止，失去冲锋加成':''),resolution:result});
    if (result.hit) applyOnHitTraits(battle, holder,actor,result); checkDeath(battle, actor,holder);
  }
}

export function pathPreview(battle: SmallBattle, actorId: string, cell: number): { path?: GridPath; reason?: string; risks: string[] } {
  const field = battle.battlefield;
  const actor = battle.byId(actorId);
  if (actor.ride?.mode === 'aboard' || actor.status !== 'ready' || (battle[runtime].started && !battle.isTurnOf(actorId)) || battle.isOver()) return { reason: '当前单位不能移动', risks: [] };
  const known = battle.visibleCombatants(actor.side);
  const mover = battle.platforms.mover(actor);
  const path = battle[runtime].gridPathsMemo?.get(actor)?.get(battle.movementLeft(actorId))?.byCell.get(cell) ?? findGridPath(field, mover.pos!, cell, (n) => canOccupy(field, known, mover, n), (n, from) => movementStepCost(field, n, mover, battle.fieldTags, from), mover);
  if (!path) return { reason: '路径受阻或落点容量不足', risks: [] };
  if (path.cost > battle.movementLeft(actorId)) return { reason: '移动点不足', risks: [] };
  const denialSources = new Set<string>();
  for (let i = 1; i < path.cells.length; i++) {
    for (const holder of findDenialSources(battle, actor,path.cells[0]!,path.cells[i-1]!,path.cells[i]!,battle.reactionSpent,known)) denialSources.add(holder.id);
  }
  const denialRisks = known.filter(u => denialSources.has(u.id)).map(u => u.name+'可能拒止一次');
  const risks = known.filter((u) => combatHostile(u, actor, battle.combatants) && u.status === 'ready' && !battle.reactionSpent.has(u.id) && !u.suppression && !u.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn || battle.conditions.get(c.id)?.preventAttack)
    && path.cells.slice(1).some((n, i) => {
      const previous = path.cells[i]!, ridingAway = agileDisengage(actor) || mountedShooting(actor) && deploymentDepth(field, actor.side, n) < deploymentDepth(field, actor.side, previous);
      return !ridingAway && !!meleeWeapon(u) && meleeContact(field,u,{...actor,pos:previous}) && gridDistance(field, u.pos!, previous) === 1 && (gridDistance(field, u.pos!, n) > 1||!meleeContact(field,u,{...actor,pos:n}))
        || battle.overwatch.has(u.id) && !weaponContext(battle, u, { ...actor, pos: n }).reason;
    }))
    .map((u) => u.name + '可能反应一次');
  return { path, risks: [...new Set([...risks,...denialRisks])] };
}

export function moveTo(battle: SmallBattle, actorId: string, cell: number, attackMovement = false): void {
  if (['charmed','confused'].includes(controlPolicy(battle.byId(actorId)) ?? '') && !battle[runtime].controlledExecution.has(actorId)) throw Error('控制期间由受约束AI行动');
  const preview = battle.pathPreview(actorId, cell);
  if (!preview.path) throw new Error(preview.reason ?? '不能移动');
  walkPath(battle, actorId, preview.path, { spend: true, haste: !attackMovement, opportunity: true, charging: attackMovement });
}

/** 沿已规划路线逐格移动，逐格结算区域、目标、侦察与反应。普通移动消耗移动点；技能位移按路线自带格数，
 *  不动用移动点；后撤（opportunity=false）不触发近战借机，仍受警戒。 */
export function walkPath(battle: SmallBattle, actorId: string, path: GridPath, opts: { spend: boolean; haste: boolean; opportunity: boolean; charging?: boolean; skill?: { verb: string; phase: 'before' | 'after' } }): void {
  const actor = battle.byId(actorId); const field = battle.battlefield;
  const mover = battle.platforms.mover(actor);
  let budget = path.cost;
  for (const next of path.cells.slice(1)) {
    if (actor.status !== 'ready' || actor.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn || battle.conditions.get(c.id)?.preventMove)) break;
    if (mover.escapeStepRound === battle.round) break;
    const escaping = terrainExposure(field, mover.pos, mover);
    const stepCost = movementStepCost(field, next, mover, battle.fieldTags, actor.pos);
    if (!movementNeighbors(field, actor.pos!, mover).includes(next) || stepCost > (opts.spend ? battle.movementLeft(actorId) : budget)) break;
    if (!canOccupy(field, battle.combatants, mover, next)) break;
    if (opts.haste) activateHasteMovement(battle, actorId);
    const previous = actor.pos!, heights = reportsHeights(field) && !isAirborne(actor);
    const fromHeight = heights ? surfaceHeightAt(field, previous, actor) : undefined;
    delete actor.tacticalPose;
    if (escaping) actor.escapeStepRound = mover.escapeStepRound = battle.round;
    actor.pos = next;
    if (opts.spend) battle.movementSpent.set(actorId, (battle.movementSpent.get(actorId) ?? 0) + stepCost); else budget -= stepCost;
    actor.movedDuringActivation = true; battle.movedThisTurn.add(actorId);
    settleAreaEffects(battle); if (actor.status !== 'ready') break;
    checkGridObjective(battle, false);
    revealContacts(battle.observationContext());
    const toHeight = heights ? surfaceHeightAt(field, next, actor) : undefined;
    recordEvent(battle, { round: battle.round, kind: 'move', participants: [actor.id], move: { from: previous, to: next, ...(heights ? { fromHeight, toHeight } : {}), ...(opts.skill ? { skill: opts.skill.phase } : {}) },
      text: `${actor.name} ${opts.skill ? opts.skill.verb + ' ' : ''}${cellLabel(field, previous)}${fromHeight !== toHeight ? '(高度' + fromHeight + ')' : ''}→${reportPlaceLabel(field, next, actor)}` });
    resolveDenials(battle, actor,path.cells[0]!,previous,!!opts.charging);
    for (const foe of [...battle.combatants].sort((a, b) => a.id.localeCompare(b.id))) {
      if (actor.status !== 'ready') break;
      if (!controlReactionAllowed(foe, actor, battle.combatants, battle.dist(foe,actor)) || !combatHostile(foe, actor, battle.combatants) || foe.status !== 'ready' || foe.suppression || battle.reactionSpent.has(foe.id) || foe.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn || battle.conditions.get(c.id)?.preventAttack && baseMechanism(meleeWeapon(foe)) !== 'natural')) continue;
      const reactionWeapon = meleeWeapon(foe);
      const ridingAway = !opts.opportunity || agileDisengage(actor) || mountedShooting(actor) && deploymentDepth(field, actor.side, next) < deploymentDepth(field, actor.side, previous);
      const opportunity = !ridingAway && !!reactionWeapon && meleeContact(field,foe,{...actor,pos:previous}) && gridDistance(field, foe.pos!, previous) === 1 && (gridDistance(field, foe.pos!, next) > 1||!meleeContact(field,foe,actor));
      const watching = battle.overwatch.has(foe.id) && !weaponContext(battle, foe, actor).reason;
      if (!opportunity && !watching) continue;
      battle.reactionSpent.add(foe.id); battle.overwatch.delete(foe.id);
      const context = weaponContext(battle, foe, actor, { weaponMode: opportunity ? weaponModeFor(foe,reactionWeapon) : 'auto' });
      // R16 警戒喷射同样覆盖扇形、消耗燃料。
      const spray = !opportunity && sprays(context.weapon);
      let fired = 0;
  for (const victim of spray ? sprayVictims(battle, foe, actor) : [actor]) {
        const result = resolveAttackWithEnvironment(battle, { attacker: foe, defender: victim, rng: battle.rng, rules: battle.rules,
          conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry,
          ...attackModifiers(battle, foe, victim, context),
          actionDamageScale: !opportunity ? battle.hasteOverwatch.get(foe.id) ?? 1 : 1,
          opportunity, ranged: !opportunity && context.ranged, weaponOverride: opportunity ? reactionWeapon : context.weapon });
        fired = Math.max(fired,result.participants ?? 1);
        recordEvent(battle, { round: battle.round, kind: 'attack', text: (opportunity ? '借机' : '警戒') + '反应｜' + result.text, resolution: result });
        if (result.hit) applyOnHitTraits(battle, foe, victim, result);
        checkDeath(battle, victim, foe);
      }
      if (spray) spendSprayerFuel(foe, context.weapon);
      if (!opportunity && context.ranged && weaponReloadTurns(context.weapon) && !startBatchReload(foe,context.weapon,fired,weaponReloadTurns(context.weapon)+1)) battle.reloadCd.set(weaponReloadKey(foe, context.weapon), weaponReloadTurns(context.weapon) + 1);
      resolveFlightStates(battle);
    }
  }
  checkGridObjective(battle, false);
}

export function moveReason(battle: SmallBattle, actor: Combatant): string | undefined {
  if (actor.ride?.mode === 'aboard') return '离开后可独立移动';
  return battle.reachableCells(actor.id).some((p) => p.cost > 0) ? undefined : '没有可用上限内的可移动落点';
}

export function moveUnit(battle: SmallBattle, actorId: string, dir: 'advance' | 'withdraw'): void {
  const actor = battle.byId(actorId), carrier = battle.platforms.carrier(actor);
  if (carrier && actor.ride?.mode === 'mount' && !battle.platforms.canDrive(actor,carrier)) throw Error('当前控制状态无法驾驭平台');
  if (actor.ride?.mode === 'aboard') throw Error('离开后可独立移动');
  const destinations = battle.reachableCells(actorId).filter((p) => p.cost > 0).sort((a, b) => {
    const score = (path: GridPath) => Math.min(...battle.combatants.filter((u) => combatHostile(u, actor, battle.combatants) && u.status === 'ready').map((u) => gridDistance(battle.battlefield, path.cells.at(-1)!, u.pos!)));
    return (dir === 'advance' ? 1 : -1) * (score(a) - score(b)) || a.cost - b.cost;
  });
  if (!destinations.length) throw new Error('没有可移动落点');
  battle.moveTo(actorId, destinations[0]!.cells.at(-1)!);
}

export function retreat(battle: SmallBattle, actorId: string, opts: { bypassTurn?: boolean } = {}): void {
  const actor = battle.byId(actorId), carrier = battle.platforms.carrier(actor);
  if (carrier && (actor.ride?.mode === 'aboard' || !battle.platforms.canDrive(actor,carrier))) throw Error('须先离开平台才能独立撤离');
  if (!retreatCells(battle.battlefield, actor.side).includes(actor.pos!)) throw new Error('先移动到己方地图边缘再撤离');
  if (!opts.bypassTurn && battle[runtime].started && !battle.isTurnOf(actorId)) {
    throw new Error(`现在不是 ${actor.name} 的回合`);
  }
  if (actor.status !== 'ready') throw new Error(`${actor.name} 无法行动（${actor.status}）`);
  if (!opts.bypassTurn && !nonSkillActionAvailable(battle, actorId)) throw new Error('本回合主行动已使用');
  const foes = battle.combatants.filter((c) => combatHostile(c, actor, battle.combatants) && c.status === 'ready');
  const minD = foes.length ? Math.min(...foes.map((f) => battle.dist(actor, f))) : Infinity;
  if (minD < 2) {
    throw new Error(`距离不足（最近敌人仅 ${bandLabel(minD === Infinity ? 99 : minD)}），先脱离接触再撤离`);
  }
  if (!opts.bypassTurn) spendAction(battle, actorId);
  actor.status = 'fled';
  if (battle[runtime].hasPlatforms) {
    const mover = battle.platforms.mover(actor);
    mover.status = 'fled';
    battle.platforms.reconcile(mover);
  }
  recordEvent(battle, { round: battle.round, kind: 'move', participants: [actor.id], text: `${actor.name} 撤离战场` });
  checkGridObjective(battle, false);
}
