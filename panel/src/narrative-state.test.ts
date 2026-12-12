import { describe, expect, it } from 'vitest';
import { generateUnit, traitRegistry, activeTraitIds, applyXp, SMALL_RULES } from '../../engine/src/index.js';
import { prepareCombatModel } from '../../engine/src/combat-model.js';
import { upgradeCombatSkills } from '../../engine/src/skill-upgrade.js';
import { unitRecordFromCombatant, materializeUnitRecord } from './unit-state.js';
import { createInventoryItem, prepareInventoryState } from './inventory-state.js';
import { narrativeIds } from './narrative-ids.js';
import { narrativeProjection } from './narrative-controller.js';
import { serializeEvent } from './protocol-syntax.js';
import { captureGeneration, compactNarrativeSources, narrativeReceiptKey, namespaceOf, prepareNarrativeTransaction, proposalFromMessage, type MessageEnvelope, type NarrativeSave } from './narrative-state.js';
const reg = traitRegistry();
function setup(body: string) {
  const u = generateUnit({ name: 'A军团', side: 'ally', scale: 'company', level: 4, traits: [] }, { seed: 'narrative', registry: reg }).unit;
  u.id = 'a'; u.hp = 70; u.base.hpMax = 560;
  const save: NarrativeSave = { storage: [unitRecordFromCombatant(u)], rosterIds: [], factRevision: 1, storySync: true };
  const source: MessageEnvelope = { characterId: 'char', chatId: 'chat', branchId: 'main', messageId: '10', swipeId: '0', role: 'assistant', complete: true, generationId: 'g1', text: `<tb>${body}</tb>` };
  const ns = namespaceOf(source); const binding = captureGeneration(save, ns, 'g1'); binding.complete = true;
  return { save, source, ns, proposal: proposalFromMessage(source, binding)! };
}
describe('正文原子事务', () => {
  it('兼容旧档give新增物品和id接收单位，保留原文与去重且不影响新版转移', () => {
    const f = setup('<add item="旧档补给" qty="2"/>');
    const legacy = (id?: string) => ({ kind: 'give', item: '旧档补给', qty: 2, lootType: 'misc', ...(id ? { id } : {}), raw: '<give item="旧档补给" qty="2"/>' }) as unknown as typeof f.proposal.events[number];
    f.proposal.events = [legacy(), legacy('a')];
    const original = structuredClone(f.proposal);
    const next = prepareNarrativeTransaction(f.save, f.proposal, f.ns, true);
    const grants = next.inventory!.filter(item => item.name === '旧档补给');
    expect(grants.map(item => [item.qty, item.assignedTo])).toEqual([[2, undefined], [2, 'a']]);
    expect(f.proposal).toEqual(original);
    expect(next.proposals!.at(-1)!.source).toEqual(original.source);
    expect(() => prepareNarrativeTransaction(next, f.proposal, f.ns, true)).toThrow(/过期|已经提交/);
  });
  it('历史收敛保留最近12条已处理记录和全部待处理记录，旧来源仍防止重复入账', () => {
    const f = setup('<unit_update id="a" hp="80"/>');
    const completed = Array.from({length: 20}, (_, i) => ({...structuredClone(f.proposal), id: 'done-' + i, sourceKey: 'source-' + i, status: 'committed' as const}));
    const pending = {...structuredClone(f.proposal), id: 'pending', status: 'pending' as const};
    const save = {...f.save, proposals: [pending, ...completed]};
    const compacted = compactNarrativeSources(save);
    expect(compacted.proposals!.map(p => p.id)).toEqual(['pending', ...completed.slice(-12).map(p => p.id)]);
    expect(compacted.committedNarrativeSources).toContain('source-0');
    expect(compacted.deletedNarrativeReceipts).toContain(narrativeReceiptKey(completed[0]!));
    expect(save.proposals.length).toBe(21);
    expect(compactNarrativeSources(compacted)).toEqual(compacted);
  });
  it('短技能、冷却与效果来源编号可通过JSON修改和撤销，实际实例身份不变', () => {
    const fixture = setup('');
    const unit = generateUnit({ name: '法师', side: 'ally', scale: 'hero', rulesVersion: 'v2', level: 4, traits: [], weaponClass: 'rifle',
      abilityBlueprints: [{ id: 'generic:magic-single', level: 3 }] }, { registry: reg, seed: 'short-skill-references' }).unit;
    prepareCombatModel(unit, SMALL_RULES); upgradeCombatSkills(unit);
    fixture.save.storage = [unitRecordFromCombatant(unit)];
    const transact = (save: NarrativeSave, body: string, messageId: string) => {
      const binding = captureGeneration(save, fixture.ns, 'g1'); binding.complete = true;
      const source = { ...fixture.source, messageId, text: '<tb>' + body + '</tb>' };
      return prepareNarrativeTransaction(save, proposalFromMessage(source, binding)!, fixture.ns, true);
    };
    const blessed = transact(fixture.save, '<affect id="u1" effects="诅咒" battles="2"/>', 'effect');
    const ability = blessed.storage![0]!.snapshot!.abilities[0]!, effect = blessed.storage![0]!.snapshot!.traitSources!.find(s => s.kind === 'effect')!;
    const ids = narrativeIds(blessed), skillId = ids.publicId(ability.id), sourceId = ids.publicId(effect.id);
    expect(skillId).toBe('k1'); expect(sourceId).toMatch(/^s\d+$/);
    const prompt = narrativeProjection(blessed, '调整技能');
    expect(prompt).toContain(`id="${skillId}"`); expect(prompt).toContain(`"source":"${sourceId}"`);
    expect(prompt).not.toContain(`"id":"${ability.id}"`); expect(prompt).not.toContain(`"source":"${effect.id}"`);
    const data = { skills: [{ id: skillId, values: { power: 5 } }], preparedAbilityIds: [skillId],
      abilityState: [{ abilityId: ids.publicId(ability.cooldownGroup ?? ability.id), cdLeft: 1, used: 1 }] };
    const updated = transact(blessed, serializeEvent('unit_set', { id: 'u1', data: JSON.stringify(data) }) + `<unaffect id="u1" source="${sourceId}"/>`, 'edit');
    const reopened = materializeUnitRecord(JSON.parse(JSON.stringify(updated.storage![0])), reg);
    expect(reopened.abilities[0]).toMatchObject({ id: ability.id, power: 5 }); expect(reopened.preparedAbilityIds).toEqual([ability.id]);
    expect(reopened.abilityState[0]).toMatchObject({ abilityId: ability.cooldownGroup ?? ability.id, cdLeft: 1 });
    expect(reopened.traitSources!.find(s => s.id === effect.id)!.revoked).toBe(true);
  });
  it('长身份按单位、武器、护甲分别编号，避开已有短身份', () => {
    const ids = narrativeIds({ storage: [{ id: 'u1' }, { id: 'long-unit-identity-a' }, { id: 'long-unit-identity-b' }], inventory: [
      { id: 'long-weapon-identity-a', mechanics: { kind: 'weapon' } }, { id: 'long-weapon-identity-b', mechanics: { kind: 'weapon' } },
      { id: 'long-armor-identity-a', mechanics: { kind: 'armor' } }, { id: 'long-armor-identity-b', mechanics: { kind: 'shield' } },
    ] });
    expect(['u1', 'long-unit-identity-a', 'long-unit-identity-b'].map(ids.publicId)).toEqual(['u1', 'u2', 'u3']);
    expect(['long-weapon-identity-a', 'long-weapon-identity-b', 'long-armor-identity-a', 'long-armor-identity-b'].map(ids.publicId)).toEqual(['w1', 'w2', 'a1', 'a2']);
    expect(ids.realId('w2')).toBe('long-weapon-identity-b');
    expect(ids.realId('u127az2r')).toBe('long-unit-identity-a');
    expect(ids.realId('e0n3oceh')).toBe('long-weapon-identity-a');
  });
  it('给LLM短单位与实物代号，并将返回的短代号映射回原存档身份', () => {
    const fixture = setup('');
    const unitId = 'unit-very-long-saved-identity-20260930', itemId = 'equipment-very-long-saved-identity-20260930';
    fixture.save.storage![0]!.id = unitId;
    fixture.save.storage![0]!.snapshot!.id = unitId;
    fixture.save.inventory = [{ id: itemId, name: '旧物', qty: 2, lootType: 'material' }];
    const ids = narrativeIds(prepareInventoryState(fixture.save));
    const prompt = narrativeProjection(fixture.save, '调整单位装备');
    expect(ids.publicId(unitId)).toBe('u1');
    expect(ids.publicId(itemId)).toBe('i1');
    expect(prompt).toContain(`"id":"${ids.publicId(unitId)}"`);
    expect(prompt).toContain(`id="${ids.publicId(itemId)}"`);
    expect(prompt).not.toContain(unitId); expect(prompt).not.toContain(itemId);
    const binding = captureGeneration(fixture.save, fixture.ns, 'g1'); binding.complete = true;
    const source = { ...fixture.source, text: `<tb><unit_update id="${ids.publicId(unitId)}" hp="60"/><take id="${ids.publicId(itemId)}" qty="1"/></tb>` };
    const next = prepareNarrativeTransaction(fixture.save, proposalFromMessage(source, binding)!, fixture.ns, true);
    expect(next.storage![0]!.id).toBe(unitId); expect(next.storage![0]!.hp).toBe(60);
    expect(next.inventory!.find(item => item.id === itemId)!.qty).toBe(1);
  });
  it('同批先收走旧装备再执行unit_set，新装备不会被后续take卸掉', () => {
    const fixture = setup('');
    const armed = generateUnit({ name: 'A军团', side: 'ally', scale: 'company', level: 4, rulesVersion: 'v2', weaponClass: 'rifle', traits: [] }, { seed: 'armed-narrative', registry: reg }).unit;
    armed.id = 'a'; fixture.save.storage = [unitRecordFromCombatant(armed)];
    const prepared = prepareInventoryState(fixture.save);
    const oldId = prepared.inventory!.find(item => item.equippedTo?.unitId === 'a' && item.equippedTo.slot === 'primary')!.id;
    const source = { ...fixture.source, text: `<tb><unit_set id="a" weapon="新步枪:步枪L5"/><add item="新步枪" spec="步枪L5" qty="1"/><take id="${oldId}" qty="1"/></tb>` };
    const binding = captureGeneration(prepared, fixture.ns, 'g1'); binding.complete = true;
    const proposal = proposalFromMessage(source, binding)!;
    const next = prepareNarrativeTransaction(prepared, proposal, fixture.ns, true);
    expect(next.inventory!.find(item => item.id === oldId)!.qty).toBe(0);
    expect(materializeUnitRecord(next.storage![0]!, reg).weapon?.name).toBe('新步枪');
    expect(next.inventory!.some(item => item.equippedTo?.unitId === 'a' && item.equippedTo.slot === 'primary' && item.id !== oldId)).toBe(true);
  });
  it('正文按实物id扣减，超量时扣完现有库存且不能重复提交', () => {
    const { save, ns, proposal } = setup('<take id="herb" qty="2" note="交出药草"/>');
    save.inventory = [{ id: 'herb', name: '药草', qty: 3, lootType: 'material' }];
    const next = prepareNarrativeTransaction(save, proposal, ns, true);
    expect(next.inventory!.find((i) => i.id === 'herb')!.qty).toBe(1);
    expect(save.inventory[0]!.qty).toBe(3);
    expect(() => prepareNarrativeTransaction(next, proposal, ns, true)).toThrow();
    save.inventory[0]!.qty = 1;
    const short = prepareNarrativeTransaction(save, proposal, ns, true);
    expect(short.inventory!.find(i => i.id === 'herb')!.qty).toBe(0);
    expect(short.proposals!.at(-1)!.notices?.join()).toContain('已移除 1/2 件');
    expect(save.inventory[0]!.qty).toBe(1);
  });
  it.each([false, true])('同批扣除装备、佩戴、随身及公共库存，精确卸下指定佩戴且整批回滚，逆序=%s', reverse => {
    const f = setup('');
    const unit = generateUnit({ name: '佩戴者', side: 'ally', scale: 'hero', rulesVersion: 'v2', level: 4, traits: [], weaponClass: 'sword' }, { seed: 'mixed-take', registry: reg }).unit;
    unit.id = 'a'; f.save.storage = [unitRecordFromCombatant(unit)];
    const owned = (id: string, equipped = false) => ({
      ...createInventoryItem(id, id, { kind: 'item', form: 'worn', power: 3, bonuses: { defense: 1 } }, id),
      assignedTo: 'a', ...(equipped ? { equippedTo: { unitId: 'a', slot: 'gear' as const } } : {}),
    });
    const save = prepareInventoryState({ ...f.save, inventory: [owned('remove-worn', true), owned('keep-worn', true), owned('bag'),
      createInventoryItem('public', '公共药剂', { kind: 'item', form: 'single', power: 2, active: 'generic:buff:heal' }, 'public', 3)] });
    const weapon = save.inventory!.find(item => item.equippedTo?.slot === 'primary')!;
    const ids = narrativeIds(save), targets = [weapon.id, 'remove-worn', 'bag', 'public'];
    if (reverse) targets.reverse();
    const commit = (body: string) => {
      const binding = captureGeneration(save, f.ns, 'g1'); binding.complete = true;
      return prepareNarrativeTransaction(save, proposalFromMessage({ ...f.source, text: `<tb>${body}</tb>` }, binding)!, f.ns, true);
    };
    const body = targets.map(id => `<take id="${ids.publicId(id)}" qty="1"/>`).join('');
    const before = structuredClone(save), next = commit(body);
    for (const id of targets) {
      const item = next.inventory!.find(item => item.id === id)!;
      expect(item.qty).toBe(id === 'public' ? 2 : 0);
      expect(item.equippedTo).toBeUndefined();
    }
    expect(next.inventory!.find(item => item.id === 'keep-worn')).toEqual(before.inventory!.find(item => item.id === 'keep-worn'));
    expect(next.storage![0]!.snapshot!.weapon).toBeUndefined();
    expect(next.storage![0]!.snapshot!.gear!.map(item => item.id)).toEqual(['keep-worn']);
    expect(next.factRevision).toBe(save.factRevision! + 1);
    expect(commit(body + `<take id="${ids.publicId('public')}" qty="3"/>`).inventory!.find(item => item.id === 'public')!.qty).toBe(0);
    expect(() => commit(body + '<take id="missing-item" qty="3"/>')).toThrow(/物品不存在/);
    expect(save).toEqual(before);
  });
  it('新批出场替换旧名单；不合并旧身份，仍允许原档治疗和合法编队人数', () => {
    const { save, ns, source } = setup('');
    const base = structuredClone(save.storage![0]!);
    save.storage = Array.from({ length: 40 }, (_, n) => ({ ...structuredClone(base), id: 'unit-' + n, snapshot: { ...structuredClone(base.snapshot!), id: 'unit-' + n } }));
    save.rosterIds = save.storage.slice(0, 32).map((r) => r.id);
    const before = structuredClone(save), binding = captureGeneration(save, ns, 'g1'); binding.complete = true;
    const proposal = proposalFromMessage({ ...source, text: '<tb><unit_update id="unit-0" hp="500"/><deploy id="unit-32"/></tb>' }, binding)!;
    const replaced = prepareNarrativeTransaction(save, proposal, ns, true);
    expect(replaced.rosterIds).toEqual(['unit-32']); expect(replaced.storage).toHaveLength(40);
    expect(replaced.storage![0]!.hp).toBe(500);
    expect(save).toEqual(before);
    const repair = proposalFromMessage({ ...source, text: '<tb><unit_update id="unit-0" hp="500"/></tb>' }, binding)!;
    const next = prepareNarrativeTransaction(save, repair, ns, true);
    expect(next.storage![0]!.hp).toBe(500); expect(next.storage).toHaveLength(40); expect(next.rosterIds).toHaveLength(32);
    const large = setup('<spawn name="师团" side="enemy" scale="company" hpMax="10000"/>');
    expect(prepareNarrativeTransaction(large.save, large.proposal, large.ns, true).storage!.at(-1)).toMatchObject({ hp: 10000, base: { hpMax: 10000 } });
  });
  it('正文短技能和明确预备份额生成可恢复执行配方，坏控制参数拒绝', () => {
    const { save, proposal, ns } = setup('<spawn name="术士" side="ally" scale="company" hpMax="30" level="3" reserves="1" skills="缠根:束缚术L7,净化L6,呼叫援军"/>');
    const next = prepareNarrativeTransaction(save, proposal, ns, true), record = next.storage!.find((r) => r.name === '术士')!;
    const restored = materializeUnitRecord(JSON.parse(JSON.stringify(record)), reg);
    // 旧技能名“束缚术”换成通用的减益定身：抵抗难度按通用公式 8+L。
    expect(restored.resources.reserve).toBe(1); expect(restored.abilities[0]!.definitionId).toBe('generic:debuff:root');
    expect(restored.abilities[0]!.effects[0]).toMatchObject({ op: 'condition', conditionId: 'restrained', saveDC: 15 });
    expect(restored.abilities[1]!.effects[0]).toMatchObject({ op: 'dispel', count: 6 }); expect(restored.abilities[2]!.fixedPower).toBe(true);
    expect(restored.preparedAbilityIds).toHaveLength(3); expect(restored.abilities).toHaveLength(3);
    const bad = JSON.parse(JSON.stringify(record)); bad.snapshot.abilities[0].effects[0].saveDC = 'bad';
    expect(() => materializeUnitRecord(bad, reg)).toThrow(/参数损坏/);
  });

  it('车辆稳定和专项护甲通过正文创建，改造保留明确配置且不误用骑射', () => {
    const { save, proposal, ns, source } = setup('<spawn name="装甲车" side="ally" scale="company" hpMax="20" level="3" body="vehicle" stabilized="true" protection="thermal" weapon="车炮:火炮L5" armor="隔热车体:重甲L7"/>');
    const next = prepareNarrativeTransaction(save, proposal, ns, true), record = next.storage!.find((r) => r.name === '装甲车')!;
    expect(record.snapshot!.weapon!.recipe).toMatchObject({ stabilized: true, size: 'vehicle', version: 'mechanism-v2.3' });
    expect(record.snapshot!.armor!.recipe!.protectionProfile).toBe('thermal');
    const binding = captureGeneration(next, ns, 'reforge'); binding.complete = true;
    const message = { ...source, messageId: 'reforge', generationId: 'reforge', text: `<tb><reforge id="${record.snapshot!.weapon!.id}" name="新车炮" spec="火炮L6"/><reforge id="${record.snapshot!.armor!.id}" name="重铸车体" spec="重甲L8"/></tb>` };
    const upgraded = prepareNarrativeTransaction(next, proposalFromMessage(message, binding)!, ns, true);
    const reopened = materializeUnitRecord(JSON.parse(JSON.stringify(upgraded.storage!.find((r) => r.id === record.id)!)), reg);
    expect(reopened.weapon!.recipe).toMatchObject({ stabilized: true, power: 6 }); expect(reopened.armor!.recipe).toMatchObject({ protectionProfile: 'thermal', power: 8 }); expect(reopened.hp).toBe(20);
  });

  it('正文骑乘和轻型副武器真实生成，档案重开与训练升级不丢平台或重掷装备', () => {
    const { save, proposal, ns } = setup('<spawn name="骑射队" side="ally" scale="company" hpMax="80" level="3" mount="true" weapon="战弓:弓弩L5" weapon2="手弩:轻型投射L3" traits="骑射,远近双全"/>');
    const next = prepareNarrativeTransaction(save, proposal, ns, true);
    const record = next.storage!.find((r) => r.name === '骑射队')!, unit = materializeUnitRecord(record, reg);
    expect(unit.mount).toBe(true); expect(unit.tags).not.toContain('mounted'); expect(unit.sidearm).toMatchObject({ hands: 1, load: .5, range: 2 });
    const gear = structuredClone(unit.sidearm);
    applyXp(unit, 9999, reg);
    const restored = materializeUnitRecord(unitRecordFromCombatant(unit), reg);
    expect(restored.mount).toBe(true); expect(restored.sidearm).toEqual(gear); expect(restored.base.hpMax).toBe(80);
  });

  it('正文盾牌名称、规格和修正生成真实实物，存档重开和升级保留同一配方', () => {
    const { save, proposal, ns } = setup('<spawn name="持盾卫队" side="ally" scale="company" hpMax="30" level="1" shield="AEGIS塔盾:盾L5+2防御-3热能防护"/>');
    // This seed rolls a protection offset just below zero before integer rounding.
    proposal.id = '3ba97b80-b081-4db0-996c-f884bbbddae5';
    const next = prepareNarrativeTransaction(save, proposal, ns, true);
    const record = next.storage!.find(r => r.name === '持盾卫队')!;
    const unit = materializeUnitRecord(JSON.parse(JSON.stringify(record)), reg);
    expect(unit.level).toBe(1);
    expect(unit.shield).toMatchObject({ name: 'AEGIS塔盾', load: 1.5, recipe: { mechanism: 'shield', power: 5, bonuses: { defense: 2, thermalProtection: -3 }, size: 'human' } });
    expect(unit.genAudit!.input).toMatchObject({ shield: true, shieldName: 'AEGIS塔盾', shieldLevel: 5, shieldBonuses: { defense: 2, thermalProtection: -3 } });
    const inventory = prepareInventoryState(next);
    expect(inventory.inventory!.find(i => i.id === unit.shield!.id)).toMatchObject({ name: 'AEGIS塔盾', equippedTo: { unitId: record.id, slot: 'shield' }, mechanics: { kind: 'shield', value: unit.shield } });
    const shield = structuredClone(unit.shield);
    applyXp(unit, 9999, reg);
    expect(materializeUnitRecord(unitRecordFromCombatant(unit), reg).shield).toEqual(shield);
    expect(save.storage).toHaveLength(1);
  });

  it('森林与夜间同批固化为下一战场景，战内拒绝且旧绑定不能覆盖新场景', () => {
    const { save, proposal, ns } = setup('<field env="forest" light="night"/>');
    const next = prepareNarrativeTransaction(save, proposal, ns, true);
    expect(next).toMatchObject({ field: 'forest', lighting: 'night', factRevision: 2 }); expect(save.field).toBeUndefined();
    expect(() => prepareNarrativeTransaction({ ...save, battle: { kind: 'small', snap: { seed: 'in-progress' } } }, proposal, ns, true)).toThrow(/战内/);
    expect(() => prepareNarrativeTransaction(next, proposal, ns, true)).toThrow(/过期|已经/);
  });
  it('诅咒与部署先全批校验再提交，解除只针对该来源，错误批次不留半个状态', () => {
    const { save, source, ns } = setup('');
    const u = generateUnit({ name: '试验编队', side: 'ally', scale: 'company', rulesVersion: 'v2', level: 3, hp: 70, hpMax: 560, traits: [] }, { seed: 'effect-transaction', registry: reg }).unit;
    u.id = 'a'; save.storage = [unitRecordFromCombatant(u)];
    const prepare = (state: NarrativeSave, text: string, id: string) => {
      const message = { ...source, messageId: id, text: `<tb>${text}</tb>` };
      const binding = captureGeneration(state, ns, 'g1'); binding.complete = true;
      return prepareNarrativeTransaction(state, proposalFromMessage(message, binding)!, ns, true);
    };
    expect(() => prepare(save, '<affect id="a" effects="诅咒" battles="2"/><deploy id="missing"/>', 'bad')).toThrow();
    expect(save.storage[0]!.snapshot!.traitSources).toBeUndefined();
    const next = prepare(save, '<deploy id="a"/><affect id="a" effects="诅咒,士气低下" battles="2"/>', 'effect');
    expect(next.rosterIds).toEqual(['a']); expect(next.storage![0]).toMatchObject({ hp: 70, base: { hpMax: 560 } });
    const effect = next.storage![0]!.snapshot!.traitSources![0]!;
    expect(effect).toMatchObject({ kind: 'effect', conditionIds: ['cursed', 'demoralized'], remaining: 2 });
    expect(() => prepare(next, '<unaffect id="a" source="unknown"/>', 'missing')).toThrow(/来源/);
    expect(() => prepare(next, `<unbless id="a" source="${effect.id}"/>`, 'wrong')).toThrow(/来源/);
    const cleared = prepare(next, `<unaffect id="a" source="${effect.id}"/>`, 'clear');
    expect(cleared.storage![0]!.snapshot!.traitSources![0]!.revoked).toBe(true);
    expect(next.storage![0]!.snapshot!.traitSources![0]!.revoked).toBeUndefined();
  });
  it('有来源祝福与同批部署原子生效，不改人数/永久特质，重放与越权撤销拒绝', () => {
    const { save, source, ns } = setup('');
    const unit = generateUnit({ rulesVersion: 'v2', name: '军团', side: 'ally', scale: 'company', level: 3, hp: 70, hpMax: 560, traits: [], weaponClass: 'rifle' }, { seed: 'blessed-company', registry: reg }).unit;
    unit.id = 'a'; save.storage = [unitRecordFromCombatant(unit)];
    source.text = '<tb><deploy id="a"/><bless id="a" name="神灵庇佑" traits="大守护" battles="2"/></tb>';
    const binding = captureGeneration(save, ns, 'g1'); binding.complete = true;
    const proposal = proposalFromMessage(source, binding)!;
    expect(() => prepareNarrativeTransaction({ ...save, autoApprove: false }, proposal, ns)).toThrow(/自动批准/);
    const next = prepareNarrativeTransaction(save, proposal, ns, true);
    const deployed = materializeUnitRecord(next.storage![0]!, reg);
    expect(deployed.hp).toBe(70); expect(deployed.traits).toEqual([]); expect(activeTraitIds(deployed)).toEqual(['guardian']);
    expect(deployed.traitSources![0]!.traitLevels).toEqual({ guardian: 8 });
    expect(deployed.traitSources![0]).toMatchObject({ name: '神灵庇佑', remaining: 2, kind: 'blessing' });
    expect(() => prepareNarrativeTransaction(next, proposal, ns, true)).toThrow();
    expect(save.storage![0]!.snapshot!.traitSources).toBeUndefined();
  });
  it('正文改造已装备大炮与同批部署使用新机制，重复消息不再改造', () => {
    const { save, source, ns } = setup('');
    const unit = generateUnit({ rulesVersion: 'v2', body: 'vehicle', name: '炮队', side: 'ally', scale: 'company', level: 3, hp: 70, hpMax: 560, traits: [], weaponClass: 'cannon', weaponLevel: 6 }, { seed: 'cannon', registry: reg }).unit;
    unit.id = 'a'; save.storage = [unitRecordFromCombatant(unit)];
    source.text = `<tb><deploy id="a"/><reforge id="${unit.weapon!.id}" spec="火炮L8" enchant="arcane" name="附魔大炮"/></tb>`;
    const binding = captureGeneration(save, ns, 'g1'); binding.complete = true;
    const proposal = proposalFromMessage(source, binding)!;
    const next = prepareNarrativeTransaction(save, proposal, ns, true);
    expect(next.rosterIds).toEqual(['a']);
    expect(materializeUnitRecord(next.storage![0]!, reg).weapon).toMatchObject({ id: unit.weapon!.id, name: '附魔大炮', channel: 'arcane', level: 8 });
    expect(next.storage![0]).toMatchObject({ hp: 70, base: { hpMax: 560 }, level: 3 });
    expect(next.inventory!.find((i) => i.id === unit.weapon!.id)!.history).toBeUndefined();
    expect(() => prepareNarrativeTransaction(next, proposal, ns, true)).toThrow();
    expect(save.storage![0]!.snapshot!.weapon).toEqual(unit.weapon);
  });
  it('正文装备按批次保存件数，失败重试不重掷，未知物品保留叙事记录', () => {
    const { save, proposal, ns } = setup('<add item="制式剑" type="weapon" spec="剑L4" qty="2"/><add item="急救剂" type="consumable" spec="治疗L3" qty="3"/><add item="未知遗物"/>');
    const next = prepareNarrativeTransaction(save, proposal, ns, true);
    const weapons = next.inventory!.filter((i) => i.mechanics?.kind === 'weapon');
    expect(weapons).toMatchObject([{name:'制式剑', qty:2, batch:true}]);
    expect(next.inventory!.find((i) => i.name === '急救剂')).toMatchObject({ qty: 3, lootType: 'item', mechanics: { kind: 'item', value: { recipe: { form: 'single', active: 'generic:buff:heal', power: 3 } } } });
    expect(next.inventory!.find((i) => i.name === '未知遗物')!.mechanics).toBeUndefined();
    expect(prepareNarrativeTransaction(save, proposal, ns, true)).toEqual(next);
  });
  it.each([
    '<deploy id="a"/><unit_update id="a" hp="500"/>',
    '<unit_update id="a" hp="500"/><deploy id="a"/>',
  ])('update+deploy 不受标签顺序影响且保留装备：%s', (body) => {
    const { save, proposal, ns } = setup(body);
    const next = prepareNarrativeTransaction(save, proposal, ns);
    expect(next.storage?.[0]?.hp).toBe(500); expect(next.rosterIds).toEqual(['a']);
    expect(materializeUnitRecord(next.storage![0]!, reg).weapon).toEqual(save.storage![0]!.snapshot?.weapon);
    expect(save.storage?.[0]?.hp).toBe(70);
    expect(() => prepareNarrativeTransaction(next, proposal, ns)).toThrow();
  });
  it('错误部署不留下前面的补员/物品半批状态', () => {
    const { save, proposal, ns } = setup('<unit_update id="a" hp="500"/><add item="药"/><deploy id="missing"/>');
    const before = structuredClone(save);
    expect(() => prepareNarrativeTransaction(save, proposal, ns, true)).toThrow(); expect(save).toEqual(before);
  });
  it('新单位 count=2，每支 560 人，身份不同且重试复现同装备', () => {
    const { save, proposal, ns } = setup('<spawn name="增援" side="ally" scale="company" hpMax="560" count="2"/>');
    expect(() => prepareNarrativeTransaction({ ...save, autoApprove: false }, proposal, ns)).toThrow(/自动批准/);
    const next = prepareNarrativeTransaction(save, proposal, ns, true);
    expect(next.storage!.slice(1).map((r) => [r.hp, r.base.hpMax])).toEqual([[560, 560], [560, 560]]);
    expect(new Set(next.storage!.map((r) => r.id)).size).toBe(3);
    expect(prepareNarrativeTransaction(save, proposal, ns, true)).toEqual(next);
  });
  it('版本/聊天/战内/消息来源守卫拒绝覆盖', () => {
    const { save, proposal, ns, source } = setup('<unit_update id="a" hp="500"/>');
    expect(() => prepareNarrativeTransaction({ ...save, factRevision: 2 }, proposal, ns)).toThrow('过期');
    expect(() => prepareNarrativeTransaction(save, proposal, 'different')).toThrow('其他聊天');
    expect(() => prepareNarrativeTransaction({ ...save, battle: { kind: 'small', snap: { seed: 's' } } }, proposal, ns)).toThrow('战内');
    expect(proposalFromMessage({ ...source, role: 'user' }, proposal.expected)?.status).toBe('legacy');
    expect(proposalFromMessage({ ...source, complete: false }, proposal.expected)?.status).toBe('legacy');
    expect(proposalFromMessage(source)?.status).toBe('legacy');
  });
});
