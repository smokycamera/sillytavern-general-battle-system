import {describe,it,expect} from 'vitest';
import {generateUnit,traitRegistry,SmallBattle,MassBattle,SMALL_RULES,MASS_RULES,standardField,prepareCombatModel,standardConditionMap,applyCombatDamage,applyRecovery,memberHealth,type Combatant } from '../src/index.js';
import {unitRecordFromCombatant,materializeUnitRecord} from '../../panel/src/unit-state.js';
const registry=traitRegistry(),conditionDefs=standardConditionMap(),rng={seed:'v4-hit',next:()=>0,d:(s:number)=>s};
function unit(id:string,side:'ally'|'enemy',scale:'hero'|'company',body:'vehicle'|'large'|'human'='large',count=12,life=100,power=6):Combatant {
 const u=generateUnit({rulesVersion:'v2',name:id,side,scale,body,level:4,weaponClass:side==='ally'?'cannon':'sword',weaponLevel:power,armorTier:side==='enemy'?3:0,armorLevel:4,quality:3,traits:[],...(scale==='company'?{hpMax:count,hp:count}:{})},{registry,seed:id,noVariance:true}).unit;
 u.id=id;u.morale=100;u.base.moraleMax=100;prepareCombatModel(u,SMALL_RULES,life);return u;
}
function setup(mode:'small'|'mass',ammo:'he'|'ap'='he',nonLethal=false,power=6){
 const a=unit('炮车','ally','hero','vehicle',1,100,power),d=unit('食人魔','enemy','company');a.cannonAmmo=ammo;
 const opts={combatants:[a,d],rng,traitRegistry:registry,seed:'v4',nonLethal};
 const b=mode==='small'?new SmallBattle({...opts,battlefield:standardField(),rules:SMALL_RULES }):new MassBattle({...opts,rules:MASS_RULES });b.start();return {a,d,b};
}
function fire(b:SmallBattle|MassBattle,a:Combatant,d:Combatant){
 if(b instanceof SmallBattle){a.pos=14;d.pos=7;return b.attack(a.id,d.id,{bypassTurn:true});}
 expect(b.issue({unitId:a.id,type:'volley',targetId:d.id}).ok).toBe(true);b.issue({unitId:d.id,type:'hold'});b.resolveRound();return b.log.filter(e=>e.resolution).at(-1)?.resolution!;
}
describe('V4武器锚定与成员生命',()=>{
 it('命中27再命中19真实保存为54/100；治疗与档案往返不丢失伤势',()=>{
  const u=unit('编队','enemy','company');expect(memberHealth(u)).toBe(1200);
  expect(applyCombatDamage(u,27,1)).toBe(27);expect(applyCombatDamage(u,19,1)).toBe(19);expect(u.hp).toBe(12);
  expect(u.formation!.health).toEqual([{hp:54,count:1},{hp:100,count:11}]);
  const saved=unitRecordFromCombatant(u),restored=materializeUnitRecord(saved,registry);expect(restored.formation).toEqual(u.formation);
  expect(applyRecovery(restored,20)).toBe(20);expect(restored.formation!.health![0]).toEqual({hp:74,count:1});expect(restored.hp).toBe(12);
 });
 it('非致命归零保留所有可救成员；救起后再次击倒不重复经验',()=>{
  const {a,d,b}=setup('small','he',true,10);fire(b,a,d);expect(d.hp).toBe(0);expect(d.status).toBe('dying');expect(d.recoverableWounded).toBe(12);
  const xp=b.xpGained;expect(applyRecovery(d,20)).toBe(20);expect(d.hp).toBe(1);expect(d.formation!.health).toEqual([{hp:20,count:1}]);
  if(b instanceof SmallBattle)for(let i=0;i<6&&(b.reloadCd.get(a.id)??0)>0;i++)b.endTurn();
  fire(b,a,d);expect(d.status).toBe('dying');expect(d.recoverableWounded).toBe(12);expect(b.xpGained).toBe(xp);
 });
 it('会战同时命中按实际剩余生命提交；持续伤害扣成员生命而非整个人数',()=>{
  const a=unit('A','ally','hero','vehicle'),c=unit('C','ally','hero','vehicle'),d=unit('D','enemy','company','large',2,600);a.cannonAmmo='ap';c.cannonAmmo='ap';
  const b=new MassBattle({combatants:[a,c,d],seed:'same-phase',traitRegistry:registry,rng:{seed:'fixed',next:()=>0,d:()=>4}});b.start();
  for(const u of [a,c])b.issue({unitId:u.id,type:'volley',targetId:d.id});b.issue({unitId:d.id,type:'hold'});b.resolveRound();
  // 9/16功率与训练增伤升级后，两发固定命中的穿甲炮各击倒一名600生命成员。
  const hits=b.log.filter(e=>e.resolution).map(e=>e.resolution!);expect(hits.reduce((n,r)=>n+r.finalDamage,0)).toBe(1200-memberHealth(d));expect(d.hp).toBe(0);expect(memberHealth(d)).toBe(0);
  const burning=unit('燃烧编队','enemy','company');burning.conditions=[{id:'burning',dur:3,sourceId:'火源',affectedMembers:1}];
  const source=unit('火源','ally','hero','vehicle'),small=new SmallBattle({combatants:[source,burning],battlefield:standardField(),seed:'burning',traitRegistry:registry,rng});small.start();small.turnOrder=[source.id,burning.id];small.turnIndex=0;small.endTurn();
  expect(burning.hp).toBe(12);expect(memberHealth(burning)).toBeLessThan(1200);expect(small.log.find(e=>e.damage?.cause)?.damage?.unit).toBe('life');
 });
});
