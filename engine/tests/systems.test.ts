/**
 * 体系化改动单元测试：武器公式生成 / 远程近战惩罚 / 军团士气累计与重整 / 自动军令分散。
 */
import { describe, it, expect } from 'vitest';
import { generateUnit } from '../src/gen/generator';
import { traitRegistry } from '../src/data/traits';
import { resolveAttack, armorDR } from '../src/damage';
import { SeededRng } from '../src/rng';
import { SMALL_RULES } from '../src/rules';
import { WEAPON_LIBRARY, getWeaponProfile } from '../src/data/weapons';

const reg = traitRegistry();

const gen = (over: Partial<Parameters<typeof generateUnit>[0]> & Pick<Parameters<typeof generateUnit>[0], 'name' | 'side' | 'scale'>) =>
  generateUnit({ level: 3, traits: [], era: 'medieval', ...over } as Parameters<typeof generateUnit>[0], { seed: 'sys-t', noVariance: true, registry: reg }).unit;

describe('武器公式生成', () => {
  it('默认武器（mult=1）保持曲线直出，与旧行为一致', () => {
    const u = gen({ name: '剑士', scale: 'hero', archetype: 'infantry', side: 'enemy' });
    expect(u.weapon!.name).toBe('长剑');
    expect(u.weapon!.baseDice).toBe('1d8+3'); // L3 曲线 1d8+2 + 步兵 dmgFlat+1
    expect(u.weapon!.range).toBe(0);
  });

  it('火器武器按 dmgMult 重建骰子表达式', () => {
    const u = gen({ name: '燧发枪兵', scale: 'hero', archetype: 'ranged', side: 'enemy', era: 'gunpowder' });
    // L5 曲线 2d6+3(均值10)；野战炮 ×1.3 → 13 → 3d6+3
    const u5 = gen({ name: '燧发枪兵', scale: 'hero', archetype: 'ranged', side: 'enemy', era: 'gunpowder', level: 5 });
    expect(u.weapon!.name).toBe('野战炮');
    expect(u5.weapon!.baseDice).toBe('3d6+3');
    expect(u5.genAudit!.weapon!.profileId).toBe('wpn-fieldgun');
    expect(u5.genAudit!.weapon!.dmgMult).toBe(1.3);
  });

  it('weaponId 显式指定：术语与数值同源（激光枪 vs 爆弹枪）', () => {
    const las = gen({ name: '卫兵', scale: 'mook', archetype: 'infantry', side: 'enemy', era: 'scifi', level: 1, loadout: 'ranged', weaponId: 'wpn-lasgun' });
    const bolter = gen({ name: '星际战士', scale: 'hero', archetype: 'infantry', side: 'enemy', era: 'scifi', level: 5, loadout: 'ranged', weaponId: 'wpn-bolter' });
    expect(las.weapon!.name).toBe('激光枪');
    expect(bolter.weapon!.name).toBe('爆弹枪');
    // 均值：卫兵 L1 1d6+1(4.5)+步兵dmgFlat1=5.5 ×0.95≈5.2 → 1d6+2
    expect(las.weapon!.baseDice).toBe('1d6+2');
    // 爆弹 L5 2d6+3(10)+步兵dmgFlat1=11 ×1.45≈16 → 4d6+2
    expect(bolter.weapon!.baseDice).toBe('4d6+2');
  });

  it('轨道炮 apShare 1.3 重建破甲段', () => {
    const u = gen({ name: '炮台', scale: 'hero', archetype: 'ranged', side: 'enemy', era: 'scifi', level: 5 });
    // L5 dmgAp 1d6(3.5)×1.3=4.55 → d4 重建 floor(4.55/2.5)=1 flat=2 → 1d4+2
    expect(u.weapon!.name).toBe('轨道炮');
    expect(u.weapon!.apDice).toBe('1d4+2');
    expect(u.weapon!.range).toBe(5);
  });

  it('武器库 id 唯一且可查询', () => {
    const ids = Object.keys(WEAPON_LIBRARY);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getWeaponProfile('wpn-musket')!.dmgMult).toBeGreaterThan(1);
    expect(getWeaponProfile('nope')).toBeUndefined();
  });
});

