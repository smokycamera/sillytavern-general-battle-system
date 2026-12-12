import { isAirborne } from '../aerial.js';
import { isSprayer, spendSprayerFuel } from '../arms.js';
import { type AttackResolution, applyResolutionDamage, formatResolution, recordAppliedDamage } from '../damage.js';
import { startBatchReload } from '../equipment-batches.js';
import { hasteAttackScale } from '../haste.js';
import { meleeWeapon, weaponReloadKey, weaponReloadTurns } from '../loadout.js';
import { revealContacts } from '../observation.js';
import { formationMarchCost } from '../tactics.js';
import { activeConditionIds } from '../trait-sources.js';
import { mountedShotDestination, orderAttackOptions, rangedWeaponFor, vehicleShotDestination } from './attack-context.js';
import { recordAttack, resolveAttackWithEnvironment, syncPassenger } from './battle-effects.js';
import { orderReceipt, recordEvent } from './battle-events.js';
import type { MassBattle, Order } from './battle.js';
import { FORMATION_NODES, formationNode, setFormation } from './formation.js';
import { pruneArrivals, resolveDenials, vehicleDepartureReactions } from './maneuvers.js';
import { chargeDestination, diveDestination } from './movement-options.js';
import { orderReason } from './order-rules.js';

/** 先确定到达和反应，再统一应用本阶段的伤害。 */
export function resolveAttacks(battle: MassBattle, phase: '交战' | '加速', orders: Order[],
  exertion: Map<string, number>, reactions: Set<string>): void {
  let phaseUnits = structuredClone(battle.combatants);
  const arrivals = new Map<string, { node: typeof FORMATION_NODES[number]; airborne: boolean }>();
  const requestedMoves = new Set<string>(), dives = new Set<string>(), charges = new Set<string>(), withdrawals = new Set<string>(), vehicleMoves = new Set<string>();
  for (const order of orders) {
    if (orderReason(battle, order, phaseUnits)) continue;
    const actor = phaseUnits.find((u) => u.id === order.unitId)!, target = phaseUnits.find((u) => u.id === order.targetId)!;
    const diving = order.type !== 'volley' && isAirborne(actor) && !isAirborne(target);
    const withdrawal = order.type === 'volley' ? mountedShotDestination(battle, actor, target, phaseUnits) : undefined;
    const vehicleMove = order.type === 'volley' ? vehicleShotDestination(battle, actor, target, phaseUnits) : undefined;
    if (order.type === 'charge' || diving || withdrawal || vehicleMove) {
      requestedMoves.add(actor.id);
      const node = order.type === 'charge' ? chargeDestination(battle, actor, target, phaseUnits) : withdrawal ?? vehicleMove ?? diveDestination(battle, actor, target, phaseUnits);
      if (node) { arrivals.set(actor.id, { node, airborne: isAirborne(actor) && !diving }); if (diving) dives.add(actor.id); if (order.type === 'charge') charges.add(actor.id); if (withdrawal) withdrawals.add(actor.id); if (vehicleMove) vehicleMoves.add(actor.id); }
      else recordEvent(battle, { round: battle.round, kind: 'move', participants: [actor.id], text: actor.name + ' 接近路线受阻，任务未执行' });
    }
  }
  pruneArrivals(battle, arrivals);
  for (const [id, plan] of arrivals) if (vehicleMoves.has(id)) {
    const actor = battle.byId(id); exertion.set(id, formationMarchCost(actor, battle.fieldTags)); vehicleDepartureReactions(battle, actor, plan.node, reactions);
    if (actor.status !== 'ready' || actor.suppression || activeConditionIds(actor).some((c) => battle.conditions.get(c)?.skipTurn || battle.conditions.get(c)?.preventMove)) arrivals.delete(id);
  }
  pruneArrivals(battle, arrivals);
  for (const [id, { node, airborne }] of arrivals) {
    const actor = battle.byId(id), beforeNode=formationNode(actor); if(charges.has(id))delete actor.chargeInterrupted; actor.formationPosition ??= formationNode(actor).id; actor.airborne = airborne; actor.movedDuringActivation=true; setFormation(actor, node); syncPassenger(battle, actor);
    if(charges.has(id))resolveDenials(battle, actor,beforeNode,reactions,true);
    exertion.set(id, (charges.has(id) ? 2 : 1) + Number(dives.has(id)));
    recordEvent(battle, { round: battle.round, kind: 'move', participants: [id], text: `${actor.name} ${charges.has(id) ? '冲锋接近' : withdrawals.has(id) ? '骑射后撤' : vehicleMoves.has(id) ? '行进射击' : '扑击降落'}至${node.side === 'ally' ? '我方' : '敌方'}${node.wing}${{ front: '前线', rear: '支援', reserve: '预备' }[node.rank]}${dives.has(id) ? '，降落额外疲劳1' : ''}` });
  }
  revealContacts(battle.observationContext());
  phaseUnits = structuredClone(battle.combatants);
  const results: { actorId: string; targetId: string; result: AttackResolution }[] = [];
  for (const order of orders) {
    if (requestedMoves.has(order.unitId) && !arrivals.has(order.unitId)) continue;
    if (order.type === 'charge' && (!charges.has(order.unitId) || !arrivals.has(order.unitId))) continue;
    // 冲锋已支付真实接近；此处以最终近战范围复核，保留冲锋修正但不能再要求第二次助跑。
    if (orderReason(battle, order.type === 'charge' ? { ...order, type: 'attack' } : order, phaseUnits)) continue;
    const actor = phaseUnits.find((u) => u.id === order.unitId)!;
    const target = phaseUnits.find((u) => u.id === order.targetId)!;
    if (order.type !== 'volley' && isAirborne(actor) && !isAirborne(target) && !dives.has(actor.id)) continue;
    const weapon = order.type === 'volley' ? rangedWeaponFor(battle, actor, target, phaseUnits, withdrawals.has(actor.id) ? 'riding' : vehicleMoves.has(actor.id) ? 'vehicle' : false) : meleeWeapon(actor);
    if (!weapon) continue;
    delete battle.byId(actor.id).tacticalPose;
    orderReceipt(battle, order, order.haste ? '加速' : '交战', 'executed');
    exertion.set(actor.id, (order.type === 'charge' ? 2 : 1) + Number(dives.has(actor.id)));
    for (let n = 0; n < Math.min(3, weapon?.attacks ?? 1); n++) {
      const result = resolveAttackWithEnvironment(battle, { ...orderAttackOptions(battle, order, phaseUnits, false, weapon), actionDamageScale: order.haste ? hasteAttackScale(actor) : 1, defender: structuredClone(target), rng: battle.rng });
      results.push({ actorId: actor.id, targetId: target.id, result });
    }
    if (weaponReloadTurns(weapon) && order.type === 'volley' && !startBatchReload(battle.byId(actor.id),weapon,results.at(-1)?.result.participants ?? 1,weaponReloadTurns(weapon)+1)) battle.reloadCd.set(weaponReloadKey(actor, weapon), weaponReloadTurns(weapon) + 1);
    if (isSprayer(weapon)) spendSprayerFuel(battle.byId(actor.id), weapon);
  }
  for (const { actorId, targetId, result } of results) {
    const target = battle.byId(targetId);
    const loss=applyResolutionDamage(target,result);recordAppliedDamage(result,loss);result.text = formatResolution(result, target);
    recordAttack(battle, battle.byId(actorId), target, result, phase);
  }
}
