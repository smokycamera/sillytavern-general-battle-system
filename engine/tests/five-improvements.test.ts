import { describe, expect, it } from 'vitest';
import { generateUnit, SmallBattle, generatedField, traitRegistry, diceAvg,
  fatigueAfter, abilityTargetReason, type Combatant, type GenerateInput
} from '../src/index.js';
import { calibrateAutocannon } from '../src/gen/equipment.js';
import { calibrateSavedWeaponRanges, prepareInventoryState } from '../../panel/src/inventory-state.js';
import { unitRecordFromCombatant } from '../../panel/src/unit-state.js';
const registry = traitRegistry();
const make = (id: string, side: 'ally' | 'enemy', extra: Partial<GenerateInput> = {}): Combatant => {
  const u = generateUnit({ name: id, side, rulesVersion: 'v2', scale: 'hero', level: 5, weaponClass: 'rifle', weaponLevel: 5, armorTier: 0, traits: [], ...extra }, { seed: id, noVariance: true, registry }).unit;
  u.id = id; return u;
};
function grid(extra: Partial<GenerateInput> = {}, distance = 6) {
  const field = generatedField('five'); field.tiles.fill('open');
  const a = make('a', 'ally', extra), b = make('b', 'enemy', { hpMax: 500, scale: extra.scale ?? 'hero' });
  const battle = new SmallBattle({ combatants: [a, b], battlefield: field,  seed: 'five', traitRegistry: registry });
  battle.start(); battle.turnOrder = ['a', 'b']; battle.turnIndex = 0; a.pos = 73; b.pos = 73 - 7 * distance;
  return { a, b, battle };
}
describe('五项平衡调整', () => {
  it('概率取整跟随战斗种子保存恢复，血量始终为整数', () => {
    const { a, b, battle } = grid({ weaponLevel: 1 }, 5); b.armor!.protection!.kinetic = 4;
    const restored = SmallBattle.fromSnapshot(JSON.parse(JSON.stringify(battle.toSnapshot())), { traitRegistry: registry });
    battle.attack(a.id, b.id); restored.attack(a.id, b.id);
    expect(restored.toSnapshot()).toEqual(battle.toSnapshot()); expect(Number.isInteger(b.hp)).toBe(true);
  });
  it('机炮提高总预算与穿透，三段合计不会变成三份完整火力', () => {
    const rifle = make('r', 'ally'), cannon = make('c', 'ally', { weaponClass: 'autocannon', scale: 'company' });
    const total = diceAvg(cannon.weapon!.baseDice) * 3, rifleTotal = diceAvg(rifle.weapon!.baseDice) * 2;
    expect(total).toBeGreaterThan(rifleTotal * 1.15); expect(total).toBeLessThan(rifleTotal * 1.5);
    expect(cannon.weapon!.penetration).toBe(rifle.weapon!.penetration! + 1); expect(cannon.weapon!.load).toBe(6);
  });
  it('旧机炮配方一次升级，库存和档案一起更新且身份不变', () => {
    const u = make('a', 'ally', { weaponClass: 'autocannon', scale: 'company' });
    u.weapon!.recipe!.version = 'mechanism-v2.3'; u.weapon!.baseDice = '1d6+2'; u.weapon!.penetration = 4;
    const save = prepareInventoryState({ storage: [unitRecordFromCombatant(u)], rosterIds: ['a'] });
    calibrateSavedWeaponRanges(save); const after = JSON.stringify(save); calibrateSavedWeaponRanges(save); expect(JSON.stringify(save)).toBe(after);
    const stored = save.storage![0]!.snapshot!.weapon!;
    expect(stored.penetration).toBe(5); expect(stored.id).toBe(u.weapon!.id); expect(stored.recipe!.seed).toBe(u.weapon!.recipe!.seed);
    expect(save.inventory!.find((i) => i.mechanics?.kind === 'weapon')!.mechanics).toEqual({ kind: 'weapon', value: stored });
    const old = structuredClone(u.weapon!); calibrateAutocannon(old); expect(old.baseDice).toBe(stored.baseDice);
  });
  it('攻击法术在7格预览和实际可用，原技能配方与会战距离不被覆盖', () => {
    const { a, b, battle } = grid({ weaponClass: 'magic', abilityBlueprints: ['bp-arcane-bolt', 'bp-mending'] });
    const bolt = a.abilities[0]!;
    expect(bolt.range!.max).toBe(3); expect(battle.getActionOptions('a').find((o) => o.id === bolt.id)?.range?.max).toBe(7);
    expect(abilityTargetReason({ actor: a, ability: bolt, target: b, distance: 4 })).toContain('射程');
    const sp = a.resources.SP!; expect(battle.useAbility(a.id, bolt.id, b.id).ok).toBe(true);
    expect(a.resources.SP).toBeLessThan(sp); expect(bolt.range!.max).toBe(3);
  });
  it('普通行动8次才满疲劳，冲锋更费力，耐力与休整规则一致', () => {
    const unit = make('a', 'ally');
    for (let n = 0; n < 4; n++) unit.fatigue = fatigueAfter(unit, 1); expect(unit.fatigue).toBe(2);
    for (let n = 0; n < 4; n++) unit.fatigue = fatigueAfter(unit, 1); expect(unit.fatigue).toBe(4);
    expect(fatigueAfter(unit, 0)).toBe(3);
    unit.fatigue = 0; expect(fatigueAfter(unit, 2)).toBe(1); unit.traits.push('fatigue-trained'); expect(fatigueAfter(unit, 1)).toBe(0.25);
  });
});
