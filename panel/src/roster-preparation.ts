import {
  type Combatant, SMALL_RULES,
  prepareArmsModel, prepareItemModel, prepareSkillModel, prepareTraitModel,
} from '../../engine/src/index.js';
import { prepareCombatModel } from '../../engine/src/combat-model.js';
import { prepareResourceModel } from '../../engine/src/resources.js';
import { upgradeCombatSkills } from '../../engine/src/skill-upgrade.js';
import { prepareTraitLevelModel } from '../../engine/src/trait-level-model.js';

/** 只用于战前编队。战斗中的单位由战斗快照恢复，不能套用建队时的规则。 */
export function prepareRosterUnit(unit: Combatant, memberHp?: number): void {
  if (unit.rulesVersion !== 'v2' || unit.damageModel !== 'wounds-v2') return;
  prepareSkillModel(unit, SMALL_RULES);
  prepareCombatModel(unit, SMALL_RULES, memberHp);
  upgradeCombatSkills(unit);
  prepareResourceModel(unit, SMALL_RULES);
  prepareArmsModel(unit, SMALL_RULES);
  prepareTraitModel(unit, SMALL_RULES);
  prepareItemModel(unit, SMALL_RULES);
  prepareTraitLevelModel(unit, SMALL_RULES);
}
