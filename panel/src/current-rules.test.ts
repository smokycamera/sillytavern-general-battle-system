import { describe, it, expect } from 'vitest';
import { CURRENT_BATTLE_RULES, generateUnit, SmallBattle, MassBattle, traitRegistry } from '../../engine/src/index.js';
import { reviewMigration } from './migration-review.js';
import { unitRecordFromCombatant } from './unit-state.js';
import { buildUnit, newUnitDraft } from './unit-builder.js';
import { prepareRosterUnit } from './roster-preparation.js';
import type { NarrativeSave } from './narrative-state.js';

describe('Current rules from editor to saved battle', () => {
  for (const kind of ['small', 'mass'] as const) it(kind + ' keeps its random state and rejects an older battle without affecting the archive', () => {
    const registry = traitRegistry();
    const units = (['ally', 'enemy'] as const).map(side => {
      const unit = buildUnit({ ...newUnitDraft(), name: side, side, scale: 'company', hpMax: '15' }, registry, side);
      prepareRosterUnit(unit);
      return unit;
    });
    const Battle = kind === 'small' ? SmallBattle : MassBattle;
    const battle = new Battle({ combatants: structuredClone(units), seed: 'current-' + kind });
    battle.start();
    battle.combatants[0]!.regenerationRemainder = 1234;
    const snap = battle.toSnapshot();
    const rules = CURRENT_BATTLE_RULES[kind];
    expect(snap.rulesId).toBe(rules.id);
    for (const unit of units) expect(unit).toMatchObject({
      combatModel: rules.combatModel, damageModel: rules.damageModel, skillModel: rules.skillModel,
      barrierModel: rules.barrierModel, armsModel: rules.armsModel, traitLevelModel: rules.traitLevelModel,
    });
    const loaded = Battle.fromSnapshot(structuredClone(snap));
    loaded.start();
    expect(loaded.byId(units[0]!.id).regenerationRemainder).toBe(1234);
    expect(loaded.toSnapshot()).toEqual(snap);
    expect(loaded.rng.next()).toBe(battle.rng.next());
    const save: NarrativeSave = { schemaVersion: 2, storage: units.map(unit => unitRecordFromCombatant(unit)),
      rosterIds: units.map(u => u.id), battle: { kind, snap }, inventory: [] };
    expect(reviewMigration(save)).toBeUndefined();
    snap.rulesId = kind === 'small' ? 'v44-overflow-d20' : 'v41-overflow-tw';
    const original = structuredClone(save), preview = reviewMigration(save)!;
    expect(preview.candidate.battle).toBeNull();
    expect(preview.candidate.storage).toEqual(original.storage);
    expect(preview.candidate.rosterIds).toEqual(original.rosterIds);
    expect(preview.original).toEqual(original);
    expect(save).toEqual(original);
    expect(reviewMigration(preview.candidate)).toBeUndefined();
  });
  it('retires stat and merged traits once without removing the unit, gear, abilities or health', () => {
    const unit = generateUnit({ name: '旅行者', side: 'ally', scale: 'hero', level: 4, rulesVersion: 'v2',
      weaponClass: 'bow', traits: [], abilityBlueprints: ['bp-binding'] }, { seed: 'retired' }).unit;
    unit.traits.push('elite', 'veteran', 'fast', 'armor-piercing-shot', 'anti-mobile', 'ap-weapon');
    unit.traitSources = [{ id: 'gift', name: '旧祝福', kind: 'blessing', traitIds: ['anti-mobile'], duration: { kind: 'permanent' } }];
    const save: NarrativeSave = { schemaVersion: 2, storage: [unitRecordFromCombatant(unit)], rosterIds: [unit.id] };
    const preview = reviewMigration(save)!;
    expect(preview.quarantined).toBe(0);
    const record = preview.candidate.storage![0]!;
    expect(record.traits).toEqual(['ap-weapon', 'pike-wall']);
    expect(record.snapshot!.traits).toEqual(record.traits);
    expect(record.snapshot!.traitSources![0]!.traitIds).toEqual(['pike-wall']);
    const before = save.storage![0]!.snapshot!;
    expect(record.snapshot).toMatchObject({ id: before.id, hp: before.hp, base: before.base, weapon: before.weapon, abilities: before.abilities });
    expect(reviewMigration(preview.candidate)).toBeUndefined();
    expect(save.storage![0]!.traits).toContain('elite');
  });
});
