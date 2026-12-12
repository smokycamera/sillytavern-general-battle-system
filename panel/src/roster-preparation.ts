import {
  type Combatant, V5_D20, V6_D20, V11_OVERFLOW_D20, V30_OVERFLOW_D20, V33_OVERFLOW_D20, V34_OVERFLOW_D20, V36_OVERFLOW_D20,
  prepareArmsModel, prepareItemModel, prepareSkillModel, prepareTraitModel,
} from '../../engine/src/index.js';
import { prepareArmorWearModel } from '../../engine/src/armor-wear.js';
import { prepareCombatModel } from '../../engine/src/combat-model.js';
import { prepareRegenerationModel } from '../../engine/src/regeneration-model.js';
import { prepareResourceModel } from '../../engine/src/resources.js';
import { upgradeCombatSkills } from '../../engine/src/skill-upgrade.js';
import { prepareTraitLevelModel } from '../../engine/src/trait-level-model.js';

/** 只用于战前编队。战斗中的单位由战斗快照恢复，不能套用建队时的规则。 */
export function prepareRosterUnit(unit: Combatant, source: 'new' | 'archive' | 'restore'): void {
  if (unit.rulesVersion !== 'v2') return;
  prepareSkillModel(unit, V30_OVERFLOW_D20);
  if (source === 'new') {
    prepareCombatModel(unit, V33_OVERFLOW_D20);
  } else {
    prepareCombatModel(unit, unit.damageModel === 'wounds-v2' ? V6_D20 : V5_D20);
    prepareArmorWearModel(unit, V33_OVERFLOW_D20);
    prepareRegenerationModel(unit, V30_OVERFLOW_D20);
  }
  upgradeCombatSkills(unit);
  prepareResourceModel(unit, V11_OVERFLOW_D20);
  prepareArmsModel(unit, V34_OVERFLOW_D20);
  prepareTraitModel(unit, V30_OVERFLOW_D20);
  prepareItemModel(unit, V30_OVERFLOW_D20);
  // 加载聊天时沿用原来的特质、治疗和控制规则，只有重新编入才应用档案规则。
  prepareTraitLevelModel(unit, source === 'restore' ? {
    ...V36_OVERFLOW_D20,
    traitLevelModel: unit.traitLevelModel,
    healingModel: unit.healingModel,
    controlModel: unit.controlModel,
  } : V36_OVERFLOW_D20);
}
