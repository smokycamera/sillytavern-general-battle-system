import { describe, expect, it } from 'vitest';
import { generateUnit, traitRegistry, prepareCombatModel, SMALL_RULES,
  applyHealthLoss, type Combatant
} from '../src/index.js';
import { SINGLE_LIFE_LIMIT, MAX_DEFAULT_SINGLE_LIFE } from '../src/health-limits.js';
import { moraleRisk, moraleProfile } from '../src/morale.js';
const registry = traitRegistry();
function hero(id = 'a', body: 'human' | 'vehicle' | 'giant' = 'vehicle', maximum = 1000): Combatant {
  const unit = generateUnit({ rulesVersion: 'v2', name: id, side: id === 'a' ? 'ally' : 'enemy', scale: 'hero', body,
    level: 6, hpMax: maximum, weaponClass: 'cannon', weaponLevel: 10, armorTier: 3, armorLevel: 10, traits: [] }, { registry, seed: id }).unit;
  unit.id = id; prepareCombatModel(unit, SMALL_RULES); return unit;
}
const context = (unit: Combatant) => ({ units: [unit], mode: 'small' as const, fieldTags: [] });

describe('单体生命硬上限与真实受创比例', () => {
  it('V36生命佩戴品上限为6000，旧版生成与快照仍保留1000和844生命模板', () => {
    expect(MAX_DEFAULT_SINGLE_LIFE).toBe(988); expect(SINGLE_LIFE_LIMIT).toBe(6000);
    for (const body of ['human', 'vehicle', 'giant'] as const) { const unit = hero('a', body, 100000); expect(unit.hp).toBe(1000); expect(unit.base.hpMax).toBe(1000); }
    const giant = generateUnit({ name: '最大模板', side: 'ally', scale: 'hero', body: 'giant', rulesVersion: 'v2', level: 10, traits: [] }, { registry, seed: 'max' }).unit;
    expect(giant.base.hpMax).toBe(844);
    const wounded = generateUnit({ name: '旧伤', side: 'ally', scale: 'hero', rulesVersion: 'v2', level: 6, hpMax: 100000, hp: 73, traits: [] }, { registry, seed: 'wounded' }).unit;
    expect(wounded.hp).toBe(73); expect(wounded.base.hpMax).toBe(1000);
  });
  it('相同受伤比例产生相同压力，10万旧生命损失700不会按几百血模板惩罚', () => {
    const historical = hero(); historical.hp = historical.base.hpMax = 100000;
    applyHealthLoss(historical, 700);
    expect(historical.moraleState!.damagePenalty).toBe(0); expect(moraleRisk(context(historical), historical, 25, registry).breakChance).toBe(0);
    const a = hero('a', 'human', 1000), b = hero('b', 'vehicle', 500);
    applyHealthLoss(a, 100); applyHealthLoss(b, 50);
    expect(a.moraleState!.damagePenalty).toBe(3); expect(b.moraleState!.damagePenalty).toBe(3);
    expect(moraleProfile(context(a), a, registry).effective).toBe(moraleProfile(context(b), b, registry).effective);
  });
});
