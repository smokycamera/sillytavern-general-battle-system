import type { AbilityBlueprint } from '../ability-blueprints.js';
import { indexById } from './index-by-id.js';

export const ABILITY_BLUEPRINTS = indexById<AbilityBlueprint>([
  { id: 'bp-binding', name: '束缚术', category: 'magic-single', kind: 'control', style: 'magic', shape: 'single', power: 0, cooldown: 3, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, v2Only: true, desc: '限制目标移动，强壮或训练有素的目标可以抵抗' },
  { id: 'bp-shield-bash', name: '盾击', category: 'phys-single', kind: 'damage', style: 'physical', shape: 'single', power: 0.7, cooldown: 2, range: { min: 0, max: 1, metric: 'grid', allowEngaged: true }, v2Only: true, desc: '用实际盾牌打击并尝试推开目标' },
  { id: 'bp-force-wave', name: '冲击波', category: 'magic-single', kind: 'damage', style: 'magic', shape: 'single', power: 1.0, cooldown: 3, range: { min: 0, max: 2, metric: 'grid', allowEngaged: true }, v2Only: true, desc: '法术冲击并尝试推动目标一格' },
  { id: 'bp-purify', name: '净化', category: 'defense', kind: 'cleanse', style: 'magic', shape: 'single', power: 0, cooldown: 3, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, v2Only: true, desc: '解除友方负面状态或外部负面来源，不恢复已损失生命' },
  { id: 'bp-unravel', name: '驱散', category: 'magic-single', kind: 'dispel', style: 'magic', shape: 'single', power: 0, cooldown: 3, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, v2Only: true, desc: '解除敌方有益状态或外部赐福，不拆除实物装备或永久知识' },
  // ---- 召唤 ----
  { id: 'bp-call-reinforce', fixedPower: true, name: '呼叫援军', category: 'summon', kind: 'summon', shape: 'single', power: 1, cooldown: 4, range: { min: 0, max: 0, metric: 'self', allowEngaged: true }, desc: '传令兵奔向后方' },
  { id: 'bp-raise-dead', fixedPower: true, name: '亡者苏生', category: 'summon', kind: 'summon', shape: 'single', power: 1, cooldown: 4, range: { min: 0, max: 0, metric: 'self', allowEngaged: true }, desc: '大地交还它的士兵' },
  // ---- 治疗 ----
  { id: 'bp-mending', name: '治愈之光', category: 'heal', kind: 'heal', shape: 'single', power: 1, cooldown: 2, range: { min: 0, max: 2, metric: 'grid', allowEngaged: true }, desc: '缝合伤口的温柔力量' },
  { id: 'bp-field-triage', name: '战场急救', category: 'heal', kind: 'heal', shape: 'single', power: 0.8, cooldown: 2, range: { min: 0, max: 1, metric: 'grid', allowEngaged: true }, desc: '止血带与兴奋剂' },
  // ---- 单体物理 ----
  { id: 'bp-crushing-blow', name: '重击', category: 'phys-single', kind: 'damage', style: 'physical', shape: 'single', power: 1.6, cooldown: 2, range: { min: 0, max: 0, metric: 'grid', allowEngaged: true }, desc: '灌注全力的一击' },
  { id: 'bp-assassinate', name: '致命刺杀', category: 'phys-single', kind: 'damage', style: 'physical', shape: 'single', power: 1.85, cooldown: 3, range: { min: 0, max: 0, metric: 'grid', allowEngaged: true }, desc: '从死角送出的绝杀' },
  // ---- 范围物理 ----
  { id: 'bp-whirlwind', name: '旋风斩', category: 'phys-burst', kind: 'damage', style: 'physical', shape: 'burst', power: 0.95, cooldown: 3, range: { min: 0, max: 0, metric: 'grid', allowEngaged: true }, desc: '横扫周身所有敌人' },
  { id: 'bp-grenade', name: '破片手雷', category: 'phys-burst', kind: 'damage', style: 'ranged', shape: 'burst', power: 1.05, cooldown: 3, range: { min: 1, max: 3, metric: 'grid', allowEngaged: false }, desc: '抛入敌群的高爆物' },
  // ---- 单体魔法 ----
  { id: 'bp-arcane-bolt', name: '奥术箭', category: 'magic-single', kind: 'damage', style: 'magic', shape: 'single', power: 1.5, cooldown: 2, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, desc: '凝聚魔力的追踪弹' },
  { id: 'bp-smite', name: '圣光惩击', category: 'magic-single', kind: 'damage', style: 'magic', shape: 'single', power: 1.55, cooldown: 2, range: { min: 0, max: 2, metric: 'grid', allowEngaged: true }, desc: '圣光灼烧不洁者' },
  { id: 'bp-hex-bolt', name: '诅咒之箭', category: 'magic-single', kind: 'damage', style: 'magic', shape: 'single', power: 1.5, cooldown: 2, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, desc: '汲取生命的邪术' },
  // ---- 范围魔法 ----
  { id: 'bp-firestorm', name: '烈焰风暴', category: 'magic-burst', kind: 'damage', style: 'magic', shape: 'burst', power: 1.0, cooldown: 3, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, desc: '吞没阵地的火海' },
  { id: 'bp-frost-nova', name: '冰霜新星', category: 'magic-burst', kind: 'damage', style: 'magic', shape: 'burst', power: 0.95, cooldown: 3, range: { min: 0, max: 2, metric: 'grid', allowEngaged: true }, desc: '炸裂的凛冬' },
  // ---- 防御 ----
  { id: 'bp-iron-guard', name: '铁壁', category: 'defense', kind: 'buff-def', shape: 'single', power: 1, cooldown: 3, range: { min: 0, max: 1, metric: 'grid', allowEngaged: true }, desc: '架起不可撼动的守势' },
  { id: 'bp-aegis-shield', name: '圣盾', category: 'defense', kind: 'buff-def', style: 'magic', shape: 'single', power: 1, cooldown: 3, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, desc: '神圣力场庇护盟友' },
  // ---- 士气伤害 ----
  { id: 'bp-dread-howl', name: '恐怖嚎叫', category: 'morale-dmg', kind: 'debuff-morale', shape: 'burst', power: 1, cooldown: 3, range: { min: 0, max: 1, metric: 'grid', allowEngaged: true }, desc: '令敌胆寒的咆哮' },
  { id: 'bp-demoralize', name: '攻心之计', category: 'morale-dmg', kind: 'debuff-morale', shape: 'burst', power: 1, cooldown: 3, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, desc: '瓦解敌军战意的言行' },
  // ---- 士气鼓舞 ----
  { id: 'bp-battle-hymn', name: '战歌', category: 'morale-buff', kind: 'buff-morale', shape: 'single', power: 1, cooldown: 3, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, desc: '唤起同伴斗志的战歌' },
  { id: 'bp-courage-horn', name: '勇气号角', category: 'morale-buff', kind: 'buff-morale', shape: 'single', power: 1, cooldown: 3, range: { min: 0, max: 3, metric: 'grid', allowEngaged: true }, desc: '响彻战场的鼓舞号角' },
]);
