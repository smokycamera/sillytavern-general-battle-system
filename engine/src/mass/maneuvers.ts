import { flightCapabilityReason, hasFlightAbility, isAirborne, sameLayer } from '../aerial.js';
import { denialModifiers } from '../arms.js';
import { combatHostile, controlReactionAllowed } from '../battle-control.js';
import { baseMechanism } from '../data/weapons.js';
import { engagementWidth, sharedParticipants } from '../exposure.js';
import { meleeWeapon } from '../loadout.js';
import { formationMarchCost, formationMarchSteps, movementFraction } from '../tactics.js';
import type { Combatant } from '../types.js';
import { recordAttack, resolveAttackWithEnvironment, syncPassenger } from './battle-effects.js';
import { orderReceipt, recordEvent } from './battle-events.js';
import { conditionMap } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import {
  FORMATION_NODES, type FormationNode, deployVanguardFormation, formationDistance, formationNode,
  formationNodeDistance, needsFormationHost, setFormation,
} from './formation.js';
import { denialSources, maneuverDestination, takeoffThreats } from './movement-options.js';
import { orderReason } from './order-rules.js';

export function prepareFormation(battle: MassBattle): void {
  const units = structuredClone(battle.combatants);
  for (const unit of units) {
    const node = formationNode(unit); if (node.side !== unit.side) throw new Error('开战部署不能位于敌方阵位');
    if (unit.airborne === undefined && !flightCapabilityReason(unit, battle.conditions, battle)) unit.airborne = true;
    if (hasFlightAbility(unit, battle) && unit.formationPosition === undefined) unit.formationPosition = node.id;
  }
  const attached = new Map<string, string>();
  for (const hero of units.filter(u => needsFormationHost(u, battle)).sort((a, b) => a.id.localeCompare(b.id))) {
    const hosts = units.filter((u) => u.side === hero.side && u.scale !== 'hero' && u.status === 'ready' && !attached.has(u.id) && (!isAirborne(u) || (u.body ?? 'human') !== 'human'));
    const host = hosts.sort((a, b) => formationDistance(hero, a) - formationDistance(hero, b) || a.id.localeCompare(b.id))[0];
    if (!host) {
      if (battle.formationSlots !== undefined) continue; // Independent hero, not a fabricated company.
      throw new Error('普通人物需要随队编队；无所在编队时请使用小战或明确独立平台');
    }
    attached.set(host.id, hero.id); setFormation(hero, formationNode(host));
  }
  for (const node of FORMATION_NODES) for (const air of [false, true]) {
    if (units.filter((u) => u.status === 'ready' && ![...attached.values()].includes(u.id) && isAirborne(u) === air && formationNode(u).id === node.id).length > (battle.formationSlots ?? 3)) throw new Error(`宏观阵位每层容量为${battle.formationSlots ?? 3}支单位，请调整战前部署`);
  }
  const vanguard = deployVanguardFormation(units, attached, battle.formationSlots ?? 3);
  battle.attached = attached;
  for (const unit of battle.combatants) { const placed = units.find((u) => u.id === unit.id)!; unit.tags = placed.tags; if (placed.airborne !== undefined) unit.airborne = placed.airborne; if (placed.formationPosition !== undefined) unit.formationPosition = placed.formationPosition; if (placed.vanguardOrigin) unit.vanguardOrigin = placed.vanguardOrigin; }
  for (const move of vanguard) recordEvent(battle, { round: 1, kind: 'move', participants: [move.id], text: battle.byId(move.id).name + (move.from.id === move.to.id ? ' 先锋部署：保持阵位' : ` 先锋部署：前出至${move.to.wing}${{ front: '前线', rear: '支援', reserve: '预备' }[move.to.rank]}`) });
}

