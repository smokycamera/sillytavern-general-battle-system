import { WEAPON_CLASSES, WEAPON_LIBRARY, SHIELD_CLASSES } from './tables/weapons.js';
export { WEAPON_CLASSES, WEAPON_LIBRARY, SHIELD_CLASSES };
import { diceMean } from '../dice.js';
import { formatDisplayText } from '../display-text.js';
/**
 * 武器生成器：与单位生成机制同构——武器原型参数 × 等级曲线 → 公式计算骰子表达式，全程审计。
 *
 * 设计动机：原先武器数值完全继承等级曲线（时代皮肤只换名字），导致
 * ①「卫兵扛轨道炮」类术语/数值错位；②时代差异只能靠整包规则手调。
 * 现在武器原型自带数值参数（dmgMult/apShare/range），术语与数值同源：
 *   燧发枪 1.15 倍伤害、轨道炮 1.4 倍 + 130% 破甲、野战炮射程 4 带。
 *
 * 公式（mult=1 且 apShare=1 时走曲线直出，保证既有默认武器数值不变）：
 *   普通段均值 = (曲线均值 + 原型/浮动固定加值) × dmgMult → 按曲线骰型重建 NdM+K
 *   破甲段均值 = 曲线破甲均值 × apShare → 重建 Nd4+K（有无破甲仍按刻度/风格/等级门禁）
 */

import { parseDice } from '../dice.js';
import type { CurveRow } from '../data/curves.js';
import type { Scale, Weapon } from '../types.js';

/** 在骰子表达式的固定加值上叠加修正并重建字符串（与 generator.withFlat 同式，避免循环依赖） */
function withFlatLocal(expr: string, delta: number): string {
  const e = parseDice(expr);
  const flat = e.flat + delta;
  const keep = e.keepHigh !== undefined ? `kh${e.keepHigh}` : e.keepLow !== undefined ? `kl${e.keepLow}` : '';
  return `${e.count}d${e.sides}${keep}${flat >= 0 ? '+' : ''}${flat}`;
}

export interface WeaponProfile {
  id: string;
  name: string;
  /** 普通段伤害均值乘数（1 = 曲线基准） */
  dmgMult: number;
  /** 破甲段均值乘数（1 = 曲线基准） */
  apShare: number;
  /** 射程带：近战 0 / 长柄 1 / 枪械 3 / 重火力 4 */
  range: number;
  critMin?: number;
  minRange?: number;
  pointBlankPolicy?: Weapon['pointBlankPolicy'];
  pointBlankPenalty?: number;
  indirect?: boolean;
  /** 编队内部爆破：最多两份投送，每份最多四名成员暴露；不跨单位溅射。 */
  blast?: boolean;
  /** 每回合攻击结算次数（速射）；缺省 1 */
  attacks?: number;
  /** 发射后装填回合数；缺省 0 */
  reload?: number;
  desc?: string;
}

/** 武器大类库：AI 输出「武器等级 + 分类」时，按分类取数值原型、按武器等级走强度曲线。
 *  分类 = 语义化的大类，等级 = 该武器自身的品质档（L1~L10）。
 *  例如 剑L5、长兵器L7、步枪L3 —— 分类定性质（破甲/射程/速射），武器等级定强度。 */
export interface WeaponClassProfile {
  id: string;
  /** 分类显示名 / AI 关键词 */
  name: string;
  /** 数值原型（与 WEAPON_LIBRARY 同构）：分类只决定性质，等级曲线决定威力 */
  profile: WeaponProfile;
}