describe('副武器（weapon2 显式声明）', () => {
  it('不声明则无副武器；声明后按公式生成且不带 ranged 标签', () => {
    const plain = gen({ name: '弓手', scale: 'hero', archetype: 'ranged', side: 'ally' });
    expect(plain.sidearm).toBeUndefined();
    const dual = gen({
      name: '双持弓手', scale: 'hero', archetype: 'ranged', side: 'ally',
      sidearmClass: 'sword', sidearmLevel: 3, sidearmName: '短剑',
    });
    expect(dual.sidearm).toBeTruthy();
    expect(dual.sidearm!.name).toBe('短剑');
    expect(dual.sidearm!.range).toBe(0);
    expect(dual.sidearm!.tags).not.toContain('ranged');
    expect(dual.sidearm!.level).toBe(3);
  });

  it('副武器允许显式远程原型，不再强制回退近战位', () => {
    const u = gen({
      name: '奇怪的射手', scale: 'hero', archetype: 'ranged', side: 'ally',
      sidearmClass: 'bow', sidearmLevel: 3, sidearmName: '副手弩',
    });
    // 显式副手弓弩保留其真实远程规格；副槽不再强制限定近战武器。
    expect(u.sidearm!.name).toBe('副手弩');
    expect(u.sidearm!.range).toBe(4);
    expect(u.sidearm!.tags).toContain('ranged');
  });

  it('weaponOverride 让结算用副武器骰子与等级（免近战罚）', () => {
    const shooter = gen({ name: '弓手', scale: 'hero', archetype: 'ranged', side: 'ally' });
    shooter.sidearm = { id: 'w2-test', name: '短剑', baseDice: '2d4+9', range: 0, level: 6 };
    const target = gen({ name: '靶子', scale: 'hero', archetype: 'infantry', side: 'enemy' });
    shooter.base.atk += 30; // 抬命中保证结算出伤害段（nat=1 除外）
    const res = resolveAttack({
      attacker: shooter, defender: target, rng: new SeededRng('ov1'),
      rules: SMALL_RULES, conditionDefs: new Map(), traitRegistry: reg,
      ranged: false, weaponOverride: shooter.sidearm,
    });
    expect(res.atkDetail).not.toContain('武器不善近战');
    if (res.hit) {
      // 骰面来自副武器 2d4：单骰必然 ≤4（主武器长弓 1d6 会掷出 5/6）
      expect(res.baseRoll!.rolls.every((r) => r <= 4)).toBe(true);
    }
  });
});

describe('速射与装填', () => {
  it('速射武器 attacks=2，重炮 reload=1 并透传到单位', () => {
    const ar = gen({ name: '步枪手', scale: 'hero', archetype: 'infantry', side: 'enemy', era: 'modern', level: 3, loadout: 'ranged', weaponId: 'wpn-ar' });
    expect(ar.weapon!.attacks).toBe(2);
    expect(ar.weapon!.reload).toBeUndefined();
    const gun = gen({ name: '炮组', scale: 'hero', archetype: 'ranged', side: 'enemy', era: 'gunpowder', level: 5 });
    expect(gun.weapon!.name).toBe('野战炮');
    expect(gun.weapon!.reload).toBe(1);
  });

});

describe('风格与巨兽特质', () => {

  it('机械化与泰坦巨兽的静态加成', () => {
    const plain = gen({ name: '步兵', scale: 'hero', archetype: 'infantry', side: 'enemy' });
    const mech = gen({ name: '机步', scale: 'hero', archetype: 'infantry', side: 'enemy', traits: ['mechanized'] });
    expect(mech.base.spd - plain.base.spd).toBe(2);
    const titan = gen({ name: '巨龙', scale: 'hero', archetype: 'infantry', side: 'enemy', traits: ['titan'] });
    expect(titan.base.hpMax - plain.base.hpMax).toBe(25);
    expect(titan.tags).toContain('large');
    expect(titan.tags).toContain('titan');
  });
});

