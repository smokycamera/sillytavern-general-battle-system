/** Saved rule IDs and pinned unit projections. New encounters use current-rules.ts. */
import type { RulePack } from './types.js';

export const LITE_D20: RulePack = {
  id: 'lite-d20',
  name: '轻量d20（小规模战斗）',
  hitMode: 'd20',
  critMin: 20,
  tw: { base: 0.35, perDiff: 0.05, min: 0.05, max: 0.95, defOffset: 10 },
  armorDR: [0, 0.2, 0.35, 0.5, 0.6],
  sameNameKeepsHighest: true,
  maxFlat: 30,
  critRule: 'doubleDice',
  counterMatrix: {
    // 机动 ▶ 远程 ▶ 步兵 ▶ 机动
    mobile: { ranged: 2 },
    ranged: { infantry: 2 },
    infantry: { mobile: 2 },
  },
  morale: { dieMax: 20, baseDC: 10, breakAt: 25 },
  injuryThreshold: 0.4,
  rangedMeleePenalty: -2,
};

/** 军团规则包：同数值骨架，命中换全面战争式概率公式（无暴击，减少大数噪声） */
export const MASS_TW: RulePack = {
  ...LITE_D20,
  id: 'lite-tw',
  name: '轻量概率（军团战斗）',
  hitMode: 'tw',
};

export const V2_D20: RulePack = { ...LITE_D20, id: 'v2-d20', name: 'V2 效果对抗', resolutionVersion: 'v2', counterMatrix: { infantry: {}, ranged: {}, mobile: {} } };
export const V2_TW: RulePack = { ...MASS_TW, id: 'v2-tw', name: 'V2 会战对抗', resolutionVersion: 'v2', counterMatrix: { infantry: {}, ranged: {}, mobile: {} } };
export const V3_D20: RulePack = {...V2_D20,id:'v3-d20',name:'V3 个体与编队战术',combatModel:'cohort-v1'};
export const V3_TW: RulePack = {...V2_TW,id:'v3-tw',name:'V3 聚合会战',combatModel:'cohort-v1'};
export const V4_D20:RulePack={...V3_D20,id:'v4-d20',name:'V4 成员生命与武器规格',combatModel:'cohort-v2'};
export const V4_TW:RulePack={...V3_TW,id:'v4-tw',name:'V4 成员生命会战',combatModel:'cohort-v2'};
export const V4_OVERFLOW_D20:RulePack={...V4_D20,id:'v4-overflow-d20',name:'V4 连队溢出伤害',weaponOverflow:true};
export const V4_OVERFLOW_TW:RulePack={...V4_TW,id:'v4-overflow-tw',name:'V4 连队溢出会战',weaponOverflow:true};
export const V5_D20:RulePack={...V4_D20,id:'v5-d20',name:'V5 通道防护与单体毁伤',damageModel:'wounds-v1'};
export const V5_TW:RulePack={...V4_TW,id:'v5-tw',name:'V5 通道防护会战',damageModel:'wounds-v1'};
export const V5_OVERFLOW_D20:RulePack={...V5_D20,id:'v5-overflow-d20',name:'V5 连队溢出伤害',weaponOverflow:true};
export const V5_OVERFLOW_TW:RulePack={...V5_TW,id:'v5-overflow-tw',name:'V5 连队溢出会战',weaponOverflow:true};

/** Unified life, frontage, wound budgets and bounded area coverage. Old ids stay frozen. */
export const V6_D20:RulePack={...V5_D20,id:'v6-d20',name:'V6 统一生命与创伤',damageModel:'wounds-v2'};
export const V6_TW:RulePack={...V5_TW,id:'v6-tw',name:'V6 统一生命会战',damageModel:'wounds-v2'};
export const V6_OVERFLOW_D20:RulePack={...V6_D20,id:'v6-overflow-d20',name:'V6 统一生命与溢出',weaponOverflow:true};
export const V6_OVERFLOW_TW:RulePack={...V6_TW,id:'v6-overflow-tw',name:'V6 统一生命溢出会战',weaponOverflow:true};

