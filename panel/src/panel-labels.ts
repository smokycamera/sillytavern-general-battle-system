import { type Combatant, approx } from '../../engine/src/index.js';
import { ui } from './ui-language.js';

export const resourceLabel = (key: string) => key === 'SP' ? '精力' : key === 'reserve' ? '预备兵力' : key.startsWith('item:') ? '道具' : key;

export function esc(s: unknown): string {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** 单位序号：id 形如 「名字-7」，同名单位靠 #7 区分 */
export function unitSeq(u: Combatant): string {
  const m = u.id.match(/-(\d+)$/);
  return m ? m[1]! : '';
}

export function formationZone(u: Combatant): '左翼' | '中军' | '右翼' | undefined {
  const zone = u.tags.find((t) => t.startsWith('zone:'))?.slice(5);
  return zone === '左翼' || zone === '中军' || zone === '右翼' ? zone : undefined;
}

export function formationRank(u: Combatant): 'front' | 'rear' | 'reserve' | undefined {
  const rank = u.tags.find((t) => t.startsWith('rank:'))?.slice(5);
  return rank === 'front' || rank === 'rear' || rank === 'reserve' ? rank : undefined;
}

export function defaultRank(u: Pick<Combatant, 'archetype'>): 'front' | 'rear' | 'reserve' {
  return u.archetype === 'ranged' ? 'rear' : u.archetype === 'mobile' ? 'reserve' : 'front';
}

export function archName(a: string): string {
  // 单位种类由 AI 输出，名称始终用中性词汇（不再随时代皮肤切换成 火枪兵/炮兵 等）
  const names: Record<string, string> = { infantry: '步兵（抗线）', ranged: '远程（输出）', mobile: '机动（冲锋）' };
  return ui(names[a] ?? a);
}

export const sideNames = { ally: '我方', enemy: '敌方', neutral: '第三方' } as const;
export const unitStatusNames = { ready: '可战', dying: '濒死', dead: '阵亡', routing: '溃逃中', fled: '已撤离' } as const;

/** Experience keeps fractions; one decimal is enough to read, two for awards below 0.1 so they do not show as nothing. */
export function xpText(value: number, direction?: 'down' | 'up'): string { return approx(value, value > 0 && value < 0.1 ? 2 : 1, direction); }