export function pruneArrivals(battle: MassBattle, plans: Map<string, { node: typeof FORMATION_NODES[number]; airborne: boolean }>): void {
  let cancelled: boolean;
  do {
    cancelled = false;
    for (const node of FORMATION_NODES) for (const air of [false, true]) {
      const occupants = battle.combatants.filter((u) => u.status === 'ready' && !battle.isAttached(u.id)
        && (plans.get(u.id)?.node ?? formationNode(u)).id === node.id && (plans.get(u.id)?.airborne ?? isAirborne(u)) === air);
      if (occupants.length > (battle.formationSlots ?? 3) || new Set(occupants.map((u) => u.side)).size > 1) for (const u of occupants) if (plans.delete(u.id)) {
        cancelled = true; recordEvent(battle, { round: battle.round, kind: 'move', participants: [u.id], text: `${u.name} 落点或机动发生同层冲突，任务未执行` });
      }
    }
  } while (cancelled);
}

export function resolveDenials(battle: MassBattle, actor: Combatant, before: FormationNode, spent: Set<string>, charging: boolean): void {
  const prior={...actor,formationPosition:before.id};
  for(const holder of denialSources(battle, prior,formationNode(actor),battle.combatants,spent).sort((a,b)=>a.id.localeCompare(b.id))){
    if(actor.status!=='ready')break;
    spent.add(holder.id);holder.denialTriggered={round:battle.round,targets:[actor.id]};
    const members=actor.hp,weapon=meleeWeapon(holder)!;
    const result=resolveAttackWithEnvironment(battle, {attacker:holder,defender:actor,weaponOverride:weapon,ranged:false,opportunity:true,rules:battle.rules,rng:battle.rng,conditionDefs:conditionMap(battle),traitRegistry:battle.traitRegistry,extraMods:denialModifiers(actor,charging)});
    const interrupted=charging&&(actor.scale==='hero'?result.finalDamage>0:actor.hp<members);if(interrupted)actor.chargeInterrupted=true;
    if(interrupted) result.text+='；'+actor.name+'的冲锋被拒止，失去冲锋加成';
    recordAttack(battle, holder,actor,result,'拒止反应');
  }
}

function takeoffReactions(battle: MassBattle, actor: Combatant, spent: Set<string>): void {
  for (const foe of takeoffThreats(battle, actor).sort((a, b) => a.id.localeCompare(b.id))) {
    if (actor.status !== 'ready' || flightCapabilityReason(actor, battle.conditions, battle)) break;
    const weapon = meleeWeapon(foe);
    if (!controlReactionAllowed(foe, actor, battle.combatants, formationDistance(foe,actor)) || !combatHostile(foe, actor, battle.combatants) || foe.status !== 'ready' || battle.isAttached(foe.id) || isAirborne(foe) || formationDistance(foe, actor) > 1 || !weapon || foe.suppression || spent.has(foe.id)
      || foe.conditions.some((c) => battle.conditions.get(c.id)?.skipTurn || battle.conditions.get(c.id)?.preventAttack && baseMechanism(meleeWeapon(foe)) !== 'natural')) continue;
    spent.add(foe.id);
    const result = resolveAttackWithEnvironment(battle, { attacker: foe, defender: actor, rng: battle.rng, rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry,
      weaponOverride: weapon, ranged: false, participants: sharedParticipants(foe, battle.combatants.filter((u) => !isAirborne(u) && formationNode(u).id === formationNode(foe).id), engagementWidth(foe, actor, false, undefined, battle.fieldTags), actor, false) });
    recordAttack(battle, foe, actor, result, '起飞借机');
  }
}

