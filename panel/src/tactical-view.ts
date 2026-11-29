import { ui } from './ui-language.js';
import { isVehicleBody } from '../../engine/src/vehicle-size.js';
import {batchWeapons,weaponModeFor} from '../../engine/src/equipment-batches.js';
import { displayNumber } from '../../engine/src/display-number.js';
import { activationControlDuration, combatHostile, controlPolicy } from '../../engine/src/battle-control.js';
import { SCENE_NAMES } from '../../engine/src/small/map-design.js';
import { movementStepCost, structureDisplayName,retreatCells,neighbors,gridColumnLabel, reachableGridPaths, canOccupy } from '../../engine/src/small/spatial.js';
import { intentRouteFailure } from '../../engine/src/small/intent-path.js';
import { heightDescription,surfaceHeightAt,unitHeight } from '../../engine/src/small/height-map.js';
import { SCENE_ARCHETYPE_NAMES } from '../../engine/src/small/scene-intent.js';
import { structureAt, intactStructure, groundBlocked, isElevated } from '../../engine/src/small/layers.js';
import { visibleBattleZones } from '../../engine/src/area-effects.js';
import { fieldEffectMarks, fieldWorks, worksLabelShort, zoneLabel, zoneDetail } from './field-effects-view.js';
import { tbWeaponShortName } from '../../engine/src/weapon-name.js';
import { unitIcon } from './unit-icons.js';
import { unitCount } from '../../engine/src/platforms.js';
import { strengthDescription } from '../../engine/src/combat-model.js';
import { participationText,memberHealthPanel } from './combat-model-view.js';
import {hasMemberHealth} from '../../engine/src/member-health.js';
import { difficultEngagementDescription } from '../../engine/src/exposure.js';
import { battleLogText, renderBattleHighlights, commandHeaderHtml, traceOverlay, traceLocations, unitSymbol } from './battle-presentation.js';
import { weaponReloadKey, terrainName, landmarkAt, landmarkCells, cellLabel, gridDistance, inBounds, moraleLabel, isAirborne, hasFlightAbility, activeTraitIds, postureLabel, concealmentLabel, worksLabel, entrenched, standardConditionMap, approx, type SmallBattle, type ActionOption, type ActionPreview, type BattlefieldSpec, type Combatant, type Terrain, TERRAIN_NAMES } from '../../engine/src/index.js';

import { renderRoundFeedback } from './round-feedback.js';
import { defenseLayerLabels } from '../../engine/src/arms.js';
import { looseFormationChoiceHtml } from './loose-formation-view.js';
import { movementLabel } from '../../engine/src/tactics.js';
import { spCapacity, fatigueLimit } from '../../engine/src/resources.js';
import { battleAbilities, battleSkillChangeReason } from './battle-skills.js';
import { hitChanceText, hitDamageText, hitDamageDetails, modifierText } from './damage-preview.js';
import { terrainLayer, signature } from './terrain-layer.js';
import { mapScale } from './map-gestures.js';
import { withBattleReportQueries } from './battle-reports.js';
import { battleOptionLabel, battleReason, battleUnitName } from './battle-display.js';

export type MapZoom = 'fit' | 'large' | 'compact';
export const MAP_ZOOM_LABELS: Record<MapZoom, string> = { fit: '适应', large: '放大', compact: '紧凑' };
export interface TacticalView { selectionTurn?: string; selectedId?: string; targetId?: string; cell?: number; inspectedCell?: number; confirmCell?: number; mode: string; zoom?: MapZoom; mapScale?: number }
/** Adjustments made while building the map, minus the scene name the details title already shows. */
function layoutNotes(field: BattlefieldSpec): string[] {
  const title = field.scene?.archetype ? SCENE_ARCHETYPE_NAMES[field.scene.archetype] : undefined;
  return (field.generation?.notes ?? []).filter(note => note !== title);
}
function sceneNote(note: string): string {
  const [subject, relation, object, ...rest] = note.split(' · ');
  return subject && relation && object && !rest.length && ui(relation) !== relation ? [ui(subject), ui(relation), ui(object)].join(' · ') : battleReason(note);
}
/** 仅在一次同步点选→渲染中复用；不能跨动作或异步保存缓存。 */
export interface TacticalQuery { battle: SmallBattle; actor: Combatant; options: ActionOption[] }
/** 面板持有的只读菜单缓存；事实操作、保存和恢复前必须 clear，不能供 AI 决策使用。 */
export class TacticalQueryCache {
  private battle?: SmallBattle;
  private queries = new Map<string, TacticalQuery>();
  private scene = new Map<string, unknown>();
  clear(): void { this.battle = undefined; this.queries.clear(); this.scene.clear(); }
  read<T>(battle: SmallBattle, key: string, query: () => T): T {
    if (this.battle !== battle) { this.clear(); this.battle = battle; }
    if (!this.scene.has(key)) this.scene.set(key, query());
    return this.scene.get(key) as T;
  }
  get(battle: SmallBattle, actor: Combatant): ActionOption[] {
    if (this.battle !== battle) { this.clear(); this.battle = battle; }
    let query = this.queries.get(actor.id);
    if (query?.actor !== actor) {
      query = { battle, actor, options: battle.getActionOptions(actor.id) };
      this.queries.set(actor.id, query);
    }
    return query.options;
  }
}
export type TacticalQuerySource = TacticalQuery | TacticalQueryCache;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const terrainNames = TERRAIN_NAMES;
const present = (u: Combatant) => !['dead', 'fled'].includes(u.status);

function suppressionTargets(battle: SmallBattle, actor: Combatant, units: readonly Combatant[]) {
  return units.filter(unit => combatHostile(unit, actor, battle.combatants));
}

/** 查看敌军不切换到敌军观测口径；所有动作始终属于我方单位。 */
export function tacticalSelection(battle: SmallBattle, view: TacticalView, query?: TacticalQuerySource) {
  const visible = query instanceof TacticalQueryCache ? query.read(battle, 'visible', () => battle.rosterInView('ally').filter(present)) : battle.rosterInView('ally').filter(present);
  const actor = visible.find((u) => u.id === view.selectedId && u.side === 'ally')
    ?? (battle.active?.side === 'ally' ? battle.active : undefined)
    ?? visible.find((u) => u.side === 'ally' && u.status === 'ready');
  const allOptions = actor ? query instanceof TacticalQueryCache ? query.get(battle, actor)
    : query?.battle === battle && query.actor === actor ? query.options : battle.getActionOptions(actor.id) : [];
  const abilityIds = new Set(actor ? battleAbilities(actor).map(a => a.id) : []);
  const options = allOptions.filter((o) => o.kind === 'ability' ? abilityIds.has(o.id) : ['weapon', 'charge'].includes(o.kind));
  const remembered = actor && battle.lastWeaponOption(actor);
  const preferred = remembered && options.find(o => o.id === remembered && o.enabled);
  const turn = [battle.seed,battle.round,battle.turnIndex,actor?.id].join('/');
  if (view.selectionTurn !== turn) {
    if (view.selectionTurn !== undefined || remembered && view.mode === 'weapon') {
      view.mode = (preferred || options.find(o => o.kind === 'weapon' && o.enabled))?.id ?? 'weapon';
      view.targetId = undefined;
    }
    view.confirmCell = undefined;
    view.selectionTurn = turn;
  }
  const option = options.find((o) => o.id === view.mode) ?? (preferred || options.find((o) => o.id === 'weapon'));
  const target = view.targetId !== undefined ? option?.targets?.find((t) => t.targetId === view.targetId)
    : option?.targets?.find((t) => t.enabled) ?? option?.targets?.[0];
  const canControl = !!actor && !['charmed','confused'].includes(controlPolicy(actor)??'') && actor.id === battle.active?.id && actor.status === 'ready' && !battle.isOver();
  return { visible, actor, allOptions, options, option, target, preferred, canControl, query: query instanceof TacticalQueryCache ? query : actor ? { battle, actor, options: allOptions } : undefined };
}

/** 只改短暂选择，不提交存档、动作或随机数。友方治疗目标优先于切换行动者。
 *  敌我不共格是阻挡设计：点选敌人格即视为选定攻击目标，不做移动落点。 */
export function selectTacticalElement(battle: SmallBattle, view: TacticalView, input: { cell?: number; unitId?: string; mode?: string; actor?: boolean; inspectOnly?: boolean }, query?: TacticalQuerySource): TacticalQuerySource | undefined {
  const field = battle.battlefield;
  if (!field) return;
  view.confirmCell = undefined;
  if (input.mode !== undefined) {
    // Remember even the initially displayed target before changing the action.
    const selection = tacticalSelection(battle, view, query);
    view.targetId ??= selection.target?.targetId;
    view.mode = input.mode; view.cell = undefined; return selection.query;
  }
  const selection = tacticalSelection(battle, view, query);
  const cell = input.cell ?? selection.visible.find((u) => u.id === input.unitId)?.pos;
  if (cell === undefined || !inBounds(field, cell)) return selection.query;
  const confirmable = input.cell !== undefined && input.unitId === undefined && !input.actor && !input.inspectOnly;
  const sameCell = view.inspectedCell === cell;
  view.inspectedCell = cell; view.cell = undefined;
  const occupants = selection.visible.filter((u) => u.pos === cell);
  const active = occupants.find(u => u.side === 'ally' && u.id === battle.active?.id);
  // Returning from another unit's inspection takes precedence over its move or healing targets.
  if (active && selection.actor?.id !== active.id && (!input.unitId || input.unitId === active.id)) {
    view.selectedId = active.id; view.targetId = undefined; return query instanceof TacticalQueryCache ? query : undefined;
  }
  if (selection.option?.targets?.some(t=>t.targetId==='cell:'+cell) && !input.actor) {
    view.targetId='cell:'+cell; if (confirmable) view.confirmCell = cell; return selection.query;
  }
  const actor = selection.actor;
  if (view.mode === 'suppress' && actor && !input.actor) {
    const candidates = suppressionTargets(battle, actor, occupants);
    const target = input.unitId ? candidates.find(unit => unit.id === input.unitId)
      : candidates.find(unit => !battle.suppressReason(actor.id, unit.id)) ?? candidates[0];
    if (target) { view.targetId = target.id; if (confirmable) view.confirmCell = cell; return selection.query; }
  }
  const targets = selection.option?.targets ?? [];
  const legal = occupants.filter(u => targets.some(t => t.targetId === u.id && t.enabled));
  const cycle = sameCell && legal.some(u => u.ride || u.platform);
  const next = cycle ? legal.findIndex(u => u.id === view.targetId) + 1 : 0;
  const unit = input.unitId ? occupants.find(u => u.id === input.unitId)
    : (legal.length ? legal[next % legal.length] : undefined) ?? occupants.find(u => targets.some(t => t.targetId === u.id)) ?? active ?? mapPieces(occupants)[0]?.unit;
  if (view.mode === 'move' && !input.actor && (!input.unitId || unit?.status === 'dying')
    && !occupants.some(u => u.side !== (selection.actor?.side ?? 'ally') && u.hp > 0 && u.status !== 'dying')) {
    view.cell = cell; view.targetId = undefined; if (confirmable) view.confirmCell = cell; return selection.query;
  }
  if (unit) {
    if (!input.actor && selection.option?.targets?.some((t) => t.targetId === unit.id)) {
      view.targetId = unit.id;
      if (view.mode === 'move' || view.mode === 'guard') view.mode = selection.option.id;
      if (confirmable) view.confirmCell = cell;
    } else if (unit.side === 'ally') {
      view.selectedId = unit.id; view.targetId = undefined;
    }
  } else {
    view.cell = cell; view.mode = 'move'; if (confirmable) view.confirmCell = cell;
  }
  return selection.query;
}