/** §2.2 盾类型：覆盖率基础/上限、负重与手数；能量盾没有覆盖率（R15）。 */
export type ShieldClass = keyof typeof SHIELD_CLASSES;
const BASE_MECHANISMS: Record<string, string> = { greatsword: 'sword', dagger: 'sword', 'great-weapon': 'axe', 'heavy-polearm': 'spear', crossbow: 'bow', shotgun: 'rifle', rocket: 'cannon', buckler: 'shield', 'tower-shield': 'shield', 'energy-shield': 'shield' };
export function baseMechanism(weapon?: { recipe?: { mechanism: string }; tags?: string[] }): string | undefined {
  const mechanism = weapon?.recipe?.mechanism ?? weapon?.tags?.find(t => t.startsWith('mechanism:'))?.slice(10);
  return mechanism ? BASE_MECHANISMS[mechanism] ?? mechanism : undefined;
}
/** 新正文的明确同义词。只选择既有机制，不附送名称暗示的额外效果。 */
export const WEAPON_CLASS_ALIASES: Record<string, string[]> = {
  greatsword: ['双手剑', '大剑'], dagger: ['短刃', '匕首', '短匕', '短刀'],
  'great-weapon': ['巨斧', '双手斧', '双手巨斧', '大锤', '巨锤', '双手锤'], 'heavy-polearm': ['戟', '长戟'],
  crossbow: ['十字弩', 'crossbow'], shotgun: ['散弹枪'], rocket: ['火箭发射器'], sprayer: ['喷火器', '火焰喷射器'], shield: ['盾', '盾牌'],
  throwing:['投掷武器','标枪','飞刀','投矛','投斧','throwing weapon'],
  'heavy-rifle':['重步枪','单发步枪','反器材步枪','重型单发步枪','狙击枪','狙击步枪','反器材狙击步枪','heavy rifle','sniper rifle','anti-materiel rifle'],
  natural:['拳脚','爪牙','徒手','獠牙','利爪','自然武器','natural weapon'],
  demolition: ['爆破', '炸药', '炸药包', '爆破包', '火药桶', '矿用火药桶', '炸药桶', 'powder keg', 'explosive', 'explosives'],
  sword: ['近战武器', '刀', '长剑', '短剑', '战刃', '鞭剑', '军刀', '马刀', '武士刀', '链锯剑', '单分子刀', 'saber', 'blade'],
  axe: ['战斧', '手斧'],
  spear: ['长柄武器', '矛', '长矛', '长枪', '超长枪', '枪矛', '长柄', '骑枪', '长杆武器', 'pike', 'lance'],
  bow: ['投射武器', '弓弩', '长弓', '短弓', '弓箭', '复合弓'],
  'light-ranged': ['投石索', '手枪', '手弩', '短铳', '左轮手枪', '投石带', '弹弓', 'pistol', 'sling', 'hand crossbow'],
  firearm: ['燧发枪', '火绳枪', '火铳', '滑膛枪', '前装枪', 'musket'],
  rifle: ['枪械', '轻型枪械', '机枪', '突击步枪', '自动步枪', '卡宾枪', '精确射手步枪', '爆弹枪', '冲锋枪', '车载机枪', 'assault rifle', 'machine gun'],
  autocannon: ['自动炮', '车载机炮', '转管机炮', '机关炮', 'autocannon', 'auto cannon'],
  'indirect-cannon': ['曲射炮', '间接火炮', '间接火力', '榴弹炮', '迫击炮', '投石机', '抛石机', 'howitzer', 'mortar'],
  cannon: ['重型枪炮', '火炮', '直射炮', '炮', '大炮', '坦克炮', '舰炮', '加农炮', '轨道炮', '电磁炮', '直射火炮', 'railgun'],
  energy: ['激光枪', '激光步枪', '激光', '等离子枪', '等离子步枪', '电浆枪', '粒子枪', '脉冲枪', '能量枪', '光束枪', 'lasgun', 'laser rifle', 'plasma gun'],
  magic: ['法器', '施法器具', '魔杖', '魔法杖', '施法法杖', 'staff', 'wand'],
  blunt: ['棍', '棒', '锤', '战锤', '钉头锤', '狼牙棒', '权杖', 'mace', 'hammer'],
};
export function resolveWeaponClass(name: string): string | undefined {
  const value = name.trim().toLowerCase();
  const idValue = value.replace(/\s+/g, '-');
  return Object.values(WEAPON_CLASSES).find((c) => c.id === idValue || c.name === value)?.id
    ?? Object.entries(SHIELD_CLASSES).find(([id, c]) => id === idValue || c.name === value)?.[0]
    ?? Object.entries(WEAPON_CLASS_ALIASES).find(([, names]) => names.includes(value))?.[0];
}

