import { describe, it, expect } from 'vitest';
import { resolveAttack, armorDR } from '../src/damage';
import { SMALL_RULES } from '../src/rules';
import { standardConditionMap } from '../src/conditions';
import type { Combatant, Trait } from '../src/types';
import type { Rng } from '../src/rng';

/** 脚本化随机源：按序消费 [0,1) 浮点，循环兜底 */
class FakeRng implements Rng {
  seed = 'fake';
  private i = 0;
  constructor(private seq: number[]) {}
  next(): number {
    return this.seq[this.i++ % this.seq.length] ?? 0;
  }
  d(sides: number): number {
    return 1 + Math.floor(this.next() * sides);
  }
}

const condDefs = standardConditionMap();

function hero(p: Partial<Combatant> & { atk?: number; def?: number } = {}): Combatant {
  const { atk = 5, def = 12, base, hp, ...rest } = p;
  const b = { atk, def, spd: base?.spd ?? 2, hpMax: base?.hpMax ?? 20 };
  return {
    id: 'u', name: '测试单位', side: 'ally', scale: 'hero', level: 1, tags: [],
    base: b, hp: hp ?? b.hpMax, conditions: [], abilities: [], abilityState: [],
    resources: {}, traits: [], engagedWith: [], status: 'ready', fatigue: 0,
    ...rest,
  };
}

const f = (die: number, sides: number) => (die - 1) / sides; // 把想要的骰面转成浮点

describe('命中判定（d20 模式）', () => {
  it('普通命中：骰面+加成 ≥ 防御', () => {
    const a = hero({ id: 'a', weapon: { id: 'w', name: '长剑', baseDice: '1d8+3' } });
    const d = hero({ id: 'd', side: 'enemy', def: 12 });
    // d20=15 → 15+5=20 ≥ 12 命中；d8=4
    const rng = new FakeRng([f(15, 20), f(4, 8)]);
    const r = resolveAttack({ attacker: a, defender: d, rng, rules: SMALL_RULES, conditionDefs: condDefs });
    expect(r.hit).toBe(true);
    expect(r.crit).toBe(false);
  });

  it('天然 1 自动未命中', () => {
    const a = hero({ id: 'a', weapon: { id: 'w', name: '长剑', baseDice: '1d8+3' } });
    const d = hero({ id: 'd', side: 'enemy', def: 5 });
    const rng = new FakeRng([f(1, 20)]);
    const r = resolveAttack({ attacker: a, defender: d, rng, rules: SMALL_RULES, conditionDefs: condDefs });
    expect(r.hit).toBe(false);
    expect(r.finalDamage).toBe(0);
  });

  it('tw 模式：命中率公式与截断', () => {
    const a = hero({ id: 'a', atk: 5, weapon: { id: 'w', name: '步枪', baseDice: '1d8' } });
    const d = hero({ id: 'd', side: 'enemy', def: 12 });
    // chance = 0.35 + (5-(12-10))*0.05 = 0.5
    const rng = new FakeRng([0.49, f(4, 8)]);
    const r = resolveAttack({ attacker: a, defender: d, rng, rules: { ...SMALL_RULES, hitMode: 'tw' }, conditionDefs: condDefs });
    expect(r.hitChance).toBeCloseTo(0.5);
    expect(r.hit).toBe(true);
    expect(r.finalDamage).toBe(4);
    // 攻防差极大时截断到下限
    const rng2 = new FakeRng([0.99]);
    const r2 = resolveAttack({
      attacker: hero({ id: 'a2', atk: 0, weapon: { id: 'w', name: '步枪', baseDice: '1d8' } }),
      defender: hero({ id: 'd2', side: 'enemy', def: 40 }),
      rng: rng2, rules: { ...SMALL_RULES, hitMode: 'tw' }, conditionDefs: condDefs,
    });
    expect(r2.hitChance).toBeCloseTo(0.05);
  });
});

describe('护甲等级映射', () => {
  it('等级 → 减伤比例，特质可升降档', () => {
    const u = hero({ armor: { id: 'ar', name: '中甲', tier: 1 } });
    expect(armorDR(u, SMALL_RULES)).toBeCloseTo(0.2);
    const traits = new Map<string, Trait>([
      ['heavy', { id: 'heavy', name: '重甲', desc: '', effects: [{ kind: 'armorTier', value: 1 }] }],
    ]);
    u.traits = ['heavy'];
    expect(armorDR(u, SMALL_RULES, traits)).toBeCloseTo(0.35);
    // 越界截断
    u.armor!.tier = 4;
    u.traits = ['heavy'];
    expect(armorDR(u, SMALL_RULES, traits)).toBeCloseTo(0.6);
  });

});
