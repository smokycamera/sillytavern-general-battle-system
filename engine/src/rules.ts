import type { RulePack } from './types.js';
import { CURRENT_BATTLE_RULES } from './current-rules.js';
import * as history from './rule-history.js';

export * from './current-rules.js';
export * from './rule-history.js';

const { LITE_D20, MASS_TW } = history;
export const RULES_BY_ID: Record<string, RulePack> = Object.fromEntries(
  [...Object.values(history), ...Object.values(CURRENT_BATTLE_RULES)].map(rule => [rule.id, rule]),
);

/** 按 id 取规则包；未知 id 回退小规模默认 */
export function rulesById(id?: string): RulePack {
  if (id && /^v\d+-/.test(id) && !RULES_BY_ID[id]) throw new Error(`不支持的规则版本 ${id}，不能静默回退`);
  return (id ? RULES_BY_ID[id] : undefined) ?? LITE_D20;
}

/** 按原型克制取攻击加值（作为态势修正注入加成栈） */
export function counterMod(rules: RulePack, attackerArch?: string, defenderArch?: string): number {
  if (!attackerArch || !defenderArch) return 0;
  const row = rules.counterMatrix[attackerArch as keyof RulePack['counterMatrix']];
  if (!row) return 0;
  return row[defenderArch as keyof typeof row] ?? 0;
}

// ---------- 预置体系规则包 ----------
// 时代/题材的数值差异 = 武器原型（data/weapons.ts，伤害/破甲/射程）+ 本表（护甲/命中斜率）。
// 与皮肤解耦：DND 与 12 世纪共用 medieval 皮肤，但可各自微调。

/** 体系包：小规模（d20）与军团（概率公式）各一套 */
export interface SystemPack {
  id: string;
  name: string;
  small: RulePack;
  mass: RulePack;
}

function pack(id: string, name: string, over: Partial<RulePack>, twOver?: Partial<RulePack['tw']>): SystemPack {
  const small: RulePack = { ...LITE_D20, ...over, id: `sys-${id}-d20`, name: `${name}（小规模）` };
  const mass: RulePack = {
    ...MASS_TW, ...over, ...(twOver ? { tw: { ...MASS_TW.tw, ...twOver } } : {}),
    id: `sys-${id}-tw`, name: `${name}（军团）`, hitMode: 'tw',
  };
  return { id, name, small, mass };
}

export const SYSTEM_PACKS: Record<string, SystemPack> = {
  /** DND 奇幻：标准骨架，英雄层靠高等级单位表达 */
  dnd: pack('dnd', 'DND奇幻', {}),
  /** 现实12世纪：板甲链甲有效，弓弩破甲有限 */
  medieval: pack('medieval', '现实12世纪', {}),
  /** 现实17世纪：火器让护甲减伤大幅贬值 */
  gunpowder: pack('gunpowder', '现实17世纪', { armorDR: [0, 0.1, 0.18, 0.25, 0.3] }),
  /** 现实21世纪：防弹材料只挡破片，命中斜率更陡（火力代差拉开） */
  modern: pack('modern', '现实21世纪', { armorDR: [0, 0.05, 0.12, 0.18, 0.25] }, { perDiff: 0.06 }),
  /** 战锤40K：动力甲普及，减伤表整体上移（T4 0.65：同级破甲近战不再陷入数百回合磨血） */
  w40k: pack('w40k', '战锤40K', { armorDR: [0, 0.25, 0.4, 0.55, 0.65] }),
  /** 赛博朋克：街头护甲拦不住枪，命中斜率陡（谁先手谁占尽便宜） */
  cyber: pack('cyber', '赛博朋克', { armorDR: [0, 0.05, 0.1, 0.15, 0.25] }, { perDiff: 0.06 }),
};

export function getSystemPack(id?: string): SystemPack {
  return SYSTEM_PACKS[id ?? 'medieval'] ?? SYSTEM_PACKS.medieval!;
}