const NAME_CLASS_HINTS: readonly (readonly [string, readonly string[], readonly string[]])[] = [["dagger",["匕首","短匕","短刀","小刀","苦无","战术刀","格斗刀","猎刀","蝴蝶刀","三棱刺","峨眉刺","kunai","dagger","knife","dirk","stiletto"],[]],["greatsword",["巨剑","大剑","双手剑","重剑","斩马刀","野太刀","大太刀","苗刀","双手刀","巨刃","claymore","zweihander","greatsword","flamberge"],[]],["great-weapon",["巨斧","大斧","双手斧","开山斧","丹麦斧","大锤","巨锤","双手锤","重锤","链枷","greataxe","great axe","maul","flail"],[]],["heavy-polearm",["戟","斧枪","钩镰","关刀","偃月刀","薙刀","长柄刀","长柄斧","长柄锤","朴刀","陌刀","halberd","glaive","poleaxe","bardiche"],[]],["crossbow",["弩","神臂弓","crossbow","arbalest"],["弓弩"]],["shotgun",["霰弹","散弹","喷子","泵动","双管","shotgun"],["冲锋枪","smg"]],["rocket",["火箭筒","火箭发射器","火箭弹","反坦克火箭","单兵火箭","铁拳","巴祖卡","无后坐力","rpg","bazooka","panzerfaust","recoilless","at4"],["导弹"]],["sprayer",["喷火","火焰喷射","喷射器","flamethrower"],[]],["energy-shield",["能量盾","力场","能量护盾","护盾发生器","偏导","个人护盾","光盾","deflector","force field","energy shield"],[]],["tower-shield",["大盾","塔盾","巨盾","长盾","大橹","立盾","防暴盾","防弹盾","突击盾","战术盾","pavise","tower"],[]],["buckler",["小盾","小圆盾","臂盾","拳盾","手盾","扣盾","buckler"],[]]];
export function nameClassHint(name: string): string | undefined {
  const value = name.toLowerCase();
  return NAME_CLASS_HINTS.find(([, words, excludes]) => !excludes.some(word => value.includes(word)) && words.some(word => value.includes(word)))?.[0];
}

/** 取分类的原型（供 generateUnit 用）；未知名回退剑。 */
export function getWeaponClass(id?: string): WeaponClassProfile | undefined {
  return id ? WEAPON_CLASSES[id] : undefined;
}

export function getWeaponProfile(id?: string): WeaponProfile | undefined {
  return id ? WEAPON_LIBRARY[id] : undefined;
}

/** 2026-09 射程校准：远程分类整体 +1（轻型副武器与爆破保持短距）。
 *  射程是分类的确定性参数而非掷骰结果，旧实例低于当前分类值时补齐到分类射程；
 *  幂等，不重掷任何骰子，近战/长柄（射程带<2）不动。 */
export function calibrateWeaponRange<T extends { customized?: boolean; range?: number; recipe?: { mechanism?: string; numericModel?: string; bonuses?: { range?: number } } }>(weapon: T | undefined): void {
  if (!weapon || weapon.customized || weapon.recipe?.numericModel) return;
  const mechanism = weapon.recipe?.mechanism;
  const profile = mechanism ? WEAPON_CLASSES[mechanism]?.profile : undefined;
  const points = weapon.recipe?.bonuses?.range ?? 0;
  const minimum = profile && Math.max(profile.minRange ?? 0,1,profile.range + Math.sign(points)*Math.ceil(Math.abs(points)/5));
  if (profile && profile.range >= 2 && (weapon.range ?? 0) < minimum!) weapon.range = minimum;
}

/** 骰子表达式均值（技能蓝图公式共用） */
export function diceAvg(expr: string): number {
  return diceMean(expr);
}

