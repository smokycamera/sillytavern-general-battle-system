import { describe, expect, it } from 'vitest';
import { activeTraitIds, expireTraitSources, generateUnit, grantTraitSource, previewAttack, resolveAttack, traitRegistry, SMALL_RULES, standardConditionMap, type Combatant } from '../src/index.js';
const registry = traitRegistry();
function unit(id: string, traits: string[] = [], body: Combatant['body'] = 'human') {
  const u = generateUnit({ name: id, side: id === 'a' ? 'ally' : 'enemy', scale: 'hero', rulesVersion: 'v2', body, traits, level: 3, hpMax: 400, weaponClass: 'sword', weaponLevel: 6, armorTier: 1 }, { seed: id, registry, noVariance: true }).unit;
  u.id = id; return u;
}
function attack(a: Combatant, b: Combatant) { return { attacker: a, defender: b, rules: SMALL_RULES, conditionDefs: new Map(), traitRegistry: registry, ranged: false }; }
describe('V2特质来源与明确前提', () => {
  it('反大型按实际body识别载具/巨型，同组屠兽取强，假标签不制造大体型', () => {
    const a = unit('a', ['anti-large', 'monster-hunter']), b = unit('b', [], 'vehicle');
    const result = resolveAttack({ ...attack(a, b), rng: { seed: 'hit', next: () => 0, d: (n) => n } });
    expect(result.netAtk).toBe(a.base.atk + 5);
    b.body = 'human'; b.tags.push('large');
    const small = resolveAttack({ ...attack(a, b), rng: { seed: 'hit', next: () => 0, d: (n) => n } });
    expect(small.netAtk).toBe(a.base.atk + 2); expect(result.dmgMult).toBeGreaterThan(small.dmgMult);
  });
  it('有期限来源重放不刷新次数，来源和同组守护不双算，改名/序列化不影响结果', () => {
    const a = unit('a'), b = unit('b', ['guardian']);
    const source = { id: 'message:blessing', name: '神灵庇佑', kind: 'blessing' as const, traitIds: ['guardian-greater'], duration: { kind: 'rounds' as const, count: 2 } };
    grantTraitSource(b, source); grantTraitSource(b, source);
    const roll = () => resolveAttack({ ...attack(a, b), rng: { seed: 'hit', next: () => 0, d: (n) => n } });
    expect(roll().wardMult).toBe(0.6); b.name = '改名';
    const serialized = JSON.parse(JSON.stringify(b)); expect(activeTraitIds(serialized)).toContain('guardian-greater');
    expireTraitSources(b, 'rounds'); grantTraitSource(b, source); expireTraitSources(b, 'rounds');
    expect(activeTraitIds(b)).not.toContain('guardian-greater'); expect(roll().wardMult).toBe(0.75);
    grantTraitSource(b, source); expect(activeTraitIds(b)).not.toContain('guardian-greater');
    expect(() => grantTraitSource(b, { ...source, traitIds: ['anti-large'] })).toThrow(/来源|内容/);
  });
  it('装备来源只在实际穿戴该实例时生效，卸下不删除永久已知特质', () => {
    const a = unit('a'), b = unit('b', ['guardian']);
    grantTraitSource(b, { id: 'item-ward', name: '装备守护', kind: 'equipment', equipmentId: b.weapon!.id, traitIds: ['guardian-greater'], duration: { kind: 'permanent' } });
    const before = previewAttack(attack(a, b)).expectedDamage;
    delete b.weapon;
    expect(activeTraitIds(b)).toEqual(['guardian']); expect(previewAttack(attack(a, b)).expectedDamage).toBeGreaterThan(before);
    expect(b.traits).toEqual(['guardian']);
  });
  it('技能守护状态与同组特质取强，重复状态不乘成无敌，过期状态不生效', () => {
    const a = unit('a'), b = unit('b', ['guardian-greater']);
    b.conditions = [{ id: 'blessed', dur: 2 }, { id: 'blessed', dur: 3 }];
    const cast = () => resolveAttack({ ...attack(a, b), conditionDefs: standardConditionMap(), rng: { seed: 'hit', next: () => 0, d: (n) => n } });
    expect(cast().wardMult).toBe(0.6);
    b.traits = []; expect(cast().wardMult).toBe(0.8);
    b.conditions = [{ id: 'blessed', dur: 0 }]; expect(cast().wardMult).toBe(1);
  });
});