export type TacticalCellConfirmation =
  | { action: 'grid-move' | 'grid-climb'; cell: number; actorId: string }
  | { action: 'grid-execute'; actorId: string; mode: string; targetId: string };

/** 再次点击已预览且无歧义的落点或目标格时，返回可直接执行的确认动作；否则返回 undefined。 */
export function tacticalCellConfirmation(
  battle: SmallBattle,
  view: TacticalView,
  cell: number,
  query?: TacticalQuerySource,
): TacticalCellConfirmation | undefined {
  const field = battle.battlefield;
  if (!field || !inBounds(field, cell) || view.confirmCell !== cell) return;
  const s = tacticalSelection(battle, view, query);
  if (!s.canControl || !s.actor) return;
  if (view.mode === 'move' && view.cell === cell) {
    const movement = tacticalMovementPreview(battle, s.actor.id, cell);
    if (movement.path && movement.path.cost > 0) {
      return { action: movement.climb ? 'grid-climb' : 'grid-move', cell, actorId: s.actor.id };
    }
    return;
  }
  if (view.mode === 'suppress') {
    const actor = s.actor;
    const legal = suppressionTargets(battle, actor, s.visible.filter(unit => unit.pos === cell))
      .filter(unit => !battle.suppressReason(actor.id, unit.id));
    const target = legal[0];
    if (legal.length === 1 && target && target.id === view.targetId) {
      return { action: 'grid-execute', actorId: s.actor.id, mode: 'suppress', targetId: target.id };
    }
    return;
  }
  if (view.mode === 'guard' || view.mode === 'retreat' || view.mode.startsWith('flight:')) return;
  if (!s.option?.enabled || !s.target?.enabled) return;
  if (s.target.targetId === 'cell:' + cell) {
    return { action: 'grid-execute', actorId: s.actor.id, mode: s.option.id, targetId: s.target.targetId };
  }
  const occupants = s.visible.filter(u => u.pos === cell);
  const legal = occupants.filter(u => s.option!.targets?.some(t => t.targetId === u.id && t.enabled));
  if (legal.length === 1 && legal[0]!.id === s.target.targetId) {
    return { action: 'grid-execute', actorId: s.actor.id, mode: s.option.id, targetId: s.target.targetId };
  }
  return;
}

/** 实际高度的统一说明：居高防御与射程按高差计，只有高于双方站立高度的自然地形遮挡视线。 */
const HEIGHT_RULES = '比对手每高1级，防御+1、远程武器射程+1（各至多+2）；自然地形只有高于双方站立高度才遮挡视线，城墙与建筑按实际高度遮挡；相邻高差超过1级需坡道或阶梯。';
function terrainDescription(terrain: Terrain, actor?: Combatant,heightRules=false, field?: BattlefieldSpec): string {
  const airborne = actor && isAirborne(actor);
  const traits = actor ? activeTraitIds(actor) : [];
  const footing = ui("站在其中立足不稳：攻击−1、防御−1，{width}；两栖单位与桥上单位不受影响。", { width: difficultEngagementDescription(actor?.damageModel, ui) });
  const effect = {
    open: ui("没有额外地形防护。"),
    street: ui("城区街道；巷战大师在此攻击+1、防御+2，建筑与瓦砾效果另外结算。"),
    shallow_water: ui("可以涉水，通常花费2移动；两栖单位花费1。不能从水中发起地面冲锋。") + (heightRules ? footing : ''),
    deep_water: field?.exposureRules ? ui("航行、两栖、飞行和完好的桥梁可通过深水。落水者每回合只能走一格，轮末仍在水中会损失生命。") : ui("地面单位需要两栖或完好桥梁；两栖花费3移动。"),
    vacuum: ui("具备真空活动能力的单位可正常活动，其他单位暴露时每回合只能移动一格并受到伤害。"),
    swamp: ui("移动花费3，两栖单位花费2；不适合地面冲锋。") + (heightRules ? footing : ''),
    cliff: field?.environment?.includes('cosmos') ? ui("小行星阻挡地面和飞行单位的通行与视线。") : ui("不可破坏的自然障碍，按高度遮挡低空射线。"),
    cover: ui("地面单位被一格以外的武器攻击时，防御提高2。"),
    wall: ui("阻挡地面通行与地面直射；空中单位可越过。"),
    rough: ui("地面移动花费2点，{width}。", { width: difficultEngagementDescription(actor?.damageModel, ui) }),
    forest: ui("地面单位抵御一格以外的远射时防御提高2；{width}。", { width: difficultEngagementDescription(actor?.damageModel, ui) }),
    hill: heightRules?ui("台地内部正常移动，上坡额外消耗移动；居高加成按高度结算。"):ui("地面单位面对不在山地的攻击者时防御提高1；{width}。", { width: difficultEngagementDescription(actor?.damageModel, ui) }),
  }[terrain];
  const penalty = terrain === 'forest' || terrain === 'hill'&&!heightRules
    ? traits.includes(terrain === 'forest' ? 'forest-lore' : 'mountain-born') ? ui("当前单位适应该地形，免额外移动与攻击惩罚。") : ui("未适应的地面单位在此攻击降低1。")
    : '';
  return effect + (airborne ? ui("当前单位在空中，不享受地面地形防护与适应效果。") : penalty);
}

function objectiveDetails(battle: SmallBattle): string {
  const goal = battle.battlefield!.objective;
  if (goal.kind === 'annihilation') return ui('使敌方全部失去作战能力获胜。达到期限仍未分胜负则僵持。');
  if (goal.kind === 'control' && goal.cells && goal.attackingSide) return ui('{side}。旗区内攻方独占时每完整轮累计一次，共需{rounds}轮；争夺暂停，攻方全部离开清零。墙顶、空中、失能和溃退单位不能占领。守方坚持到第{limit}轮结束获胜。', {
    side: ui(goal.attackingSide === 'enemy' ? '我方防守' : '我方进攻'), rounds: goal.rounds, limit: goal.limit,
  });
  if (goal.kind === 'control') {
    const sides = goal.attackingSide ? ui(goal.attackingSide === 'ally' ? '我方进攻，敌方防守。' : '我方防守，敌方进攻。')
      + ui('仅攻方累计占领；守方坚持至第{limit}轮结束获胜。', { limit: goal.limit }) : '';
    return sides + ui('轮末由可行动的地面单位站在目标格，且目标及相邻一格没有其他阵营的可行动地面单位，才累计占领。占领当轮不计，之后连续守住{rounds}个完整回合；任何中断归零。', { rounds: goal.rounds });
  }
  const escorted = battle.visibleCombatants('ally').find((u) => u.id === goal.unitId);
  const enemyEscort = battle.combatants.find((u) => u.id === goal.unitId)?.side === 'enemy';
  return ui('{side}。{unit}须以可行动的地面状态进入此格，抵达则{winner}获胜。', {
    side: ui(enemyEscort ? '我方拦截，敌方护送' : '我方护送，敌方拦截'),
    unit: esc(escorted?.name ?? ui('指定护送单位')), winner: ui(enemyEscort ? '敌方' : '我方'),
  }) + '<div>' + ui('期限：第{limit}轮结束前。', { limit: goal.limit })
    + ui(goal.defenderWins ? '目标被消灭、从其他位置撤离或逾期未抵达，拦截方获胜；濒死仍可救援。' : '任务逾期未决则僵持。') + '</div>';
}

function objectiveSummary(battle: SmallBattle): string {
  const goal = battle.battlefield!.objective;
  if (goal.kind === 'annihilation') return ui('使敌方全部失去作战能力获胜。');
  if (goal.kind === 'control') {
    const sides = goal.attackingSide ? ui(goal.attackingSide === 'enemy' ? '我方防守，敌方进攻。' : '我方进攻，敌方防守。') : '';
    if (goal.cells && goal.attackingSide) return sides + ui('攻方独占旗区累计{rounds}轮获胜；守方坚持至第{limit}轮获胜。', { rounds: goal.rounds, limit: goal.limit });
    return sides + ui('{side}连续守住{rounds}个完整回合获胜。', { side: ui(goal.attackingSide ? '攻方' : '任一方'), rounds: goal.rounds });
  }
  const enemyEscort = battle.combatants.find(u => u.id === goal.unitId)?.side === 'enemy';
  return ui(enemyEscort ? '阻止护送对象在期限内抵达出口。' : '护送对象须在期限内抵达出口。');
}

