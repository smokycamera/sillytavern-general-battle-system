import { isAirborne } from '../aerial.js';
import { reconcileBattleControls } from '../battle-control.js';
import type { FeedbackUnit } from '../battle-feedback.js';
import { noteCommandAttack } from '../command-v2.js';
import { feedbackEffects, feedbackResourceName } from '../feedback-effects.js';
import { noteClue, noteSightings } from '../intel.js';
import { observeEvent, sideViews } from '../observation.js';
import type { BattleLogEntry } from '../types.js';
import { runtime } from './battle-runtime.js';
import type { MassBattle, Order } from './battle.js';
import type { MassPhase } from './feedback.js';
import { FORMATION_NODES, formationNode } from './formation.js';

export function recordEvent(battle: MassBattle, entry: BattleLogEntry): void {
  reconcileBattleControls(battle.combatants);
  noteCommandAttack(battle[runtime].commandRounds, entry, battle.combatants);
  for(const result of entry.resolutions?.length?entry.resolutions:[entry.resolution]) if(result&&result.hpAfter<=0) result.defenderStatus=battle.nonLethal?'dying':'dead';
  entry.locations ??= Object.fromEntries((entry.participants ?? []).flatMap(id => { const u = battle.combatants.find(c => c.id === id); return u ? [[id, FORMATION_NODES.findIndex(n => n.id === formationNode(battle.effectiveUnit(u)).id)]] : []; }));
  {
    const context = battle.observationContext(), views = sideViews(context);
    battle.log.push(observeEvent(context, entry, views));
    noteSightings(battle[runtime].intel, battle.combatants, views, entry.round, (u) => ({ node: formationNode(battle.effectiveUnit(u)).id, ...(isAirborne(u) ? { layer: 'air' as const } : {}) }));
    for (const result of entry.resolutions?.length ? entry.resolutions : [entry.resolution]) {
      const victim = result && battle.combatants.find((u) => u.id === result.defenderId);
      if (!victim || victim.side === battle.combatants.find((u) => u.id === result!.attackerId)?.side || views.get(victim.side)?.has(result!.attackerId)) continue;
      noteClue(battle[runtime].intel, victim.side, { round: entry.round, victimId: victim.id, node: formationNode(battle.effectiveUnit(victim)).id });
    }
  }
  const depleted = new Set((entry.resolutions?.length ? entry.resolutions : entry.resolution ? [entry.resolution] : []).filter(r => r.barrierAbsorbed).map(r => r.defenderId));
  for (const id of depleted) {
    const unit = battle.byId(id);
    if (!unit.barrier) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [id], text: `${unit.name} 屏障耗尽` });
  }
  captureFeedback(battle);
}

export function feedbackUnits(battle: MassBattle): FeedbackUnit[] {
  return battle.visibleCombatants('ally').map((u) => ({ id: u.id, name: u.name, side: u.side, scale: u.scale, hp: u.hp, status: u.status,
    morale: u.morale ?? u.base.moraleMax ?? 100, fatigue: u.fatigue,
    cell: FORMATION_NODES.findIndex((n) => n.id === formationNode(battle.effectiveUnit(u)).id),
    resources: Object.fromEntries(Object.entries(u.resources).map(([key, value]) => [key, { value,
      name: feedbackResourceName(u, key) }])),
    effects: feedbackEffects(u, battle.conditions, battle.exposedHeroes.has(u.id) ? '随队人物已暴露' : battle.isAttached(u.id) ? '随队掩护' : undefined),
  }));
}

export function captureFeedback(battle: MassBattle): void { if (battle[runtime].feedback) battle[runtime].feedback.capture(battle[runtime].pendingReport!.round, feedbackUnits(battle)); }

export function beginPhase(battle: MassBattle, phase: MassPhase): void { battle[runtime].feedback?.beginActivation(battle.round, phase); }

export function orderReceipt(battle: MassBattle, order: Order, phase: MassPhase, status: 'executed' | 'blocked', reason?: string): void {
  if (order.haste) phase = '加速';
  battle.aiTrace?.(structuredClone({ stage: 'receipt', mode: 'mass', unitId: order.unitId, round: battle.round, order, phase, status, reason }));
  const receipt = battle[runtime].pendingReport?.orders.find((p) => p.order.unitId === order.unitId && !!p.order.haste === !!order.haste);
  if (receipt) { receipt.phase = phase; receipt.status = status; receipt.reason = reason; }
}
