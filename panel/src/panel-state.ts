import { type Combatant, type MassBattle, type Side, type SmallBattle, environmentTags, traitRegistry } from '../../engine/src/index.js';
import { setMoraleLock } from '../../engine/src/morale.js';
import { type BattleDeliveries, type BattleReport, battleIdOf } from './battle-reports.js';
import type { BattleObjectiveMode } from './battle-setup.js';
import { type ChatPreferences, chatPreferences } from './chat-preferences.js';
import type { OrderDrafts } from './formation-orders.js';
import type { InventoryItem } from './inventory-state.js';
import type { LlmEncounterContext } from './llm-context.js';
import type { NarrativeProposal } from './narrative-state.js';
import type { BattleStart, DeletedReport } from './report-history.js';
import { prepareRosterUnit } from './roster-preparation.js';
import type { Suggestion } from './tags.js';
import type { SaveReceipt } from './tavern.js';
import { type UnitDraft, newUnitDraft } from './unit-builder.js';
import { type UnitRecord, materializeUnitRecord } from './unit-state.js';

/** 环境标签 → 显示名（AI 用 <field env="…"/> 声明，面板解析落库，开战时固化进快照） */
export const FIELD_LABELS: Record<string, string> = { plains: '野战', urban: '巷战', siege: '攻城', night: '夜战', forest: '森林', mountain: '山地', sea: '海洋', cosmos: '太空' };

export function fieldLabel(tags: string[]): string {
  return tags.map((t) => FIELD_LABELS[t] ?? t).join('/');
}

/** 兼容现有 UI 命名；持久化权威类型已移到 unit-state.ts。 */
export type RosterUnit = UnitRecord;

export interface AppState extends ChatPreferences {
  encounterContext?: LlmEncounterContext;
  factRevision: number;
  proposals: NarrativeProposal[];
  storySync: boolean;
  reports: BattleReport[];
  reportDeliveries: BattleDeliveries;
  selectedReportId?: string;
  activeBattleStart?: BattleStart;
  deletedReport?: DeletedReport;
  deletedReportIds?: string[];
  era: string;
  mode: 'small' | 'mass';
  mapLayout: 'standard' | 'indoor';
  objectiveMode: BattleObjectiveMode;
  siegeAttacker: 'ally' | 'enemy';
  roster: Combatant[];
  small: SmallBattle | null;
  mass: MassBattle | null;
  idSeq: number;
  /** 持久主控绑定：只赋予满士气锁定，标记供展示。 */
  protagonistId?: string;
  /** 我方主指挥单位 id，独立于主控。 */
  commanderId?: string;
  /** AI 建议待审队列（持久化） */
  pending: Suggestion[];
  /** 最近一次扫描发现的非法标签（仅展示，不入库） */
  lastInvalid: string[];
  /** 已批准/已拒绝过的标签 raw（防重复扫描重复录入；持久化，上限 400 条） */
  processedRaws: string[];
  /** 最近一次成功扫描的时间戳（毫秒）：用于判定面板关闭期间是否有漏扫的生成完毕 */
  lastScanAt: number;
  /** 批准入账的物品清单 */
  inventory: InventoryItem[];
  /** 当前战斗经验是否已入账 */
  xpSettled: boolean;
  simpleBattle?: boolean;
  nonLethal: boolean;
  /** 战场环境标签（AI <field> 声明落库，开战时固化进战斗快照） */
  field: string;
  lighting: 'day' | 'night';
  /** 造怪器表单状态（render 重建 DOM 时回填，防止用户输入丢失） */
  form: UnitDraft;
  /** 造怪器二阶面板是否展开（默认折叠，render 重建时保持） */
  genOpen: boolean;
  /** 单位详情卡展开集合（key = 单位 id），战斗内/编制共用 */
  expandedUnits: Set<string>;
  /** 日志明细展开集合（key = 日志索引），展开完整数值管线 */
  expandedLog: Set<number>;
  /** 编制管理：正在编辑的单位 id（null=仅浏览） */
  editingUnit: string | null;
  editingDraft?: UnitRecord;
  saveReceipt?: SaveReceipt;
  /** 自动批准：扫描完成后不经待审队列直接批准落库 */
  autoApprove: boolean;
  /** AI spawn 投放的「战场遭遇」单位 id（与手动编制区分展示/清理） */
  encounterIds: Set<string>;
  /** 最近一场战斗的存活单位 id；具体数据始终从 storage 读取。 */
  lastBattleUnitIds: string[];
  /** 编制储存器：历史存活单位的可编辑档案库（与 roster 上场编制 / combatants 战斗态三分离）。
   *  存储「定义」而非运行时态：可改名称/等级/攻防速/HP/士气/侧别/原型/装备/技能/特质/备注。 */
  storage: RosterUnit[];
  /** 军团军令草稿：unit id → 未提交的指令（下拉 change 时记录，不触发渲染，避免已选被重置） */
  orderDraft: OrderDrafts;
  /** 静默注入是否已启用（宿主支持 setExtensionPrompt 时 true，用于状态提示） */
  injectEnabled: boolean;
  /** 已提交 XP 的稳定 battle id；比单个布尔值可靠，可阻止恢复/重复点击造成双倍入账。 */
  committedOutcomeIds: string[];
}

