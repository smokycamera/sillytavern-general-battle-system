import { CasualtyRolls } from '../src/small/casualty-rolls.js';
import { smallRescuePercent } from '../src/trait-parameters.js';
import { SMALL_RULES } from '../src/rules.js';
import { expect, it } from 'vitest';
import { generateUnit, traitRegistry, SmallBattle, standardField, type Combatant } from '../src/index.js';
const registry = traitRegistry();
function unit(id: string, side: 'ally' | 'enemy' = 'ally') {
  const u = generateUnit({ name: id, side, scale: 'company', rulesVersion: 'v2', level: 3, hpMax: 500, traits: [], weaponClass: 'sword', armorTier: 0 }, { seed: id, registry, noVariance: true }).unit;
  u.id = id; u.tags.push('zone:中军', 'rank:front'); u.morale = 100; u.base.moraleMax = 100; return u;
}
const woundCount = (u: Combatant) => (u as Combatant & { recoverableWounded?: number }).recoverableWounded ?? 0;

it('V43 samples individual losses once across detachments, damage packets and save/reload', () => {
  const rules = SMALL_RULES;
  expect([0, 1, 5, 10].map(level => smallRescuePercent(level, rules.traitLevelModel))).toEqual([25, 30, 50, 70]);
  const parent = unit('company'), part = { ...parent, id: 'part', transportOrigin: parent.id };
  const stream = new CasualtyRolls('split');
  const first = stream.roll(parent, 17);
  const resumed = new CasualtyRolls('split');
  resumed.restore(stream.snapshot());
  expect(first + resumed.roll(part, 2200)).toBe(new CasualtyRolls('split').roll(parent, 2217));
  const outcomes = new Set(Array.from({ length: 100 }, (_, i) => new CasualtyRolls(String(i)).roll(parent, 2)));
  expect(outcomes).toEqual(new Set([0, 1, 2]));

  const battle = new SmallBattle({rules, seed: 'recoveries', combatants: [parent, unit('enemy', 'enemy')], battlefield: standardField()});
  battle.start();
  function injureNine(b: SmallBattle) {
    const [target, carrier] = b.combatants;
    const f = target!.formation!;
    f.health = [{hp: 1, count: 9}, {hp: f.memberHp, count: target!.hp - 9}];
    b.transportInjury(target!, carrier!, '摔落');
  }
  injureNine(battle);
  const snapshot = structuredClone(battle.toSnapshot());
  expect(snapshot.casualtyCursors).toEqual([[JSON.stringify([parent.id, 25]), 9]]);
  const replay = SmallBattle.fromSnapshot(snapshot);
  injureNine(battle); injureNine(replay);
  expect(replay.toSnapshot().casualtyCursors).toEqual(battle.toSnapshot().casualtyCursors);
  expect(woundCount(replay.combatants[0]!)).toBe(woundCount(parent));
  const before = woundCount(parent), progress = battle.toSnapshot().casualtyCursors;
  battle.setNonLethal(true); injureNine(battle);
  expect(woundCount(parent)).toBe(before + 9);
  expect(battle.toSnapshot().casualtyCursors).toEqual(progress);
});

it('keeps previous and newly rolled wounded at zero in V44, including after settlement and reload', () => {
  for (const rules of [SMALL_RULES]) {
    const target = unit('troops'), enemy = unit('enemy','enemy');
    const b = new SmallBattle({rules,seed:'last-group',combatants:[target,enemy],battlefield:standardField()});
    b.start();
    target.hp = target.formation!.members = 64;
    target.formation!.health = [{hp:1,count:64}]; target.recoverableWounded = 9;
    const expected = rules.rescueAtZero ? 9 + new CasualtyRolls(b.seed).roll(target,64) : 0;
    b.transportInjury(target,enemy,'摔落');
    b.finalizeCasualties();
    expect(target).toMatchObject({hp:0,status:expected ? 'dying' : 'dead',recoverableWounded:expected});
    const restored = SmallBattle.fromSnapshot(structuredClone(b.toSnapshot()));
    expect(restored.byId(target.id)).toMatchObject({hp:0,status:target.status,recoverableWounded:expected});
  }
});