describe('技能蓝图生成（类别驱动，无 persona）', () => {
  it('显式类别蓝图按公式生成威力（含审计）', () => {
    const mage = gen({ name: '焰法师', scale: 'hero', archetype: 'ranged', side: 'enemy', level: 5, abilityBlueprints: ['bp-firestorm'] });
    const bpAbilities = mage.abilities.filter((a) => a.id.startsWith('bp-'));
    expect(bpAbilities.length).toBeGreaterThan(0);
    expect(bpAbilities.length).toBeLessThanOrEqual(2);
    expect(mage.genAudit!.abilities).toBeDefined();
    expect(mage.genAudit!.abilities!.length).toBe(bpAbilities.length);
    // 威力公式：L5 曲线 2d6+3 均值 10 × power(0.85±5%) ≈ 8.1 → 2d6+1 / 3d6 量级
    const firestorm = mage.abilities.find((a) => a.id === 'bp-firestorm');
    if (firestorm) {
      const dmg = firestorm.effects.find((e) => e.op === 'damage')!;
      if (dmg.op === 'damage') {
        expect(dmg.shape).toBe('burst');
        // 魔法系普通段极小 + 主威力全段破甲
        expect(dmg.baseDice).toBe('1d2');
        expect(dmg.apDice).toMatch(/^\d+d6(\+\d+)?$/);
      }
    }
  });

  it('显式蓝图：治疗技能骰随等级曲线走', () => {
    const medic = gen({ name: '军医', scale: 'hero', archetype: 'ranged', side: 'enemy', level: 5, abilityBlueprints: ['bp-mending'] });
    const heal = medic.abilities.find((a) => a.id === 'bp-mending')!;
    const eff = heal.effects[0]!;
    expect(eff.op).toBe('heal');
    if (eff.op === 'heal') {
      // L5 hp 42 × 0.25 ≈ 10.5 → 3d6
      expect(eff.dice).toBe('3d6');
    }
    expect(heal.target).toBe('ally');
  });

  it('杂兵不生成蓝图技能', () => {
    const mook = gen({ name: '鼠群', scale: 'mook', archetype: 'infantry', side: 'enemy', level: 1, abilityBlueprints: ['bp-firestorm'] });
    expect(mook.abilities.filter((a) => a.id.startsWith('bp-'))).toHaveLength(0);
  });

});

describe('护甲公式生成', () => {
  it('自由文本装备名（正文对应）：术语随正文，数值走公式', () => {
    const u = gen({ name: '黑铁亲王', scale: 'hero', archetype: 'infantry', side: 'enemy', level: 6, weaponName: '双手巨斧', armorName: '黑铁全身甲' });
    expect(u.weapon!.name).toBe('双手巨斧');
    // 数值仍按曲线基准（L6 2d8+3 + 步兵1 → 2d8+4），不因正文名而失控
    expect(u.weapon!.baseDice).toBe('2d8+4');
    expect(u.armor!.name).toBe('黑铁全身甲');
    expect(u.armor!.drScale ?? 1).toBe(1);
  });

  it('drScale 浮动 ±0.05 且写入审计', () => {
    const scales = new Set<number>();
    for (const seed of ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10']) {
      const { unit, audit } = generateUnit(
        { name: '兵', scale: 'hero', archetype: 'infantry', level: 3, traits: [], side: 'enemy', era: 'modern', armorId: 'arm-vest' },
        { seed, registry: reg },
      );
      expect(unit.armor!.drScale!).toBeGreaterThanOrEqual(0.65);
      expect(unit.armor!.drScale!).toBeLessThanOrEqual(0.75);
      scales.add(unit.armor!.drScale!);
      void audit;
    }
    expect(scales.size).toBeGreaterThan(1);
  });

  it('默认位保持兼容：medieval 软甲 drScale=1，减伤与规则包表值一致', () => {
    const { unit } = generateUnit(
      { name: '剑士', scale: 'hero', archetype: 'infantry', level: 3, traits: [], side: 'enemy' },
      { seed: 'compat-dr', noVariance: true, registry: reg },
    );
    expect(unit.armor!.drScale ?? 1).toBe(1);
    expect(armorDR(unit, SMALL_RULES, reg)).toBeCloseTo(0.2); // tier1 软甲 = 表值 20% × 1.0
  });

  it('武器威力浮动：参数化武器 mult ±5% 并记审计', () => {
    const seen = new Set<number>();
    for (const seed of ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10', 'm11', 'm12']) {
      const { unit } = generateUnit(
        { name: '终结者', scale: 'hero', archetype: 'infantry', level: 5, traits: [], side: 'enemy', era: 'scifi', loadout: 'ranged', weaponId: 'wpn-bolter' },
        { seed, registry: reg },
      );
      const mult = unit.genAudit!.weapon!.dmgMult;
      expect(mult).toBeGreaterThanOrEqual(1.38); // 1.45 × 0.95
      expect(mult).toBeLessThanOrEqual(1.52); // 1.45 × 1.05
      seen.add(mult);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