/** 一个面板持有一份运行状态，聊天切换和读档都更新这份状态。 */
export function createPanelState() {
  const reg = traitRegistry();
  const state: AppState = {
    ...chatPreferences(),
    factRevision: 0,
    proposals: [],
    storySync: false,
    reports: [],
    reportDeliveries: {},
    era: 'medieval',
    mode: 'small',
    mapLayout: 'standard', objectiveMode: 'auto', siegeAttacker: 'ally',
    roster: [],
    small: null,
    mass: null,
    idSeq: 1,
    pending: [],
    lastInvalid: [],
    processedRaws: [],
    lastScanAt: 0,
    inventory: [],
    xpSettled: false,
    nonLethal: false,
    field: '',
    lighting: 'day',
    genOpen: false,
    expandedUnits: new Set<string>(),
    expandedLog: new Set<number>(),
    editingUnit: null,
    autoApprove: false,
    encounterIds: new Set<string>(),
    lastBattleUnitIds: [],
    storage: [],
    orderDraft: {},
    injectEnabled: false,
    committedOutcomeIds: [],
    form: newUnitDraft(),
  };

  function plannedFieldTags(): string[] { return environmentTags([...(state.field ? [state.field] : []), ...(state.lighting === 'night' ? ['night'] : [])]); }

  /** 当前生效的环境标签：进行中的战斗优先，否则用 AI 声明的环境 */
  function battleFieldTags(): string[] {
    if (state.small) return state.small.fieldTags;
    if (state.mass) return state.mass.fieldTags;
    return plannedFieldTags();
  }

  /** 新战根据实际规模与参战形式推荐；进行中的战斗由effectiveMode保持。 */
  function autoScaleMode(): 'small' | 'mass' {
    return state.simpleBattle ? 'mass' : 'small';
  }

  function rosterHasBothSides(): boolean {
    const openSides = effectiveMode() === 'small' && (state.objectiveMode === 'annihilation' || state.objectiveMode === 'control' || state.objectiveMode === 'auto' && !plannedFieldTags().includes('siege'));
    return state.roster.some(u => u.side === 'ally' && u.hp > 0 && u.status === 'ready')
      && state.roster.some(u => (u.side === 'enemy' || openSides && u.side === 'neutral') && u.hp > 0 && u.status === 'ready');
  }

  /** 展示用模式：进行中的战斗优先（编制变动不把正在打的战斗切走） */
  function effectiveMode(): 'small' | 'mass' {
    return state.small ? 'small' : state.mass ? 'mass' : state.mode;
  }

  /** 当前战斗（结算/输出共用） */
  function currentBattle(): SmallBattle | MassBattle | null {
    return state.small ?? state.mass;
  }

  function requireArchiveWritable(): void {
    const b = currentBattle();
    if (b && !state.committedOutcomeIds.includes(battleIdOf(b))) {
      throw new Error('战斗中或战果未提交：先结算/收兵，再更新长期档案');
    }
  }

  function visibleUnitRecord(u: { id: string; side: Side }): boolean {
    const b = currentBattle();
    return !b || b.isOver() || u.side === 'ally' || b.visibleCombatants('ally').some((c) => c.id === u.id);
  }

  /** 储存器档案实体化为本场编制，保留稳定 id、当前兵力、状态和玩家编辑过的基础属性。 */
  function materializeStorageUnit(r0: RosterUnit): Combatant {
    const unit=materializeUnitRecord(r0, reg, { era: state.era });
    prepareRosterUnit(unit);
    return unit;
  }

  function synchronizeMoraleLock(): void {
    if (state.protagonistId && !state.storage.some(r => r.id === state.protagonistId && r.side === 'ally')) state.protagonistId = undefined;
    for (const unit of [...state.roster, ...(currentBattle()?.combatants ?? [])]) setMoraleLock(unit, unit.side === 'ally' && unit.id === state.protagonistId);
  }

  /** 离场、濒死和阵亡仍能查看已绑定的持久档案。 */
  function protagonistUnit(): Combatant | undefined {
    const record = state.storage.find(r => r.id === state.protagonistId && r.side === 'ally');
    const unit = state.roster.find(u => u.id === record?.id) ?? (record && materializeStorageUnit(record));
    if (unit) setMoraleLock(unit, true);
    return unit;
  }

  /** 战斗快照：把进行中/已结束的战场（含日志）序列化存档，关窗后可完整恢复 */
  function battlePersist(): { kind: 'small' | 'mass'; snap: Record<string, unknown> } | null {
    if (state.small) return { kind: 'small', snap: state.small.toSnapshot() };
    if (state.mass) return { kind: 'mass', snap: state.mass.toSnapshot() };
    return null;
  }
  return {
    state, reg, currentBattle, effectiveMode, autoScaleMode, rosterHasBothSides, plannedFieldTags, battleFieldTags,
    visibleUnitRecord, materializeStorageUnit, protagonistUnit, synchronizeMoraleLock, battlePersist, requireArchiveWritable,
  };
}

export type PanelState = ReturnType<typeof createPanelState>;
