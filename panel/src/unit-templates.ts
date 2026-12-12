import { currentTraits } from './retired-traits.js';
import type { Trait } from '../../engine/src/types.js';
import { isGradedTrait } from '../../engine/src/data/traits.js';
import { skillDefinitionId, skillDefinitionKnown } from '../../engine/src/skill-catalog.js';
import { buildUnit, newUnitDraft, type UnitDraft } from './unit-builder.js';
import { ui } from './ui-language.js';
import recipes from './unit-templates.json';

type TemplateFields = Omit<UnitDraft, 'name' | 'side' | 'note' | 'hp' | 'damageModel' | 'numericModel' | 'loadModel'>;
export interface UnitTemplate { name: string; fields: TemplateFields }
export interface TemplatePreferences {
  read(): UnitTemplate[];
  write(templates: UnitTemplate[]): void;
}

/** Only reusable creation choices belong to the account. Never copy a chat's identity or skill instance IDs. */
export function captureTemplate(name: string, draft: UnitDraft): UnitTemplate {
  const { name: _name, side, note, hp, damageModel, numericModel, loadModel, skills, ...fields } = draft;
  return structuredClone({ name: name.trim(), fields: {
    ...fields, skills: skills.map(({ id, name, power, prepared }) => ({ id, name, power, prepared })),
  } });
}

/** Resolve all templates as ordinary new units, without granting items or creating a record. */
export function applyTemplate(template: UnitTemplate, current: UnitDraft, registry: Map<string, Trait>): UnitDraft {
  const { name, note, side } = current;
  const draft = { ...newUnitDraft(), ...structuredClone(template.fields), name, note, side };
  draft.traits = currentTraits(draft.traits);
  if (draft.traits.some(id => !registry.has(id))) throw Error(ui('模板中有无法识别的特质。'));
  if (draft.skills.some(skill => !skillDefinitionKnown(skill.id))) throw Error(ui('请先修正无法识别的技能效果。'));
  buildUnit({ ...draft, name: name.trim() || template.name }, registry, 'check-template');
  return draft;
}

/** Defaults refer to the same trait IDs, armor tiers and effect parser as the editor. */
export const builtInTemplates: UnitTemplate[] = recipes.map(recipe => {
  const draft = newUnitDraft();
  draft.traits = recipe.traits;
  draft.traitLevels = Object.fromEntries(recipe.traits.filter(isGradedTrait).map(id => [id, 1]));
  draft.armor.tier = String(recipe.armorTier);
  draft.skills = recipe.skills.map(skill => ({
    id: skillDefinitionId(skill.effect) ?? '', name: skill.name, power: String(skill.level), prepared: false,
  }));
  return captureTemplate(recipe.name, draft);
});
