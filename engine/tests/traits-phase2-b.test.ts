import { describe, expect, it } from 'vitest';
import { generateUnit, SMALL_RULES, prepareCombatModel, prepareTraitModel,
  prepareItemModel, prepareTraitLevelModel, prepareSkillModel, upgradeCombatSkills, compileSkill, parseSkillMechanism,
  skillMechanismId, healingYield, applyCombatDamage, recoveryCapacity, memberHealth, itemUseAbility, itemAbilityTemplate, SmallBattle, MassBattle,
  type Combatant
} from '../src/index.js';

function unit(id = 'a', scale: 'hero' | 'company' = 'hero', L = 5): Combatant {
  const u = generateUnit({ name: id, side: id === 'e' ? 'enemy' : 'ally', scale, hpMax: scale === 'hero' ? 10000 : 100,
    level: L, rulesVersion: 'v2', damageModel: 'wounds-v2', weaponClass: 'sword', weaponLevel: 5, armorTier: 0, traits: [] }, { seed: id, noVariance: true }).unit;
  u.id = id; prepareCombatModel(u, SMALL_RULES); prepareTraitModel(u, SMALL_RULES); prepareItemModel(u, SMALL_RULES);
  prepareTraitLevelModel(u, SMALL_RULES); prepareSkillModel(u, SMALL_RULES); return u;
}
const mechanism = (text: string) => skillMechanismId(parseSkillMechanism(text)!);
function heal(u: Combatant, power: number) {
  const a = compileSkill({ id: mechanism('buff治疗') }, power, u.id, 'skills-v2'); u.abilities = [a]; u.preparedAbilityIds = [a.id]; upgradeCombatSkills(u); return a;
}

describe('P2-B 恢复、毒性与心理结算', () => {
  it.each(['small', 'mass'] as const)('%s主动治疗预览与实际跨代一致，存档不重编旧技能', mode => {
    const a = unit('a', 'company'), e = unit('e', 'company'); const ability = heal(a, 8); a.resources.SP = 20;
    const b = mode === 'small' ? new SmallBattle({ combatants: [a, e],  seed: 'heal' }) : new MassBattle({ combatants: [a, e],  seed: 'heal' });
    b.start();
    const actor = b.byId('a'); applyCombatDamage(actor, 10, 50); const before = memberHealth(actor);
    const effect = ability.effects.find(e => e.op === 'heal')!; if (effect.op !== 'heal') throw Error('fixture');
    const expected = Math.min(recoveryCapacity(actor), Math.floor(healingYield(actor, actor, effect.amount!, false, effect.power)));
    if (b instanceof SmallBattle) { while (b.active?.id !== 'a') b.endTurn(); expect(b.useAbility('a', ability.id, 'a').ok).toBe(true); }
    else { b.orders.set('e', { unitId: 'e', type: 'hold', automatic: true }); b.issue({ unitId: 'a', type: 'ability', abilityId: ability.id, targetId: 'a' }); b.resolveRound(); }
    expect(memberHealth(actor) - before).toBe(expected);
    const saved = JSON.parse(JSON.stringify(b.toSnapshot()));
    const restored = mode === 'small' ? SmallBattle.fromSnapshot(saved) : MassBattle.fromSnapshot(saved);
    expect(restored.byId('a').hp).toBe(actor.hp); expect(restored.byId('a').abilities[0]).toEqual(actor.abilities[0]);
  });
  it('治疗药品按跨代后每件预算估件；只扣实际剂量，P保留且不重复乘剂量', () => {
    const source = unit('a', 'company'), target = unit('b', 'company'); applyCombatDamage(target, 100, 8);
    const a = itemAbilityTemplate(mechanism('buff治疗'), 8, undefined, 'single');
    a.itemSourceId = 'dose'; a.itemScaling = 'member'; a.cost = { resource: 'item:dose', amount: 1 }; source.resources['item:dose'] = 100;
    const e = a.effects.find(e => e.op === 'heal')!; if (e.op !== 'heal') throw Error('fixture');
    const perDose = healingYield(source, target, e.amount!, true, e.power), capacity = recoveryCapacity(target);
    const used = itemUseAbility(source, a, target).ability;
    expect(used.cost!.amount).toBe(Math.min(8, Math.ceil(capacity / perDose)));
    const scaled = used.effects.find(e => e.op === 'heal')!; if (scaled.op !== 'heal') throw Error('fixture');
    expect(scaled.power).toBe(8); expect(healingYield(source, target, scaled.amount!, true, scaled.power)).toBeCloseTo(perDose * used.cost!.amount);
  });
});
