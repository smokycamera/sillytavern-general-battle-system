import { describe, expect, it, vi } from 'vitest';
import { generatedField, generateUnit, generatedLayeredField, SmallBattle, V11_OVERFLOW_D20, V12_OVERFLOW_D20, V17_OVERFLOW_D20, standardField, traitRegistry } from '../../engine/src/index.js';
import { TavernJevAdapter } from './jev-adapter.js';
import { tacticalFixture } from '../../scripts/p4-tactical-fixture.js';
import { renderTacticalBattle, selectTacticalElement, tacticalCellConfirmation, tacticalSelection, TacticalQueryCache, type TacticalView } from './tactical-view.js';

describe('战术地图查看与确认', () => {
  it('切换武器、技能和模式保留目标，目标不适用时等待重新选择', () => {
    const { b } = tacticalFixture(), actor = b.byId('a');
    actor.sidearm = structuredClone(actor.weapon);
    const fire = actor.abilities.find(a => a.definitionId === 'bp-firestorm')!;
    const heal = actor.abilities.find(a => a.definitionId === 'bp-mending')!;
    const before = JSON.stringify(b.toSnapshot());
    const view: TacticalView = { mode: 'weapon', selectedId: actor.id };
    const initial = tacticalSelection(b, view).target!.targetId;
    selectTacticalElement(b, view, { mode: fire.id });
    expect(view.targetId).toBe(initial);
    selectTacticalElement(b, view, { unitId: 'd' });
    for (const mode of ['sidearm', 'weapon', fire.id, 'move', 'guard', 'weapon']) {
      const query = selectTacticalElement(b, view, { mode });
      expect(view.targetId).toBe('d');
      expect(tacticalSelection(b, view, query).target?.targetId).toBe('d');
    }
    selectTacticalElement(b, view, { mode: heal.id });
    expect(view.targetId).toBe('d');
    expect(tacticalSelection(b, view).target).toBeUndefined();
    const html = renderTacticalBattle(b, view);
    expect(html).toContain('value="d" selected disabled');
    expect(html).toContain('所选目标不适用于此行动');
    expect(html).toMatch(/data-action="grid-execute"[^>]*disabled/);
    selectTacticalElement(b, view, { mode: fire.id });
    expect(tacticalSelection(b, view).target?.targetId).toBe('d');
    selectTacticalElement(b, view, { mode: heal.id });
    selectTacticalElement(b, view, { unitId: 'c' });
    expect(tacticalSelection(b, view).target?.targetId).toBe('c');
    expect(JSON.stringify(b.toSnapshot())).toBe(before);
  });
  it('查看友军后点击当前行动单位直接恢复操作，优先于移动和治疗选点', () => {
    const { b } = tacticalFixture(), actor = b.byId('a'), friend = b.byId('c');
    friend.abilities = structuredClone(actor.abilities);
    friend.preparedAbilityIds = friend.abilities.map(a => a.id);
    const healing = friend.abilities.find(a => a.definitionId === 'bp-mending')!;
    const before = JSON.stringify(b.toSnapshot());
    for (const mode of ['move', healing.id]) {
      const view: TacticalView = { mode: 'weapon', selectedId: actor.id };
      selectTacticalElement(b, view, { unitId: friend.id });
      selectTacticalElement(b, view, { mode });
      expect(tacticalSelection(b, view).canControl).toBe(false);
      if (mode === healing.id) expect(tacticalSelection(b, view).option?.targets?.some(t => t.targetId === actor.id)).toBe(true);
      const query = selectTacticalElement(b, view, { cell: actor.pos });
      const selected = tacticalSelection(b, view, query);
      expect(view.selectedId).toBe(actor.id);
      expect(view.targetId).toBeUndefined(); expect(view.cell).toBeUndefined();
      expect(selected.canControl).toBe(true); expect(b.active?.id).toBe(actor.id);
      expect(JSON.stringify(b.toSnapshot())).toBe(before);
    }
  });
  it('shows named landmarks in the inspector and commander map without enabling new terrain rules', async () => {
    const { b } = tacticalFixture();
    b.battlefield!.generation = generatedField('ui-label', 7, 9, ['urban']).generation;
    b.battlefield!.generation!.landmark = { label: '废弃钟楼', cells: [44, 46], terrain: 'hill' };
    const html = renderTacticalBattle(b, { mode: 'weapon', selectedId: 'a', inspectedCell: 44 });
    expect(html).toContain('废弃钟楼'); expect(html).toContain('grid-landmark');
    expect(html).toContain('森林');
    const adapter = new TavernJevAdapter(b, 'ally', 'test', 0, new AbortController().signal);
    expect(JSON.stringify(await adapter.observe())).toContain('废弃钟楼');
    b.battlefield!.generation!.landmark.cells = 'broken' as unknown as number[];
    expect(() => renderTacticalBattle(b, { mode: 'weapon', selectedId: 'a' })).not.toThrow();
    b.battlefield!.generation!.landmark = { label: '<img src=x>', cells: [44], terrain: 'hill' };
    expect(renderTacticalBattle(b, { mode: 'weapon', selectedId: 'a' })).not.toContain('<img src=x>');
  });
  it('renders destructible city layers and legal actions without changing the battle', () => {
    const a = generateUnit({name:'先锋',side:'ally',scale:'hero',rulesVersion:'v2',level:3,weaponClass:'blunt',traits:['siege-assault']},{seed:'ui-a'}).unit;
    const b = generateUnit({name:'守军',side:'enemy',scale:'hero',rulesVersion:'v2',level:3,weaponClass:'bow',traits:[]},{seed:'ui-b'}).unit;
    const field = generatedLayeredField('city-ui',7,13,['siege'],{plan:{shape:'front',landmarks:[]}});
    const battle = new SmallBattle({battlefield:field,combatants:[a,b],rules:V11_OVERFLOW_D20,seed:'city-ui'}); battle.start(); battle.turnOrder=[a.id,b.id];battle.turnIndex=0;
    const cell = battle.battlefield!.city!.gates[0]!; a.pos = cell + field.width;
    const before = structuredClone(battle.toSnapshot());
    const html = renderTacticalBattle(battle,{mode:'weapon',selectedId:a.id,inspectedCell:cell});
    expect(html).toContain('grid-structure'); expect(html).toContain('grid-gate'); expect(html).toContain('grid-climb');
    expect(html).toContain('耐久'); expect(html).toContain('地面不可通行'); expect(html).toContain('control-region');
    expect(battle.toSnapshot()).toEqual(before);
  });
  it('隐藏未准备技能，保留装备和物品能力，并让过期技能选择回到武器', () => {
    const { b } = tacticalFixture(), actor = b.byId('a');
    const [removed, prepared] = actor.abilities;
    actor.preparedAbilityIds = [prepared!.id];
    actor.abilities.push({ ...prepared!, id: 'gear-skill', equipmentSourceId: 'gear' }, { ...prepared!, id: 'item-skill', itemSourceId: 'item' });
    const s = tacticalSelection(b, { mode: removed!.id, selectedId: actor.id });
    expect(s.options.filter(o => o.kind === 'ability').map(o => o.id)).toEqual([prepared!.id, 'gear-skill', 'item-skill']);
    expect(s.option?.id).toBe('weapon');
    expect(actor.abilities).toContain(removed);
  });
  it('同一次点选与渲染只查一次动作；换行动者或后续渲染重新查询', () => {
    const { b } = tacticalFixture(), view: TacticalView = { mode: 'weapon', selectedId: 'a' };
    const spy = vi.spyOn(b, 'getActionOptions');
    const query = selectTacticalElement(b, view, { cell: 31 });
    const reused = renderTacticalBattle(b, view, undefined, query);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(renderTacticalBattle(b, view)).toBe(reused);
    expect(spy).toHaveBeenCalledTimes(2);
    view.selectedId = 'c'; renderTacticalBattle(b, view, undefined, query);
    expect(spy).toHaveBeenLastCalledWith('c');
    view.selectedId = 'a'; b.byId('a').conditions.push({ id: 'stunned', dur: 2 });
    renderTacticalBattle(b, view);
    expect(spy).toHaveBeenCalledTimes(4);
    expect(spy).toHaveBeenLastCalledWith('a');
    spy.mockRestore();
  });
  it('同一战场状态跨点选复用菜单，行动失效后以及换战场重新计算', () => {
    const { b } = tacticalFixture(), view: TacticalView = { mode: 'weapon', selectedId: 'a' }, cache = new TacticalQueryCache();
    const before = JSON.stringify(b.toSnapshot()), spy = vi.spyOn(b, 'getActionOptions');
    renderTacticalBattle(b, view, undefined, cache);
    for (const input of [{ mode: 'move' }, { cell: 46 }, { mode: 'weapon' }, { cell: 31 }, { mode: 'guard' }]) {
      const query = selectTacticalElement(b, view, input, cache);
      expect(renderTacticalBattle(b, view, undefined, query)).toBe(renderTacticalBattle(b, view));
    }
    // 未缓存的对照每轮各查一次；缓存路径始终只查询首次菜单。
    expect(spy).toHaveBeenCalledTimes(6);
    expect(JSON.stringify(b.toSnapshot())).toBe(before);
    spy.mockClear();
    view.selectedId = 'c'; renderTacticalBattle(b, view, undefined, cache);
    const activeQuery = selectTacticalElement(b, view, { cell: 45 }, cache);
    renderTacticalBattle(b, view, undefined, activeQuery);
    expect(view.selectedId).toBe('a');
    expect(spy).toHaveBeenCalledTimes(1); expect(spy).toHaveBeenLastCalledWith('c');
    b.moveTo('a', 46); expect(b.byId('a').pos).toBe(46);
    cache.clear();
    expect(renderTacticalBattle(b, view, undefined, cache)).toBe(renderTacticalBattle(b, view));
    expect(spy).toHaveBeenCalledTimes(3);
    const restored = SmallBattle.fromSnapshot(b.toSnapshot()), restoredSpy = vi.spyOn(restored, 'getActionOptions');
    renderTacticalBattle(restored, view, undefined, cache);
    expect(restoredSpy).toHaveBeenCalledTimes(1); expect(restoredSpy).toHaveBeenLastCalledWith('a');
    spy.mockRestore(); restoredSpy.mockRestore();
  });
  it('点选与渲染不改事实；敌军不成为查询者，治疗可点友军，同格友军可预览移动', () => {
    const { b } = tacticalFixture(), view: TacticalView = { mode: 'weapon', selectedId: 'a' };
    const before = JSON.stringify(b.toSnapshot()), query = vi.spyOn(b, 'getActionOptions');
    selectTacticalElement(b, view, { cell: 31 });
    const html = renderTacticalBattle(b, view);
    expect(html).toContain('至少命中一次');
    expect(html).toContain('命中后伤害');
    expect(html).not.toContain('主目标预计损失');
    expect(html).not.toContain('期望已包含未命中');
    expect(html).toContain('无法穿透，不造成伤害');
    expect(html).toContain('连续守住2个完整回合');
    expect(html).not.toContain('未发现的伏兵');
    expect(tacticalSelection(b, view).target?.preview).toMatchObject({ penetrationFactor: 0, expectedDamage: 0 });
    const heal = b.byId('a').abilities.find((a) => a.definitionId === 'bp-mending')!;
    selectTacticalElement(b, view, { mode: heal.id }); selectTacticalElement(b, view, { cell: 44 });
    expect(view.selectedId).toBe('a'); expect(view.targetId).toBe('c');
    expect(tacticalSelection(b, view).target?.preview?.healing).toBeGreaterThan(0);
    selectTacticalElement(b, view, { mode: 'move' }); selectTacticalElement(b, view, { cell: 44 });
    expect(view.selectedId).toBe('a'); expect(view.cell).toBe(44);
    expect(b.pathPreview('a', view.cell!).path?.cost).toBe(2);
    renderTacticalBattle(b, view);
    view.selectedId = 'b'; renderTacticalBattle(b, view);
    expect(query.mock.calls.every(([id]) => b.byId(id).side === 'ally')).toBe(true);
    expect(JSON.stringify(b.toSnapshot())).toBe(before);
    query.mockRestore();
  });

  it('范围高亮与实际两目标同源；查看墙体无动作，失能者不产生移动反应风险', () => {
    const { b } = tacticalFixture(), a = b.byId('a');
    b.byId('d').name = b.byId('b').name;
    const ability = a.abilities.find((a) => a.definitionId === 'bp-firestorm')!;
    const view: TacticalView = { mode: ability.id, selectedId: 'a', targetId: 'b' };
    const preview = tacticalSelection(b, view).target!;
    expect(preview.enabled).toBe(true);
    expect(preview.preview?.areaTargetIds).toEqual(['b', 'd']);
    const areaDamage = preview.preview!.areaPreviews!.map((p) => p.expectedDamage);
    expect(areaDamage[0]).toBeGreaterThan(0); expect(areaDamage[0]).toBeLessThan(areaDamage[1]!);
    expect(renderTacticalBattle(b, view).match(/class="grid-cell [^"]*area-hit/g)).toHaveLength(2);
    const result = b.useAbility('a', ability.id, 'b');
    expect(result.ok).toBe(true);
    expect(result.resolutions.map((r) => r.defenderId)).toEqual(preview.preview!.areaTargetIds);
    selectTacticalElement(b, view, { cell: 29 });
    expect(renderTacticalBattle(b, view)).toContain('地面不可通行');
    const { b: movement } = tacticalFixture();
    const foe = movement.byId('b'); foe.pos = 38; foe.weapon = { id: 'blade', name: '近战剑', range: 0, baseDice: '1d6' };
    expect(movement.getActionOptions('b').find((o) => o.id === 'weapon')?.range?.max).toBe(1);
    expect(movement.pathPreview('a', 46).risks).toHaveLength(1);
    foe.conditions.push({ id: 'stunned', dur: 2 });
    expect(movement.pathPreview('a', 46).risks).toHaveLength(0);
  });
  it('地图标出我方记得的敌军最后位置，名字转义，战斗结束后不再显示', () => {
    const registry = traitRegistry();
    const make = (id: string, name: string, side: 'ally' | 'enemy') => { const u = generateUnit({ name, side, scale: 'hero', rulesVersion: 'v2', level: 3, hpMax: 500, weaponClass: 'sword', weaponLevel: 5, armorTier: 1, traits: [] }, { registry, seed: id, noVariance: true }).unit; u.id = id; return u; };
    const scout = make('scout', '斥候', 'ally'), enemy = make('enemy', '<img src=x>夜袭队', 'enemy');
    const field = standardField(); field.tiles.fill('open');
    const b = new SmallBattle({ rules: V12_OVERFLOW_D20, combatants: [scout, enemy], battlefield: field, field: { tags: ['night'] }, seed: 'intel-view', traitRegistry: registry });
    b.start(); scout.pos = 31; enemy.pos = 17; b.turnOrder = ['scout', 'enemy']; b.turnIndex = 0;
    b.moveTo('scout', 24);
    enemy.pos = 0;
    expect(b.visibleCombatants('ally').map(u => u.id)).not.toContain('enemy');
    const html = renderTacticalBattle(b, { mode: 'weapon', selectedId: 'scout' });
    const cellHtml = (coordinate: string) => html.match(new RegExp('<button[^>]*data-coordinate="' + coordinate + '"[^>]*>(.*?)</button>'))?.[1] ?? '';
    expect(cellHtml('D3')).toContain('grid-last-seen');
    expect(cellHtml('A1')).not.toContain('grid-last-seen');
    expect(html).toContain('敌情记忆：&lt;img src=x&gt;夜袭队 最后见于D3（本轮）');
    expect(html).not.toContain('<img src=x>');
    enemy.hp = 0; enemy.status = 'dead'; b.endTurn();
    expect(b.isOver()).toBe(true);
    expect(renderTacticalBattle(b, { mode: 'weapon', selectedId: 'scout' })).not.toContain('grid-last-seen');
  });
  it('允许从下拉框和地图压制被魅惑而临时敌对的友军', () => {
    const unit = (id: string, side: 'ally' | 'enemy') => {
      const u = generateUnit({ name: id, side, scale: 'hero', level: 4, rulesVersion: 'v2', weaponClass: 'bow', weaponLevel: 5, traits: [] }, { seed: id, noVariance: true }).unit;
      u.id = id;
      return u;
    };
    const actor = unit('archer', 'ally'), charmed = unit('charmed', 'ally'), caster = unit('caster', 'enemy');
    const field = standardField();
    field.tiles.fill('open');
    const battle = new SmallBattle({ combatants: [actor, charmed, caster], battlefield: field, rules: V17_OVERFLOW_D20, seed: 'suppress-charmed' });
    battle.start();
    battle.turnOrder = [actor.id, charmed.id, caster.id];
    battle.turnIndex = 0;
    actor.pos = 45; charmed.pos = 31; caster.pos = 0;
    charmed.conditions = [{ id: 'charmed', dur: 1, sourceId: caster.id, controlSide: 'enemy' }];
    const view: TacticalView = { mode: 'weapon', selectedId: actor.id, targetId: charmed.id };

    expect(battle.suppressReason(actor.id, charmed.id)).toBeUndefined();
    const suppressButton = renderTacticalBattle(battle, view).match(/<button data-action="grid-suppress"[^>]*>/)?.[0];
    expect(suppressButton).toContain('data-target="charmed"');
    expect(suppressButton).not.toContain('disabled');
    selectTacticalElement(battle, view, { mode: 'suppress' });
    expect(renderTacticalBattle(battle, view)).toContain('<option value="charmed" selected>');
    selectTacticalElement(battle, view, { unitId: caster.id });
    expect(view.targetId).toBe(caster.id);
    selectTacticalElement(battle, view, { unitId: charmed.id });
    expect(view.targetId).toBe(charmed.id);
    selectTacticalElement(battle, view, { unitId: caster.id });
    selectTacticalElement(battle, view, { cell: charmed.pos });
    expect(tacticalCellConfirmation(battle, view, charmed.pos)).toEqual({ action: 'grid-execute', actorId: actor.id, mode: 'suppress', targetId: charmed.id });
  });
  it('合并重复确认按钮，统一压制预览，且支持无歧义落点与目标的二次点击确认', () => {
    const { b } = tacticalFixture(), actor = b.byId('a'), enemy = b.byId('b');
    const view: TacticalView = { mode: 'weapon', selectedId: actor.id };
    // 右侧命令栏只保留一个 primary 执行按钮（不重复渲染底部确认按钮）。
    const commandHtml = renderTacticalBattle(b, view).split('<div class="grid-command">')[1]!.split('<div class="grid-mobile-shortcuts">')[0]!;
    expect(commandHtml.match(/class="primary"/g)).toHaveLength(1);
    // 首次点选敌格仅预览，二次点选同一无歧义目标格返回确认动作；切技能或仅查看地标后不误触发确认。
    expect(tacticalCellConfirmation(b, view, enemy.pos!)).toBeUndefined();
    selectTacticalElement(b, view, { cell: enemy.pos });
    expect(tacticalCellConfirmation(b, view, enemy.pos!)).toEqual({ action: 'grid-execute', actorId: actor.id, mode: 'weapon', targetId: enemy.id });
    expect(renderTacticalBattle(b, view)).toContain('confirm-ready');
    const fire = actor.abilities.find(a => a.definitionId === 'bp-firestorm')!;
    selectTacticalElement(b, view, { mode: fire.id });
    expect(tacticalCellConfirmation(b, view, enemy.pos!)).toBeUndefined();
    expect(renderTacticalBattle(b, view)).not.toContain('confirm-ready');
    selectTacticalElement(b, view, { mode: 'weapon' });
    selectTacticalElement(b, view, { cell: enemy.pos, inspectOnly: true });
    expect(tacticalCellConfirmation(b, view, enemy.pos!)).toBeUndefined();
    // 移动模式：首次选格仅预览，二次点同一格确认移动；右侧栏仍只有 1 个 primary 按钮。
    selectTacticalElement(b, view, { cell: 46 });
    expect(view.mode).toBe('move'); expect(view.cell).toBe(46);
    expect(tacticalCellConfirmation(b, view, 46)).toEqual({ action: 'grid-move', cell: 46, actorId: actor.id });
    const moveCommandHtml = renderTacticalBattle(b, view).split('<div class="grid-command">')[1]!.split('<div class="grid-mobile-shortcuts">')[0]!;
    expect(moveCommandHtml.match(/class="primary"/g)).toHaveLength(1);
    // 压制模式：点选敌方切换压制目标而不跳出压制模式，并高亮压制预览。
    selectTacticalElement(b, view, { mode: 'suppress' });
    selectTacticalElement(b, view, { cell: enemy.pos });
    expect(view.mode).toBe('suppress'); expect(view.targetId).toBe(enemy.id);
    const suppressHtml = renderTacticalBattle(b, view);
    expect(suppressHtml).toContain('data-action="grid-suppress"');
    expect(suppressHtml).toContain('aria-pressed="true"');
    expect(suppressHtml).toContain('data-mode="suppress"');
    // 同格多名合法目标时不误触发二次点击确认。
    b.byId('d').pos = enemy.pos;
    selectTacticalElement(b, view, { mode: 'weapon' });
    selectTacticalElement(b, view, { cell: enemy.pos });
    expect(tacticalCellConfirmation(b, view, enemy.pos!)).toBeUndefined();
  });
});
