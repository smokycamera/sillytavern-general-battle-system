import { describe, expect, it } from 'vitest';
import { generateUnit, traitRegistry, SMALL_RULES, prepareTraitLevelModel,
  prepareTraitModel, prepareCombatModel, prepareSkillModel, prepareItemModel, upgradeCombatSkills, compileSkill,
  skillMechanismId, parseSkillMechanism, applySkillTrait, traitLevel, expireTraitSources, grantTraitSource, standardConditionMap, narrativeTraitLevel, SmallBattle, MassBattle, type Combatant
} from '../src/index.js';
import { parseAbilitySpec } from '../../panel/src/tags.js';
import { normalizeNarrativeSkill } from '../../panel/src/spec-tolerance.js';
import { unitRecordFromCombatant, materializeUnitRecord } from '../../panel/src/unit-state.js';

const reg = traitRegistry(), defs = standardConditionMap();
function unit(id = 'a'): Combatant {
  const u = generateUnit({ name: id, side: id === 'e' ? 'enemy' : 'ally', scale: 'hero', level: 5, rulesVersion: 'v2', damageModel: 'wounds-v2', traits: [], armorTier: 0 }, { seed: id, noVariance: true }).unit;
  u.id = id; prepareSkillModel(u, SMALL_RULES); prepareCombatModel(u, SMALL_RULES); prepareTraitModel(u, SMALL_RULES);
  prepareItemModel(u, SMALL_RULES); prepareTraitLevelModel(u, SMALL_RULES); return u;
}
function compile(input: string, owner: Combatant) {
  const p = parseAbilitySpec(input)[0]!;
  const a = compileSkill({ id: p.blueprintId, name: p.name }, p.level ?? 1, owner.id, 'skills-v2');
  owner.abilities = [a]; upgradeCombatSkills(owner); return a;
}

describe('P2-A 输入、冻结版本与真实来源', () => {
  it('共享L与单项覆盖保留实际等级；旧名规范化、显式特质、重复组合及预算无绕级', () => {
    for (const L of [1, 5, 8, 10]) for (const name of ['吸血', '特质吸血', '破甲大师', '屠兽者', '守护', '特质守护']) {
      const u = unit(), a = compile(`测试:buff+${name}L${L}`, u);
      const effect = a.effects.find(e => e.op === 'trait')!;
      expect(effect).toMatchObject({ op: 'trait', level: L, dur: 1 + Math.floor((L - 1) / 4) });
      if (effect.op !== 'trait') throw Error('fixture');
      applySkillTrait(u, u, a, effect, name); expect(traitLevel(u, effect.traitId)).toBe(L);
      for (let round = 0; round < effect.dur; round++) expireTraitSources(u, 'rounds');
      expect(traitLevel(u, effect.traitId)).toBe(0);
    }
    const u = unit(), a = compile('复合:buff+破甲+破甲大师+吸血+偷袭L10', u);
    expect(a.effects.filter(e => e.op === 'trait')).toHaveLength(3); expect(a.cost!.amount).toBeGreaterThan(6);
    for (const text of ['buff+吸血L3+偷袭L8', normalizeNarrativeSkill('buff+吸血L3+偷袭L8', [])]) {
      const mixed = compile(text, unit());
      expect(mixed.power).toBe(8);
      expect(mixed.effects).toEqual(expect.arrayContaining([
        expect.objectContaining({ op: 'trait', traitId: 'lifesteal', level: 3 }),
        expect.objectContaining({ op: 'trait', traitId: 'sneak-attack', level: 8 }),
      ]));
    }
    expect(narrativeTraitLevel('破甲大师L1')).toMatchObject({ id: 'ap-weapon', level: 1 });
    expect(narrativeTraitLevel('破甲大师')).toMatchObject({ id: 'ap-weapon', level: 8 });
  });
  it.each(['small', 'mass'] as const)('%s存档保留模型、短高长低、旧编译结果', mode => {
    const u = unit(), e = unit('e'); u.traits = ['guardian']; u.traitLevels = { guardian: 3 };
    for (const [id, L, count] of [['high', 8, 1], ['long', 6, 3]] as const) grantTraitSource(u, { id, name: id, kind: 'blessing', traitIds: ['guardian'], traitLevels: { guardian: L }, duration: { kind: 'rounds', count } });
    const old = compileSkill({ id: skillMechanismId(parseSkillMechanism('buff+守护')!) }, 8, u.id, 'skills-v1'); u.abilities = [old];
    const before = JSON.stringify(old); upgradeCombatSkills(u); expect(JSON.stringify(old)).toBe(before);
    const b = mode === 'small' ? new SmallBattle({ combatants: [u, e],  seed: 'p2' }) : new MassBattle({ combatants: [u, e],  seed: 'p2' });
    const snap = JSON.parse(JSON.stringify(b.toSnapshot()));
    const restored = mode === 'small' ? SmallBattle.fromSnapshot(snap) : MassBattle.fromSnapshot(snap);
    const loaded = materializeUnitRecord(JSON.parse(JSON.stringify(unitRecordFromCombatant(restored.byId('a')))), reg);
    expect(loaded.healingModel).toBe('healing-grades-v1'); expect(traitLevel(loaded, 'guardian')).toBe(8);
    expireTraitSources(loaded, 'rounds'); expect(traitLevel(loaded, 'guardian')).toBe(6);
    expireTraitSources(loaded, 'rounds'); expireTraitSources(loaded, 'rounds'); expect(traitLevel(loaded, 'guardian')).toBe(3);
  });
});