/** Selecting an adjacent staircase in move mode previews the existing climb action and its full cost. */
export function tacticalMovementPreview(battle: SmallBattle, actorId: string, cell: number) {
  const preview = battle.pathPreview(actorId, cell), actor = battle.byId(actorId), field = battle.battlefield;
  if (field && actor.pos !== undefined && preview.reason === '路径受阻或落点容量不足') {
    const known = battle.visibleCombatants(actor.side);
    const reachable = reachableGridPaths(field, actor.pos, Infinity, n => canOccupy(field, known, actor, n),
      (n, from) => movementStepCost(field, n, actor, battle.fieldTags, from), actor).map(p => ({ ...actor, pos: p.cells.at(-1)! }));
    preview.reason = intentRouteFailure(field, actor, known, reachable, cell, battle.visibleCells(actor.side), () => false);
  }
  if (preview.path || !field?.layerVersion || actor.pos === undefined || gridDistance(field, actor.pos, cell) !== 1
    || isAirborne(actor) || isElevated(actor) && groundBlocked(field, cell, { ...actor, elevation: undefined })) return { ...preview, climb: false };
  if (!isElevated(actor) && !intactStructure(field, cell)?.top) return { ...preview, climb: false };
  const reason = battle.climbReason(actorId, cell);
  return { climb: true, reason, path: reason ? undefined : { cells: [actor.pos, cell], cost: battle.climbMovementCost(actorId) },
    risks: ['上下墙仍会触发借机与警戒反应'] };
}
function tileInspector(battle: SmallBattle, view: TacticalView, selection: ReturnType<typeof tacticalSelection>): string {
  const cell = view.inspectedCell, field = battle.battlefield!;
  if (cell === undefined || !inBounds(field, cell)) return `<div class="map-inspector muted-inspector">${ui("点选地格查看详情；再次点击已预览的落点或目标可直接执行。")}</div>`;
  const terrain = field.tiles[cell]!, { actor, visible } = selection;
  const occupants = visible.filter((u) => u.pos === cell);
  const zones = visibleBattleZones(battle.observationContext(), 'ally').filter(z => (z.side === 'ally' || battle.cellVisible('ally', cell))
    && Math.abs(z.x - cell % field.width) + Math.abs(z.y - Math.floor(cell / field.width)) <= z.radius);
  const works = fieldWorks(visible).filter(u => u.entrenchedAt === cell);
  const traversable = field.layerVersion ? !groundBlocked(field, cell, actor) : terrain !== 'wall' || actor && isAirborne(actor);
  const structure = structureAt(field, cell);
  const structureActions = structure?.hp && actor && selection.canControl ? [
    ['primary', tbWeaponShortName(actor.weapon) || ui("主武器")], ...(actor.sidearm ? [['sidearm', tbWeaponShortName(actor.sidearm)]] : []),
    ...battleAbilities(actor).filter(a => a.effects.some(e => e.op === 'damage')).map(a => ['ability:' + a.id, a.name]),
  ].map(([mode, label]) => {
    const preview = battle.structurePreview(actor.id, cell, mode);
    return `<button data-action="grid-structure" data-actor="${esc(actor.id)}" data-cell="${cell}" data-mode="${esc(mode!)}" ${preview.reason || !preview.damage ? 'disabled' : ''} title="${esc(preview.reason ? battleReason(preview.reason) : ui("破障系数×{coefficient}；约{actions}次有效攻击（不含装填），只伤结构", { coefficient: displayNumber(preview.coefficient), actions: preview.actions ?? 0 }))}">${ui("{weapon}破障", { weapon: esc(label!) })}${preview.reason ? '' : ' · ' + displayNumber(preview.damage) + '（×' + displayNumber(preview.coefficient) + '）'}</button>`;
  }).join('') : '';
  // Entry cost from a cell next to it: the actor's own cell when adjacent, otherwise the cheapest open neighbour.
  const entry = actor && traversable ? Math.min(Infinity, ...(actor.pos !== undefined && gridDistance(field, actor.pos, cell) === 1 ? [actor.pos]
    : neighbors(field, cell).filter(n => !groundBlocked(field, n, actor))).map(from => movementStepCost(field, cell, actor, battle.fieldTags, from))) : Infinity;
  const gateReason = actor && structure?.kind === 'gate' ? battle.gateReason(actor.id, cell) : undefined;
  const climbReason = actor ? battle.climbReason(actor.id, cell) : undefined;
  return `<div class="map-inspector" aria-live="polite"><div class="inspector-heading"><strong>${cellLabel(field, cell)} · ${landmarkAt(field, cell) ? esc(ui(landmarkAt(field, cell)!)) + ' · ' : ''}${terrainName(field, cell, ui)}${field.spatialRulesVersion===2?' · '+heightDescription(field,cell,ui):''}</strong><span>${actor && traversable ? Number.isFinite(entry)?ui("相邻进入花费{cost}移动", { cost: entry }):ui("需经坡道或阶梯接近") : terrain === 'wall' || !traversable ? ui("地面不可通行") : ''}</span></div>
    <p>${terrainDescription(terrain, actor,field.spatialRulesVersion===2,field)}</p>
    ${zones.map(z => '<p class="field-effect-detail">' + esc(zoneDetail(z)) + '</p>').join('')}
    ${works.map(u => '<p class="field-effect-detail">' + esc(u.name) + ui("的工事 · ") + (entrenched(u) ? ui("据守中") : ui("空置，原单位回到此处可据守")) + '</p>').join('')}
    ${field.spatialRulesVersion===2?`<details data-detail-id="height-rules"><summary>${ui("高度规则")}</summary><p>`+ui(HEIGHT_RULES)+'</p></details>':''}
    ${structure ? `<p><b>${ui(structureDisplayName(field, cell))} L${structure.level}</b> · ${ui('耐久')} ${displayNumber(structure.hp)}/${displayNumber(structure.hpMax)}${structure.top && structure.hp > 0 ? ui(" · 可登城防平台") : ''}${structure.kind === 'fortification' ? ui(" · 全向防护") : structure.facing ? ui(" · 朝向 ") + ui({north:'北',south:'南',east:'东',west:'西'}[structure.facing]) : ''}</p>` : ''}
    ${field.overlays?.[cell]?.length ? '<p>' + field.overlays[cell]!.map(o => o === 'road' ? ui('道路') : ui("瓦砾：基础2移动；慢速单位花费整轮基础移动力可前进一步") + (field.spatialRulesVersion === 2 ? ui("；地面单位抵御一格以外的远射时防御+1") : '')).join(' · ') + '</p>' : ''}
    <div class="structure-actions">${structureActions}
    ${structure?.kind === 'gate' && actor && selection.canControl ? `<button data-action="grid-gate" data-actor="${esc(actor.id)}" data-cell="${cell}" ${gateReason ? 'disabled' : ''} title="${esc(battleReason(gateReason ?? '消耗主行动'))}">${structure.gateState === 'open' ? ui("关闭城门") : ui("打开城门")}</button>` : ''}
    ${actor && selection.canControl && (!climbReason || structure?.top && structure.hp > 0) ? `<button data-action="grid-climb" data-actor="${esc(actor.id)}" data-cell="${cell}" ${climbReason ? 'disabled' : ''} title="${esc(climbReason ? battleReason(climbReason) : ui("消耗主行动和{cost}移动", { cost: battle.climbMovementCost(actor.id) }))}">${ui(isElevated(actor) ? '下到地面' : '登城')}</button>` : ''}</div>
    ${!battle.cellVisible('ally', cell) ? `<p class="grid-reason">${ui("此格尚未观测；路线只考虑已知占位，实际移动可能遇敌受阻。")}</p>` : ''}
    ${field.objective.kind !== 'annihilation' && field.objective.cell === cell ? `<div class="objective-detail"><b>${ui("任务目标")}</b><div class="objective-rule">` + objectiveDetails(battle) + '</div></div>' : ''}
    ${occupants.length ? '<div class="inspector-units">' + occupants.map((u) => `<button data-action="grid-inspect-unit" data-unit="${esc(u.id)}" class="${u.side}">${esc(tacticalName(battle,u)!)} · ${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}${ui(u.scale === 'hero' ? '生命' : isVehicleBody(u.body) ? '辆' : u.platform?.kind === 'animal' ? '匹' : '人')}${isAirborne(u) ? ui(" · 空中") : isElevated(u) ? ui(" · 墙顶") : ''}${defenseLayerLabels(u, ui).map((label) => ' · ' + esc(label)).join('')}</button>`).join('') + '</div>' : ''}
  </div>`;
}

