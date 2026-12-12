import { type Combatant, MassBattle, SmallBattle } from '../../engine/src/index.js';
import { type BattleDeliveries, battleIdOf } from './battle-reports.js';
import { type BattleObjectiveMode, extendSmallRoundLimit, normalizeObjectiveMode, upgradeDefaultObjective } from './battle-setup.js';
import { type ChatPreferences, chatPreferences } from './chat-preferences.js';
import type { OrderDrafts } from './formation-orders.js';
import type { LlmEncounterContext } from './llm-context.js';
import { savedLlmContext } from './llm-save-context.js';
import type { NarrativeSave } from './narrative-state.js';
import type { PanelState } from './panel-state.js';
import { prepareRosterUnit } from './roster-preparation.js';
import { migrateSavedSuggestion } from './saved-suggestion.js';
import type { Suggestion } from './tags.js';
import { PANEL_SAVE_SCHEMA_VERSION, migratePanelUnits, unitRecordFromCombatant } from './unit-state.js';

/** 当前和早期面板存档共用的字段沿用界面类型。旧版曾把完整参战单位写进存档。 */
interface SavedPanel extends NarrativeSave, Partial<ChatPreferences> {
  encounterContext?: LlmEncounterContext;
  reportDeliveries?: BattleDeliveries;
  selectedReportId?: string;
  roster?: Combatant[];
  idSeq?: number;
  protagonistId?: string;
  commanderId?: string;
  pending?: Suggestion[];
  savedCombatants?: Combatant[];
  lastBattleUnitIds?: string[];
  mode?: 'small' | 'mass';
  mapLayout?: 'standard' | 'indoor';
  objectiveMode?: BattleObjectiveMode;
  siegeAttacker?: 'ally' | 'enemy';
  xpSettled?: boolean;
  processedRaws?: string[];
  lastScanAt?: number;
  simpleBattle?: boolean;
  nonLethal?: boolean;
  encounterIds?: string[];
  orderDraft?: OrderDrafts;
}

export function panelSnapshot(panel: PanelState): SavedPanel {
  const { state, currentBattle, synchronizeMoraleLock, battlePersist } = panel;
  const battle = currentBattle();
  // 已有档案保留原记录，只补入还没有档案的上场单位。
  const storedIds = new Set(state.storage.map(record => record.id));
  for (const unit of state.roster) {
    if (storedIds.has(unit.id)) continue;
    state.storage.push(unitRecordFromCombatant(unit, undefined, { transient: state.encounterIds.has(unit.id) }));
    storedIds.add(unit.id);
  }
  if (state.commanderId && !state.storage.some(r => r.id === state.commanderId && r.side === 'ally')) {
    state.commanderId = undefined;
  }
  synchronizeMoraleLock();
  return {
    schemaVersion: PANEL_SAVE_SCHEMA_VERSION,
    encounterContext: savedLlmContext(state.encounterContext, !!battle),
    reports: state.reports, reportDeliveries: state.reportDeliveries,
    selectedReportId: state.selectedReportId,
    activeBattleStart: state.activeBattleStart, deletedReport: state.deletedReport, deletedReportIds: state.deletedReportIds,
    rosterIds: state.roster.map((u) => u.id),
    idSeq: state.idSeq,
    protagonistId: state.protagonistId, commanderId: state.commanderId,
    autoTurn: state.autoTurn, saveScope: state.saveScope, autoApprove: state.autoApprove,
    pending: state.pending, inventory: state.inventory,
    lastBattleUnitIds: state.lastBattleUnitIds,
    mode: state.mode, field: state.field, lighting: state.lighting,
    mapLayout: state.mapLayout, objectiveMode: state.objectiveMode, siegeAttacker: state.siegeAttacker,
    xpSettled: state.xpSettled, manageOpen: state.manageOpen,
    processedRaws: state.processedRaws,
    lastScanAt: state.lastScanAt,
    autoSettleXp: state.autoSettleXp, simpleBattle: state.simpleBattle, nonLethal: state.nonLethal,
    encounterIds: [...state.encounterIds],
    storage: state.storage, orderDraft: state.orderDraft,
    committedOutcomeIds: state.committedOutcomeIds,
    battle: battlePersist(),
  };
}

