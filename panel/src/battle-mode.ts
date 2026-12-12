import { SmallBattle } from '../../engine/src/small/battle.js';
import type { MassBattle } from '../../engine/src/mass/battle.js';
import type { RulePack } from '../../engine/src/types.js';
import { rulesById } from '../../engine/src/rules.js';
import type { BattleStart } from './report-history.js';

export const RETIRED_BATTLE = '旧版战斗模式已停用。可停止交战并结算，收兵后用当前规则重新开战。';

// Older grid and formation saves still run under their original rule IDs.
function retiredMode(rules: RulePack, hasBoard: boolean): boolean {
  return rules.resolutionVersion !== 'v2' || !hasBoard;
}

export function retiredBattle(battle: SmallBattle | MassBattle): boolean {
  return retiredMode(battle.rules, !(battle instanceof SmallBattle) || !!battle.battlefield);
}

export function retiredOpening(start: BattleStart): boolean {
  return retiredMode(rulesById(String(start.snapshot.rulesId)), start.kind === 'mass' || !!start.snapshot.battlefield);
}