// From V7 to V41 both modes changed in lockstep. Each row records the change once.
function pair(id: string, small: RulePack, mass: RulePack, names: [string, string], change: Partial<RulePack>): [RulePack, RulePack] {
  return [
    { ...small, id: `${id}-d20`, name: names[0], ...change },
    { ...mass, id: `${id}-tw`, name: names[1], ...change },
  ];
}

export const [V7_OVERFLOW_D20, V7_OVERFLOW_TW] = pair('v7-overflow', V6_OVERFLOW_D20, V6_OVERFLOW_TW,
  ['V7 跨代毁伤与溢出', 'V7 跨代毁伤溢出会战'], { overmatch: true });
export const [V8_OVERFLOW_D20, V8_OVERFLOW_TW] = pair('v8-overflow', V7_OVERFLOW_D20, V7_OVERFLOW_TW,
  ['V8 训练与武技增伤校准', 'V8 训练与武技增伤会战'], { trainingDamagePerLevel: 0.06, singleWeaponSkillMultiplier: 1.5 });
export const [V9_OVERFLOW_D20, V9_OVERFLOW_TW] = pair('v9-overflow', V8_OVERFLOW_D20, V8_OVERFLOW_TW,
  ['V9 等级精力与耐力', 'V9 等级精力与耐力会战'], { resourceModel: 'endurance-v1' });
export const [V10_OVERFLOW_D20, V10_OVERFLOW_TW] = pair('v10-overflow', V9_OVERFLOW_D20, V9_OVERFLOW_TW,
  ['V10 连续跨级毁伤', 'V10 连续跨级毁伤会战'], { overmatchCurve: 'continuous-v1' });
export const [V11_OVERFLOW_D20, V11_OVERFLOW_TW] = pair('v11-overflow', V10_OVERFLOW_D20, V10_OVERFLOW_TW,
  ['V11 低阶柔化与精力约束', 'V11 低阶柔化与精力约束会战'], { overmatchCurve: 'continuous-soft40-v1', resourceModel: 'endurance-v2' });
export const [V12_OVERFLOW_D20, V12_OVERFLOW_TW] = pair('v12-overflow', V11_OVERFLOW_D20, V11_OVERFLOW_TW,
  ['V12 武器与护甲校准', 'V12 武器与护甲校准会战'], { armsModel: 'arms-v1' });
export const [V13_OVERFLOW_D20, V13_OVERFLOW_TW] = pair('v13-overflow', V12_OVERFLOW_D20, V12_OVERFLOW_TW,
  ['V13 特质翻修', 'V13 特质翻修会战'], { traitModel: 'traits-v1' });
export const [V14_OVERFLOW_D20, V14_OVERFLOW_TW] = pair('v14-overflow', V13_OVERFLOW_D20, V13_OVERFLOW_TW,
  ['V14 技能补全', 'V14 技能补全会战'], { skillModel: 'skills-v1' });
export const [V15_OVERFLOW_D20, V15_OVERFLOW_TW] = pair('v15-overflow', V14_OVERFLOW_D20, V14_OVERFLOW_TW,
  ['V15 道具系统', 'V15 道具系统会战'], { itemModel: 'items-v1' });
export const [V16_OVERFLOW_D20, V16_OVERFLOW_TW] = pair('v16-overflow', V15_OVERFLOW_D20, V15_OVERFLOW_TW,
  ['V16 特质分级', 'V16 特质分级会战'], { traitLevelModel: 'traits-levels-v1' });
export const [V17_OVERFLOW_D20, V17_OVERFLOW_TW] = pair('v17-overflow', V16_OVERFLOW_D20, V16_OVERFLOW_TW,
  ['V17 特质第二阶段', 'V17 特质第二阶段会战'], { traitLevelModel: 'traits-levels-v2', skillModel: 'skills-v2', healingModel: 'healing-grades-v1', controlModel: 'activation-controls-v1' });
export const [V18_OVERFLOW_D20, V18_OVERFLOW_TW] = pair('v18-overflow', V17_OVERFLOW_D20, V17_OVERFLOW_TW,
  ['V18 百兵谱', 'V18 百兵谱会战'], { armsModel: 'arms-v2', barrierModel: 'barrier-grades-v1' });
