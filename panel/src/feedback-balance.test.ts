import { SMALL_RULES } from '../../engine/src/rules.js';
import { describe, expect, it } from 'vitest';
import { generateUnit, SmallBattle, MassBattle, MASS_RULES, traitRegistry, standardField, applyRecovery, battleXpAwards, type Combatant } from '../../engine/src/index.js';
import { skillDefinitionId } from '../../engine/src/skill-catalog.js';
import { upgradeCombatSkills } from '../../engine/src/skill-upgrade.js';
import { prepareCombatModel } from '../../engine/src/combat-model.js';
import { type Enhancements } from '../../engine/src/enhancements.js';
import { parseProtocol } from './protocol.js';
import { captureGeneration, namespaceOf, prepareNarrativeTransaction, proposalFromMessage, type MessageEnvelope } from './narrative-state.js';
import { unitRecordFromCombatant, materializeUnitRecord } from './unit-state.js';
import { learnAbilities } from '../../engine/src/skill-learning.js';

const registry=traitRegistry(), rng={seed:'feedback',next:()=>.4,d:(n:number)=>n};
function unit(id:string,scale:'hero'|'company'='hero',level=1,bonuses?:Enhancements):Combatant {
  const u=generateUnit({name:id,side:id==='A'?'ally':'enemy',rulesVersion:'v2',scale,level,bonuses,
    weaponClass:'sword',weaponLevel:1,armorTier:0,traits:['steadfast'],...(scale==='company'?{hpMax:30}:{})},{seed:id,registry,noVariance:true}).unit;
  u.id=id;prepareCombatModel(u,SMALL_RULES);return u;
}

describe('反馈数值校准',()=>{
  it('正文强化贯穿建档、学习与保存，非法点数不会静默变成普通装备',()=>{
    const parsed=parseProtocol('<tb>\n<spawn name="A" side="ally" scale="hero" level="L1+2生命" weapon="枪:步枪L5+10精度+10伤害+10穿透" armor="重甲L5+10防护" skills="火花:魔法单体L1+10伤害+10精度"/>\n</tb>');
    expect(parsed.errors).toEqual([]);const event=parsed.events[0]!;expect(event.kind).toBe('spawn');if(event.kind!=='spawn')return;
    const source:MessageEnvelope={characterId:'c',chatId:'t',branchId:'b',messageId:'1',swipeId:'0',role:'assistant',complete:true,generationId:'g',text:parsed.canonical};
    const ns=namespaceOf(source),binding=captureGeneration({},ns,'g');binding.complete=true;
    const save=prepareNarrativeTransaction({},proposalFromMessage(source,binding)!,ns,true);
    const u=materializeUnitRecord(save.storage![0]!,registry);prepareCombatModel(u,SMALL_RULES);upgradeCombatSkills(u);
    const restored=materializeUnitRecord(unitRecordFromCombatant(u),registry);
    expect(restored.weapon!.recipe!.bonuses).toEqual({accuracy:10,damage:10,penetration:10});expect(restored.bonuses).toEqual({health:2});expect(restored.abilities[0]!.bonuses).toEqual({damage:10,accuracy:10});
    const id=skillDefinitionId('魔法单体')!;
    const changed=learnAbilities(restored,[{id,name:'火花',level:1,bonuses:{accuracy:10}}]);expect(changed.abilities[0]!.bonuses).toEqual({accuracy:10});
    for(const spec of ['步枪L1+11','步枪L1+3未知'])expect(parseProtocol(`<tb><spawn name="B" side="enemy" scale="hero" weapon="${spec}"/></tb>`).errors.length).toBeGreaterThan(0);
  });
  it.each(['small','mass'] as const)('%s实际击杀后逃跑仍有XP；恢复/重载/再次击倒不重复',mode=>{
    const a=unit('A'),d=unit('D','company');a.base.atk=100;if(mode==='mass')a.body='large';
    a.weapon={...a.weapon!,powerModel:'anchors-v1',baseDice:'1d2+50',damageScale:1,penetration:100,attacks:1};
    const opts={combatants:[a,d],rng,seed:'casualties',traitRegistry:registry,nonLethal:true};
    let battle:SmallBattle|MassBattle=mode==='small'?new SmallBattle({...opts,battlefield:standardField()}):new MassBattle({...opts,rules:MASS_RULES });battle.start();
    const hit=()=>{if(battle instanceof SmallBattle){battle.byId('A').pos=28;battle.byId('D').pos=21;const r=battle.attack('A','D',{bypassTurn:true});expect(r).toBeTruthy();}else{expect(battle.issue({unitId:'A',type:'attack',targetId:'D'}).ok).toBe(true);battle.issue({unitId:'D',type:'hold'});battle.resolveRound();}};
    hit();let target=battle.byId('D');const lost=30-target.hp;expect(lost).toBeGreaterThan(0);expect(target.hp).toBeGreaterThan(0);expect(battle.xpGained).toBe(lost*25);
    const xp=battle.xpGained;expect(applyRecovery(target,10000)).toBeGreaterThan(0);
    const snap=structuredClone(battle.toSnapshot());battle=mode==='small'?SmallBattle.fromSnapshot(snap):MassBattle.fromSnapshot(snap);Object.assign(battle.rng,rng);
    hit();target=battle.byId('D');expect(battle.xpGained).toBe(xp);
    target.status='fled';battle.finishBattle('ceasefire');
    const awards=battleXpAwards(battle.combatants,battle.xpByUnit,{won:true});expect(awards[0]!.kills).toBe(xp);expect(awards[0]!.participation).toBe(Math.round(xp*.15));
  });
});
