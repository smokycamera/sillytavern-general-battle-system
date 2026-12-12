import type { WeaponClassProfile, WeaponProfile } from '../weapons.js';
import { indexById } from './index-by-id.js';
import { MELEE_PROFILES } from '../../melee.js';

export const WEAPON_CLASSES = indexById<WeaponClassProfile>([
  { id: 'greatsword', name: '巨剑', profile: {"id":"cls-greatsword","name":"巨剑","dmgMult":1.3,"apShare":1,"range":0} },
  { id: 'dagger', name: '短兵器', profile: {"id":"cls-dagger","name":"短兵器","critMin":19,"dmgMult":1.2,"apShare":0.6,"range":0,"attacks":2} },
  { id: 'great-weapon', name: '巨型冷兵器', profile: {"id":"cls-great-weapon","name":"巨型冷兵器","dmgMult":1.35,"apShare":1.1,"range":0} },
  { id: 'heavy-polearm', name: '重型长兵器', profile: {"id":"cls-heavy-polearm","name":"重型长兵器","dmgMult":1.15,"apShare":1.15,"range":1} },
  { id: 'crossbow', name: '弩', profile: {"id":"cls-crossbow","name":"弩","dmgMult":1.25,"apShare":1,"range":4,"minRange":1,"pointBlankPolicy":"forbid","reload":1} },
  { id: 'shotgun', name: '霰弹枪', profile: {"id":"cls-shotgun","name":"霰弹枪","dmgMult":1.6,"apShare":0.6,"range":2,"pointBlankPolicy":"allow"} },
  { id: 'rocket', name: '火箭筒', profile: {"id":"cls-rocket","name":"火箭筒","dmgMult":1.6,"apShare":1.2,"range":3,"minRange":1,"pointBlankPolicy":"forbid","reload":1} },
  { id: 'sprayer', name: '喷射武器', profile: {"id":"cls-sprayer","name":"喷射武器","dmgMult":1,"apShare":1,"range":1,"pointBlankPolicy":"allow"} },
  { id: 'summon', name: '召唤武器', profile: { id: 'cls-summon', name: '召唤武器', dmgMult: 1, apShare: 1, range: 1, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, desc: '召唤物统一攻击；不占手和负重，默认距离1，射程修正使距离超过1时按直射远程武器结算' } },
  { id:'throwing',name:'投掷冷兵器',profile:{id:'cls-throwing',name:'投掷冷兵器',dmgMult:1,apShare:.8,range:3,reload:1,pointBlankPolicy:'allow',desc:'标枪、飞刀等短距单手投掷；可抵近使用，投出后准备一回合；单发强于轻型投射，持续火力较低'} },
  { id:'heavy-rifle',name:'单发重步枪',profile:{id:'cls-heavy-rifle',name:'单发重步枪',dmgMult:1.6,apShare:1.2,range:5,minRange:1,reload:1,pointBlankPolicy:'penalty',pointBlankPenalty:-3,desc:'狙击枪、反器材步枪等高威力单发：穿透比普通步枪高1、射程更远；射后装填一回合，抵近命中降低3'} },
  { id:'natural',name:'天生武器',profile:{id:'cls-natural',name:'天生武器',dmgMult:.8,apShare:.8,range:0,desc:'拳脚、爪牙等身体攻击，不占双手与负重，不受缴械影响；失能时仍不能行动'} },
  { id: 'light-ranged', name: '轻型投射', profile: { id: 'cls-light-ranged', name: '轻型投射', dmgMult: 0.8, apShare: 0.8, range: 2, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, desc: '手枪、投石索、手弩等单手轻型投射：格子射程4、会战2阵距，可作为副武器，占同一主行动' } },
  { id: 'demolition', name: '爆破装置', profile: { id: 'cls-demolition', name: '爆破装置', dmgMult: 1.6, apShare: 1.2, range: 2, minRange: 0, pointBlankPolicy: 'allow', reload: 1, blast: true, desc: '短距爆破：距离1正常、距离2命中−2；英雄投送一份，编队每3名参战人员投送一份，每份另波及最多6名成员；较强穿透，使用后准备一回合，不跨单位溅射' } },
  { id: 'sword', name: '剑', profile: { id: 'cls-sword', name: '剑', dmgMult: 1.0, apShare: 1.0, range: 0, desc: MELEE_PROFILES.sword!.description } },
  { id: 'axe', name: '斧', profile: { id: 'cls-axe', name: '斧', dmgMult: 1.15, apShare: 1.1, range: 0, desc: MELEE_PROFILES.axe!.description } },
  { id: 'spear', name: '长兵器', profile: { id: 'cls-spear', name: '长兵器', dmgMult: 1.05, apShare: 1.15, range: 1, desc: MELEE_PROFILES.spear!.description } },
  { id: 'bow', name: '弓', profile: { id: 'cls-bow', name: '弓', dmgMult: 1.0, apShare: 1.0, range: 4, minRange: 1, pointBlankPolicy: 'forbid', desc: '远程射击：可越过友军，不能越过墙体或存活敌方前排' } },
  { id: 'firearm', name: '火枪', profile: { id: 'cls-firearm', name: '火枪', dmgMult: 1.5, apShare: 1.05, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, reload: 1, desc: '单发火枪：高单发威力、穿透额外+1，射后装填一回合' } },
  { id: 'rifle', name: '步枪', profile: { id: 'cls-rifle', name: '步枪', dmgMult: 1.2, apShare: 1.1, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, attacks: 2, desc: '自动步枪：每回合两段速射' } },
  { id: 'autocannon', name: '机炮', profile: { id: 'cls-autocannon', name: '机炮', dmgMult: 1.4, apShare: 1.15, range: 5, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -3, attacks: 3, desc: '直射连续点射：三段分摊火力，穿透额外+2，擅长连续火力和装甲交战；人形编队两人操作一门，人形个体单人操作只能维持三分之二火力；允许非载具使用，按实际总负重判定配装' } },
  { id: 'cannon', name: '直射火炮', profile: { id: 'cls-cannon', name: '直射火炮', dmgMult: 1.6, apShare: 1.2, range: 5, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -3, reload: 1, desc: '直射重火力：受地形与单位视线遮挡，隔回合一发；人形编队四人操作一门，对单个人形目标命中−3' } },
  { id: 'indirect-cannon', name: '曲射火炮', profile: { id: 'cls-indirect-cannon', name: '曲射火炮', dmgMult: 1.6, apShare: 1.2, range: 5, minRange: 2, pointBlankPolicy: 'forbid', indirect: true, reload: 1, desc: '间接重火力：可越过遮挡，需己方观察者；最小射程2，隔回合一发；人形编队四人操作一门，对单个人形目标命中−3' } },
  { id: 'energy', name: '能量武器', profile: { id: 'cls-energy', name: '能量武器', dmgMult: 1.3, apShare: 1.2, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, attacks: 2, desc: '等离子/激光：护甲破甲优势' } },
  { id: 'magic', name: '法杖', profile: { id: 'cls-magic', name: '法杖', dmgMult: 0.9, apShare: 1.3, range: 4, minRange: 0, pointBlankPolicy: 'allow', desc: '魔弹：部分无视护甲；可越过友军，不能越过墙体或存活敌方前排' } },
  { id: 'blunt', name: '钝器', profile: { id: 'cls-blunt', name: '钝器', dmgMult: 1.1, apShare: 1.2, range: 0, desc: MELEE_PROFILES.blunt!.description } },
]);

