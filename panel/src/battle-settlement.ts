import {
  SmallBattle, approxDelta, battleXpAwardsForBothSides, massStateSummary, roundDigest,
  settlementCard, smallStateSummary, type Combatant, type Trait,
} from '../../engine/src/index.js';
import { archivedNarrativeEvents, battleEpilogue, battleIdOf, completedBattleRounds,
  type Battle, type BattleDeliveries, type BattleReport } from './battle-reports.js';
import type { BattleStart } from './report-history.js';
import type { InventoryItem } from './inventory-state.js';
import { commitBattleOutcome, type UnitRecord } from './unit-state.js';

interface SettlementArchive {
  committedOutcomeIds: string[];
  storage: UnitRecord[];
  inventory: InventoryItem[];
  roster: Combatant[];
  reports: BattleReport[];
  deletedReportIds?: string[];
  activeBattleStart?: BattleStart;
  reportDeliveries: BattleDeliveries;
  era: string;
  protagonistId?: string;
  commanderId?: string;
}

/** 预览与入账共用同一套参战方和统帅选择。提前收兵时只记战损。 */
export function battleAwards(battle: Battle, commanderId?: string) {
  if (!battle.isOver()) return [];
  const small = battle instanceof SmallBattle;
  return battleXpAwardsForBothSides(battle.combatants, battle.xpByUnit, {
    winner: battle.winner(),
    initialStrength: battle.xpInitialStrength,
    sides: small ? ['ally', 'enemy', 'neutral'] : ['ally', 'enemy'],
    commanderId: small ? commanderId : battle.commanderId,
  });
}

function archiveReport(battle: Battle, archive: SettlementArchive, registry: Map<string, Trait>): BattleReport[] {
  const id = battleIdOf(battle);
  const { era, reports, activeBattleStart } = archive;
  if (reports.some(report => report.id === id) || archive.deletedReportIds?.includes(id)) return reports;
  const small = battle instanceof SmallBattle;
  return [...reports, {
    id, roundCount: completedBattleRounds(battle), epilogue: battleEpilogue(battle, activeBattleStart),
    narrativeEvents: archivedNarrativeEvents(battle, archive.reportDeliveries), eventCount: battle.log.length,
    card: settlementCard(battle.log, battle.round, !small, { wholeBattle: true }),
    digest: roundDigest(battle, era, registry, { wholeBattle: true, protagonistId: archive.protagonistId }),
    summary: small ? smallStateSummary(battle, era, registry) : massStateSummary(battle, era, registry),
    deliveries: {}, ...(activeBattleStart?.battleId === id ? { start: structuredClone(activeBattleStart) } : {}),
  }];
}

/** 汇总同一场战斗的成长、装备、编制和战报。调用方负责一次性保存并在失败时恢复。 */
export function settleBattle(battle: Battle, archive: SettlementArchive, registry: Map<string, Trait>) {
  const id = battleIdOf(battle);
  const awards = battleAwards(battle, archive.commanderId);
  const result = commitBattleOutcome({
    battleId: id, committedIds: archive.committedOutcomeIds, records: archive.storage,
    roster: archive.roster, combatants: battle.combatants, inventory: archive.inventory, awards, registry,
  });
  // 破损记录应出现在本次战报里，重复结算不再追加。
  if (result.applied) for (const text of result.brokenShieldNotes ?? []) {
    battle.log.push({ round: battle.round, kind: 'condition', text });
  }
  const changes = {
    reports: archiveReport(battle, archive, registry), selectedReportId: id,
    committedOutcomeIds: result.committedIds, storage: result.records, roster: result.roster,
    inventory: result.inventory ?? archive.inventory, xpSettled: true,
    ...(result.applied ? { lastBattleUnitIds: result.survivingIds } : {}),
  };
  if (!result.applied) return { changes, message: '本场经验已入账，没有重复结算' };

  const levelUps = result.levelUps.map(u => `${u.name} 等级${u.from}→等级${u.to}`);
  const sideXp = (side: Combatant['side']) => {
    const total = awards.filter(a => a.side === side).reduce((sum, a) => sum + a.total, 0);
    return total ? approxDelta(total, total < 0.1 ? 2 : 1) : '+0';
  };
  const third = battle instanceof SmallBattle && battle.combatants.some(u => u.side === 'neutral');
  const message = `${third ? '各方' : '双方'}成长经验已入账：我方${sideXp('ally')}／敌方${sideXp('enemy')}`
    + `${third ? '／第三方' + sideXp('neutral') : ''} 经验${levelUps.length ? '｜🎉 升级：' + levelUps.join('、') : ''}`;
  return { changes, message };
}