function actionPreview(battle: SmallBattle, preview: ActionPreview | undefined, option: ActionOption | undefined, targetId?: string): string {
  const target = targetId ? battle.visibleCombatants('ally').find((u) => u.id === targetId) : undefined;
  const unit = preview?.damageModel==='member-health'||target?.scale === 'hero' ? '生命' : '人';
  const p = preview;
  const primary = p?.moraleAfter !== undefined
    ? ui('有效士气 {before} → {after}', { before: displayNumber(p.moraleBefore), after: displayNumber(p.moraleAfter) }) + '<div>'
      + ui(p.rallyChance !== undefined ? '基础重整成功率{chance}%' : '惊退风险{chance}%', { chance: Math.round((p.rallyChance ?? p.breakChance ?? 0) * 100) }) + '</div>'
    : p?.healing !== undefined ? ui(target?.scale === 'hero' || target && hasMemberHealth(target) ? '预计恢复 {amount}生命' : '预计恢复 {amount}名可救伤兵', { amount: displayNumber(p.healing) })
    : p?.expectedDamage !== undefined ? `<div class="preview-numbers"><span>${ui("至少命中一次")}<b>${hitChanceText(p)}</b></span><span>${ui("命中后伤害")}<b>${hitDamageText(p)}<small>${ui(unit)}</small></b></span></div>`
    : ui("查看目标和效果后确认");
  // 主区只在打不穿时提醒；穿透与防护的数字放进伤害详情。
  const resistance = p?.penetrationFactor === 0 ? '<div class="penetration-preview grid-reason">' + (p.additionalChannels?.length ? ui("主通道无法穿透") : ui("无法穿透，不造成伤害")) + '</div>' : '';
  const resistanceDetail = p?.penetrationFactor ? '<p>' + ui('{channel}穿透 {penetration} 对防护 {resistance}，保留{factor}%', {
    channel: p.channel ? ui({ kinetic: '物理', thermal: '热能', arcane: '魔法' }[p.channel]) : '',
    penetration: displayNumber(p.penetration), resistance: displayNumber(p.resistance), factor: Math.round(p.penetrationFactor * 100),
  }) + (p.shieldFactor !== undefined && p.shieldFactor < 1 ? ui('，盾牌掩护减伤{factor}%', { factor: Math.round((1-p.shieldFactor)*100) }) : '') + '</p>' : '';
  const cost = option?.preview?.resource;
  // V15 编队齐用按件数：对所选目标本次实际消耗的件数（英雄与旧规则为 1 件）。
  const actor = battle.active, item = option?.kind === 'ability' && actor ? actor.abilities.find((a) => a.id === option.id && a.itemSourceId) : undefined;
  const itemCost = item && actor ? battle.itemUse(actor, item, target ?? (item.target === 'self' ? actor : undefined)).ability.cost?.amount : undefined;
  return `<div class="action-preview" aria-live="polite">${target ? '<div class="preview-target">' + esc(tacticalName(battle,target)!) + ' · ' + strengthDescription(target, ui) + '</div>'+(target.formation?.health?.some(g => g.hp < (target.formation?.memberHp ?? 0)) ? memberHealthPanel(target) : '') : ''}${primary}${resistance}${participationText(p) ? `<p class="sub">${participationText(p)}</p>` : ''}
    ${p?.effects?.length ? '<div class="preview-effects">' + p.effects.map(effect => esc(battleReason(effect))).join(ui('；')) + '</div>' : ''}
    ${p?.areaTargets?.length ? '<div class="area-preview">' + ui("实际波及：{targets}", { targets: p.areaTargets.map(esc).join(ui('、')) }) + (p.areaPreviews?.length ? '<div>' + p.areaPreviews.map((hit) => { const affected = battle.visibleCombatants('ally').find((u) => u.id === hit.targetId); return affected ? '<div>' + ui("{name} · 至少命中一次{chance} · 命中后伤害{damage}{unit}", { name: esc(battleUnitName(affected)), chance: hitChanceText(hit), damage: hitDamageText(hit), unit: ui(affected.scale === 'hero' || hasMemberHealth(affected) ? '生命' : '人') }) + '</div>' : ''; }).join('') + '</div>' : '') + '</div>' : ''}
    ${p?.onHit ? '<div>' + esc(battleReason(p.onHit)) + '</div>' : ''}
    <div class="preview-cost">${ui("主行动1")}${cost ? item ? ui(" · 道具 本次{used}件，剩余{available}件", { used: displayNumber(itemCost ?? cost.cost), available: displayNumber(cost.available) }) : ' · ' + esc(cost.name === 'SP' ? ui('战技点') : ui(cost.name)) + ' ' + displayNumber(cost.cost) + '/' + displayNumber(cost.available) : ''}${p?.movementCost ? ui(" · 另用移动{cost}", { cost: displayNumber(p.movementCost) }) + (p.lands ? ui("，先降落接敌") : '') : ''}</div>
    ${p?.fallDamage !== undefined ? `<div>${p.fallChance !== undefined && p.fallChance < 1 ? '迫降概率' + Math.round(p.fallChance * 100) + '%' : '将迫降'}，额外坠落损失至多${displayNumber(p.fallDamage)}${p.forcedExit ? ' · 已知范围无落点，预计撤出' : p.landingCell !== undefined ? ' · 预计落点' + cellLabel(battle.battlefield!, p.landingCell) : ''}${ui("；未发现占位可能改变落点")}</div>` : ''}
    ${p?.expectedDamage !== undefined ? `<details data-detail-id="grid-calculation"><summary>${ui("伤害详情")}</summary><p>${p.weaponName ? ui("使用{weapon}。", { weapon: esc(p.weaponName) }) : ''}${hitDamageDetails(p, ui(unit))}</p>${resistanceDetail}${participationText(p,true)?'<p>'+esc(participationText(p,true))+'</p>':''}${p.attackScore !== undefined ? '<p>' + ui("攻击合计{attack}，防御合计{defense}。", { attack: displayNumber(p.attackScore), defense: displayNumber(p.defenseScore) }) + '</p><p>' + ui("攻击修正：") + esc(modifierText(p.attackModifiers)) + '</p><p>' + ui("防御修正：") + esc(modifierText(p.defenseModifiers)) + '</p>' : ''}</details>` : ''}
  </div>`;
}

function mapKey(hasRetreatEdges: boolean): string {
  return `<details class="map-key" data-detail-id="map-key"><summary>${ui("图例")}</summary><div class="map-key-body">${([
  ['grass', '开阔地'], ['forest', '森林'], ['hill', '山地'], ['rough', '崎岖地'], ['rock', '岩壁 / 巨石'], ['swamp', '沼泽'], ['shallow', '浅水'], ['deep', '深水'],
  ['paving', '街道'], ['road', '道路'], ['roof', '建筑'], ['wall', '城墙 / 塔楼'], ['gate', '城门 / 门'], ['trench', '工事'], ['cover', '掩体'], ['bridge', '桥梁'], ['rubble', '瓦砾'],
  ['zone', '占领区'], ['reach', '可到达'], ['range', '射程'], ['target', '可选目标'], ['fog', '未观测'],
] as const).map(([key, text]) => `<span><i class="key key-${key}"></i>${ui(text)}</span>`).join('')}<span><i class="key key-exit">︾</i>${ui(hasRetreatEdges ? "撤离方向：以本场边缘标记为准" : "边缘箭头：撤出战斗的方向；出口：护送任务的目的地")}</span><span><i class="key key-token-hero"></i>${ui("人物")}</span><span><i class="key key-token-company"></i>${ui("编队")}</span><span><i class="key key-last-seen">?</i>${ui("敌军最后目击")}</span></div></details>`;
}

interface MapPiece { unit: Combatant; mount?: Combatant }

/** 只合并当前格内可见的骑手和专属生物坐骑。检查格子与选攻击目标仍用真实单位。 */
function mapPieces(occupants: Combatant[]): MapPiece[] {
  const pieces = new Map<string, MapPiece>(occupants.map(unit => [unit.id, { unit }]));
  for (const piece of pieces.values()) {
    const ride = piece.unit.ride;
    if (ride?.mode !== 'mount' || ride.stranded || piece.unit.hp <= 0) continue;
    const mount = pieces.get(ride.platformId)?.unit;
    if (mount?.platform?.kind === 'animal' && mount.hp > 0) {
      piece.mount = mount;
      pieces.delete(mount.id);
    }
  }
  return [...pieces.values()];
}

/** 棋子：阵营色底 + 兵种符号 + 名称 + 实际生命/人数数值。数值始终显示，颜色随剩余比例变化。 */
function gridPiece(battle: SmallBattle, { unit: u, mount }: MapPiece, selectedId: string | undefined, aiUnitIds: ReadonlySet<string>): string {
  const isActor = u.id === selectedId || !!mount && mount.id === selectedId;
  const ai = aiUnitIds.has(u.id) || !!mount && aiUnitIds.has(mount.id);
  const displayName = battleUnitName(u), name = [...displayName], ratio = u.base.hpMax > 0 ? Math.max(0, Math.min(1, u.hp / u.base.hpMax)) : 0;
  const health = ratio >= .6 ? 'hp-high' : ratio >= .3 ? 'hp-mid' : 'hp-low';
  const side = u.side === 'ally' || u.side === 'enemy' ? u.side : 'neutral';
  const badges = [ai ? 'AI' : '', isAirborne(u) ? '空' : isElevated(u) ? '顶' : '', u.suppression ? '压' : '', battle.overwatch.has(u.id) ? '警' : ''].filter(Boolean);
  const status = [ai ? 'AI托管' : '', isAirborne(u) ? '空中' : isElevated(u) ? '墙顶' : '', u.suppression ? '受压' : '', battle.overwatch.has(u.id) ? '警戒' : ''].filter(Boolean).map(value => ui(value)).join(' ');
  return `<span class="grid-piece ${side} ${u.scale === 'hero' ? 'hero' : 'company'} ${health}${u.status !== 'ready' ? ' status-' + u.status : ''}${isActor ? ' actor' : ''}${isAirborne(u) ? ' airborne' : ''}">`
    + `<span class="grid-token">${mount ? unitIcon('cavalry') : unitSymbol(u)}${badges.length ? '<span class="grid-badges">' + badges.map(b => '<i' + (b === '空' ? ' class="flight-badge"' : '') + '>' + ui(b) + '</i>').join('') + '</span>' : ''}</span>`
    + `<span class="grid-piece-name" title="${esc(displayName)}"><span>${esc(name.slice(0, -2).join(''))}</span><span>${esc(name.slice(-2).join(''))}</span></span>`
    + `<span class="grid-hp"><span class="grid-affiliation">${ui(u.side === 'ally' ? '我' : u.side === 'enemy' ? '敌' : '三')}</span><b>${displayNumber(u.hp)}</b>/${displayNumber(u.base.hpMax)}${status ? '<span class="grid-status"> ' + status + '</span>' : ''}</span></span>`;
}

/** 面板算好的AI托管状态：哪些我方单位轮到时交给AI，以及「除主控」和全自动开关。 */
export interface TacticalAutomation { aiUnitIds: ReadonlySet<string>; allAllies: boolean; fullAuto: boolean }
const MANUAL: TacticalAutomation = { aiUnitIds: new Set(), allAllies: false, fullAuto: false };

