import { isAirborne } from '../aerial.js';
import { reconcileBattleControls } from '../battle-control.js';
import type { FeedbackUnit } from '../battle-feedback.js';
import { noteCommandAttack } from '../command-v2.js';
import { feedbackEffects, feedbackResourceName } from '../feedback-effects.js';
import { noteClue, noteSightings } from '../intel.js';
import { observeEvent, sideViews } from '../observation.js';
import { movementPoints } from '../tactics.js';
import type { BattleLogEntry, Side } from '../types.js';
import { runtime } from './battle-runtime.js';
import type { SmallBattle } from './battle.js';
import { isElevated } from './layers.js';

export function recordEvent(battle: SmallBattle, entry: BattleLogEntry): void {
  reconcileBattleControls(battle.combatants);
  noteCommandAttack(battle[runtime].commandRounds, entry, battle.combatants, true);
  for(const result of entry.resolutions?.length?entry.resolutions:[entry.resolution]) if(result&&result.hpAfter<=0) result.defenderStatus=battle.nonLethal?'dying':'dead';
  entry.locations ??= Object.fromEntries((entry.participants ?? []).flatMap(id => { const u = battle.combatants.find(c => c.id === id); return u?.pos === undefined ? [] : [[id, u.pos]]; }));
  {
    const context = battle.observationContext(), views = sideViews(context);
    const observed = observeEvent(context, entry, views);
    if (entry.transport && entry.participants?.length) {
      const side = battle.byId(entry.participants[0]!).side;
      if (!observed.observedBy!.includes(side)) observed.observedBy!.push(side);
    }
    battle.log.push(observed);
    noteIntel(battle, entry, views);
  }
  const depleted = new Set((entry.resolutions?.length ? entry.resolutions : entry.resolution ? [entry.resolution] : []).filter(r => r.barrierAbsorbed).map(r => r.defenderId));
  for (const id of depleted) {
    const unit = battle.byId(id);
    if (!unit.barrier) recordEvent(battle, { round: battle.round, kind: 'condition', participants: [id], text: `${unit.name} 屏障耗尽` });
  }
  captureFeedback(battle);
}

/** 阵营共享敌情：本事件里各阵营看得见的敌军刷新最后目击；看不见来源的命中留下来袭线索。 */
function noteIntel(battle: SmallBattle, entry: BattleLogEntry, views: ReadonlyMap<Side, ReadonlySet<string>>): void {

  noteSightings(battle[runtime].intel, battle.combatants, views, entry.round,
    (u) => ({ cell: u.pos, ...(isAirborne(u) ? { layer: 'air' as const } : isElevated(u) ? { layer: 'top' as const } : {}) }), (u) => movementPoints(u, battle.fieldTags));
  for (const result of entry.resolutions?.length ? entry.resolutions : [entry.resolution]) {
    const victim = result && battle.combatants.find((u) => u.id === result.defenderId);
    if (!victim || victim.pos === undefined || victim.side === battle.combatants.find((u) => u.id === result!.attackerId)?.side || views.get(victim.side)?.has(result!.attackerId)) continue;
    noteClue(battle[runtime].intel, victim.side, { round: entry.round, victimId: victim.id, cell: victim.pos });
  }
}

export function feedbackUnits(battle: SmallBattle): FeedbackUnit[] {
  return battle.visibleCombatants('ally').map((u) => ({
    id: u.id, name: u.name, side: u.side, scale: u.scale, hp: u.hp, status: u.status,
    morale: u.morale ?? u.base.moraleMax ?? 100, fatigue: u.fatigue, cell: u.pos,
    resources: Object.fromEntries(Object.entries(u.resources).map(([key, value]) => [key, {
      name: feedbackResourceName(u, key),
      value,
    }])),
    effects: feedbackEffects(u, battle.conditions, battle.overwatch.has(u.id) ? '警戒' : undefined),
  }));
}

export function notePersonnelTransfer(battle: SmallBattle, id: string, count: number): void { battle[runtime].feedback?.transferMembers(id,count); }

export function captureFeedback(battle: SmallBattle): void { battle[runtime].feedback?.capture(battle.round, feedbackUnits(battle), { ...battle.controlRounds, winner: battle.objectiveWinner }); }

export function beginFeedbackActivation(battle: SmallBattle): void {
  captureFeedback(battle);
  battle[runtime].feedback?.beginActivation(battle.round, battle.visibleCombatants('ally').find((u) => u.id === battle.active?.id)?.name);
}
