import {describe,it,expect} from 'vitest';
import {generateUnit,prepareCombatModel,prepareArmsModel,prepareTraitModel,prepareTraitLevelModel,prepareItemModel,prepareResourceModel,
  SMALL_RULES,standardConditionMap,traitRegistry,SeededRng,compileItem,
  historicalRecoveryItem,upgradeRecoveryItemBudget,validateItemValue,standardField,type Combatant,type RulePack,type ItemValue
} from '../src/index.js';
import {artilleryDirect,artillerySplash,artilleryRetention} from '../src/artillery-model.js';
import {placeZone,settleZones} from '../src/area-effects.js';
import {combatantFromUnknown} from '../../panel/src/unit-state.js';
const reg=traitRegistry(),conditions=standardConditionMap();
function unit(name='a',rules:RulePack=SMALL_RULES,company=false,level=5,weapon='cannon'):Combatant {
  const u=generateUnit({name,side:name==='a'?'ally':'enemy',scale:company?'company':'hero',level,rulesVersion:'v2',damageModel:'wounds-v2',numericModel:'graded-v1',traits:[],
    weaponClass:weapon,weaponLevel:level,armorTier:1,armorLevel:level,...(company?{hpMax:30}:{})},{seed:name,noVariance:true}).unit;
  prepareCombatModel(u,rules);prepareArmsModel(u,rules);prepareTraitModel(u,rules);prepareTraitLevelModel(u,rules);prepareItemModel(u,rules);prepareResourceModel(u,rules);return u;
}

describe('V27 火炮与增血后的恢复',()=>{
  it('余伤与溅射连续衰减、没有固定击杀人数上限，防护与训练会影响残余扩散',()=>{
    const d=unit('d',SMALL_RULES,true),k=artilleryRetention(d,5);
    expect(artilleryDirect(80,100,k)).toBe(80);expect(artilleryDirect(100,100,k)).toBe(100);
    const a=artilleryDirect(1000,100,k),b=artilleryDirect(10000,100,k);expect(a).toBeGreaterThan(100);expect(b).toBeGreaterThan(a);expect(b-a).toBeLessThan(1000-100);
    expect(artillerySplash(1000,100,4,.4)).toBeLessThan(1000*4*.4);
    expect(artilleryRetention({...d,level:10},5)).toBeLessThan(k);expect(artilleryRetention({...d,armor:{...d.armor!,tier:4}},5)).toBeLessThan(k);
  });
  it('新恢复道具在编译时增加50%，旧实物保持，显式更新可信旧道具不丢身份',()=>{
    const item=(modern:boolean)=>{const m=compileItem({kind:'item',form:'single',active:'generic:buff:heal',power:5},{id:'pot',seed:'pot',...(modern?{numericModel:'graded-v1' as const}:{})});if(m.kind!=='item')throw Error('fixture');return m.value;};
    const old=item(false),next=item(true),e=(v:ItemValue)=>v.ability!.effects.find(e=>e.op==='heal')!;
    expect(e(next)).toMatchObject({amount:69});expect(e(old)).toMatchObject({amount:46});validateItemValue(JSON.parse(JSON.stringify(next)));
    const before=JSON.stringify(old);expect(historicalRecoveryItem(old)).toBe(true);expect(upgradeRecoveryItemBudget(old).ability).toEqual(next.ability);expect(JSON.stringify(old)).toBe(before);
  });
  it('治疗区域的新恢复倍率冻结在区域中，物品区域不重复放大',()=>{
    const a=unit(),d=unit('d');d.side='ally';a.pos=28;d.pos=29;d.hp=1;
    const context={mode:'small' as const,units:[a,d],fieldTags:[],rules:SMALL_RULES,battlefield:standardField()};
    const zone={op:'zone' as const,kind:'healing' as const,power:5,amount:10,healingModel:'healing-grades-v1' as const,radius:1,dur:2};
    const z=placeZone(context,a,d,zone,1,'heal');expect(z.recoveryModel).toBe('life-scaled-v1');settleZones(context,2,false,new SeededRng('zone'));expect(d.hp).toBe(16);
    d.hp=1;a.battleZones=[];const iz=placeZone(context,a,d,{...zone,amount:15,itemEffectModel:'item-progression-v3'},2,'item-heal');expect(iz.recoveryModel).toBeUndefined();settleZones(context,3,false,new SeededRng('zone'));expect(d.hp).toBe(16);
    expect(combatantFromUnknown(JSON.parse(JSON.stringify(a))).recoveryModel).toBe('life-scaled-v1');
  });
});