export const [V19_OVERFLOW_D20, V19_OVERFLOW_TW] = pair('v19-overflow', V18_OVERFLOW_D20, V18_OVERFLOW_TW,
  ['V19 统帅', 'V19 统帅会战'], { commandModel: 'command-v2' });
export const [V20_OVERFLOW_D20, V20_OVERFLOW_TW] = pair('v20-overflow', V19_OVERFLOW_D20, V19_OVERFLOW_TW,
  ['V20 组合控制与佩戴等级', 'V20 组合控制与佩戴等级会战'], { skillModel: 'skills-v3', itemModel: 'items-v2' });
export const [V21_OVERFLOW_D20, V21_OVERFLOW_TW] = pair('v21-overflow', V20_OVERFLOW_D20, V20_OVERFLOW_TW,
  ['V21 等级锚定校准', 'V21 等级锚定校准会战'], { skillModel: 'skills-v4', armsModel: 'arms-v3' });
export const [V22_OVERFLOW_D20, V22_OVERFLOW_TW] = pair('v22-overflow', V21_OVERFLOW_D20, V21_OVERFLOW_TW,
  ['V22 特质与道具成长', 'V22 特质与道具成长会战'], { traitLevelModel: 'traits-items-v1' });
export const [V23_OVERFLOW_D20, V23_OVERFLOW_TW] = pair('v23-overflow', V22_OVERFLOW_D20, V22_OVERFLOW_TW,
  ['V23 特质与道具组合', 'V23 特质与道具组合会战'], { traitLevelModel: 'traits-items-v2' });
export const [V24_OVERFLOW_D20, V24_OVERFLOW_TW] = pair('v24-overflow', V23_OVERFLOW_D20, V23_OVERFLOW_TW,
  ['V24 统率范围成长', 'V24 统率范围成长会战'], { commandRangeModel: 'graded-v1' });
export const [V25_OVERFLOW_D20, V25_OVERFLOW_TW] = pair('v25-overflow', V24_OVERFLOW_D20, V24_OVERFLOW_TW,
  ['V25 复活特质', 'V25 复活特质会战'], { revivalModel: 'revival-v1' });
export const [V26_OVERFLOW_D20, V26_OVERFLOW_TW] = pair('v26-overflow', V25_OVERFLOW_D20, V25_OVERFLOW_TW,
  ['V26 修正与容量', 'V26 修正与容量会战'], { numericModel: 'graded-v1' });
export const [V27_OVERFLOW_D20, V27_OVERFLOW_TW] = pair('v27-overflow', V26_OVERFLOW_D20, V26_OVERFLOW_TW,
  ['V27 火炮衰减', 'V27 火炮衰减会战'], { artilleryModel: 'blast-decay-v1', recoveryModel: 'life-scaled-v1' });
export const [V28_OVERFLOW_D20, V28_OVERFLOW_TW] = pair('v28-overflow', V27_OVERFLOW_D20, V27_OVERFLOW_TW,
  ['V28 火箭与喷射范围', 'V28 火箭与喷射范围会战'], { artilleryModel: 'blast-decay-v2' });
export const [V29_OVERFLOW_D20, V29_OVERFLOW_TW] = pair('v29-overflow', V28_OVERFLOW_D20, V28_OVERFLOW_TW,
  ['V29 承载与重量修正', 'V29 承载与重量修正会战'], { loadModel: 'capacity-v2' });
export const [V30_OVERFLOW_D20, V30_OVERFLOW_TW] = pair('v30-overflow', V29_OVERFLOW_D20, V29_OVERFLOW_TW,
  ['V30 护甲、目标展开与再生', 'V30 护甲、目标展开与再生会战'], { armorWearModel: 'wear-v1', targetWidthModel: 'target-width-v1', regenerationModel: 'life-floor-v1' });
export const [V31_OVERFLOW_D20, V31_OVERFLOW_TW] = pair('v31-overflow', V30_OVERFLOW_D20, V30_OVERFLOW_TW,
  ['V31 单体武技校准', 'V31 单体武技校准会战'], { weaponSkillCalibration: 'all-formulas-v1' });
