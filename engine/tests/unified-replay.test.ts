import { describe, expect, it } from 'vitest';
import { SmallBattle, MassBattle, currentBattleSnapshot, CURRENT_BATTLE_RULES } from '../src/index.js';
import fixtures from './fixtures/unified-balance-replays.json';

describe('Archived V5 and V6 snapshots are read-only', () => {
  for (const f of fixtures) it(`${f.version} ${f.scenario} T${f.level}`, () => {
    const before = structuredClone(f.initial);
    const kind = f.mode === 'small' ? 'small' : 'mass';
    expect(currentBattleSnapshot(kind, f.initial)).toBe(false);
    const Battle = kind === 'small' ? SmallBattle : MassBattle;
    expect(() => Battle.fromSnapshot(f.initial)).toThrow(/旧版/);
    expect(f.initial).toEqual(before);
  });
});

it('rejects missing, future, misplaced and mapless snapshots before reading combatants', () => {
  const { small, mass } = CURRENT_BATTLE_RULES;
  for (const snap of [{}, { rulesId: 'v999-overflow-d20' }, { rulesId: mass.id, battlefield: {} }, { rulesId: small.id }])
    expect(() => SmallBattle.fromSnapshot(snap)).toThrow(/重新开战/);
  expect(() => MassBattle.fromSnapshot({ rulesId: small.id })).toThrow(/重新开战/);
});
