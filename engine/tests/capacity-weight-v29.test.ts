import { describe, expect, it } from 'vitest';
import { generateUnit, prepareCombatModel, prepareArmsModel, prepareTraitModel, prepareTraitLevelModel,
  SMALL_RULES, LOAD_MODEL, compileItem, movementPoints, traitRegistry,
  type Combatant, type GenerateInput, type RulePack, type ItemSpecification
} from '../src/index.js';
import { equipmentLoad, equipmentCapacity, equipmentBurden, loadMovementScale } from '../src/equipment-load.js';
import { ENHANCEMENT_STATS, parseEnhancementSuffix, validateEnhancements } from '../src/enhancements.js';

const registry = traitRegistry();
function unit(patch: Partial<GenerateInput> = {}, rules: RulePack = SMALL_RULES): Combatant {
  const u = generateUnit({ name: 'carrier', side: 'ally', scale: 'hero', rulesVersion: 'v2',
    damageModel: 'wounds-v2', numericModel: 'graded-v1', loadModel: rules.loadModel,
    body: 'human', level: 5, weaponClass: 'sword', weaponLevel: 5, armorTier: 0, traits: [], ...patch },
  { registry, noVariance: true, seed: patch.name ?? 'carrier' }).unit;
  prepareCombatModel(u, rules); prepareArmsModel(u, rules); prepareTraitModel(u, rules); prepareTraitLevelModel(u, rules);
  return u;
}

describe('V29 capacity and equipment weight', () => {
  it('anchors human heavy melee, large autocannons, giant cannons and graded vehicle chassis below 80%', () => {
    for (const [body, weaponClass] of [['human', 'heavy-polearm'], ['human', 'greatsword'],
      ['large', 'autocannon'], ['giant', 'cannon'], ['vehicle', 'cannon']] as const) {
      for (const [level, armorTier] of [[4, 3], [5, 4]] as const) {
        const u = unit({ body, weaponClass, level, armorTier });
        expect(equipmentLoad(u), `${body} L${level}`).toBeLessThanOrEqual(.8 * equipmentCapacity(u));
        expect(equipmentBurden(u)).toBe(0);
        expect(loadMovementScale(u)).toBe(1);
      }
    }
    const lower = unit({ body: 'vehicle', level: 3, armorTier: 3, weaponClass: 'cannon' });
    expect(equipmentLoad(lower)).toBe(18); expect(equipmentCapacity(lower)).toBe(20);
    expect(movementPoints(lower)).toBeCloseTo(2.55);
    const human = unit({ level: 10 }), large = unit({ level: 10, body: 'large' }), giant = unit({ level: 10, body: 'giant' });
    expect(equipmentCapacity(human)).toBe(24); expect(equipmentCapacity(large)).toBe(36); expect(equipmentCapacity(giant)).toBe(48);
    for (const body of ['human', 'large', 'giant', 'vehicle'] as const) {
      let previous = 0;
      for (let level = 1; level <= 10; level++) {
        const current = equipmentCapacity(unit({ body, level })); expect(current).toBeGreaterThan(previous); previous = current;
      }
    }
    expect(equipmentCapacity(unit({ body: 'vehicle', level: 1 }))).toBe(12);
    expect(equipmentCapacity(unit({ body: 'vehicle', level: 10 }))).toBe(60);
  });

  it('each signed weight point changes actual weapon, armor and shield load independently of L and power', () => {
    for (const kind of ['weapon', 'armor', 'shield'] as const) {
      let previous = -1;
      for (let weight = -10; weight <= 10; weight++) {
        const base = { power: 5, bonuses: { weight } };
        const spec: ItemSpecification = kind === 'weapon' ? { ...base, kind, mechanism: 'cannon' }
          : kind === 'armor' ? { ...base, kind, tier: 3 } : { ...base, kind, mechanism: 'shield' };
        const current = compileItem(spec, { id: 'physical', seed: 'physical', loadModel: LOAD_MODEL, numericModel: 'graded-v1' });
        if (current.kind === 'item') throw Error('unexpected consumable');
        const load = current.value.load!;
        expect(load).toBeGreaterThan(0); expect(load).toBeGreaterThan(previous);
        if (previous > 0) expect(load / previous).toBeCloseTo(1.1, 9);
        previous = load;
        const higher = compileItem({ ...spec, power: 10, bonuses: { weight, power: 10 } }, { id: 'physical', seed: 'physical', loadModel: LOAD_MODEL, numericModel: 'graded-v1' });
        if (higher.kind === 'item') throw Error('unexpected consumable');
        expect(higher.value.load).toBe(load);
      }
    }
    const a = unit({ shield: true, shieldClass: 'shield', shieldBonuses: { weight: -2 },
      armorTier: 3, armorBonuses: { weight: -1 }, weaponClass: 'cannon', weaponBonuses: { weight: 1 } });
    expect(a.weapon!.load).toBeCloseTo(13.2); expect(a.armor!.load).toBeCloseTo(6 / 1.1);
    expect(a.shield!.load).toBeCloseTo(1.5 / 1.1 ** 2);
    expect(equipmentLoad(a)).toBeCloseTo(13.2 + 6 / 1.1 + 1.5 / 1.1 ** 2);
    expect(unit({ weaponClass: 'natural', weaponBonuses: { weight: 10 } }).weapon!.load).toBe(0);
  });

  it('does not impose a modifier-count cap; duplicate directions and invalid ranges stay rejected', () => {
    const text = 'L5' + ENHANCEMENT_STATS.weapon.map(stat => '+1' + stat).join('');
    const parsed = parseEnhancementSuffix(text, 'weapon');
    expect(Object.keys(parsed.bonuses!)).toHaveLength(ENHANCEMENT_STATS.weapon.length);
    expect(parsed.bonuses!.weight).toBe(1);
    expect(() => validateEnhancements(parsed.bonuses, 'weapon')).not.toThrow();
    expect(() => parseEnhancementSuffix('L5-10重量+1重量', 'weapon')).toThrow();
    expect(() => parseEnhancementSuffix('L5+11重量', 'weapon')).toThrow();
    expect(() => parseEnhancementSuffix('L5-1重量', 'unit')).toThrow();
    expect(parseEnhancementSuffix('L5-10负重', 'armor').bonuses).toEqual({ weight: -10 });
  });

});
