import { validateExamples } from './skill-example-editor.js';
import { expect, it } from 'vitest';
import { SKILL_CATEGORIES, parseSkillMechanism, skillMechanismId } from '../../engine/src/data/skill-mechanisms.js';
import { skillDefinitionId } from '../../engine/src/skill-catalog.js';
import examples from './skill-examples.json';

it('offers unique examples that the unit editor resolves as written', () => {
  const labels = new Set<string>(SKILL_CATEGORIES.map(category => category.name));
  for (const label of examples) {
    expect(label.trim(), label).toBe(label);
    expect(labels.has(label), label).toBe(false);
    labels.add(label);
    const mechanism = parseSkillMechanism(label);
    expect(mechanism, label).toBeDefined();
    expect(skillDefinitionId(label), label).toBe(skillMechanismId(mechanism!));
  }
});

it('accepts custom combinations and rejects unknown, repeated or multi-line labels', () => {
  expect(validateExamples(examples)).toEqual(examples);
  expect(validateExamples([' 增益治疗+屏障 '])).toEqual(['增益治疗+屏障']);
  expect(validateExamples([])).toEqual([]);
  for (const value of [{}, ['增益飞到月球'], ['增益治疗\n+屏障'], ['眩晕', ' 眩晕 '], [SKILL_CATEGORIES[0]!.name], [1]]) {
    expect(() => validateExamples(value)).toThrow();
  }
});
