import { validateAreas } from './area-effects.js';
import { prepareArmsModel, validateArmsState } from './arms.js';
import { validateBarrier } from './barrier.js';
import { prepareCombatModel } from './combat-model.js';
import { displayNumber } from './display-number.js';
import { prepareItemModel, validateItemModel } from './item-model.js';
import { validateGear } from './items.js';
import { validateMount } from './loadout.js';
import { reconcileDamageMorale, validateMoraleState } from './morale.js';
import { validateWounded } from './recovery.js';
import { prepareResourceModel } from './resources.js';
import { prepareRevivalBattle } from './revival.js';
import { prepareSkillModel, validateSkillModel } from './skill-model.js';
import { upgradeCombatSkills } from './skill-upgrade.js';
import { validateTacticalEffort } from './tactics.js';
import { prepareTraitLevelModel, validateTraitLevelModel } from './trait-level-model.js';
import { prepareTraitModel, validateEntrenchment, validateTraitModel } from './trait-model.js';
import type { BattleLogEntry, Combatant, RulePack } from './types.js';

/** 两种模式共用的单位状态。平台、地形、阵位由各自的战斗入口检查。 */
export function validateBattleUnit(unit: Combatant): void {
  validateWounded(unit);
  validateArmsState(unit);
  validateBarrier(unit.barrier);
  validateAreas(unit);
  validateGear(unit);
  validateMount(unit);
  validateMoraleState(unit.moraleState);
}

/** 先准备技能，再更新战斗属性和资源。会战的士气校准在阵位检查后执行。 */
export function prepareBattleModels(units: Combatant[], rules: RulePack, mode: 'small' | 'mass'): void {
  for (const unit of units) {
    validateSkillModel(unit.skillModel);
    prepareSkillModel(unit, rules);
  }
  for (const unit of units) {
    prepareCombatModel(unit, rules);
    upgradeCombatSkills(unit);
    if (mode === 'small') reconcileDamageMorale(unit);
  }
  for (const unit of units) {
    prepareResourceModel(unit, rules);
    prepareArmsModel(unit, rules);
    prepareTraitModel(unit, rules);
    validateTraitModel(unit.traitModel);
    validateEntrenchment(unit.entrenchedAt);
    if (mode === 'small') validateTacticalEffort(unit.tacticalEffort, unit.resourceModel);
    validateItemModel(unit.itemModel);
    prepareItemModel(unit, rules);
    validateTraitLevelModel(unit.traitLevelModel);
    prepareTraitLevelModel(unit, rules);
    prepareRevivalBattle(unit);
  }
}

/** 构造战斗时会原地校准单位。先记下读档时的数值，等原战报恢复后再追加说明。 */
export function captureSavedHealth(units: Combatant[]) {
  return new Map(units.map(unit => [unit.id, {
      hp: unit.hp, maximum: unit.scale === 'hero' ? unit.base.hpMax : unit.formation?.memberHp, pressure: unit.moraleState?.damagePenalty,
    }]));
}

export function reportHealthAdjustments(units: Combatant[], round: number, lifeBefore: ReturnType<typeof captureSavedHealth>,
  record: (entry: BattleLogEntry) => void): void {
  for (const unit of units) {
    const before = lifeBefore.get(unit.id), maximum = unit.scale === 'hero' ? unit.base.hpMax : unit.formation?.memberHp;
    if (before?.maximum !== undefined && before.maximum !== maximum) record({ round, kind: 'condition', participants: [unit.id],
      text: `${unit.name} 单体生命上限调整：${displayNumber(before.maximum)}→${displayNumber(maximum)}${unit.scale === 'hero' ? `，当前生命${displayNumber(before.hp)}→${displayNumber(unit.hp)}` : '，编制不变'}；规则归一化，不计战斗伤害` });
    if (before?.pressure !== undefined && before.pressure !== unit.moraleState?.damagePenalty) record({ round, kind: 'condition', participants: [unit.id],
      text: `${unit.name} 受创士气压力按实际最大生命校准：${displayNumber(before.pressure)}→${displayNumber(unit.moraleState?.damagePenalty)}` });
  }
}