export function executeManeuvers(battle: MassBattle, orders: Order[], exertion: Map<string, number>, reactions: Set<string>): void {
  const units = structuredClone(battle.combatants), plans = new Map<string, { node: typeof FORMATION_NODES[number]; airborne: boolean }>();
  for (const order of orders) {
    if (orderReason(battle, order, units)) continue;
    const actor = battle.byId(order.unitId), node = formationNode(actor);
    if (order.type === 'retreat') { actor.status = 'fled'; orderReceipt(battle, order, '机动', 'executed'); continue; }
    if (order.type === 'takeoff' || order.type === 'land') plans.set(actor.id, { node, airborne: order.type === 'takeoff' });
    else { const destination = maneuverDestination(battle, order, units);
      if (actor.numericModel) actor.marchRemainder = movementFraction(formationMarchSteps(actor, battle.fieldTags));
      if (destination.id !== node.id) plans.set(actor.id, { node: destination, airborne: isAirborne(actor) });
      else if (actor.numericModel) { orderReceipt(battle, order, '机动', 'executed'); recordEvent(battle, {round:battle.round,kind:'move',participants:[actor.id],text:actor.name+' 缓慢机动，余量保留至下轮'}); }
    }
  }
  pruneArrivals(battle, plans);
  for (const [id, plan] of plans) {
    const actor = battle.byId(id);
    if (plan.airborne && !isAirborne(actor)) {
      exertion.set(id, formationMarchCost(actor, battle.fieldTags)); takeoffReactions(battle, actor, reactions);
      if (flightCapabilityReason(actor, battle.conditions, battle)) { plans.delete(id); recordEvent(battle, { round: battle.round, kind: 'move', participants: [id], text: `${actor.name} 起飞被反应中断，主任务已使用` }); }
    }
  }
  pruneArrivals(battle, plans);
  for (const [id, plan] of plans) {
    const actor = battle.byId(id); if (actor.status !== 'ready') continue;
    const beforeNode = formationNode(actor);
    const changedLayer = isAirborne(actor) !== plan.airborne;
    if (changedLayer || actor.formationPosition !== undefined) { actor.formationPosition ??= formationNode(actor).id; actor.airborne = plan.airborne; }
    actor.movedDuringActivation = true; setFormation(actor, plan.node); syncPassenger(battle, actor); exertion.set(id, formationMarchCost(actor, battle.fieldTags));
    const intent = orders.find((o) => o.unitId === id); if(!changedLayer && intent?.type==='rank-forward')resolveDenials(battle, actor,beforeNode,reactions,false); if (intent) orderReceipt(battle, intent, '机动', 'executed');
    recordEvent(battle, { round: battle.round, kind: 'move', participants: [id], text: `${actor.name} ${changedLayer ? plan.airborne ? '起飞' : '降落' : '机动'}至${plan.node.side === 'ally' ? '我方' : '敌方'}${plan.node.wing}${{ front: '前线', rear: '支援', reserve: '预备' }[plan.node.rank]}${plan.airborne ? '空域' : '地面'}` });
  }
}

export function updateFrontControl(battle: MassBattle): void {
  for (const wing of ['左翼', '中军', '右翼']) {
    const sides = new Set(battle.combatants.filter((u) => u.status === 'ready' && !battle.isAttached(u.id) && !isAirborne(u) && formationNode(u).wing === wing && battle.rankOf(u) === 'front').map((u) => u.side));
    battle.frontControl[wing] = sides.size > 1 ? 'contested' : sides.has('ally') ? 'ally' : sides.has('enemy') ? 'enemy' : 'empty';
  }
}

export function vehicleDepartureReactions(battle: MassBattle, actor: Combatant, destination: typeof FORMATION_NODES[number], spent: Set<string>): void {
  for (const foe of takeoffThreats(battle, actor).filter((u) => formationNodeDistance(formationNode(u), destination) > 1).sort((a, b) => a.id.localeCompare(b.id))) {
    if (actor.status !== 'ready') break;
    if (spent.has(foe.id) || !controlReactionAllowed(foe,actor,battle.combatants,formationDistance(foe,actor))) continue;
    spent.add(foe.id);
    const result = resolveAttackWithEnvironment(battle, { attacker: foe, defender: actor, weaponOverride: meleeWeapon(foe), ranged: false, rng: battle.rng,
      rules: battle.rules, conditionDefs: conditionMap(battle), traitRegistry: battle.traitRegistry,
      participants: sharedParticipants(foe, battle.combatants.filter((u) => sameLayer(foe, u) && formationNode(u).id === formationNode(foe).id), engagementWidth(foe, actor, false, undefined, battle.fieldTags), actor, false) });
    recordAttack(battle, foe, actor, result, '车辆脱离借机');
  }
}
