import { TRAITS } from './tables/traits.js';
export { TRAITS };
import type { Trait } from '../types.js';
import { TERRAIN_GRADED_TRAITS, P1_GRADED_TRAITS, P2_GRADED_TRAITS, TRAIT_LEVEL_ALIASES, DEFAULT_NEW_TRAIT_LEVEL } from '../trait-parameters.js';

export function traitRegistry(): Map<string, Trait> {
  return new Map(TRAITS.map((t) => [t.id, t]));
}

/** 旧称、并入项与各题材常见说法；目录与对正文输出统一使用规范名称。 */
export const TRAIT_ALIASES: Readonly<Record<string, string>> = {
  '狂战士': 'berserk', '狂怒': 'berserk', '野蛮': 'berserk',
  '克制·步兵': 'anti-infantry', '反步兵': 'anti-infantry',
  '克制·大型': 'anti-large', '反坦克': 'anti-large', '反装甲': 'anti-large', '反载具': 'anti-large',
  '克制·机动': 'pike-wall', '克制机动': 'pike-wall', '枪阵': 'pike-wall', '反骑兵': 'pike-wall',
  'armor-piercing-shot': 'ap-weapon', 'anti-mobile': 'pike-wall', '穿甲箭': 'ap-weapon', '穿甲弹': 'ap-weapon',
  '防空': 'anti-air',
  '毒击': 'poison-strike', '涂毒': 'poison-strike',
  '背刺': 'sneak-attack', '伏击': 'sneak-attack', '暗杀': 'sneak-attack',
  '噬血': 'lifesteal', '吞噬': 'lifesteal', '汲取': 'lifesteal',
  '远近双全': 'versatile',
  '狙击': 'sharpshooter', '神射手': 'sharpshooter', '精确射击': 'sharpshooter',
  '护体': 'guardian',
  '韧性': 'tenacity', '霸体': 'tenacity', '道心': 'tenacity', '意志坚定': 'tenacity',
  '轻功': 'agile', '遁术': 'agile',
  '物理抗性': 'kinetic-resist', '动能抗性': 'kinetic-resist', '刀枪不入': 'kinetic-resist',
  '火焰抗性': 'thermal-resist', '热能抗性': 'thermal-resist', '抗火': 'thermal-resist', '耐火': 'thermal-resist', '抗寒': 'thermal-resist', '耐寒': 'thermal-resist',
  '魔法抗性': 'arcane-resist', '法术抗性': 'arcane-resist', '奥术抗性': 'arcane-resist', '抗魔': 'arcane-resist', '魔抗': 'arcane-resist',
  '炼体': 'natural-armor', '金身': 'natural-armor', '鳞片': 'natural-armor', '鳞甲': 'natural-armor', '甲壳': 'natural-armor', '天生装甲': 'natural-armor',
  '坚韧不屈': 'indomitable',
  '守城工事': 'fortification', '掩体': 'fortification', '战壕': 'fortification', '据守': 'fortification',
  '机器人': 'inorganic', '构装体': 'inorganic', '构装': 'inorganic', '亡灵': 'inorganic', '傀儡': 'inorganic', '机械体': 'inorganic', '无机体': 'inorganic',
  '威压': 'fear', '龙威': 'fear',
  '无畏': 'steadfast', '死战': 'steadfast', '狂热': 'steadfast',
  '顽强': 'stubborn',
  '指挥': 'commander', '指挥官': 'commander',
  '伪装': 'stalk', '隐匿': 'stalk', '潜行': 'stalk', '隐身': 'stalk', '敛息': 'stalk',
  '侦查': 'recon', '斥候': 'recon', '观察员': 'recon', '神识': 'recon', '灵觉': 'recon', '真实视觉': 'recon',
  '御剑': 'flying', '御空': 'flying', '御剑飞行': 'flying',
  '林间行者': 'forest-lore', '林地作战': 'forest-lore', '丛林作战': 'forest-lore', '丛林战': 'forest-lore',
  '山地子民': 'mountain-born', '山地作战': 'mountain-born', '山地战': 'mountain-born',
  '原野游骑': 'plains-runner', '平原作战': 'plains-runner',
  '巷战大师': 'urban-fighter', '巷战': 'urban-fighter', '城市作战': 'urban-fighter', '城镇作战': 'urban-fighter',
  '夜战': 'night-fighter', '夜视': 'night-fighter', '黑暗视觉': 'night-fighter',
  '航渡': 'water-crossing', '浮渡': 'water-crossing', '泅渡': 'water-crossing',
  '攀登': 'siege-assault', '攀爬': 'siege-assault',
  '攻城工兵': 'siege-breaker', '工程兵': 'siege-breaker',
  '军医': 'medic', '卫生兵': 'medic', '医疗兵': 'medic', '医疗': 'medic', '救护': 'medic', '医修': 'medic',
};

/** 改名前的正式名称：旧技能写法（如 buff+守城工事）继续能解析。 */
export const TRAIT_FORMER_NAMES: Readonly<Record<string, readonly string[]>> = {
  'water-crossing': ['航渡', '浮渡', '泅渡'],
  'forest-lore': ['林间行者'], 'mountain-born': ['山地子民'], 'plains-runner': ['原野游骑'], 'urban-fighter': ['巷战大师'], 'night-fighter': ['夜战'],
  fortification: ['守城工事'], 'siege-breaker': ['攻城工兵'], versatile: ['远近双全'], 'poison-strike': ['毒击'],
};