/** 恢复聊天里的数据，不访问 DOM 或宿主，也不触发保存。 */
export function restorePanelState(panel: PanelState, snapshot: NarrativeSave, summonUnit: SmallBattle['summonUnit']): void {
  const { state, reg, currentBattle, autoScaleMode, synchronizeMoraleLock } = panel;
  const saved: SavedPanel | undefined = Object.keys(snapshot).length ? snapshot : undefined;
  Object.assign(state, chatPreferences(saved));
  state.factRevision = saved?.factRevision ?? 0;
  state.encounterContext = savedLlmContext(saved?.encounterContext, !!saved?.battle);
  state.proposals = (saved?.proposals ?? []).map(p => ({ ...p, events: p.events.map(migrateSavedSuggestion) }));
  state.storySync = saved?.autoApprove ?? saved?.storySync ?? false;
  state.autoApprove = state.storySync;
  state.simpleBattle = saved?.simpleBattle;
  state.nonLethal = saved?.nonLethal === true;
  state.mapLayout = saved?.mapLayout === 'indoor' ? 'indoor' : 'standard';
  state.objectiveMode = normalizeObjectiveMode(saved?.objectiveMode);
  state.siegeAttacker = saved?.siegeAttacker === 'enemy' ? 'enemy' : 'ally';
  if (!saved) {
    // 新聊天没有存档时必须清空上个聊天的事实与战斗，不能沿用旧内存。
    state.roster = []; state.storage = []; state.small = null; state.mass = null;
    state.pending = []; state.inventory = []; state.lastBattleUnitIds = []; state.committedOutcomeIds = [];
    state.encounterIds = new Set(); state.processedRaws = []; state.lastScanAt = 0;
    state.xpSettled = false; state.protagonistId = undefined; state.commanderId = undefined;
    state.editingUnit = null; state.editingDraft = undefined; state.saveReceipt = undefined;
    state.idSeq = 1; state.field = ''; state.lighting = 'day'; state.orderDraft = {};
    state.reports = []; state.reportDeliveries = {}; state.selectedReportId = undefined;
    state.activeBattleStart=undefined; state.deletedReport=undefined; state.deletedReportIds=[];
    state.mode = autoScaleMode();
    return;
  }
  const legacyRoster = Array.isArray(saved.roster) ? saved.roster : [];
  state.reports = saved.reports ?? [];
  state.reportDeliveries = saved.reportDeliveries ?? {};
  state.selectedReportId = saved.selectedReportId;
  state.activeBattleStart=saved.activeBattleStart; state.deletedReport=saved.deletedReport; state.deletedReportIds=saved.deletedReportIds??[];
  state.idSeq = saved.idSeq ?? legacyRoster.length + 1;
  state.protagonistId = saved.protagonistId;
  state.commanderId = saved.commanderId;
  state.pending = Array.isArray(saved.pending) ? saved.pending.map(migrateSavedSuggestion) : [];
  state.inventory = Array.isArray(saved.inventory)
    ? saved.inventory.map((it, i) => ({
        ...it,
        id: typeof it.id === 'string' ? it.id : `loot-migrated-${i + 1}`,
        name: it.name,
        note: it.note,
        qty: Number.isFinite(it.qty) ? Math.max(0, it.qty) : 1,
        lootType: it.lootType ?? 'misc',
        ...(it.assignedTo ? { assignedTo: it.assignedTo } : {}),
      }))
    : [];
  state.lastBattleUnitIds = Array.isArray(saved.lastBattleUnitIds)
    ? saved.lastBattleUnitIds.filter((id): id is string => typeof id === 'string')
    : Array.isArray(saved.savedCombatants)
      ? saved.savedCombatants.map((c) => c.id)
      : [];
  state.field = typeof saved.field === 'string' ? saved.field : '';
  state.lighting = saved.lighting === 'night' || saved.field === 'night' ? 'night' : 'day';
  state.xpSettled = !!saved.xpSettled;
  state.processedRaws = Array.isArray(saved.processedRaws) ? saved.processedRaws.slice(-400) : [];
  state.lastScanAt = Number.isFinite(saved.lastScanAt) ? (saved.lastScanAt as number) : 0;
  state.encounterIds = new Set(Array.isArray(saved.encounterIds) ? saved.encounterIds : []);
  state.committedOutcomeIds = Array.isArray(saved.committedOutcomeIds)
    ? saved.committedOutcomeIds.filter((id): id is string => typeof id === 'string')
    : [];
  const migrated = migratePanelUnits({
    schemaVersion: saved.schemaVersion,
    rosterIds: saved.rosterIds,
    roster: saved.roster,
    storage: saved.storage,
    encounterIds: state.encounterIds,
    registry: reg,
    era: state.era,
  });
  state.storage = migrated.records;
  state.roster = migrated.roster;
  state.orderDraft = saved.orderDraft && typeof saved.orderDraft === 'object' ? saved.orderDraft : {};
  // 战斗快照恢复：关窗/切聊天回来，战场（含战报日志）原样续上
  state.small = null;
  state.mass = null;
  try {
    if (saved.battle?.kind === 'small' && saved.battle.snap) {
      state.small = SmallBattle.fromSnapshot(saved.battle.snap, { traitRegistry: reg, summonUnit });
      extendSmallRoundLimit(state.small); upgradeDefaultObjective(state.small);
    } else if (saved.battle?.kind === 'mass' && saved.battle.snap) {
      state.mass = MassBattle.fromSnapshot(saved.battle.snap, { traitRegistry: reg, summonUnit });
    }
  } catch {
    /* 快照损坏则丢弃战斗态，保留编制 */
  }
  // 旧存档已结算标记也封口，不能因旧版缺少完整战果 id 而重写最新档案。
  const restoredBattle = currentBattle();
  if (!restoredBattle) for (const unit of state.roster) prepareRosterUnit(unit);
  if (restoredBattle && state.xpSettled) {
    const id = battleIdOf(restoredBattle);
    if (!state.committedOutcomeIds.includes(id)) state.committedOutcomeIds.push(id);
  }
  state.mode = state.small ? 'small' : state.mass ? 'mass' : autoScaleMode();
  synchronizeMoraleLock();
}
