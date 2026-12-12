import type { RulePack } from './types.js';
import { CURRENT_BATTLE_RULES } from './current-rules.js';

export * from './current-rules.js';

type BattleKind = keyof typeof CURRENT_BATTLE_RULES;

export function currentBattleSnapshot(kind: BattleKind, snap: { rulesId?: unknown; battlefield?: unknown }): boolean {
  const expected = CURRENT_BATTLE_RULES[kind];
  return !!expected && snap?.rulesId === expected.id && (kind === 'mass' || !!snap.battlefield);
}

export function requireCurrentBattle(kind: BattleKind, snap: { rulesId?: unknown; battlefield?: unknown }): void {
  if (!currentBattleSnapshot(kind, snap)) throw new Error('旧版或不匹配的战斗无法继续，请用当前规则重新开战');
}

/** 按原型克制取攻击加值（作为态势修正注入加成栈） */
export function counterMod(rules: RulePack, attackerArch?: string, defenderArch?: string): number {
  if (!attackerArch || !defenderArch) return 0;
  const row = rules.counterMatrix[attackerArch as keyof RulePack['counterMatrix']];
  if (!row) return 0;
  return row[defenderArch as keyof typeof row] ?? 0;
}
