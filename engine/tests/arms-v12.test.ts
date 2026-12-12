import { describe, it, expect } from 'vitest';
import { gridWeaponRange, resolveWeaponClass, ARMS_MODEL } from '../src/index.js';
import { compileArmor, compileWeapon } from '../src/gen/equipment.js';
import { anchoredProtection, protectionPower } from '../src/power-anchors.js';
import { parseArmorSpec, parseWeaponSpec } from '../../panel/src/tags.js';

describe('V12 护甲：同级轻甲有实际作用，中甲及以上不变', () => {
  it.each([1, 3, 5, 8, 10])('L%i 轻甲比旧规则高0.5防护，规格换算仍等于L', power => {
    for (const tier of [1, 2, 3, 4] as const) {
      const armor = compileArmor({ tier, power }, { id: 'armor', seed: 'armor', noVariance: true, damageModel: 'wounds-v2' });
      const legacy = { armor, damageModel: 'wounds-v2' as const }, arms = { ...legacy, armsModel: ARMS_MODEL };
      for (const channel of ['kinetic', 'thermal', 'arcane'] as const) {
        const before = anchoredProtection(legacy, channel), after = anchoredProtection(arms, channel);
        if (tier === 1) expect(after - before).toBeLessThanOrEqual(0.5);
        else expect(after).toBe(before);
        if (before > 0) expect(protectionPower(arms, channel)).toBeCloseTo(protectionPower(legacy, channel), 9);
      }
      if (tier === 1) expect(anchoredProtection(arms, 'kinetic')).toBe(2 * power - 0.5);
    }
  });
});

describe('V12 长兵器与轻型投射', () => {
  it('手枪、投石索等轻型投射格子射程4，旧战斗保持2；射程修正照常叠加', () => {
    const pistol = compileWeapon({ mechanism: 'light-ranged', power: 3 }, { id: 'p', seed: 'p', noVariance: true });
    const longer = compileWeapon({ mechanism: 'light-ranged', power: 3, bonuses: { range: 5 } }, { id: 'q', seed: 'q', noVariance: true });
    expect(gridWeaponRange(pistol)).toBe(2); expect(gridWeaponRange(pistol, true, ARMS_MODEL)).toBe(4);
    expect(gridWeaponRange(longer, true, ARMS_MODEL)).toBe(5); expect(pistol.range).toBe(2);
    const javelin = compileWeapon({ mechanism: 'throwing', power: 3 }, { id: 't', seed: 't', noVariance: true });
    expect(gridWeaponRange(javelin, true, ARMS_MODEL)).toBe(gridWeaponRange(javelin));
  });
});

describe('名称识别', () => {
  it('狙击枪、反器材步枪归为单发重步枪；投掷与投石索优先于刀剑和枪械关键词', () => {
    for (const [name, id] of [['狙击枪', 'heavy-rifle'], ['狙击步枪', 'heavy-rifle'], ['反器材步枪', 'heavy-rifle'], ['机枪', 'rifle'], ['投石索', 'light-ranged']] as const) expect(resolveWeaponClass(name)).toBe(id);
    expect(parseWeaponSpec('猎鹰:狙击枪L6')).toMatchObject({ classKey: 'heavy-rifle', level: 6 });
    expect(parseWeaponSpec('精钢飞刀L3')).toMatchObject({ classKey: 'throwing', level: 3 });
    expect(parseWeaponSpec('重型标枪L3')).toMatchObject({ classKey: 'throwing', level: 3 });
    expect(parseWeaponSpec('巴雷特反器材狙击枪L6')).toMatchObject({ classKey: 'heavy-rifle', level: 6 });
    expect(parseWeaponSpec('突击步枪L5')).toMatchObject({ classKey: 'rifle', level: 5 });
  });
  it('链甲与锁子甲按中甲识别，皮甲仍为轻甲', () => {
    expect(parseArmorSpec('精钢链甲:链甲L3')).toMatchObject({ tier: 2, level: 3 });
    expect(parseArmorSpec('锁子甲L3')).toMatchObject({ tier: 2, level: 3 });
    expect(parseArmorSpec('旅人皮甲：轻甲L3')).toMatchObject({ tier: 1, level: 3 });
    expect(parseArmorSpec('皮甲L2')).toMatchObject({ tier: 1, level: 2 });
  });
});