function tacticalName(battle: SmallBattle, unit?: Combatant): string | undefined {
  if (unit) return [battleUnitName(unit), ui(battle.platforms.role(unit) ?? '')].filter(Boolean).join(' · ');
}
export function rideControls(battle: SmallBattle, actor?: Combatant): string {
  if (!actor || actor.side !== 'ally') return '';
  const slot = battle.turnOrder[battle.turnIndex];
  const owner = battle.isTurnOf(actor.id) && slot ? battle.byId(slot) : undefined;
  const choices = battle.platforms.options(actor);
  const carrier = owner && battle.platforms.carrier(owner);
  if (!choices.length && !carrier && !actor.platform) return '';
  const title = carrier?.name ?? (actor.platform ? actor.name : ui('装载与编队'));
  const platform = carrier ?? (actor.platform ? actor : undefined);
  const capacity = platform ? (platform.seats ?? 1) * unitCount(platform) : 0;
  const aboard = platform ? battle.combatants.filter(u => u.hp > 0 && !u.ride?.stranded && u.ride?.platformId === platform.id)
    .reduce((count,u) => count+unitCount(u),0) : 0;
  const rows = choices.map(option => {
    const target = battle.byId(option.id);
    const name = option.kind === 'leave' ? carrier?.name ?? target.name : target.name;
    const amount = option.kind === 'merge' ? actor.hp + target.hp : option.maxCount;
    const detail = option.kind === 'merge' ? ui("合并后 {count} 人 · 结束行动", { count: amount ?? 0 })
      : option.kind === 'board' ? ui("可装载 {count} 人", { count: amount ?? 0 }) : option.kind === 'leave' ? ui("可离开 {count} 人", { count: amount ?? 0 }) : ui('接手本次行动');
    const count = (option.maxCount ?? 0) > 1 ? `<label class="transport-count">${ui("人数")}<input data-ride-count type="number" min="1" max="${option.maxCount}" value="${option.maxCount}"></label>` : '';
    const label = option.kind === 'select' ? ui('切换') : ui(option.label);
    return `<div class="transport-row"><div class="transport-name"><b>${esc(name)}</b><small>${esc(detail)}</small></div>${count}<button data-action="small-platform" data-actor="${esc(actor.id)}" data-kind="${option.kind}" data-id="${esc(option.id)}">${esc(label)}</button></div>`;
  }).join('');
  const seats = platform ? `<span>${ui("乘员")} ${aboard} / ${capacity}</span>` : '';
  return `<section class="transport-panel"><header><strong>${esc(title)}</strong>${seats}</header>${rows}</section>`;
}
export function renderTacticalBattle(battle: SmallBattle, view: TacticalView, automation: TacticalAutomation = MANUAL, query?: TacticalQuerySource): string {
  return withBattleReportQueries(() => battle.withReadOnlyQueries(() => renderTacticalContent(battle, view, automation, query)));
}
function renderTacticalContent(battle: SmallBattle, view: TacticalView, automation: TacticalAutomation, query?: TacticalQuerySource): string {
  const read = <T>(key: string, get: () => T): T => query instanceof TacticalQueryCache ? query.read(battle, key, get) : get();
  const field = battle.battlefield!, s = tacticalSelection(battle, view, query);
  const { visible, actor, options, option, target, canControl } = s;
  const targetMismatch = view.targetId !== undefined && !!option?.targets?.length && !target;
  const targetReason = targetMismatch ? ui("所选目标不适用于此行动，请重新选择目标") : target?.reason;
  const active = battle.active?.side === 'ally' ? battle.active : visible.find((u) => u.id === battle.active?.id), over = battle.isOver();
  const activeLabel = (active && battleUnitName(active)) ?? (battle.active?.side === 'enemy' ? ui("尚未发现的敌方单位") : ui("未定位单位"));
  const autoToggle = `<label class="fixed-auto" title="${ui("敌我全部交给AI连续推进，取消勾选即暂停")}"><input type="checkbox" data-role="full-auto-battle" ${automation.fullAuto ? 'checked' : ''} ${over ? 'disabled' : ''}>${ui("全自动")}</label>`;
  const actorAi = !!actor && automation.aiUnitIds.has(actor.id);
  // 此单位可单独设置（包括主控）；除主控保留主控手动；全自动含主控连续推进。
  const aiTakeover = `<div class="ai-takeover" role="group" aria-label="${ui("AI托管")}"><span>${ui("AI托管")}</span>`
    + `<label title="${actor ? esc(actor.name) + ui("之后每次轮到都由AI行动，取消勾选即收回手动") : ui("没有可托管的我方单位")}"><input type="checkbox" data-role="ally-ai" data-id="${esc(actor?.id ?? '')}" ${actorAi ? 'checked' : ''} ${actor && !over ? '' : 'disabled'}>${ui("此单位")}</label>`
    + `<label title="${ui("主控保持手动，其余我方单位由AI行动，之后的战斗沿用；勾选或取消会清除单位的单独设置")}"><input type="checkbox" data-role="auto-turn" ${automation.allAllies ? 'checked' : ''} ${over ? 'disabled' : ''}>${ui("除主控")}</label>`
    + autoToggle + `</div>`;
  const events = read('events', () => over ? battle.log : battle.visibleLog('ally'));
  const special = view.mode.startsWith('flight:') || view.mode === 'retreat' || view.mode === 'suppress';
  const mode = special || view.mode === 'move' || view.mode === 'guard' ? view.mode : option?.id ?? 'weapon';
  const suppressCandidates = actor ? suppressionTargets(battle, actor, visible) : [];
  const firstLegalSuppression = actor && suppressCandidates.find(unit => !battle.suppressReason(actor.id, unit.id));
  const suppressTarget = suppressCandidates.find(unit => unit.id === (view.targetId ?? target?.targetId))
    ?? firstLegalSuppression ?? suppressCandidates[0];
  const suppressReason = actor && battle.suppressReason(actor.id, suppressTarget?.id);
  const activeTargetId = mode === 'suppress' ? suppressTarget?.id : target?.targetId;
  const specialReason = actor
    ? mode === 'retreat' ? s.allOptions.find(o=>o.id==='retreat')?.reason
      : mode === 'suppress' ? suppressReason
      : special ? battle.flightReason(actor.id,mode==='flight:takeoff') : undefined
    : ui("没有可用单位");
  const specialDetail = !special ? ''
    : mode === 'retreat' ? ui("撤出本场战斗，消耗主行动1。确认后该单位不再参战。")
    : mode === 'suppress' ? ui("主行动1 · 战技点1。不造成伤害；目标命中−2，不能反应、固守或冲锋，持续2次行动。")
    : '消耗移动1；' + (actor ? battle.flightRisks(actor.id,mode==='flight:takeoff').join('；') || ui("已知敌军没有可触发的起落反应。") : '');
  const movement = actor && view.cell !== undefined ? read(`path:${actor.id}:${view.cell}`, () => tacticalMovementPreview(battle, actor.id, view.cell!)) : undefined;
  const paths = new Set(movement?.path?.cells ?? []);
  const reachable = canControl && actor && mode === 'move' ? read('reachable:' + actor.id, () => new Set(battle.reachableCells(actor.id).map(p => p.cells.at(-1)!))) : new Set<number>();
  if (canControl && actor && mode === 'move') for (const cell of neighbors(field, actor.pos!)) if (!battle.climbReason(actor.id, cell)) reachable.add(cell);
  const targets = new Set(canControl && actor
    ? mode === 'suppress' ? suppressCandidates.filter(unit => !battle.suppressReason(actor.id, unit.id)).map(unit => unit.id)
      : mode !== 'move' && mode !== 'guard' && !special ? option?.targets?.filter((t) => t.enabled).map((t) => t.targetId) : []
    : []);
  const area = new Set(!special && mode !== 'move' && mode !== 'guard' ? target?.preview?.areaTargetIds ?? [] : []);
  const range = !special && mode !== 'move' && mode !== 'guard' ? option?.range : undefined;
  const trace = traceLocations(battle);
  const actionReady = canControl && !!option?.enabled && (!option.targets?.length || !!target?.enabled);
  const executeReady = special ? canControl && !specialReason : mode === 'move' ? canControl && !!movement?.path && movement.path.cost > 0 : mode !== 'guard' && actionReady;
  // 每次渲染只算一遍的查询：占位、可见格、持续区域。避免逐格重复扫描全体单位与视线。
  const occupantsAt = new Map<number, Combatant[]>();
  for (const u of visible) if (u.pos !== undefined) { const list = occupantsAt.get(u.pos); if (list) list.push(u); else occupantsAt.set(u.pos, [u]); }
  const seen = read('seen', () => battle.visibleCells('ally'));
  const searched = new Set(battle.searchedCells('ally'));
  // 我方共享敌情：此刻看不见的敌军最后被看见的格子，以及近几轮遭到未定位攻击的位置。
  const intel = read('intel', () => over ? { traces: [], clues: [] } : battle.enemyIntel('ally', visible));
  const lastSeen = new Map<number, typeof intel.traces>();
  for (const trace of intel.traces) if (trace.cell !== undefined) lastSeen.set(trace.cell, [...(lastSeen.get(trace.cell) ?? []), trace]);
  const ago = (round: number) => battle.round === round ? ui("本轮") : ui("{rounds}轮前", { rounds: battle.round - round });
  const liveZones = visibleBattleZones(battle.observationContext(), 'ally');
  const liveWorks = fieldWorks(visible);
  const goalCell = field.objective.kind !== 'annihilation' ? field.objective.cell : undefined;
  const inspectedMark=field.landmarks?.find(m=>m.cells.includes(view.inspectedCell??-1));
  const controlCells = new Set(field.objective.kind === 'control' ? field.objective.cells ?? [field.objective.cell] : []);
  const cells = field.tiles.map((terrain, cell) => {
    const occupants = occupantsAt.get(cell) ?? [];
    const pieces = occupants.length ? mapPieces(occupants) : [];
    const distance = actor?.pos !== undefined ? gridDistance(field, actor.pos, cell) : Infinity;
    const inRange = !!actor && range && (range.metric === 'global' || range.metric === 'self' ? range.metric === 'global' || cell === actor.pos : distance >= range.min && distance <= range.max);
    const structure = structureAt(field, cell), inspected = view.inspectedCell === cell, landmark = ui(landmarkAt(field, cell) ?? '');
    const isTargeted = (activeTargetId === 'cell:' + cell || occupants.some((u) => u.id === activeTargetId)) && mode !== 'move' && mode !== 'guard' && mode !== 'retreat' && !mode.startsWith('flight:');
    const confirmReady = canControl && view.confirmCell === cell && (
      mode === 'move' ? view.cell === cell && !!movement?.path && movement.path.cost > 0
        : mode === 'suppress' ? !specialReason && !!suppressTarget && occupants.filter(u => targets.has(u.id)).length === 1 && occupants.some(u => u.id === suppressTarget.id)
        : !special && mode !== 'guard' && actionReady && (target?.targetId === 'cell:' + cell || (occupants.filter(u => targets.has(u.id)).length === 1 && occupants.some(u => u.id === target?.targetId)))
    );
    const flags = [terrain, searched.has(cell) ? 'recently-searched' : '', structure?.hp ? 'structure-' + structure.kind + (structure.kind === 'gate' ? ' gate-' + structure.gateState : '') : '', ...(field.overlays?.[cell] ?? []).map(o => 'overlay-' + o), controlCells.has(cell) ? 'control-region' : '', trace?.cells.includes(cell) ? 'trace-cell' : '', !seen[cell] ? 'unobserved' : '', reachable.has(cell) ? 'reachable' : '', paths.has(cell) ? 'path' : '',
      occupants.some((u) => u.id === actor?.id) ? 'selected' : '', inspected ? 'inspected' : '',inspectedMark?.cells.includes(cell)?'landmark-focus':'',
      goalCell === cell ? 'objective' : '', inRange ? 'in-range' : '', (targets.has('cell:'+cell) || occupants.some((u) => targets.has(u.id))) ? 'legal-target' + (occupants.some((u) => targets.has(u.id) && u.side === 'ally') ? ' legal-ally' : '') : '',
      isTargeted ? 'targeted' : '', confirmReady ? 'confirm-ready' : '', occupants.some((u) => area.has(u.id)) ? 'area-hit' : '', pieces.length > 1 ? 'stacked' : ''].filter(Boolean).join(' ');
    const zones = liveZones.filter(z => (z.side === 'ally' || seen[cell]) && Math.abs(z.x - cell % field.width) + Math.abs(z.y - Math.floor(cell / field.width)) <= z.radius);
    const works = liveWorks.filter(u => u.entrenchedAt === cell && (u.side === 'ally' || seen[cell]));
    const effectLabels = [...(works.length ? [worksLabelShort(works)] : []), ...new Set(zones.map(zoneLabel))];
    const effectText = occupants.length ? (works.length ? '工事' : effectLabels[0]?.split(' ')[0] ?? '')
      + (effectLabels.length > 1 ? ' +' + (effectLabels.length - 1) : '') : effectLabels.join('·');
    const ghosts = lastSeen.get(cell) ?? [];
    const ghostText = ghosts.map((t) => ui("最后目击敌方{name}（{time}）", { name: t.name, time: ago(t.round) })).join('、');
    const label = (goalCell === cell ? field.objective.kind === 'escape' ? '护送撤离点 ' : '夺点目标 ' : controlCells.has(cell) ? '占领区域 ' : '') + effectLabels.join('、')+' '+cellLabel(field, cell) + ' ' + (landmark ?? '') + ' ' + terrainName(field, cell, ui) + ' '+heightDescription(field,cell,ui)+' ' + pieces.map(({unit: u}) => ui(u.side === 'ally' ? '我方' : u.side === 'enemy' ? '敌方' : '第三方') + u.name).join('、') + (ghostText ? ' ' + ghostText : '');
    // 地形与结构由底图表达；格内只放单位、状态与被查看格的名称。高度0为默认地表，只标注抬高的格子。
    const height = field.spatialRulesVersion === 2 ? surfaceHeightAt(field, cell) : 0;
    const terrainLabel = inspected && !occupants.length;
    const inner = fieldEffectMarks(zones, works) + (searched.has(cell) ? '<span class="grid-search-mark" aria-hidden="true"></span>' : '')
      + (height ? '<span class="grid-height" aria-hidden="true">' + ui("高{height}", { height: height }) + '</span>' : '') + (landmark ? '<span class="grid-landmark" aria-hidden="true">◇</span>' : '') + (goalCell === cell ? '<span class="grid-goal" aria-hidden="true">' + ui(field.objective.kind === 'escape' ? '出口' : '旗') + '</span>' : '')
      + pieces.map(piece => gridPiece(battle, piece, actor?.id, automation.aiUnitIds)).join('')
      + (pieces.length > 1 ? '<span class="grid-stack-count">' + ui("{count}队", { count: pieces.length }) + '</span>' : '')
      + (ghosts.length ? `<span class="grid-last-seen${occupants.length ? ' raised' : ''}" aria-hidden="true" title="${esc(ghostText)}">?${ghosts.length > 1 ? ghosts.length : ''}<small>${esc(ago(Math.max(...ghosts.map((t) => t.round))))}</small></span>` : '')
      + (structure?.hp && !terrainLabel && (structure.hp < structure.hpMax || inspected) ? `<span class="structure-hp${occupants.length || zones.length ? ' raised' : ''}" aria-hidden="true">${displayNumber(structure.hp)}/${displayNumber(structure.hpMax)}</span>` : '')
      + (effectLabels.length ? '<span class="grid-zone' + (occupants.length ? ' occupied' : '') + '" title="' + esc(effectLabels.join('、')) + '">' + esc(effectText) + '</span>' : '')
      + (terrainLabel ? '<span class="grid-terrain">' + (structure ? ui(structureDisplayName(field, cell)) + (structure.hp ? ' L' + structure.level + ' · ' + displayNumber(structure.hp) + '/' + displayNumber(structure.hpMax) : ui("·残骸")) : ui(field.generation?.scene === 'interior' && terrain === 'street' ? '室内地面' : terrainNames[terrain])) + '</span>' : '');
    const attrs = `class="grid-cell ${flags}" data-action="grid-cell" data-cell="${cell}" data-coordinate="${cellLabel(field, cell)}" data-unit-ids="${esc(JSON.stringify(occupants.map(u => u.id)))}" data-acting="${occupants.some(u => u.id === active?.id)}" data-selected="${occupants.some(u => u.id === actor?.id)}"${pieces.length > 1 ? ` style="--stack:${pieces.length}" title="${esc(pieces.map(p => p.unit.name).join(' / '))}"` : ''} aria-label="${esc(label)}" aria-pressed="${inspected}"`;
    // 内容签名：点选只改动少数格，其余格在打补丁时整格跳过。
    return `<button ${attrs} data-static="c${signature(attrs + inner)}">${inner}</button>`;
  }).join('');
  const zoom = view.zoom ?? 'fit', scale = mapScale(view.mapScale), zoomLabel = ui(MAP_ZOOM_LABELS[zoom]) + (scale === 1 ? '' : ' ' + Math.round(scale * 100) + '%');
  const rulers = `<div class="grid-ruler-x" aria-hidden="true"><span class="grid-ruler-corner"></span>${Array.from({ length: field.width }, (_, x) => '<span>' + gridColumnLabel(x) + '</span>').join('')}</div>`;
  const rows = `<div class="grid-ruler-y" aria-hidden="true">${Array.from({ length: field.height }, (_, y) => '<span>' + (y + 1) + '</span>').join('')}</div>`;
  const concealment = actor && concealmentLabel(battle.observationContext(), actor);
  const pressure = actor && moraleLabel({ ...battle.observationContext(), units: visible }, actor, battle.traitRegistry, 25, ui);
  const mission = field.objective, markedCells = landmarkCells(field);
  const enemyEscort = mission.kind === 'escape' && battle.combatants.find((u) => u.id === mission.unitId)?.side === 'enemy';
  const goal = mission.kind === 'annihilation' ? ui(SCENE_NAMES[field.generation?.scene ?? 'field']) + ' · ' + ui('歼灭战')
    : ui(mission.kind === 'control' ? !mission.attackingSide ? '争夺中立据点 ' : mission.attackingSide === 'enemy' ? '防守据点 ' : '攻占据点 ' : enemyEscort ? '拦截于' : '护送至') + cellLabel(field, mission.cell);
  const skill = options.find((o) => o.id === view.mode && o.kind === 'ability') ?? options.find((o) => o.kind === 'ability' && o.enabled) ?? options.find((o) => o.kind === 'ability');
  const weapon = options.find((o) => o.id === view.mode && ['weapon', 'charge'].includes(o.kind)) ?? (s.preferred || options.find((o) => o.kind === 'weapon' && o.enabled)) ?? options.find((o) => o.id === 'weapon');
  const moveAction = movement?.climb ? 'grid-climb' : 'grid-move', moveLabel = ui(movement?.climb ? isElevated(actor!) ? '下到地面' : '登城' : '移动');
  const moveCost = movement?.path ? ui('花费{cost}移动 · {action}', { cost: displayNumber(movement.path.cost), action: ui(movement.climb ? '消耗主行动' : '保留主行动') }) : '';
  const executeCommand = `<button class="primary" data-action="${mode === 'move' ? moveAction : 'grid-execute'}" data-cell="${view.cell ?? ''}" data-actor="${esc(actor?.id ?? '')}" data-mode="${esc(special ? mode : option?.id ?? 'weapon')}" data-target="${esc(activeTargetId ?? '')}" ${executeReady ? '' : 'disabled'} title="${ui(mode === 'guard' ? '请在守备面板选择固守或警戒' : mode === 'move' ? '执行已预览的移动' : '执行已预览的攻击或技能')}">${mode === 'move' ? ui('执行{action}', { action: moveLabel }) : ui("执行命令")}</button>`;
  const targetUnit = visible.find(u => u.id === (activeTargetId ?? view.targetId));
  const preview = target?.preview ?? option?.preview;
  const optionLabel = option && battleOptionLabel(option);
  const commandTitle = special
    ? mode === 'suppress' ? ui('压制') + (suppressTarget ? ' → ' + battleUnitName(suppressTarget) : '')
      : ui(mode === 'retreat' ? '确认撤离' : mode === 'flight:takeoff' ? '确认起飞' : '确认降落')
    : mode === 'move' ? (view.cell === undefined ? ui('选择移动落点') : ui('移动 → {cell}', { cell: cellLabel(field, view.cell) }))
    : mode === 'guard' ? ui('选择固守或警戒')
    : (optionLabel ?? ui('行动')) + (targetUnit ? ' → ' + battleUnitName(targetUnit) : '');
  const commandDetail = special ? specialReason ?? specialDetail : !executeReady ? (!canControl ? ui("当前不可下令") : mode === 'move' ? movement?.reason ?? ui("请选择可达落点") : targetReason ?? option?.reason ?? ui("请在下方选择守备")) : mode === 'move' ? movement?.path ? moveCost : movement?.reason ?? ui("点击可达地块") : preview?.healing !== undefined ? ui("预计恢复{amount}", { amount: displayNumber(preview.healing) }) : preview?.expectedDamage !== undefined ? ui("至少命中一次{chance} · 命中后伤害{damage}{unit} · 主行动1", { chance: hitChanceText(preview), damage: hitDamageText(preview), unit: ui(preview.damageModel==='member-health'||targetUnit?.scale === 'hero' ? '生命' : '人') }) : preview?.resource ? ui('消耗{amount}{resource}', { amount: displayNumber(preview.resource.cost), resource: ui(preview.resource.name) }) : reasonText();
  function reasonText(): string { return canControl ? ui("请查看行动预览") : ui("当前不可下令"); }
  const reason = !canControl ? ui('当前行动者为{unit}，可先查看战场。', { unit: activeLabel }) : battleReason(targetReason ?? option?.reason);
  const movePanel = `<div class="move-preview">${movement ? movement.path ? ui('{action}到{cell} · {cost}，余{remaining}', {
    action: moveLabel, cell: cellLabel(field, view.cell!), cost: moveCost,
    remaining: displayNumber(battle.movementLeft(actor!.id) - movement.path.cost),
  }) : esc(ui(movement.reason ?? '')) : ui("点击蓝边可达格预览移动，再次点击该格或点上方按钮确认。")}
    ${movement?.path && movement.path.cost > 0 ? '<div class="sub">' + (actor && entrenched(actor) && movement.path.cells.at(-1) !== actor.entrenchedAt ? ui("离开工事阵地，工事随之失效；") : '') + (movement.risks.length ? movement.risks.map(risk => esc(ui(risk))).join(ui('；')) : ui("已知敌军没有可触发的移动反应。")) + '</div>' : ''}</div>`;
  const suppressSelect = mode === 'suppress' && actor && suppressCandidates.length
    ? `<label>${ui("目标")}<select data-role="grid-target">${suppressCandidates.map(unit => {
      const reason = battle.suppressReason(actor.id, unit.id);
      return `<option value="${esc(unit.id)}" ${unit.id === suppressTarget?.id ? 'selected' : ''}>${esc(tacticalName(battle, unit) ?? unit.name)}${reason ? ' · ' + esc(battleReason(reason)) : ''}</option>`;
    }).join('')}</select></label>` : '';
  return `<section class="tactical-workspace" data-ended="${over}" data-map-zoom="${zoom}" data-map-scale="${scale}" style="--map-scale:${scale}">
    <div class="tactical-heading"><div><span class="sub">${ui("战术交战")}${battle.fieldTags.includes('night') ? ui(" · 夜间") : ''}${over ? '' : ' · <span class="turn-indicator"' + (active && active.pos !== undefined ? ' data-current-unit="' + esc(active.id) + '" data-current-position="' + active.pos + '" data-current-coordinate="' + cellLabel(field, active.pos) + '"' : '') + `>${ui("当前行动")} <b>` + esc(activeLabel) + '</b></span>'}</span><h2>${goal}</h2>${commandHeaderHtml(battle)}</div><button class="objective-status" ${mission.kind === 'annihilation' ? 'disabled' : 'data-action="grid-cell" data-cell="' + mission.cell + '"'}>${ui("第{round}/{limit}轮", { round: battle.round, limit: field.objective.limit })}${mission.kind === 'control' ? '<small>' + (mission.attackingSide ? '攻方占领 '+battle.controlRounds[mission.attackingSide] : '我方 '+battle.controlRounds.ally+' · 敌方 '+battle.controlRounds.enemy+(battle.combatants.some(u=>u.side==='neutral')?' · 第三方 '+battle.controlRounds.neutral:'')) + '/' + mission.rounds + '</small>' : ''}</button></div>
    ${over ? '<div class="banner">' + ui(battle.winner() === 'ally' ? '任务胜利' : battle.winner() === 'neutral' ? '第三方获胜，我方失败' : battle.winner() === 'enemy' ? '任务失败' : '任务结束：僵持') + '</div>' : ''}
    ${renderBattleHighlights(battle)}
    <div class="tactical-columns"><div class="tactical-map-column">
      <div class="map-toolbar"><span class="map-legend">${ui(mode === 'move' ? '蓝底可达 · 再次点击已选格确认' : mode === 'guard' ? '选择固守或警戒' : '浅蓝射程 · 再次点击已选目标执行')}</span><div class="map-tools">${mapKey(!!field.retreatEdges)}<button data-action="grid-zoom" aria-label="${ui('切换地图缩放，当前{zoom}', { zoom: zoomLabel })}">${ui("缩放 ·")} ${zoomLabel}</button><button data-action="grid-overview">${ui("全貌")}</button><button data-action="grid-focus">${ui("定位我方")}</button></div></div>
      ${field.landmarks?.length ? '<div class="map-landmark">' + field.landmarks.map(m => '<button data-action="grid-cell" data-cell="'+m.cells[0]+'">◇ '+esc(ui(m.label))+'</button>').join(' · ') + '</div>' : markedCells.length && landmarkAt(field, markedCells[0]!) ? '<div class="map-landmark"><button data-action="grid-cell" data-cell="'+markedCells[0]+'">◇ ' + esc(ui(landmarkAt(field, markedCells[0]!)!)) + '</button></div>' : ''}
      ${field.scene ? '<details class="map-context"><summary>'+esc(ui(field.scene.archetype ? SCENE_ARCHETYPE_NAMES[field.scene.archetype] : '场景关系')) + ui(' · 上北下南 · 查看布局依据') + '</summary><ul>'+[...field.scene.fulfilled,...layoutNotes(field)].map(text=>'<li>'+esc(sceneNote(text))+'</li>').join('')+'</ul></details>' : ''}
      <div class="grid-camera" tabindex="0" aria-label="${ui("战场地图，滚轮或双指缩放，拖动平移")}"><div class="grid-stage" style="--columns:${field.width};--rows:${field.height}">${rulers}<div class="grid-stage-body">${rows}<div class="grid-board" style="--columns:${field.width}">${terrainLayer(field)}${cells}${traceOverlay(battle)}</div></div></div></div>
      ${searched.size ? '<p class="sub">近3轮已搜索 '+searched.size+'格 · 点状标记为已排查区域，敌情仍受视野限制。</p>' : ''}${intel.traces.length || intel.clues.length ? '<p class="sub intel-memory">敌情记忆：' + [...intel.traces.map((t) => esc(t.name) + ' 最后见于' + (t.cell === undefined ? '' : cellLabel(field, t.cell)) + '（' + ago(t.round) + '）'), ...intel.clues.map((c) => esc(c.victim) + (c.cell === undefined ? '' : '在' + cellLabel(field, c.cell)) + '遭未定位攻击（' + ago(c.round) + '）')].join('；') + ' · 全队共享，位置可能已变。</p>' : ''}${tileInspector(battle, view, s)}${renderRoundFeedback(battle)}
    </div><div class="grid-command">
      <div class="command-finish">${executeCommand}<button data-action="grid-endturn" ${canControl ? '' : 'disabled'}>${ui("结束行动")}</button><button data-action="grid-auto" ${over ? 'disabled' : ''} title="${ui("只让AI完成{unit}的这一次行动，不改变托管设置", { unit: esc(activeLabel) })}">${ui("AI代打本次")}</button>${aiTakeover}</div>
      <div class="command-actor"><span class="sub">${ui(canControl ? '正在指挥' : '我方单位')}${actorAi ? ui(" · AI托管中") : ''}</span><h3>${esc(actor ? battleUnitName(actor) : ui("没有可用单位"))}</h3>${actor ? '<span>' + strengthDescription(actor, ui) + '</span>' : ''}</div>${actor?memberHealthPanel(actor):''}
      ${canControl && actor && battle.hasteAvailable(actor.id) ? `<button data-action="grid-haste" aria-pressed="${battle.hasteSelected.has(actor.id)}">${battle.hasteSelected.has(actor.id) ? ui("取消加速动作选择") : ui("下一次使用加速动作")}</button><small>${ui("可攻击、机动、起落、装填、固守或警戒，技能使用主行动。")}</small>` : ''}
      <div class="sub">${actor ? movementLabel(actor, battle.fieldTags, ui) + ' · ' + ui('精力') + ' ' + approx(actor.resources.SP ?? 0, 1, 'down') + '/' + displayNumber(spCapacity(actor)) : ''}</div><div class="grid-budgets">${canControl && actor ? ui("移动 {left}/{budget} · 主行动 {action} · 加速动作 {haste} · 反应 {reaction}", { left: displayNumber(battle.movementLeft(actor.id)), budget: displayNumber(battle.movementBudget(actor.id)), action: Number(!battle.actedThisTurn.has(actor.id)), haste: Number(battle.hasteAvailable(actor.id)), reaction: Number(!battle.reactionSpent.has(actor.id) && !actor.suppression) }) : ui("待行动 · 可查看装备与行动")}</div>
      <div class="sub mission-summary">${objectiveSummary(battle)}</div>
      ${mission.kind==='annihilation'?`<details data-detail-id="objective-rules"><summary>${ui("任务规则")}</summary><p>`+objectiveDetails(battle)+'</p></details>':''}
      ${canControl && actor ? batchWeapons(actor).filter(w=>!battle.reloadReason(actor.id,weaponModeFor(actor,w))).map(w=>`<button data-action="grid-reload" data-weapon-mode="${esc(weaponModeFor(actor,w))}">${ui('{weapon}装填 · 行动1', { weapon: esc(w.name) })}</button>`).join('') : ''}
      ${actor ? '<div class="actor-status">' + [(battle.reloadCd.get(actor.id) ?? 0) > 0 ? ui("{weapon}装填中", { weapon: tbWeaponShortName(actor.weapon) || ui("主武器") }) : '', actor.sidearm && (battle.reloadCd.get(weaponReloadKey(actor, actor.sidearm)) ?? 0) > 0 ? ui("{weapon}装填中", { weapon: tbWeaponShortName(actor.sidearm) || ui("副武器") }) : '', actor.fatigue ? ui("疲劳{now}/{max}", { now: approx(actor.fatigue, 1, 'down'), max: displayNumber(fatigueLimit(actor)) }) : '', concealment, pressure, isAirborne(actor) ? ui("空中，不能占领地面目标") : '', ...defenseLayerLabels(actor, ui), actor.tacticalPose ? postureLabel(actor, standardConditionMap()) : '', worksLabel(actor) ?? '', ...actor.conditions.filter((c) => c.dur > 0).map((c) => (battle.conditions.get(c.id)?.name ?? ui("持续效果")) + ' ' + (activationControlDuration(c) ?? c.dur + '回合'))].filter(Boolean).map((v) => '<span' + (v === pressure ? ' class="morale-pressure"' : '') + '>' + esc(v!) + '</span>').join('') + '</div>' : ''}
      ${canControl && actor && ['traits-levels-v2','traits-items-v1','traits-items-v2'].includes(battle.rules.traitLevelModel??'') && activeTraitIds(actor).includes('loose-formation') ? looseFormationChoiceHtml(actor, !!actor.looseChoiceLocked || battle.actedThisTurn.has(actor.id) || battle.movedThisTurn.has(actor.id), '正常激活开始、行动前可选一次，保持到下次正常激活。') : ''}
      ${canControl ? rideControls(battle,actor) : ''}
      <div class="command-modes" aria-label="${ui("行动类型")}">${[['move', '移动'], [weapon?.id ?? 'weapon', '攻击'], [skill?.id ?? '', '技能'], ['guard', '守备']].map(([id, label]) => `<button data-action="grid-mode" data-mode="${esc(id!)}" aria-pressed="${mode === id || label === '攻击' && !!option && ['weapon', 'charge'].includes(option.kind) && !special && !['move', 'guard'].includes(mode) || label === '技能' && option?.kind === 'ability' && !special && !['move', 'guard'].includes(mode)}" ${!id ? 'disabled' : ''}>${ui(label!)}</button>`).join('')}
        ${actor && (isAirborne(actor) || hasFlightAbility(actor, battle)) ? `<button data-action="grid-flight" data-actor="${esc(actor.id)}" data-airborne="${!isAirborne(actor)}" aria-pressed="${mode.startsWith('flight:')}" ${!canControl || battle.flightReason(actor.id, !isAirborne(actor)) ? 'disabled' : ''} title="${esc(ui(battle.flightReason(actor.id, !isAirborne(actor)) ?? '消耗移动1'))}">${ui(isAirborne(actor) ? '降落' : '起飞')}</button>` : ''}
        <button data-action="grid-suppress" data-target="${esc(suppressTarget?.id ?? '')}" aria-pressed="${mode === 'suppress'}" ${canControl && firstLegalSuppression ? '' : 'disabled'} title="${esc(ui(actor ? (firstLegalSuppression ? '压制所选目标，消耗主行动1和战技点1' : suppressReason ?? '压制所选目标，消耗主行动1和战技点1') : '没有可用单位'))}">${ui("压制")}</button>
        ${actor ? `<button data-action="loadout-skills" data-id="${esc(actor.id)}" ${battleSkillChangeReason(battle, actor.id) ? 'disabled' : ''}>${ui("技能选择")}</button>` : ''}
        <button data-action="grid-retreat" aria-pressed="${mode === 'retreat'}" ${canControl && actor && s.allOptions.find((o) => o.id === 'retreat')?.enabled ? '' : 'disabled'} title="${esc(ui(s.allOptions.find((o) => o.id === 'retreat')?.reason ?? '从地图边缘撤离，消耗主行动1'))}">${ui("撤离")}</button>
      </div>
      ${special ? `${suppressSelect}<div class="action-preview"><b>${esc(commandTitle)}</b><p class="${specialReason ? 'grid-reason' : ''}">${esc(specialReason ? battleReason(specialReason) : specialDetail)}</p></div>` : mode === 'move' ? movePanel : mode === 'guard' ? `<div class="guard-options"><button data-action="grid-brace" ${canControl && actor && !battle.braceReason(actor.id) ? '' : 'disabled'}>${ui("固守 · 行动1")}</button><p>${esc(battleReason(actor ? battle.braceReason(actor.id) ?? battle.braceDescription(actor.id) : ''))}</p><button data-action="grid-watch" ${canControl && actor && !battle.overwatchReason(actor.id) ? '' : 'disabled'}>${ui("警戒 · 行动1")}</button><p>${esc(battleReason(actor ? battle.overwatchReason(actor.id) ?? battle.overwatchDescription(actor.id) : ''))}</p></div>` : `
        <label>${ui("使用")}<select data-role="grid-mode">${options.filter((o) => option?.kind === 'ability' ? o.kind === 'ability' : ['weapon', 'charge'].includes(o.kind)).map((o) => `<option value="${esc(o.id)}" ${o.id === option?.id ? 'selected' : ''}>${esc(battleOptionLabel(o))}${o.enabled ? '' : ' · ' + ui('暂不可用')}</option>`).join('')}</select></label>
        ${option?.targets?.length ? `<label>${ui("目标")}<select data-role="grid-target">` + (targetMismatch ? '<option value="' + esc(view.targetId!) + '" selected disabled>' + esc(targetUnit?.name ?? ui("所选目标")) + ' · ' + ui("不适用于此行动") + '</option>' : '') + option.targets.map((t) => '<option value="' + esc(t.targetId) + '" ' + (t.targetId === target?.targetId ? 'selected' : '') + '>' + esc(tacticalName(battle,visible.find((u) => u.id === t.targetId)) ?? (t.targetId.startsWith('cell:') ? cellLabel(field,Number(t.targetId.slice(5))) : ui("未定位目标"))) + (t.enabled ? '' : ' · ' + esc(battleReason(t.reason ?? '不可选'))) + '</option>').join('') + '</select></label>' : ''}
        ${target?.rangeDistance !== undefined && target.distance !== undefined && target.rangeDistance > target.distance ? '<p class="aerial-range">' + ui("距离 {distance} + 对空 {air} = 射程距离 {range}", { distance: target.distance, air: target.rangeDistance - target.distance, range: target.rangeDistance }) + '</p>' : ''}
        ${target?.heightReach ? '<p class="aerial-range">' + ui("居高射击：射程 +{range}", { range: target.heightReach }) + '</p>' : ''}
        ${actionPreview(battle, target?.preview ?? option?.preview, option, target?.targetId)}
        ${reason ? '<div class="grid-reason">' + esc(reason) + '</div>' : ''}`}
      <details class="command-more" data-detail-id="grid-more"><summary>${ui("更多操作与单位")}</summary>
        <label>${ui("查看我方单位")}<select data-role="grid-unit">${visible.filter((u) => u.side === 'ally').map((u) => '<option value="' + esc(u.id) + '" ' + (u.id === actor?.id ? 'selected' : '') + '>' + esc(battleUnitName(u)) + (u.id === battle.active?.id ? ui(" · 当前") : '') + '</option>').join('')}</select></label>
        <p>${ui("移动至队友格请先切到「移动」再点该格；濒死单位不占容量，存活敌军仍阻路。")}</p>
        ${actor && (isAirborne(actor) || hasFlightAbility(actor, battle)) ? `<p>${esc(battle.flightReason(actor.id, !isAirborne(actor)) ?? ui("起飞离开接敌可能触发借机；扑击会先降落。"))}</p>` : ''}
        <p class="suppression-description">${ui("主行动1 · 战技点1。不造成伤害；目标命中−2，不能反应、固守或冲锋，持续2次行动。")}</p>${suppressReason ? '<p class="grid-reason">' + esc(ui(suppressReason)) + '</p>' : ''}
        <p>${field.retreatEdges ? ui('本场我方撤离点：{cells}。', { cells: retreatCells(field,'ally').map(p => cellLabel(field,p)).join(ui('、')) }) : ui('我方撤离点：地图最下排标“撤”的格子；敌方从最上排撤离。')}${ui('脱离敌人至少2格并保留主行动后可撤离。')}${esc(ui(s.allOptions.find((o) => o.id === 'retreat')?.reason ?? ''))}</p>
        <p>${ui("地面对空距离 +2，曲射火炮不能对空。居高射程每级 +1，至多 +2。暗区可能有敌军。")}</p>
      </details>

      
    </div></div>
    <div class="grid-mobile-shortcuts"><div class="mobile-command-context"><div class="mobile-command-info"><b>${esc(actor ? battleUnitName(actor) : '')} · ${esc(commandTitle)}</b><small>${esc(battleReason(commandDetail))}</small></div>${autoToggle}</div><div class="mobile-command-buttons"><button data-action="grid-command-focus">${ui("详情")}</button>${executeCommand}<button data-action="grid-mobile-endturn" ${canControl ? '' : 'disabled'}>${ui("结束行动")}</button></div></div>
    <details class="round-events" data-detail-id="grid-events"><summary>${ui('最近事件 · {count}条', { count: events.length })}</summary>${events.slice(-8).map((entry) => '<p>' + esc(battleLogText(entry, battle)) + '</p>').join('')}</details>
  </section>`;
}
