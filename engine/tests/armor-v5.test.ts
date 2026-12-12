import { describe, expect, it } from 'vitest';
import { generateUnit, traitRegistry, prepareCombatModel, SMALL_RULES, SmallBattle, standardField, standardConditionMap } from '../src/index.js';
import { anchoredWeapon, anchoredProtection, armorPowerScale, armorTransmission, shieldTransmission, shieldProtection } from '../src/power-anchors.js';
import { placeZone, settleZones } from '../src/area-effects.js';
import { conditionDamage } from '../src/afflictions.js';
import type { GenerateInput, RulePack } from '../src/types.js';

const registry=traitRegistry(), conditionDefs=standardConditionMap();
function unit(id:string, extra:Partial<GenerateInput>={},rules:RulePack=SMALL_RULES){
  const u=generateUnit({name:id,side:id==='a'?'ally':'enemy',scale:'hero',rulesVersion:'v2',level:5,hpMax:42,weaponClass:'rifle',weaponLevel:5,armorTier:3,armorLevel:5,traits:[],...extra},{seed:id,registry,noVariance:true}).unit;
  prepareCombatModel(u,rules);return u;
}
describe('V5 通道防护与创伤模型',()=>{
  it.each(['kinetic','thermal','arcane'] as const)('充分穿透 %s 后没有等级、强度或旧耐久的额外减伤',channel=>{
    for(let power=1;power<=10;power++){
      const d=unit('d',{armorLevel:power,armorBonuses:{power:10},shield:true});
      d.armor!.powerScale=10000;d.shield!.powerScale=10000;
      const penetration=Math.max(anchoredProtection(d,channel),shieldProtection(d,channel))+1;
      expect(armorTransmission(d,channel,penetration)).toBe(1);
      expect(shieldTransmission(d,channel,penetration)).toBe(1);
      expect(armorPowerScale(d)).toBe(1);
      expect(d.base.hpMax).toBe(42);
    }
  });
  it('护甲强度只影响部分穿透，通道特化与轻重甲仍有区别',()=>{
    const d=unit('d'),pen=anchoredProtection(d,'kinetic');
    const base=armorTransmission(d,'kinetic',pen);
    d.armor!.recipe!.bonuses={power:10};expect(armorTransmission(d,'kinetic',pen)).toBeLessThan(base);
    d.armor!.recipe!.bonuses={power:-10};expect(armorTransmission(d,'kinetic',pen)).toBeGreaterThan(base);
    expect(armorTransmission(d,'kinetic',pen-3)).toBe(0);
    const light=unit('l',{armorTier:1}),focused=unit('f',{armorProfile:'kinetic'});
    expect(armorTransmission(light,'kinetic',11)).toBe(1);
    expect(armorTransmission(d,'kinetic',11)).toBeLessThan(1);
    expect(armorTransmission(focused,'kinetic',11)).toBeLessThan(base);
    expect(armorTransmission(focused,'thermal',11)).toBe(1);
    const giant=unit('g',{body:'giant',armorTier:1,armorLevel:1,armorBonuses:{power:10}});
    expect(armorTransmission(giant,'kinetic',2)).toBe(.55);
  });
  it('火墙共用热能吸能且绕过盾，已经形成的内部伤损不受外甲影响',()=>{
    const a=unit('a'),d=unit('d',{armorBonuses:{power:10},shield:true});a.pos=0;d.pos=8;
    const context={units:[a,d],mode:'small' as const,fieldTags:[],battlefield:standardField()};
    placeZone(context,a,d,{op:'zone',kind:'fire',power:5,radius:0,dur:3},1,'fire');
    settleZones(context,1);
    expect(d.hp).toBe(34);
    expect(conditionDamage(d,2,{id:'bleeding',dur:1})).toBe(2);
    expect(conditionDamage({...d,armor:undefined,shield:undefined},2,{id:'bleeding',dur:1})).toBe(2);
  });
  it('武器单体毁伤与范围独立；投影不改实物，不重复换算',()=>{
    const a=unit('a',{weaponClass:'cannon',weaponLevel:10,body:'vehicle'}),original=structuredClone(a.weapon);
    const old=anchoredWeapon(a.weapon)!,next=anchoredWeapon(a.weapon,'he','wounds-v1')!;
    expect(next.damageScale).toBeLessThan(old.damageScale!);
    expect(next.penetration).toBe(old.penetration);expect(next.splashTargets).toBe(old.splashTargets);
    expect(anchoredWeapon(next,'he','wounds-v1')).toBe(next);
    expect(anchoredWeapon(old,'he','wounds-v1')!.damageScale).toBeCloseTo(next.damageScale!);
    expect(anchoredWeapon(next)!.damageScale).toBeCloseTo(old.damageScale!);
    expect(a.weapon).toEqual(original);
    const custom={...old,customized:true};expect(anchoredWeapon(custom,'he','wounds-v1')).toBe(custom);
  });
  it('小战 V45 读档继续保留原规则及随机结果', () => {
  const rules = SMALL_RULES;
    const a=unit('a',{},rules),d=unit('d',{},rules),battle=new SmallBattle({combatants:[a,d],rules,traitRegistry:registry,battlefield:standardField(),seed:'restore'});
    battle.start();a.pos=38;d.pos=24;
    const saved=JSON.parse(JSON.stringify(battle.toSnapshot()));
    const restored=SmallBattle.fromSnapshot(saved,{traitRegistry:registry});
    expect(restored.rules.damageModel).toBe(rules.damageModel);
    for(const b of [battle,restored])for(let n=0;n<2&&!b.isOver();n++)b.autoAction(b.active!.id);
    expect(restored.combatants.map(u=>[u.hp,u.damageModel,u.status])).toEqual(battle.combatants.map(u=>[u.hp,u.damageModel,u.status]));
    if(!rules.damageModel)expect(armorPowerScale(restored.combatants[0]!)).toBe(6.25);
  });
});
