import type { RulePack } from './types.js';

/** 新开战斗共用的配置。发布新规则时给新版本分配新 ID，原版移入 rule-history.ts。 */
const shared = {
  critMin: 20,
  tw: { base: 0.35, perDiff: 0.05, min: 0.05, max: 0.95, defOffset: 10 },
  armorDR: [ 0, 0.2, 0.35, 0.5, 0.6 ],
  sameNameKeepsHighest: true,
  maxFlat: 30,
  critRule: 'doubleDice',
  counterMatrix: { infantry: {}, ranged: {}, mobile: {} },
  morale: { dieMax: 20, baseDC: 10, breakAt: 25 },
  injuryThreshold: 0.4,
  rangedMeleePenalty: -2,
  resolutionVersion: 'v2',
  combatModel: 'cohort-v2',
  damageModel: 'wounds-v2',
  weaponOverflow: true,
  overmatch: true,
  trainingDamagePerLevel: 0.06,
  singleWeaponSkillMultiplier: 1.5,
  resourceModel: 'endurance-v2',
  overmatchCurve: 'continuous-soft40-v1',
  armsModel: 'arms-v3',
  traitModel: 'traits-v1',
  skillModel: 'skills-v5',
  itemModel: 'items-v2',
  traitLevelModel: 'traits-items-v2',
  healingModel: 'healing-grades-v1',
  controlModel: 'activation-controls-v1',
  barrierModel: 'barrier-layers-v2',
  commandModel: 'command-v2',
  commandRangeModel: 'graded-v1',
  revivalModel: 'revival-v1',
  numericModel: 'graded-v1',
  artilleryModel: 'blast-decay-v2',
  recoveryModel: 'life-scaled-v1',
  loadModel: 'capacity-v2',
  armorWearModel: 'wear-v2',
  targetWidthModel: 'target-width-v1',
  regenerationModel: 'life-floor-v1',
  weaponSkillCalibration: 'all-formulas-v1',
  independentSkillDamageMultiplier: 0.55,
  casterCenteredRing: true,
  sprayerDamageMultiplier: 2,
  sprayerGroupDamageMultiplier: 1.25,
  flightModel: 'maneuver-v1',
  enhancementModel: 'channels-life-v1',
  areaTargetingModel: 'impact-v1',
  skillTargetModel: 'area-anchor-v1',
  attackPreviewModel: 'exact-sequence-v1',
  damageStackModel: 'additive-positive-v1',
  criticalDamageScale: 0.75,
  wornBarrierModel: 'entry-once-v1'
} satisfies Omit<RulePack, 'id' | 'name' | 'hitMode'>;

export const V45_OVERFLOW_D20: RulePack = {
  id: 'v45-overflow-d20', name: 'V45 太空机动', hitMode: 'd20',
  ...shared,
  initiativeModel: 'seeded-ties-v1',
  casualtyModel: 'individual-v1',
  rescueAtZero: true,
  spaceManeuverFlight: true,
};

export const V45_OVERFLOW_TW: RulePack = {
  id: 'v45-overflow-tw', name: 'V45 太空机动会战', hitMode: 'tw',
  ...shared,
  spaceManeuverFlight: true,
};

export const CURRENT_BATTLE_RULES = { small: V45_OVERFLOW_D20, mass: V45_OVERFLOW_TW } as const;
