import type { BattleFeedback } from '../battle-feedback.js';
import type { CommandRound } from '../command-v2.js';
import type { IntelBook } from '../intel.js';
import type { ConditionDef } from '../types.js';
import type { MassBattle } from './battle.js';
import type { MassRoundReport } from './feedback.js';

/** 同一场战斗的内部状态。只通过 toSnapshot 保存需要续战的字段。 */
export const runtime = Symbol('MassBattle');

export class MassBattleRuntime {
  flightCauses = new Map<string, string>();
  /** 阵营共享敌情记忆：最后目击阵位与未定位来袭线索，只由各阵营当时的实际观测写入。 */
  intel: IntelBook = {};
  /** V19 §1 本轮与上一轮的指挥记录：攻击过的目标、来袭者、回合开始时的阵位。 */
  commandRounds: CommandRound[] = [];
  autoOrderFailures: Partial<Record<'ally' | 'enemy', { round: number; key: string; failed: string[] }>> = {};
  locked = false;
  feedback?: BattleFeedback;
  pendingReport?: MassRoundReport;
  lastReport?: MassRoundReport;
  hasteBraced = new Set<string>();
  started = false;
  queryConditions?: Map<string, ConditionDef>;
}

export function conditionMap(battle: MassBattle): Map<string, ConditionDef> {
  if (battle[runtime].queryConditions) return battle[runtime].queryConditions;
  return battle.conditions.copyDefinitions();
}
