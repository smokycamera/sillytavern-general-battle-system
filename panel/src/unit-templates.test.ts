import { expect, it } from 'vitest';
import { traitRegistry } from '../../engine/src/index.js';
import { applyTemplate, builtInTemplates, captureTemplate } from './unit-templates.js';
import { buildUnit, newUnitDraft } from './unit-builder.js';

const registry = traitRegistry();

it.each(builtInTemplates)('builds $name using the editor and keeps saved recipes independent', template => {
  const original = structuredClone(template);
  const current = { ...newUnitDraft(), name: '本地名字', side: 'enemy', note: '私有备注' };
  const draft = applyTemplate(template, current, registry);
  const unit = buildUnit(draft, registry, 'from-template');
  expect(unit.name).toBe(current.name);
  expect(unit.side).toBe('enemy');
  expect(unit.traits).toEqual(expect.arrayContaining(template.fields.traits));
  expect(unit.armor!.tier).toBe(Number(template.fields.armor.tier));
  expect(unit.abilities.map(skill => skill.name)).toEqual(expect.arrayContaining(draft.skills.map(s => s.name)));
  draft.skills[0]!.instanceId = 'specific-to-one-unit';
  const saved = captureTemplate('我的方案', draft);
  draft.skills[0]!.power = '8';
  expect(saved.fields.skills[0]!.power).not.toBe('8');
  expect(JSON.stringify(saved)).not.toMatch(/私有备注|本地名字|specific-to-one-unit|enemy/);
  expect(template).toEqual(original);
});
