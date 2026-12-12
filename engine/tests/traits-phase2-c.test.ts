import { describe, expect, it } from 'vitest';
import { generateUnit, prepareCombatModel, prepareTraitModel, prepareItemModel, prepareTraitLevelModel,
  SMALL_RULES, SmallBattle, MassBattle, standardField, tileCost, canOccupy, formationMarchCost, standardConditionMap, traitRegistry, type Combatant
} from '../src/index.js';
const defs=standardConditionMap(), reg=traitRegistry();
function unit(id:string,traits:string[]=[],L=5):Combatant {
  const u=generateUnit({name:id,side:id==='e'?'enemy':'ally',scale:'company',level:5,hpMax:50,rulesVersion:'v2',damageModel:'wounds-v2',traits,
    traitLevels:Object.fromEntries(traits.map(t=>[t,L])),weaponClass:'rifle',weaponLevel:5,armorTier:1,armorLevel:5},{seed:id,noVariance:true}).unit;
  u.id=id;prepareCombatModel(u,SMALL_RULES);prepareTraitModel(u,SMALL_RULES);prepareItemModel(u,SMALL_RULES);prepareTraitLevelModel(u,SMALL_RULES);return u;
}
describe('P2-C 实际组合边界',()=>{
  it('身法和地形专精不叠乘，墙体仍禁止通过；会战减免进入行军成本',()=>{
    const a=unit('a',['agile','forest-lore'],1),field=standardField();field.tiles.fill('open');field.tiles[1]='forest';
    const both=tileCost(field,1,a);a.traits=['agile'];const agile=tileCost(field,1,a);a.traits=['forest-lore'];const lore=tileCost(field,1,a);
    expect(both).toBe(Math.min(agile,lore));a.traits=['agile'];a.traitLevels!['agile']=5;
    expect(tileCost(field,1,a)).toBe(1);field.tiles[1]='wall';expect(canOccupy(field,[a],a,1)).toBe(false);
    expect(formationMarchCost(a,['forest'])).toBe(1);a.traitLevels!['agile']=1;expect(formationMarchCost(a,['forest'])).toBeGreaterThan(1);
  });
  it.each(['small','mass'] as const)('%s散兵选择在正常激活锁定并随快照保留，加速不能重选',mode=>{
    const a=unit('a',['loose-formation'],1),e=unit('e');
    const b=mode==='small'?new SmallBattle({combatants:[a,e],seed:'loose'}):new MassBattle({combatants:[a,e],seed:'loose'});
    expect(b.chooseLooseFormation(a.id,'closed').ok).toBe(true);b.start();
    if(b instanceof SmallBattle)while(b.active?.id!==a.id)b.endTurn();
    expect(b.chooseLooseFormation(a.id,'loose').ok).toBe(true);a.conditions.push({id:'hasted',dur:2});
    expect(b.chooseLooseFormation(a.id,'closed').ok).toBe(false);
    const saved=JSON.parse(JSON.stringify(b.toSnapshot()));const restored=mode==='small'?SmallBattle.fromSnapshot(saved):MassBattle.fromSnapshot(saved);
    expect(restored.byId(a.id).looseFormationChoice).toBe('loose');expect(restored.chooseLooseFormation(a.id,'closed').ok).toBe(false);
  });
});