export const [V32_OVERFLOW_D20, V32_OVERFLOW_TW] = pair('v32-overflow', V31_OVERFLOW_D20, V31_OVERFLOW_TW,
  ['V32 技能爆发校准', 'V32 技能爆发校准会战'], { independentSkillDamageMultiplier: 0.55 });
export const [V33_OVERFLOW_D20, V33_OVERFLOW_TW] = pair('v33-overflow', V32_OVERFLOW_D20, V32_OVERFLOW_TW,
  ['V33 穿戴与环形技能', 'V33 穿戴与环形技能会战'], { armorWearModel: 'wear-v2', casterCenteredRing: true });
export const [V34_OVERFLOW_D20, V34_OVERFLOW_TW] = pair('v34-overflow', V33_OVERFLOW_D20, V33_OVERFLOW_TW,
  ['V34 喷射火力', 'V34 喷射火力会战'], { sprayerDamageMultiplier: 2, sprayerGroupDamageMultiplier: 1.25 });
export const [V35_OVERFLOW_D20, V35_OVERFLOW_TW] = pair('v35-overflow', V34_OVERFLOW_D20, V34_OVERFLOW_TW,
  ['V35 飞行机动性', 'V35 飞行机动性会战'], { flightModel: 'maneuver-v1' });
export const [V36_OVERFLOW_D20, V36_OVERFLOW_TW] = pair('v36-overflow', V35_OVERFLOW_D20, V35_OVERFLOW_TW,
  ['V36 通道伤害与生命道具', 'V36 通道伤害与生命道具会战'], { enhancementModel: 'channels-life-v1' });
export const [V37_OVERFLOW_D20, V37_OVERFLOW_TW] = pair('v37-overflow', V36_OVERFLOW_D20, V36_OVERFLOW_TW,
  ['V37 范围波及', 'V37 范围波及会战'], { areaTargetingModel: 'impact-v1' });
export const [V38_OVERFLOW_D20, V38_OVERFLOW_TW] = pair('v38-overflow', V37_OVERFLOW_D20, V37_OVERFLOW_TW,
  ['V38 目标环形与范围支援', 'V38 目标环形与范围支援会战'], { skillTargetModel: 'area-anchor-v1' });
export const [V39_OVERFLOW_D20, V39_OVERFLOW_TW] = pair('v39-overflow', V38_OVERFLOW_D20, V38_OVERFLOW_TW,
  ['V39 独立屏障容量', 'V39 独立屏障容量会战'], { barrierModel: 'barrier-layers-v2' });
export const [V40_OVERFLOW_D20, V40_OVERFLOW_TW] = pair('v40-overflow', V39_OVERFLOW_D20, V39_OVERFLOW_TW,
  ['V40 技能逐级收益与精确连击预览', 'V40 技能逐级收益与精确连击预览会战'], { skillModel: 'skills-v5', attackPreviewModel: 'exact-sequence-v1' });
export const [V41_OVERFLOW_D20, V41_OVERFLOW_TW] = pair('v41-overflow', V40_OVERFLOW_D20, V40_OVERFLOW_TW,
  ['V41 增伤合并、暴击与佩戴屏障', 'V41 增伤合并、暴击与佩戴屏障会战'], { damageStackModel: 'additive-positive-v1', criticalDamageScale: 0.75, wornBarrierModel: 'entry-once-v1' });

export const V42_OVERFLOW_D20: RulePack = { ...V41_OVERFLOW_D20, id: 'v42-overflow-d20', name: 'V42 小战先攻平手抽签', initiativeModel: 'seeded-ties-v1' };
export const V43_OVERFLOW_D20: RulePack = { ...V42_OVERFLOW_D20, id: 'v43-overflow-d20', name: 'V43 小战伤兵', casualtyModel: 'individual-v1' };
export const V44_OVERFLOW_D20: RulePack = { ...V43_OVERFLOW_D20, id: 'v44-overflow-d20', name: 'V44 编队失能与伤兵', rescueAtZero: true };
export const V42_LITE_D20: RulePack = { ...LITE_D20, id: 'v42-lite-d20', name: '轻量d20（先攻平手抽签）', initiativeModel: 'seeded-ties-v1' };