export const WEAPON_LIBRARY = indexById<WeaponProfile>([
  // ---- 冷兵器时代（基准 1.0/1.0：数值=曲线，兼容既有生成） ----
  { id: 'wpn-sword', name: '长剑', dmgMult: 1, apShare: 1, range: 0 },
  { id: 'wpn-bow', name: '长弓', dmgMult: 1, apShare: 1, range: 4, minRange: 1, pointBlankPolicy: 'forbid' },
  { id: 'wpn-lance', name: '骑枪', dmgMult: 1, apShare: 1, range: 1 },
  { id: 'wpn-horsebow', name: '骑弓', dmgMult: 1, apShare: 1, range: 4, minRange: 1, pointBlankPolicy: 'forbid' },
  { id: 'wpn-pike', name: '长枪', dmgMult: 1.05, apShare: 1.15, range: 1, desc: '两丈长杆：拒马方阵的骨干，长柄可先敌一步' },
  { id: 'wpn-staff', name: '法杖', dmgMult: 0.9, apShare: 1.25, range: 4, minRange: 0, pointBlankPolicy: 'allow', desc: '魔弹威力平平，但部分无视护甲' },

  // ---- 火药时代（火器伤害略高、破甲渐强） ----
  { id: 'wpn-saber', name: '马刀', dmgMult: 1, apShare: 1, range: 0 },
  { id: 'wpn-musket', name: '燧发枪', dmgMult: 1.5, apShare: 1.05, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, reload: 1, desc: '燧发枪：射后装填一回合' },
  { id: 'wpn-matchlock', name: '火绳枪', dmgMult: 1.5, apShare: 1.1, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, reload: 1, desc: '缓燃的火绳与铁钎：威力可观，装填漫长（隔回合一发）' },
  { id: 'wpn-fieldgun', name: '野战炮', dmgMult: 1.3, apShare: 1.15, range: 5, minRange: 2, pointBlankPolicy: 'forbid', indirect: true, reload: 1, desc: '一发入魂，但装填要一整个回合' },
  { id: 'wpn-stonegun', name: '射石炮', dmgMult: 1.4, apShare: 1.2, range: 5, minRange: 2, pointBlankPolicy: 'forbid', indirect: true, reload: 1, desc: '轰塌城墙的巨石：比野战炮更重，也更慢' },
  { id: 'wpn-carbine', name: '卡宾枪', dmgMult: 1.05, apShare: 1, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -1 },

  // ---- 现代战争（自动武器火力密度 + 对轻甲压制） ----
  { id: 'wpn-ar', name: '突击步枪', dmgMult: 1.2, apShare: 1.1, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, attacks: 2, desc: '全自动：每回合两段点射' },
  { id: 'wpn-mortar', name: '迫击炮', dmgMult: 1.35, apShare: 1.2, range: 5, minRange: 2, pointBlankPolicy: 'forbid', indirect: true, reload: 1 },
  { id: 'wpn-vmg', name: '车载机枪', dmgMult: 1.25, apShare: 1.1, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, attacks: 2 },
  { id: 'wpn-vmc', name: '车载机炮', dmgMult: 1.4, apShare: 1.15, range: 5, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -3, attacks: 3 },
  { id: 'wpn-tankgun', name: '坦克炮', dmgMult: 1.6, apShare: 1.4, range: 5, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -3, reload: 1, desc: '高膛压滑膛炮：可近距离直射，但瞄准困难' },
  { id: 'wpn-atgm', name: '反坦克导弹', dmgMult: 1.6, apShare: 1.5, range: 5, minRange: 1, pointBlankPolicy: 'forbid', reload: 1, desc: '攻顶制导：对重甲单位的头号威胁，装填下一发需要时间' },
  { id: 'wpn-entrench', name: '工兵铲', dmgMult: 1, apShare: 1, range: 0, desc: '近身格斗/枪托砸击：现代远程单位的近战副武器默认位' },

  // ---- 星际战争（能量武器破甲优势显著） ----
  { id: 'wpn-plasma', name: '等离子步枪', dmgMult: 1.25, apShare: 1.15, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, attacks: 2 },
  { id: 'wpn-railgun', name: '轨道炮', dmgMult: 1.6, apShare: 1.3, range: 5, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -3, reload: 1, desc: '电磁加速弹丸，充能一回合' },
  { id: 'wpn-pulse', name: '脉冲炮', dmgMult: 1.3, apShare: 1.2, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, reload: 1 },
  { id: 'wpn-hoverpulse', name: '悬浮脉冲炮', dmgMult: 1.3, apShare: 1.2, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, reload: 1 },

  // ---- 体系特化（配方/面板经 weaponId 显式引用） ----
  { id: 'wpn-lasgun', name: '激光枪', dmgMult: 0.95, apShare: 1, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, attacks: 2, desc: '卫队制式，可靠但威力平平' },
  { id: 'wpn-bolter', name: '爆弹枪', dmgMult: 1.45, apShare: 1.3, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -2, attacks: 2, desc: '阿斯塔特制式，每一发都是小型炸弹' },
  { id: 'wpn-chainsword', name: '链锯剑', dmgMult: 1.15, apShare: 1.2, range: 0 },
  { id: 'wpn-smartgun', name: '智能枪', dmgMult: 1.3, apShare: 1.2, range: 4, minRange: 0, pointBlankPolicy: 'penalty', pointBlankPenalty: -1, attacks: 2, desc: '弹道修正 + 空爆弹' },
  { id: 'wpn-monokatana', name: '单分子刀', dmgMult: 1.35, apShare: 1.4, range: 0, desc: '切开护甲如切开空气' },
]);

export const SHIELD_CLASSES = {
  buckler: { name: '小盾', load: 1, hands: 1, coverage: .15, limit: .3 },
  shield: { name: '中盾', load: 2, hands: 1, coverage: .35, limit: .5 },
  'tower-shield': { name: '大盾', load: 3, hands: 1, coverage: .5, limit: .6 },
  'energy-shield': { name: '能量盾', load: 1, hands: 0, coverage: 0, limit: 0 },
} as const;
