import { expect, it } from 'vitest';
import { generateUnit } from '../../engine/src/index.js';
import { panelSnapshot, restorePanelState } from './panel-save.js';
import { createPanelState } from './panel-state.js';
import { unitRecordFromCombatant } from './unit-state.js';

it('保存只补入缺少的档案，切换到空聊天再返回时保留原记录与参战顺序', () => {
  const panel = createPanelState();
  const { state, reg } = panel;
  const unit = (id: string, side: 'ally' | 'enemy') => {
    const { unit } = generateUnit({
      name: id, side, rulesVersion: 'v2', damageModel: 'wounds-v2', scale: 'hero', level: 3,
      weaponClass: 'sword', weaponLevel: 3, armorTier: 1, traits: [],
    }, { registry: reg, seed: id, noVariance: true });
    unit.id = id;
    return unit;
  };
  const ally = unit('a', 'ally'), guest = unit('e', 'enemy');
  const record = unitRecordFromCombatant(ally);
  record.revision = 7;
  state.storage = [record];
  state.roster = [guest, ally];
  state.encounterIds.add(guest.id);
  state.protagonistId = ally.id;
  state.commanderId = guest.id;
  state.committedOutcomeIds = ['finished'];

  panelSnapshot(panel);
  const save = structuredClone(panelSnapshot(panel));
  expect(state.storage[0]).toBe(record);
  expect(save.storage?.map(r => r.id)).toEqual(['a', 'e']);
  expect(save.storage?.[1]?.transient).toBe(true);
  expect(save.commanderId).toBeUndefined();

  restorePanelState(panel, {}, undefined);
  expect(state.storage).toEqual([]);
  expect(state.roster).toEqual([]);
  expect(state.committedOutcomeIds).toEqual([]);
  expect(state.protagonistId).toBeUndefined();

  restorePanelState(panel, save, undefined);
  expect(state.roster.map(u => u.id)).toEqual(['e', 'a']);
  expect(state.storage[0]?.revision).toBe(7);
  expect(state.encounterIds).toEqual(new Set(['e']));
  expect(state.protagonistId).toBe('a');
  expect(state.committedOutcomeIds).toEqual(['finished']);
});