/** 只读兼容旧称；规范 id、别名、现名依次匹配。 */
export function resolveTraitId(value: string, registry = traitRegistry()): string | undefined {
  const name = value.trim();
  if (registry.has(name)) return name;
  const english = name.toLowerCase().replace(/\s+/g, '-');
  if (english === 'space-mobility' && registry.has('space-adapted')) return 'space-adapted';
  if (registry.has(english)) return english;
  const alias = TRAIT_ALIASES[name];
  if (alias && registry.has(alias)) return alias;
  return [...registry.values()].find((t) => t.name === name)?.id;
}

export type NarrativeTrait =
  | { kind: 'trait'; id: string; renamed?: string }
  | { kind: 'ignored'; name: string; reason: string; speed?: number; level?: number }
  | { kind: 'unknown'; name: string };
/** 正文写的特质名：停用项与身体/装备项不建档，并给出原因及可代替的 speed/level。 */
export function narrativeTrait(value: string, registry = traitRegistry()): NarrativeTrait {
  const name = value.trim(), id = resolveTraitId(name, registry), trait = id ? registry.get(id) : undefined;
  if (name === '快速' || name === 'fast') return { kind: 'ignored', name, reason: '移动快慢由speed表达', speed: 4 };
  if (name === '精锐' || name === 'elite') return { kind: 'ignored', name, reason: '训练程度由level表达', level: 4 };
  if (name === '老练' || name === 'veteran') return { kind: 'ignored', name, reason: '训练程度由level表达', level: 3 };
  if (!id || !trait) return { kind: 'unknown', name };
  if (trait.derived) return { kind: 'ignored', name, reason: trait.derived };
  return { kind: 'trait', id, ...(trait.name !== name && registry.get(id) ? { renamed: trait.name } : {}) };
}

/** 原五项专精由V15门控；P1十一类由独立V16门控。其余仍只有“有/无”。 */
export const GRADED_TRAITS: readonly string[] = [...TERRAIN_GRADED_TRAITS, ...P1_GRADED_TRAITS, ...P2_GRADED_TRAITS, 'revival', 'flying'];
export const isGradedTrait = (id: string): boolean => GRADED_TRAITS.includes(id);
export const validTraitLevel = (level: unknown): level is number => Number.isSafeInteger(level) && (level as number) >= 1 && (level as number) <= 10;
/** 单位或来源记录的专精等级表：只允许已完成分级特质、L1–10 整数。 */
export function validateTraitLevels(value: unknown): void {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('专精等级记录损坏');
  for (const [id, level] of Object.entries(value)) if (!isGradedTrait(id) || !validTraitLevel(level)) throw new Error('特质等级只适用于已完成分级的特质，须为L1–10整数');
}
/** “林地专精L8”拆成名称与等级；没有等级后缀时 level 缺省。 */
export function splitTraitLevel(value: string): { name: string; level?: number } {
  const match = value.trim().match(/^(.+?)\s*[lL]\s*(\d{1,2})$/);
  return match ? { name: match[1]!.trim(), level: Number(match[2]) } : { name: value.trim() };
}
/**
 * 正文特质名，可带专精等级。非专精写了等级时保留特质、丢弃等级，并在 droppedLevel 里留下原值；
 * 专精等级超出 L1–10 时按最近的一级，原值留在 writtenLevel，两者都供诊断提示。
 */
export function narrativeTraitLevel(value: string, registry = traitRegistry()): NarrativeTrait & { level?: number; droppedLevel?: number; writtenLevel?: number } {
  const { name, level } = splitTraitLevel(value);
  const parsed = narrativeTrait(level === undefined ? value : name, registry);
  if (parsed.kind === 'trait' && TRAIT_LEVEL_ALIASES[parsed.id]) {
    const alias = TRAIT_LEVEL_ALIASES[parsed.id]!;
    return { ...parsed, id: alias.id, level: level === undefined ? alias.level : Math.max(1, Math.min(10, level)), renamed: registry.get(alias.id)?.name, ...(level === undefined || level >= 1 && level <= 10 ? {} : { writtenLevel: level }) };
  }
  if (parsed.kind !== 'trait') return parsed;
  if (level === undefined) return isGradedTrait(parsed.id) ? { ...parsed, level: DEFAULT_NEW_TRAIT_LEVEL } : parsed;
  if (!isGradedTrait(parsed.id)) return { ...parsed, droppedLevel: level };
  const clamped = Math.max(1, Math.min(10, level));
  return { ...parsed, level: clamped, ...(clamped !== level ? { writtenLevel: level } : {}) };
}
/** 新输入省略代表L1；历史省略编码是L5，导出必须显式写L5以保证再次导入不漂移。 */
export const traitLevelToken = (id: string, level?: number): string => isGradedTrait(id) && level !== DEFAULT_NEW_TRAIT_LEVEL ? id + 'L' + (level ?? 5) : id;

/** 新输入列表统一归一/取最高。未写等级为L1；历史记录的省略值仍由来源层按L5读取。 */
export function narrativeTraitList(values: readonly string[], registry = traitRegistry()): { traits: string[]; traitLevels?: Record<string, number> } {
  const levels = new Map<string, number>();
  for (const value of values) {
    const p = narrativeTraitLevel(value, registry);
    if (p.kind === 'trait') levels.set(p.id, Math.max(levels.get(p.id) ?? 0, p.level ?? 5));
  }
  const entries = [...levels].filter(([id]) => isGradedTrait(id));
  return { traits: [...levels.keys()], ...(entries.length ? { traitLevels: Object.fromEntries(entries) } : {}) };
}
