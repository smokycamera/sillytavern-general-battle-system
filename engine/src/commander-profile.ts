export const COMMANDER_ABILITIES = ['novice', 'regular', 'skilled', 'expert', 'master'] as const;
export const COMMANDER_STYLES = ['balanced', 'aggressive', 'cautious', 'flanking', 'firepower', 'ambush', 'siege', 'infiltration', 'skirmish', 'forward', 'depth', 'mobile', 'core'] as const;
export interface CommanderProfile {
  /** Saved with the commander profile for display and export. */
  scoring?: 'tactical-v2';
  preferences?: Partial<Record<'reserve' | 'risk' | 'counterattack' | 'cohesion' | 'breach', number>>;
  ability: typeof COMMANDER_ABILITIES[number];
  style: typeof COMMANDER_STYLES[number];
}
export type CommanderProfiles = Partial<Record<'ally' | 'enemy' | 'neutral', CommanderProfile>>;
export function normalizeCommanderProfiles(value: unknown): CommanderProfiles {
  const result: CommanderProfiles = {};
  if (!value || typeof value !== 'object') return result;
  for (const side of ['ally', 'enemy', 'neutral'] as const) {
    const p = (value as CommanderProfiles)[side];
    if (p && COMMANDER_ABILITIES.includes(p.ability) && COMMANDER_STYLES.includes(p.style)) result[side] = { ability: p.ability, style: p.style, ...(p.scoring === 'tactical-v2' ? { scoring: p.scoring } : {}), ...(p.preferences ? { preferences: Object.fromEntries(Object.entries(p.preferences).filter(([k, v]) => ['reserve', 'risk', 'counterattack', 'cohesion', 'breach'].includes(k) && Number.isInteger(v) && v >= 0 && v <= 4).slice(0, 3)) } : {}) };
  }
  return result;
}
export function newBattleCommanderProfiles(value: unknown): CommanderProfiles {
  const profiles = normalizeCommanderProfiles(value);
  for (const profile of Object.values(profiles)) profile.scoring = 'tactical-v2';
  return profiles;
}
export interface CommandChoice {
  breach?: boolean;
  key: string;
  score: number;
  attack: boolean;
  ranged: boolean;
  move: boolean;
  defend: boolean;
}
/** 确定性估值扰动（−1..1）：按回合与候选取哈希，不消耗战斗随机数。 */
export function commandNoise(turnKey: string, key: string): number {
  let hash = 2166136261;
  for (const char of turnKey + ':' + key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) / 0xffffffff * 2 - 1;
}
