import { describe, expect, it } from 'vitest';
import { generateUnit, prepareCombatModel, upgradeCombatSkills, SMALL_RULES,
  traitRegistry, standardConditionMap, memberHealth, applyXp, type GenerateInput, type Combatant
} from '../src/index.js';
import { compileWeapon } from '../src/gen/equipment.js';
import { anchoredWeapon } from '../src/power-anchors.js';
import { diceAvg } from '../src/data/weapons.js';
import { nominalLife } from '../src/combat-model.js';
import { previewAttack, resolveAttack } from '../src/damage.js';
import { SeededRng } from '../src/rng.js';
import { XP_LEVEL_COSTS } from '../src/data/curves.js';
const registry=traitRegistry(), conditionDefs=standardConditionMap();
function unit(extra:Partial<GenerateInput>={}, old=false):Combatant {
 const u=generateUnit({name:'unit',side:'ally',scale:'hero',rulesVersion:'v2',damageModel:old?'wounds-v1':'wounds-v2',level:5,archetype:'ranged',weaponClass:'sword',weaponLevel:5,armorTier:0,traits:[],...extra},{seed:'unified-test',noVariance:true,registry}).unit;
 prepareCombatModel(u,SMALL_RULES);upgradeCombatSkills(u);return u;
}
const mean=(w:NonNullable<Combatant['weapon']>)=>(diceAvg(w.baseDice)+(w.apDice?diceAvg(w.apDice):0))*(w.damageScale??1);
describe('V6 unified formulas and bounded signed enhancements',()=>{
 it('giant weapon projection keeps seed and equipment intact, follows new strength, and leaves ranged/custom gear alone',()=>{
  for(let power=1;power<=10;power++)for(const noVariance of [true,false])for(const mechanism of ['sword','axe','spear','natural','rifle']) {
   const context={id:'same',seed:'same:'+power,body:'giant' as const,noVariance};
   const old=compileWeapon({mechanism,power},context);
   // Legacy generation remains byte-for-byte frozen; known recipe provenance is explicit.
   old.recipe!.noVariance=noVariance;
   const saved=structuredClone(old);
   const current=compileWeapon({mechanism,power},{...context,damageModel:'wounds-v2',variance:false});
   expect(mean(anchoredWeapon(old,'he','wounds-v2')!)).toBeCloseTo(mean(anchoredWeapon(current,'he','wounds-v2')!),8);
   expect(old).toEqual(saved);
   if(mechanism==='rifle')expect(old.baseDice).toBe(current.baseDice);
  }
  const custom=anchoredWeapon(unit({body:'giant'}).weapon,'he','wounds-v1')!;custom.customized=true;
  expect(anchoredWeapon(custom,'he','wounds-v2')).toEqual(custom);
 });
 it('independent bursts conserve caster budget across exposure and preview does not mutate real state',()=>{
  const attacker=unit({level:1}),defender=unit({scale:'company',hpMax:100,body:'giant',level:10});
  attacker.weapon=undefined;
  const base={attacker,defender,rules:SMALL_RULES,conditionDefs,traitRegistry:registry,ranged:true,
   abilityDamage:{baseDice:'8d6',damageScale:1,shape:'burst' as const,channel:'arcane' as const,penetration:30,areaExposure:4,delivery:'magic' as const}};
  const before=JSON.stringify([attacker,defender]),a=previewAttack(base),b=previewAttack({...base,abilityDamage:{...base.abilityDamage,areaExposure:32}});
  expect(a.expectedDamage).toBeCloseTo(b.expectedDamage,8);expect(b.exact).toBe(true);
  expect(previewAttack({...base,attacker:unit({level:1,scale:'company',hpMax:20})}).exact).toBe(false);expect(JSON.stringify([attacker,defender])).toBe(before);
  let total=0;for(let i=0;i<512;i++){const d=structuredClone(defender);resolveAttack({...base,defender:d,rng:new SeededRng('v6-area:'+i)});total+=memberHealth(defender)-memberHealth(d);}
  expect(Math.abs(total/512-a.expectedDamage)).toBeLessThan(2);
 });
 it('all intermediate signed health values keep level-up maxima identical for heroes and members',()=>{
  for(let points=-10;points<=10;points++)for(const archetype of ['infantry','ranged','mobile'] as const){
   const a=unit({level:1,archetype,bonuses:{health:points}}),g=unit({level:1,archetype,scale:'company',hpMax:20,bonuses:{health:points}});
   for(let level=2;level<=10;level++){
    applyXp(a,XP_LEVEL_COSTS[level-2]!,registry);applyXp(g,XP_LEVEL_COSTS[level-2]!,registry);
    expect(a.base.hpMax).toBe(nominalLife(a));expect(g.formation!.memberHp).toBe(a.base.hpMax);
   }
  }
 });
});
