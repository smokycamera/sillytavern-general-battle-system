import { describe, expect, it } from 'vitest';
import {
  generateUnit, prepareCombatModel, prepareSkillModel, prepareArmsModel, upgradeCombatSkills,
  skillDefinitionId, skillAttack, previewAttack, resolveAttack, traitRegistry, standardConditionMap, SMALL_RULES,
  type Combatant, type GenerateInput, type SkillModel, type RulePack, type AttackOpts
} from '../src/index.js';

const registry = traitRegistry(), conditionDefs = standardConditionMap();
const fixed = () => ({ seed: 'v31-hit', next: () => 0, d: (sides: number) => sides === 20 ? 18 : 3 });
function unit(id: string, extra: Partial<GenerateInput> = {}, formula?: SkillModel): Combatant {
  const u = generateUnit({ name: id, side: id === 'a' ? 'ally' : 'enemy', rulesVersion: 'v2', damageModel: 'wounds-v2',
    numericModel: 'graded-v1', loadModel: 'capacity-v2', scale: 'hero', level: 5,
    weaponClass: 'sword', weaponLevel: 5, armorTier: 2, armorLevel: 5, traits: [], ...extra },
    { seed: id, noVariance: true, registry, skillModel: formula }).unit;
  u.id = id; u.pos = id === 'a' ? 0 : 1;
  prepareCombatModel(u, SMALL_RULES); prepareArmsModel(u, SMALL_RULES);
  prepareSkillModel(u, { skillModel: formula }); upgradeCombatSkills(u);
  return u;
}
function attacker(definition = '物理单体近战', formula: SkillModel | undefined = 'skills-v4', points = 0, extra: Partial<GenerateInput> = {}) {
  const abilityBlueprints = [{ id: skillDefinitionId(definition)!, level: 5, bonuses: { damage: points } }];
  return unit('a', { abilityBlueprints, ...extra }, formula);
}
function options(a: Combatant, d: Combatant, rules: RulePack, index = 0): Omit<AttackOpts, 'rng'> {
  const ability = a.abilities[index], effect = ability?.effects.find(e => e.op === 'damage');
  const skill = ability && effect?.op === 'damage' ? skillAttack({ mode: 'small', units: [a, d], fieldTags: [] }, a, d, ability, effect, rules) : {};
  return { attacker: a, defender: d, rules, traitRegistry: registry, conditionDefs, distance: 1, ...skill };
}

describe('V31 single weapon skill calibration', () => {
  it('covers every generated wound formula once while preserving signed bonuses and effect discounts', () => {
    for (const formula of [undefined, 'skills-v1', 'skills-v2', 'skills-v3', 'skills-v4', 'skills-v5'] as const) {
      for (const definition of ['物理单体近战', '物理单体近战中毒']) for (const points of [-2, 2]) {
        const abilityBlueprints = [{ id: skillDefinitionId(definition)!, level: 5, bonuses: { damage: points } }];
        const a = unit('a', { abilityBlueprints }, formula), d = unit('d');
        const old = options(a, d, { ...SMALL_RULES, singleWeaponSkillMultiplier: 2.2, weaponSkillCalibration: undefined }), next = options(a, d, SMALL_RULES);
        const ratio = 1.5 / 2.2;
        expect(next.abilityDamage!.damageScale).toBeCloseTo(old.abilityDamage!.damageScale! * ratio, 10);
        const p = previewAttack(old), q = previewAttack(next);
        expect(q.normalHitDamage).toBeCloseTo(p.normalHitDamage! * ratio, 7);
        expect([q.hitChance, q.penetrationFactor, q.participants]).toEqual([p.hitChance, p.penetrationFactor, p.participants]);
        const r = resolveAttack({ ...old, defender: structuredClone(d), rng: fixed() });
        const s = resolveAttack({ ...next, defender: structuredClone(d), rng: fixed() });
        expect(s.dmgMult).toBeCloseTo(r.dmgMult * ratio, 10);
      }
    }
  });

  it('keeps normal attacks, independent projectiles/spells, bursts and custom/fixed techniques unchanged', () => {
    for (const definition of ['魔法单体', '物理单体投射', '物理范围近战']) {
      const a = attacker(definition), d = unit('d');
      expect(previewAttack(options(a, d, SMALL_RULES))).toEqual(previewAttack(options(a, d, { ...SMALL_RULES, singleWeaponSkillMultiplier: 2.2, weaponSkillCalibration: undefined })));
    }
    const a = attacker(), d = unit('d');
    a.abilities = [];
    expect(previewAttack(options(a, d, SMALL_RULES))).toEqual(previewAttack(options(a, d, { ...SMALL_RULES, singleWeaponSkillMultiplier: 2.2, weaponSkillCalibration: undefined })));
    for (const flag of ['customized', 'fixedPower'] as const) {
      const actor = attacker(); actor.abilities[0]![flag] = true;
      expect(previewAttack(options(actor, d, SMALL_RULES))).toEqual(previewAttack(options(actor, d, { ...SMALL_RULES, singleWeaponSkillMultiplier: 2.2, weaponSkillCalibration: undefined })));
    }
  });

  it('does not rewrite skill instances or refresh resource/cooldown ledgers on repeated previews', () => {
    const a = attacker(), d = unit('d');
    a.resources.SP = 1;
    a.abilityState = [{ abilityId: a.abilities[0]!.cooldownGroup!, cdLeft: 2, used: 3 }];
    const before = structuredClone(a);
    for (let i = 0; i < 3; i++) previewAttack(options(a, d, SMALL_RULES));
    upgradeCombatSkills(a);
    expect(a).toEqual(before);
  });

});
