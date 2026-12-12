import { describe, it, expect, vi } from 'vitest';
import { MassBattle } from '../src/mass/battle';
import { generateUnit } from '../src/gen/generator';
import { traitRegistry } from '../src/data/traits';

import { killProbability } from '../src/fire-budget.js';

function fireBudgetBattle() {
  const units = (['ally', 'enemy'] as const).flatMap(side => [0, 1].map(i => {
    const u = generateUnit({ name: side + i, side, scale: 'company', hpMax: 1, rulesVersion: 'v2', level: 4,
      weaponClass: 'rifle', traits: [] }, { seed: side + i, noVariance: true, registry: reg }).unit;
    u.id = (side === 'ally' ? 'A' : 'B') + i;
    if (side === 'ally') { u.base.atk = 100; u.weapon!.baseDice = '1d2+1000'; u.weapon!.apDice = undefined; }
    else { delete u.weapon; delete u.sidearm; u.abilities = []; }
    return u;
  }));
  const battle = new MassBattle({ combatants: units,  seed: 'fire-budget', traitRegistry: reg });
  battle.start();
  for (const u of units) u.formationPosition = u.side + ':中军:' + (u.side === 'ally' ? 'rear' : 'front');
  battle.commanderProfiles = { ally: { ability: 'master', style: 'balanced', scoring: 'tactical-v2' } };
  return battle;
}

describe('F3 已承诺火力', () => {
  it('killProbability 按均值与方差累计击杀概率', () => {
    for (const [previews, health, expected, tolerance] of [
      [[], 8, 0, 0], [[{ expectedDamage: 8, variance: 0 }], 8, 1, 0],
      [[{ expectedDamage: 7, variance: 0 }], 8, 0, 0],
      [[{ expectedDamage: 8, variance: 100 }], 20, 0.115, 0.005],
      [[{ expectedDamage: 8, variance: 100 }, { expectedDamage: 8, variance: 100 }], 20, 0.389, 0.005],
    ] as const) expect(Math.abs(killProbability(previews, health) - expected)).toBeLessThanOrEqual(tolerance);
  });
  it('两名必中射手分别攻击两个一击必倒的单成员目标', () => {
    const battle = fireBudgetBattle(); battle.autoOrders('ally');
    expect([...battle.orders.values()].map(o => o.targetId).sort()).toEqual(['B0', 'B1']);
  });
  it('下令者失能后该军令不再计入火力', () => {
    const battle = fireBudgetBattle(), order = { unitId: 'A0', type: 'volley' as const, targetId: 'B0' };
    battle.issue(order); battle.byId('A0').conditions.push({ id: 'stunned', dur: 9 });
    expect((battle as unknown as { orderReason(assigned: typeof order): string | undefined }).orderReason(order)).toBeTruthy();
    expect(battle.recommendedOrder('A1')?.targetId).toBe('B0');
  });
});

describe('F4 会战失败补令', () => {
  it('同轮同军令第二次补令跳过失败单位', () => {
    const battle = fireBudgetBattle();
    for (const u of battle.readyUnits('enemy')) u.bornRound = battle.round;
    const recommend = vi.spyOn(battle, 'recommendedOrder');
    battle.autoOrders('enemy'); const first = recommend.mock.calls.length;
    recommend.mockClear(); battle.autoOrders('enemy');
    expect([first, recommend.mock.calls.length]).toEqual([2, 0]);
  });
  it('插入同阵营军令后恢复估值', () => {
    const battle = fireBudgetBattle(); battle.byId('B0').bornRound = battle.round;
    battle.autoOrders('enemy', ['B1']);
    battle.issue({ unitId: 'B1', type: 'hold' });
    const recommend = vi.spyOn(battle, 'recommendedOrder'); battle.autoOrders('enemy');
    expect(recommend.mock.calls).toEqual([['B0']]);
  });
  it('失败之后下达移动军令时只按原顺序重试一次', () => {
    const battle = fireBudgetBattle(); let attempts = 0;
    const recommend = vi.spyOn(battle, 'recommendedOrder').mockImplementation(id => id === 'B0'
      ? ++attempts === 1 ? undefined : { unitId: id, type: 'hold' }
      : { unitId: id, type: 'rank-back' });
    battle.autoOrders('enemy');
    expect(recommend.mock.calls).toEqual([['B0'], ['B1'], ['B0']]);
  });
});

const reg = traitRegistry();
