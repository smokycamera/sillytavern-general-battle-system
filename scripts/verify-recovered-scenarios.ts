import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as current from '../engine/src/index.js';
import { tbWeaponShortName } from '../engine/src/weapon-name.js';
import { combatantFromUnknown } from '../panel/src/unit-state.js';
import { importedModule, importedHelper } from './imported-baseline-oracle.mjs';

const old = importedModule('engine/src/index.ts') as typeof current;
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const scenarios: string[] = [];
const specs = ['bp-binding', 'bp-shield-bash', 'bp-force-wave', 'bp-purify', 'bp-unravel', 'bp-call-reinforce'];
for (const scale of ['hero', 'company'] as const) {
  const input = { name: '基线单位', side: 'ally', scale, rulesVersion: 'v2', level: 5, abilityBlueprints: specs } as const;
  const fixture = old.generateUnit({ ...input, abilityBlueprints: [...specs] }, { seed: 'baseline-five-slots', registry: old.traitRegistry(), noVariance: true }).unit;
  const restored = combatantFromUnknown(plain(fixture));
  assert.deepEqual(restored.preparedAbilityIds, plain(fixture.preparedAbilityIds));
  assert.deepEqual(plain(restored.abilities), plain(fixture.abilities));
  assert.deepEqual(plain(restored.weapon), plain(fixture.weapon));
  assert.deepEqual(plain(restored.armor), plain(fixture.armor));
  assert.equal(restored.hp, fixture.hp);
  scenarios.push('import-frozen-' + scale);
}
// Only the current engine can restore current battles. Older snapshots are
// checked for isolation and retention by verify-native-compatibility.
for (const mode of ['small', 'mass'] as const) {
  const units = (['ally', 'enemy'] as const).map(side => {
    const { unit } = current.generateUnit({ name: side, side, scale: mode === 'small' ? 'hero' : 'company', rulesVersion: 'v2',
      damageModel: 'wounds-v2', numericModel: 'graded-v1', level: 4, weaponClass: 'sword', weaponLevel: 4,
      armorTier: 1, armorLevel: 3, traits: [] }, { seed: 'baseline-' + side, noVariance: true });
    unit.id = side;
    return unit;
  });
  const Battle = mode === 'small' ? current.SmallBattle : current.MassBattle;
  const battle = new Battle({ combatants: units, seed: 'migration-' + mode, traitRegistry: current.traitRegistry() });
  battle.start();
  for (let n = 0; n < 5 && !battle.isOver(); n++) {
    if (battle instanceof current.SmallBattle) battle.autoAction(battle.active!.id);
    else { battle.autoOrders('ally'); battle.autoOrders('enemy'); battle.resolveRound(); }
  }
  const restored = Battle.fromSnapshot(plain(battle.toSnapshot()), { traitRegistry: current.traitRegistry() });
  assert.deepEqual(plain(restored.toSnapshot()), plain(battle.toSnapshot()));
  assert.equal(restored.rng.next(), battle.rng.next());
  scenarios.push(mode + '-seeded-actions-and-restore');
}
const oldState = importedModule('panel/src/unit-state.ts');
const base = current.generateUnit({ name: '坏档核对', side: 'ally', scale: 'hero', rulesVersion: 'v2', level: 2 }, { seed: 'invalid-fixture', registry: current.traitRegistry(), noVariance: true }).unit;
for (const patch of [{ hp: NaN }, { hp: '4' }, { status: 'invalid' }, { resources: { SP: -1 } }, { conditions: [{ id: 'stun', dur: -1 }] }]) {
  const error = (fn: (value: unknown) => unknown) => { try { fn({ ...structuredClone(base), ...patch }); return 'accepted'; } catch (value) { return String(value); } };
  const actual = error(combatantFromUnknown); assert.notEqual(actual, 'accepted'); assert.equal(actual, error(oldState.combatantFromUnknown).replaceAll('快照','存档记录'));
}
scenarios.push('invalid-save-rejection-five-cases');
const oldName = importedHelper('tbWeaponShortName');
for (const name of ['霜之哀伤剑L7', '幽影长剑L1+10', '长枪', '', '步枪·L5', '刀L3']) assert.equal(tbWeaponShortName({ name }), oldName({ name }));
scenarios.push('weapon-name-six-cases');
mkdirSync('artifacts/migration-m0', { recursive: true });
writeFileSync('artifacts/migration-m0/scenarios.json', JSON.stringify({ checkedAt: new Date().toISOString(), status: 'passed', scenarios }, null, 2) + '\n');
console.log('PASS:', scenarios.join(', '));