/** 按目标均值与骰面重建 NdM+K（flat 非负；count 至少 1）；技能蓝图公式共用 */
export function rebuildDice(targetAvg: number, sides: number): string {
  const avgDie = (sides + 1) / 2;
  const count = Math.max(1, Math.floor(targetAvg / avgDie));
  const flat = Math.max(0, Math.round(targetAvg - count * avgDie));
  return `${count}d${sides}${flat > 0 ? `+${flat}` : ''}`;
}

/** 远程武器破甲段渐进系数：L1=25% → L5=100%（L5+ 全额）。
 *  取代旧的「L5 整段解锁」门禁——那会让 L4→L5 伤害翻倍，且 L1~L4 火枪对甲反而不如刀剑。 */
export function rangedApFactor(level: number): number {
  return Math.min(1, 0.25 + (0.75 * Math.max(0, level - 1)) / 4);
}

/** 按均值重建破甲段骰子：低均值换用 d2 骰面（rebuildDice 最低一整粒 d4 会造成底部跳变） */
export function rebuildApDice(apAvg: number, exact?: string): string | undefined {
  if (!Number.isFinite(apAvg) || apAvg <= 0) return undefined;
  if (exact) return exact;
  return rebuildDice(apAvg, apAvg < 2.25 ? 2 : 4);
}

export interface BuildWeaponOpts {
  curve: CurveRow;
  profile: WeaponProfile;
  /** 原型/浮动叠加的固定加值（既有的 archMod.dmgFlat + deltas.dmgFlat） */
  dmgFlat: number;
  /** 射击风格（骑射/远程） */
  ranged: boolean;
  level: number;
  scale: Scale;
}

export interface BuiltWeaponDice {
  baseDice: string;
  apDice?: string;
  range: number;
  /** 速射：每回合攻击结算次数 */
  attacks?: number;
  /** 装填：发射后冷却回合数 */
  reload?: number;
  /** 生成审计：参数与重建结果留档 */
  audit: {
    profileId: string;
    dmgMult: number;
    apShare: number;
    baseAvg: number;
    apAvg: number | null;
  };
}

/** 公式入口：曲线 + 武器原型 + 固定加值 → 骰子表达式（含审计） */
export function buildWeaponDice(opts: BuildWeaponOpts): BuiltWeaponDice {
  const { curve, profile, dmgFlat, ranged, level, scale } = opts;

  // 普通段：mult=1 时走曲线直出（骰型与既有行为完全一致）
  const baseAvgRaw = diceAvg(curve.dmgBase) + dmgFlat;
  const baseAvg = baseAvgRaw * profile.dmgMult;
  const baseDice =
    profile.dmgMult === 1
      ? withFlatLocal(curve.dmgBase, dmgFlat)
      : rebuildDice(baseAvg, parseDice(curve.dmgBase).sides);

  // 破甲段：曲线有就有（L2+）；远程 L5 前按渐进系数缩放（L1=25%…L5=100%）
  const wantAp = scale !== 'mook' && !!curve.dmgAp;
  let apDice: string | undefined;
  let apAvg: number | null = null;
  if (wantAp) {
    const factor = ranged ? rangedApFactor(level) : 1;
    apAvg = diceAvg(curve.dmgAp!) * profile.apShare * factor;
    apDice = rebuildApDice(apAvg, profile.apShare === 1 && factor === 1 ? curve.dmgAp! : undefined);
  }

  return {
    baseDice,
    apDice,
    range: profile.range,
    ...(profile.attacks !== undefined && profile.attacks !== 1 ? { attacks: profile.attacks } : {}),
    ...(profile.reload ? { reload: profile.reload } : {}),
    audit: { profileId: profile.id, dmgMult: profile.dmgMult, apShare: profile.apShare, baseAvg, apAvg },
  };
}

export function classMismatchHint(name: string, mechanism: string, text = formatDisplayText): string {
  const hint = nameClassHint(name);
  const label = (id: string) => WEAPON_CLASSES[id]?.name ?? SHIELD_CLASSES[id as ShieldClass].name;
  return hint && hint !== mechanism ? text('名称像{suggested}，当前按{current}结算，可在面板修改', {
    suggested: text(label(hint)), current: text(label(mechanism)),
  }) : '';
}
