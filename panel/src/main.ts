import './battle-ui.css';
import './map-ui.css';
import './terrain-painted.css';
import { controlPolicy } from '../../engine/src/battle-control.js';
import { applyDiplomacy, fightingSides, incomingDiplomacy, latestLetter, sendPlayerLetter, sideName } from '../../engine/src/diplomacy.js';
import { displayNumber } from '../../engine/src/display-number.js';
import { enhancementLabel } from '../../engine/src/enhancements.js';
import { calibrateAutocannon, calibrateWeaponHands } from '../../engine/src/gen/equipment.js';
import {
  ARMOR_LIBRARY, type Combatant, FORMATION_NODES, type GenerateInput, MassBattle, type Order, SMALL_RULES,
  STANDARD_CONDITIONS, type Side, SmallBattle, type UnitIntent, WEAPON_LIBRARY, applyXp, approxDelta,
  calibrateWeaponRange, fatigueAfter, generateUnit, generatedLayeredField, massStateSummary, randomSeed,
  resolveTraitId, scaleLabel, settlementCard, smallStateSummary, woundedLabel, xpProgress,
} from '../../engine/src/index.js';
import { abilityCost, resourceRound, skillExertion } from '../../engine/src/resources.js';
import { SeededRng } from '../../engine/src/rng.js';
import { skillDefinitionName } from '../../engine/src/skill-catalog.js';
import { TACTICAL_PREFERENCES, normalizeTactic } from '../../engine/src/tactical-preference.js';
import { randomId } from '../../host/src/browser-compat.js';
import { version } from '../../package.json';
import { type AllyControlDefaults, aiActsFor, aiControlledAllyIds, resetAllyAi, setUnitAi } from './ally-control.js';
import { AutoBattleLoop, battleProgress, yieldBattleFrame } from './auto-battle.js';
import { battleActions } from './battle-actions.js';
import { battleReason, battleUnitName } from './battle-display.js';
import { executeAndSaveAsync as executeAndSave, executeMassPlan } from './battle-execution.js';
import { prepareBattleItems } from './battle-items.js';
import { renderLogEntries } from './battle-log-view.js';
import { lastBattleAction, traceLocations } from './battle-presentation.js';
import {
  type BattleReport, type NarrativeBatch, archivedDigest, battleIdOf, beginNarrativeDelivery,
  finishNarrativeDelivery, fullRoundReport, knownBattleUnits, makeNarrativeBatch, publicBattleEvents,
  reportForDelivery, reportNarrationInstructions, withBattleReportQueries,
} from './battle-reports.js';
import { settleBattle } from './battle-settlement.js';
import { battleCapacityIssue, normalizeObjectiveMode, prepareBattleObjective } from './battle-setup.js';
import { battleAbilities, battleSkillChangeReason, learnedSkills, removedSkillOrder, setBattlePreparedSkills } from './battle-skills.js';
import { applyBattleStep, seededReinforcement } from './battle-step.js';
import { BattleWorker } from './battle-worker.js';
import { cannonAmmoControl } from './combat-model-view.js';
import { FormationQueryCache, type FormationView, formationSelection, orderDraft, selectFormationUnit, setFormationChoice } from './formation-orders.js';
import { renderFormationBattle } from './formation-view.js';
import { buildEncounter, encounterPreview, rosterUpgradeReason } from './game-encounter.js';
import { InventoryPanel } from './inventory-view.js';
import { abilityDescription } from './item-description.js';
import { type EncounterSetup, encounterRequest, normalizeContextSettings } from './jev-context.js';
import { COMMAND_PROMPTS } from './llm-command-prompts.js';
import { CommandCancelled, type CommanderState, LlmCommandController } from './llm-command.js';
import { LlmContextController, type LlmEncounterContext, llmContextSummary } from './llm-context.js';
import { LlmIntentPlanner, intentForces } from './llm-intents.js';
import { LlmNarrativeScanController } from './llm-narrative-scan.js';
import { savedLlmContext } from './llm-save-context.js';
import { renderLlmSettings } from './llm-settings-view.js';
import {
  COMMAND_THINKING_OFF_PARAMS, commandsFaction, llmConnectionKey, llmSettingsBackup, llmSettingsView,
  parseCommandParameters, readLlmSettings, resetLlmSettings, saveLlmSettings,
} from './llm-settings.js';
import { LlmWorldbookPicker } from './llm-worldbooks-view.js';
import { setLlmWorldbookSource } from './llm-worldbooks.js';
import { fitMap, installMapGestures, mapScale } from './map-gestures.js';
import { McpPanelBridge } from './mcp-bridge.js';
import { MCP_ENABLED } from './mcp-flag.js';
import { type GameAction, McpGameApi, executeSmallGameAction } from './mcp-game.js';
import { McpSandbox } from './mcp-sandbox.js';
import { narrativeProjectionDetails } from './narrative-controller.js';
import { narrativeIds } from './narrative-ids.js';
import { MAX_SPAWN_COUNT } from './narrative-limits.js';
import { narrativeMapSources } from './narrative-map-source.js';
import type { NarrativeSave } from './narrative-state.js';
import { createNarrativeView } from './narrative-view.js';
import { esc, formationRank, formationZone, resourceLabel, xpText } from './panel-labels.js';
import { createPanelRuntime } from './panel-runtime.js';
import { panelSnapshot, restorePanelState } from './panel-save.js';
import { FIELD_LABELS, createPanelState } from './panel-state.js';
import { PlayerPreparation } from './player-preparation.js';
import { recoverUnitRecord } from './post-battle-recovery.js';
import { PROMPT_SECTIONS, type PromptSectionId, promptScopeControls, renderPromptSettings, selectPromptEntries } from './prompt-settings.js';
import { stripThinking } from './protocol-syntax.js';
import { parseProtocol, recoverProtocol } from './protocol.js';
import { captureBattleArchive, captureBattleStart, reportRestartReason } from './report-history.js';
import { renderReportWorkspace } from './report-view.js';
import { rideEditAction } from './ride-editor.js';
import { createRosterEditor } from './roster-editor.js';
import { prepareRosterUnit } from './roster-preparation.js';
import { renderRoster } from './roster-view.js';
import { SkillExampleEditor } from './skill-example-editor.js';
import {
  MAP_ZOOM_LABELS, type MapZoom, type TacticalAutomation, TacticalQueryCache, type TacticalQuerySource,
  type TacticalView, renderTacticalBattle, selectTacticalElement,
} from './tactical-view.js';
import type { Suggestion } from './tags.js';
import type { DeliveryReceipt, SaveReceipt } from './tavern.js';
import { setUiLanguage, ui, uiLanguage } from './ui-language.js';
import { renderXp, unitDetailHtml } from './unit-card.js';
import { captureUnitDraft } from './unit-form.js';
import {
  type UnitRecord, deployUnitRecord, editUnitRecord, forgetUnitRecordSkills, materializeUnitRecord,
  previewUnitConversion, undoUnitConversion, unitRecordFromCombatant, updateUnitRecord,
} from './unit-state.js';
import { UnitTemplateEditor } from './unit-template-editor.js';
import { BattleCamera, selectTextareaRange, updateRegion } from './view-dom.js';
import { WORKSPACES, type WorkspaceTab, showWorkspace, workspaceNavigation, workspacePage } from './workspace-view.js';
import { type WorldbookDraft, captureWorldbookDraft, renderWorldbookSettings, worldbookDraftPatch } from './worldbook-settings.js';

// 防重复初始化：同一窗口内模块被执行两次时，事件监听会翻倍（点一次按钮录两次的元凶之一）
const gw = window as unknown as Record<string, unknown>;
if (gw.__tavernBattlePanelMain) {
  throw new Error('战阵面板已初始化，跳过重复加载');
}
gw.__tavernBattlePanelMain = true;
const runtime = createPanelRuntime();
const skillExamples = runtime.skillExamples && new SkillExampleEditor(runtime.skillExamples);
setUiLanguage(runtime.getLanguage?.() ?? 'zh-CN');
const panelTitle = () => ui('通用战斗系统v{version}', { version });
const { adapter, controller, resident } = runtime;
setLlmWorldbookSource(runtime.worldbooks);
const llmWorldbookPicker = new LlmWorldbookPicker(runtime.worldbooks, () => render('view'));
document.body.dataset.native = String(!!runtime.native);
if (runtime.getTheme) document.body.dataset.theme = runtime.getTheme();
const panel = { ...createPanelState(), inventoryContext: () => controller.inventoryContext() };
const {
  state, reg, currentBattle, effectiveMode, autoScaleMode, rosterHasBothSides, plannedFieldTags, battleFieldTags,
  visibleUnitRecord, materializeStorageUnit, protagonistUnit, synchronizeMoraleLock, battlePersist, requireArchiveWritable,
} = panel;
const inventoryPanel = new InventoryPanel(controller, visibleUnitRecord, runtime.lootVault);
if (!resident) window.addEventListener('pagehide', event => { if (!event.persisted) controller.dispose(); });
const templates = runtime.unitTemplates && new UnitTemplateEditor(runtime.unitTemplates, reg);
const MAP_ZOOM_KEY = 'tavern-battle:map-zoom';
const MAP_SCALE_KEY = 'tavern-battle:map-scale';
/** 缩放只是本机查看偏好：读不到存储时回到“适应”，不进入存档。 */
function storedMapZoom(): MapZoom {
  try { const value = localStorage.getItem(MAP_ZOOM_KEY); return value && Object.hasOwn(MAP_ZOOM_LABELS, value) ? value as MapZoom : 'fit'; } catch { return 'fit'; }
}
function storedMapScale(): number { try { const value = localStorage.getItem(MAP_SCALE_KEY); return value === null ? 1 : mapScale(Number(value)); } catch { return 1; } }
const tacticalView: TacticalView = { mode: 'weapon', zoom: storedMapZoom(), mapScale: storedMapScale() };
const tacticalQueries = new TacticalQueryCache();
const formationQueries = new FormationQueryCache();
function clearBattleQueries(): void { tacticalQueries.clear(); formationQueries.clear(); }
const formationView: FormationView = {};
const narrativeDrafts = new Map<string, string>();
const narrativeErrorIndexes = new Map<string, number>();
const narrativeScanner = new LlmNarrativeScanController();
let aiScanDialog: { requirements: string; busy: boolean; error?: string } | undefined;
let llmNotesBattle: string | undefined;
let letterDraft: { seed: string; open: boolean; target: string; text: string } | undefined;
const promptDrafts = new Map<string, string>();
const worldbookDrafts = new Map<string, string>();
const customWorldbookDrafts = new Map<string, WorldbookDraft>();
let worldbookDeleting: string | undefined;
const playerPreparation = new PlayerPreparation();
let mcpPrepared: McpPrepared | undefined;
let mcpBridge: McpPanelBridge | undefined;
let workspaceTab: WorkspaceTab = 'battle';
let workspaceNamespace = adapter.namespace();
const rosterEditor = createRosterEditor(panel, runtime, templates, persist, toast);
let unitConversion: { namespace?: string; context: string; factRevision: number; before: UnitRecord; after: UnitRecord } | undefined;
let reportRestartPreview: { id: string; revision: number; namespace?: string } | undefined;
let loadoutSkills: { id: string; revision?: number; namespace?: string; selected: string[]; deleted: string[]; battleId?: string; factRevision?: number } | undefined;

export type { RosterUnit } from './panel-state.js';

const fullAuto = new AutoBattleLoop();
const battleWorker = new BattleWorker();
let battleWorkerEpoch = 0;
window.addEventListener('pagehide', () => { battleWorkerEpoch++; battleWorker.dispose(); });
const llmContext = new LlmContextController();
const llmCommanders = {
  enemy: new LlmCommandController(COMMAND_PROMPTS, () => render('battle'), undefined, 'enemy'),
  neutral: new LlmCommandController(COMMAND_PROMPTS, () => render('battle'), undefined, 'neutral'),
};
const llmIntentPlanners = { enemy: new LlmIntentPlanner(llmCommanders.enemy, COMMAND_PROMPTS, () => render('battle')), neutral: new LlmIntentPlanner(llmCommanders.neutral, COMMAND_PROMPTS, () => render('battle')) };
let llmDiagnostic = "";
let smallResumeRequested = false;
/** AI连续行动期间改过托管开关、尚未写入存档。 */
let allyControlUnsaved = false;
let automationEpoch = 0;
function recentContextMessages() { return (runtime.recentNarrative?.()??[]).filter(m=>m.completed); }

function renderAiScanDialog(): string {
  const dialog = aiScanDialog;
  if (!dialog) return '';
  return `<div class="modal-backdrop" data-action="ai-scan-cancel"><section class="modal-card" data-action="modal-stop" role="dialog" aria-modal="true" aria-labelledby="ai-scan-title">
    <h2 id="ai-scan-title">${ui("AI扫描正文")}</h2><p>${ui("使用副 API 根据正文、内置世界书格式和等级锚定重新生成事件。")}</p>
    <label>${ui("附加要求（可选）")}<textarea data-role="ai-scan-requirements" aria-label="${ui("扫描附加要求")}" rows="4" style="width:100%;box-sizing:border-box" ${dialog.busy ? 'disabled' : ''}>${esc(dialog.requirements)}</textarea></label>
    ${dialog.error ? '<p role="alert" class="grid-reason">' + esc(dialog.error) + '</p>' : ''}
    <div class="row"><button class="primary" data-action="ai-scan-confirm" ${dialog.busy ? 'disabled' : ''}>${dialog.busy ? '正在扫描…' : '确认扫描'}</button><button data-action="ai-scan-cancel">${dialog.busy ? '取消扫描' : '取消'}</button></div>
  </section></div>`;
}
async function confirmAiScan(): Promise<void> {
  const dialog = aiScanDialog;
  if (!dialog || dialog.busy) return;
  try {
    requireArchiveWritable();
    const settings = readLlmSettings(), settingsKey = llmConnectionKey(settings), messages = recentContextMessages(), messagesKey = JSON.stringify(messages);
    const namespace = adapter.namespace(), revision = state.factRevision, context = controller.inventoryContext();
    const rules = runtime.getWorldbookSettings?.().items.filter(item => !item.custom).map(item => item.content);
    const valid = () => aiScanDialog === dialog && adapter.namespace() === namespace && state.factRevision === revision
      && controller.inventoryContext() === context && JSON.stringify(recentContextMessages()) === messagesKey
      && llmConnectionKey(readLlmSettings()) === settingsKey && readLlmSettings().windowSize === settings.windowSize;
    dialog.busy = true; dialog.error = undefined; render('view');
    const text = await narrativeScanner.scan({ save: controller.snapshot(), messages, requirements: dialog.requirements, rules }, settings, valid);
    if (!valid()) throw Error('聊天、正文或档案已变化，请重新扫描');
    const receipt = await controller.proposeAiScan(text, revision, context);
    if (receipt.status === 'failed') throw Error(receipt.error ?? '扫描事件未保存');
    if (aiScanDialog !== dialog) return;
    aiScanDialog = undefined; workspaceTab = 'units'; showWorkspace('units');
    toast(state.autoApprove ? 'AI扫描完成，事件已按自动批准设置处理' : 'AI扫描完成，请核对生成的事件');
  } catch (error) {
    if (aiScanDialog === dialog) { dialog.busy = false; dialog.error = error instanceof Error ? error.message : String(error); }
  }
  render('view');
}
/** Hiding the page or the panel pauses battle automation only; a started preparation finishes and keeps its retry memory. */
function pauseAutomation(): void { automationEpoch++; fullAuto.stop(); smallResumeRequested = false; Object.values(llmCommanders).forEach(c => c.cancel()); }
function stopAutomation(clearRetry = true): void { pauseAutomation(); llmContext.cancel(clearRetry); }
window.addEventListener('pagehide', () => stopAutomation());
window.addEventListener('pagehide', () => narrativeScanner.cancel());
let battleSaveFailed = false;
let battleSaving = false;
let openingSavedFor: SmallBattle | MassBattle | undefined;
let uiBusy = false;
async function panelTask(task: () => Promise<void>, allowPending = false, feedback?: HTMLElement, battleUnchanged = false): Promise<void> {
  if (uiBusy) { toast('正在处理上一项操作，请稍候…'); return; }
  if (!allowPending && runtime.canWrite && !runtime.canWrite()) { toast(runtime.writeBlockReason?.() ?? '当前档案尚未就绪，请先核实保存或重新读取。'); render('view'); return; }
  if (!battleUnchanged) clearBattleQueries();
  const identity = adapter.identity(), namespace = adapter.namespace();
  uiBusy = true; document.body.setAttribute('aria-busy', 'true');
  feedback?.setAttribute('data-processing', 'true');
  try {
    // Let the pressed state paint before synchronous battle/AI calculations.
    if (feedback && !document.hidden) await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    if (identity !== adapter.identity() || namespace !== adapter.namespace()) return;
    await task();
  }
  catch (error) { restore(); toast(error instanceof Error ? error.message : String(error)); render(); }
  finally {
    feedback?.removeAttribute('data-processing');
    uiBusy = false; document.body.removeAttribute('aria-busy');
    if (identity !== adapter.identity() || namespace !== adapter.namespace()) { restore(); render(); }
    if (smallResumeRequested) void resumeSmallTurnIfNeeded();
  }
}
function panelSaveContext(): string {
  const context = controller.inventoryContext();
  return runtime.native ? JSON.stringify(JSON.parse(context).slice(0, 2)) : context;
}

async function persist(options: { battleUnchanged?: boolean } = {}): Promise<boolean> {
  if (!options.battleUnchanged) clearBattleQueries();
  const battle = currentBattle(), memoryOnly = !!battle && !battle.isOver() && openingSavedFor === battle;
  const activeCommanders = state.encounterContext?.llmCommanders;
  state.encounterContext = savedLlmContext(state.encounterContext, !!battle);
  // A pending prefetch owns these live objects. Clean the save without orphaning its result.
  if (state.encounterContext && activeCommanders) state.encounterContext.llmCommanders = activeCommanders;
  const identity=adapter.identity(), namespace=adapter.namespace(), context=panelSaveContext();
  const write = await controller.persistPanel(panelSnapshot(panel), state.factRevision, { memoryOnly });
  if (identity!==adapter.identity() || namespace!==adapter.namespace() || context!==panelSaveContext()) {battleSaveFailed=true;restore();return false;}
  state.saveReceipt = write.receipt;
  if (write.receipt.status !== 'failed') {
    if (!write.receipt.memoryOnly) openingSavedFor = battle ?? undefined;
    state.factRevision = write.revision;
    const outside = !battle || battle.isOver();
    const saved=controller.snapshot(outside ? ['inventory', 'reports', 'storage'] : ['inventory', 'reports']);
    state.inventory = saved.inventory ?? [];
    state.reports = saved.reports ?? [];
    if (outside) {
      const previous = new Map(state.storage.map(record => [record.id, record.revision]));
      state.storage = saved.storage ?? [];
      const records = new Map(state.storage.map(record => [record.id, record]));
      // Only migration-changed records need refreshing. Rebuilding an unchanged
      // roster alters the preparation scope and discards the just-applied draft.
      state.roster = state.roster.map(unit => {
        const record = records.get(unit.id);
        return record && record.revision !== previous.get(unit.id) ? materializeStorageUnit(record) : unit;
      });
    }
  } else {
    battleSaveFailed = true;
    restore();
    if (state.small?.battlefield) { tacticalView.selectedId = state.small.active?.id; tacticalView.cell = undefined; }
    state.saveReceipt = { ...write.receipt, error: write.receipt.nativeStatus === 'pending'
      ? write.receipt.error
      : '本次操作尚未保存，已恢复到上次确认的档案。' + (write.receipt.error ?? '') };
  }
  return state.saveReceipt.status !== 'failed';
}

/** Show the completed action before the host's durable write, keeping the pending state explicit. */
async function persistBattleResult(showResult = true): Promise<boolean> {
  const battle = currentBattle(), valid = battle && battleStepGuard(battle);
  if (battle && !battle.isOver() && openingSavedFor === battle) {
    if (runtime.persistBattleTurn) {
      const namespace = adapter.namespace(), context = panelSaveContext();
      synchronizeMoraleLock();
      const write = await runtime.persistBattleTurn({
        battle: battlePersist()!, encounterContext: savedLlmContext(state.encounterContext, true),
        orderDraft: state.orderDraft,
      }, state.factRevision);
      if (currentBattle() !== battle || adapter.namespace() !== namespace || panelSaveContext() !== context) return false;
      if (write.receipt.status === 'failed') {
        battleSaveFailed = true;
        restore();
        state.saveReceipt = write.receipt;
        render('battle');
        return false;
      }
      state.saveReceipt = write.receipt;
      state.factRevision = write.revision;
      if (write.inventory) state.inventory = write.inventory;
      if (showResult) render('battle');
      return true;
    }
    const accepted = await persist({ battleUnchanged: true });
    if (showResult || !accepted) render('battle');
    return accepted;
  }
  battleSaving = true;
  try {
    render('battle');
    await yieldBattleFrame();
    if (!valid?.()) return false;
    return await persist({ battleUnchanged: true });
  } finally { battleSaving = false; }
}

function restore(): void {
  clearBattleQueries();
  const resumeRequested = smallResumeRequested;
  stopAutomation(false);
  llmNotesBattle = undefined;
  letterDraft = undefined;
  smallResumeRequested = resumeRequested; allyControlUnsaved = false;
  reportRestartPreview=undefined;
  if (workspaceNamespace !== adapter.namespace()) {
    llmContext.cancel();
    narrativeDrafts.clear(); promptDrafts.clear();
    narrativeErrorIndexes.clear(); narrativeScanner.cancel(); aiScanDialog = undefined;
    workspaceNamespace = adapter.namespace(); workspaceTab = 'battle';
    formationView.selectedId = undefined; formationView.inspectedId = undefined; formationView.nodeId = undefined;
    tacticalView.selectedId = undefined; tacticalView.targetId = undefined; tacticalView.cell = undefined; tacticalView.inspectedCell = undefined; tacticalView.mode = 'weapon';
    unitConversion = undefined; loadoutSkills = undefined;
    rosterEditor.reset();
  }
  restorePanelState(panel, controller.snapshot(), summonUnit);
  openingSavedFor = currentBattle() ?? undefined;
}

// ---------- 工具 ----------

function $(sel: string): HTMLElement {
  return document.querySelector(sel) as HTMLElement;
}

function toast(msg: string): void {
  msg = ui(msg);
  const t = $('#toast');
  t.textContent = msg;
  t.style.display = 'block';
  setTimeout(() => (t.style.display = 'none'), 2200);
}

async function addUnit(input: GenerateInput, opts: { encounter?: boolean } = {}): Promise<void> {
  // 特质去重：AI 标签/面板勾选可能重复给同一特质
  const { unit } = generateUnit({ ...input, rulesVersion: 'v2', damageModel: 'wounds-v2', numericModel: 'graded-v1', loadModel: 'capacity-v2', era: undefined, traits: [...new Set(input.traits)] }, { registry: reg, skillModel: SMALL_RULES.skillModel });
  prepareRosterUnit(unit);
  // id 去重
  state.idSeq++;
  state.roster.push(unit);
  state.storage.push(unitRecordFromCombatant(unit, undefined, { transient: !!opts.encounter }));
  if (opts.encounter) state.encounterIds.add(unit.id);
  // 只为下一战推荐模式，保持已有单位的身份与刻度。
  state.mode = autoScaleMode();
  (await persist());
}

/** 召唤模板 → 战斗单位。供引擎 summon 效果落地用（面板提供，引擎不引造怪器）。
 *  模板按「reinforcement」返回一个默认援军单位；成功后不写入持久编制（临场召唤物）。 */
function summonUnit(templateId: string, side: Side, seed?: string): Combatant | null {
  if (templateId !== 'reinforcement') return null;
  if (seed) return seededReinforcement(templateId, side, seed, reg, currentBattle()?.rules);
  const { unit } = generateUnit(
    {
      name: '援军营',
      side,
      archetype: 'infantry',
      scale: 'company',
      level: Math.max(2, Math.min(6, Math.round((state.mass?.round || state.small?.round || 1) / 2) + 2)),
      traits: [],
      era: state.era,
    },
    { registry: reg },
  );
  unit.id = `${unit.name}-${state.idSeq++}`;
  return unit;
}

function prepareRosterForBattle(): void {
  if (currentBattle()) throw new Error('请先收兵归档上一场战斗');
  state.roster = deployedRoster(state.storage, state.roster.map(u => u.id));
}
function deployedRoster(records: UnitRecord[], ids: string[]): Combatant[] {
  let roster: Combatant[] = [];
  for (const id of new Set(ids)) roster = deployUnitRecord(records, roster, id, reg);

  // 旧远程实例在开战时补齐到分类新射程（库存权威档案由控制器装载时迁移）。
  for (const unit of roster) { calibrateWeaponRange(unit.weapon); calibrateWeaponRange(unit.sidearm); calibrateAutocannon(unit.weapon); calibrateAutocannon(unit.sidearm); calibrateWeaponHands(unit.weapon); calibrateWeaponHands(unit.sidearm); }
  return prepareBattleItems(roster, controller.snapshot());
}

function allyControlDefaults(): AllyControlDefaults { return { allAllies: state.autoTurn, protagonistId: state.protagonistId }; }
/** AI托管开关：「除主控」重置单独设置，「此单位」只改选中的我方单位。 */
function applyAllyControl(role: string, checked: boolean, id?: string): void {
  const b = state.small;
  if (role === 'auto-turn') { state.autoTurn = checked; if (b) resetAllyAi(b); }
  else if (b && !b.isOver() && b.combatants.some(u => u.id === id && u.side === 'ally')) setUnitAi(b, id!, checked, allyControlDefaults());
}
function tacticalAutomation(b: SmallBattle): TacticalAutomation {
  const defaults = allyControlDefaults();
  return { aiUnitIds: aiControlledAllyIds(b, defaults), allAllies: defaults.allAllies, fullAuto: fullAuto.running };
}

/**
 * 自动行动（小规模）：依次替AI一方的单位执行 autoAction，直到轮到玩家手动的我方单位或战斗结束。
 * 敌方与中立单位始终由AI行动；我方单位按 AI 托管设置（单位单独设置 > 「除主控」），见 ally-control。
 */
function prefetchCommandIntents(b: SmallBattle): void {
  if (playerDiplomacy(b)) return;
  const settings = llmSettingsView().settings, key = JSON.stringify(settings), epoch = automationEpoch;
  const diplomacyRevision = b.diplomacy.revision;
  const identity = adapter.identity(), namespace = adapter.namespace(), context = controller.inventoryContext();
  const valid = () => state.small === b && epoch === automationEpoch && identity === adapter.identity() && namespace === adapter.namespace()
    && context === controller.inventoryContext() && key === JSON.stringify(readLlmSettings()) && diplomacyRevision === b.diplomacy.revision;
  for (const side of ['enemy', 'neutral'] as const) {
    const command = state.encounterContext?.llmCommanders?.[side];
    const letter = latestLetter(b, side);
    if (command) llmIntentPlanners[side].prefetch(b, command, settings, () => valid() && latestLetter(b, side) === letter);
  }
}
function playerDiplomacy(b = currentBattle()) {
  return b ? incomingDiplomacy(b, 'ally')[0] : undefined;
}
let diplomacyReplyDraft: { seed: string; id: number; text: string } | undefined;
/** Commit only on the originating faction's activation, never during background prefetch. */
function applyCommanderDiplomacy(b: SmallBattle | MassBattle, command: CommanderState): boolean {
  const decision = command.decision;
  if (!decision) return false;
  delete command.decision;
  if (decision.round !== b.round || b.isOver()) return false;
  const { round: _round, ...action } = decision;
  try { applyDiplomacy(b, command.side, action); }
  catch { return false; } // Another answer may already have resolved this exact proposal.
  Object.values(llmCommanders).forEach(c => c.cancel());
  if (action.mode === 'accept') for (const state of Object.values(stateCommanders())) if (state) { delete state.memory.intents; delete state.decision; }
  return true;
}
function stateCommanders() { return state.encounterContext?.llmCommanders ?? {}; }
async function autoSmall(b: SmallBattle): Promise<void> {
  clearBattleQueries();
  if (!b.active || b.isOver() || playerDiplomacy(b)) return;
  const autoEpoch = automationEpoch;
  prefetchCommandIntents(b);
  let intent: UnitIntent | undefined;
  try {
    if (b.active.status !== 'ready') b.endTurn();
    else {
      const valid = battleStepGuard(b);
      const side = b.active.side, commander = side === 'ally' ? undefined : llmCommanders[side];
      const settings = llmSettingsView().settings;
      if (side !== 'ally' && !smallActorBlocked(b) && !['charmed','confused'].includes(controlPolicy(b.active) ?? '')
          && !stateCommanders()[side] && llmCommanders[side].canPrepare(b, settings)) {
        await ensureBattleCommander(b, side);
        if (!valid()) return;
      }
      const commandState = state.encounterContext?.llmCommanders?.[side];
      if (commander && !smallActorBlocked(b) && !['charmed', 'confused'].includes(controlPolicy(b.active) ?? '') && commander.available(b, settings, commandState)) {
        const settingsKey = JSON.stringify(settings);
        try {
          const planner = llmIntentPlanners[side as 'enemy' | 'neutral'];
          const commandValid = () => valid() && JSON.stringify(readLlmSettings()) === settingsKey;
          const troop = intentForces(b, side).forces.some(u => u.id === b.active!.id);
          if (troop) intent = await planner.forUnit(b, commandState!, settings, commandValid);
          else await planner.beforeHero();
          if (!commandValid()) return;
          if (commandState?.decision && applyCommanderDiplomacy(b, commandState)) return;
          const result = !troop && commander.available(b, settings, commandState)
            ? await commander.small(b, commandState!, settings, commandValid) : undefined;
          if (!valid()) return;
          if (result) {
            clearBattleQueries(); applyBattleStep(b, result); state.encounterContext!.llmCommanders![side] = result.commandState;
            if (result.commandState.decision) {
              if (applyCommanderDiplomacy(b, result.commandState)) return;
              if (!b.isOver() && b.active) b.autoAction(b.active.id);
            }
            return;
          }
        } catch (error) { if (error instanceof CommandCancelled) return; throw error; }
      }
      const result = b.rng instanceof SeededRng ? await battleWorker.run({ kind: 'small',
        snap: b.toSnapshot(), rules: b.rules, traits: b.traitRegistry, conditions: b.conditions.all(), summons: !!b.summonUnit, actorId: b.active.id, intent }) : undefined;
      if (!valid()) return;
      clearBattleQueries();
      if (result) applyBattleStep(b, result); else b.autoAction(b.active.id, intent);
    }
  } finally { if (autoEpoch === automationEpoch && state.small === b) prefetchCommandIntents(b); }
}
/** A completed background step belongs only to the exact archive and battle that requested it. */
function battleStepGuard(battle: SmallBattle | MassBattle): () => boolean {
  const identity = adapter.identity(), namespace = adapter.namespace(), context = controller.inventoryContext(), revision = state.factRevision;
  const workerEpoch = battleWorkerEpoch;
  const autoEpoch = automationEpoch;
  const round = battle.round, turn = battle instanceof SmallBattle ? battle.turnIndex : undefined;
  const diplomacyRevision = battle.diplomacy.revision;
  return () => currentBattle() === battle && identity === adapter.identity() && namespace === adapter.namespace()
    && context === controller.inventoryContext() && revision === state.factRevision && round === battle.round && workerEpoch === battleWorkerEpoch && autoEpoch === automationEpoch
    && diplomacyRevision === battle.diplomacy.revision
    && (!(battle instanceof SmallBattle) || turn === battle.turnIndex);
}
function smallActorBlocked(b: SmallBattle): boolean {
  return !!b.active && (b.active.status !== 'ready' || b.active.conditions.some(c => c.dur > 0 && b.conditions.get(c.id)?.skipTurn));
}
async function runAuto(): Promise<void> {
  if (fullAuto.running) return;
  const b = state.small;
  if (!b) return;
  const epoch = automationEpoch;
  let lastPaint = -Infinity;
  if (!b.isOver()) {
    while (epoch === automationEpoch && state.small === b && !b.isOver() && !playerDiplomacy(b) && b.active) {
      const a = b.active;
      // 反应击杀/失能必须先交还行动权，不能等待已倒下的玩家单位。
      if (!smallActorBlocked(b) && !aiActsFor(b, a, allyControlDefaults())) break;
      tacticalView.selectedId = a.id; tacticalView.cell = undefined;
      if (performance.now() - lastPaint >= 160) {
        render('battle');
        await yieldBattleFrame();
        lastPaint = performance.now();
      }
      if (epoch !== automationEpoch || state.small !== b) return;
      const progress = battleProgress(b);
      await autoSmall(b);
      if (epoch !== automationEpoch || state.small !== b) return;
      if (playerDiplomacy(b)) { await persist(); render('battle'); return; }
      if (!b.isOver() && progress === battleProgress(b)) throw Error('自动行动未推进回合，已暂停');
      // Activations update session memory; only opening and final results reach storage.
      if (state.small !== b || !(await persistBattleResult(false))) return;
    }
  }
  if (state.small !== b) return;
  tacticalView.selectedId = b.active?.id; tacticalView.cell = undefined;
  // 战斗结束统一收口：无论结束路径（自动清场/手动收尾/🤖自动行动/撤离）都补结束日志并触发入账+注入。
  // 各步骤幂等（battle-end 日志判重 / xpSettled），每次 render 重复调用无副作用。
  if (b.isOver()) await onBattleEnded();
}

async function resumeSmallTurnIfNeeded(): Promise<void> {
  // A restored view can arrive while the old request is unwinding. Coalesce that
  // wake-up behind the same UI task lock instead of losing it or cancelling a peer.
  smallResumeRequested = true;
  if (uiBusy || fullAuto.running) return;
  smallResumeRequested = false;
  const b = state.small, unsaved = allyControlUnsaved;
  if (!b || playerDiplomacy(b) || battleSaveFailed || (runtime.canWrite && !runtime.canWrite())) return;
  if (!unsaved && (b.isOver() || !b.active || (!smallActorBlocked(b) && !aiActsFor(b, b.active, allyControlDefaults())))) return;
  await panelTask(async () => {
    allyControlUnsaved = false;
    await runAuto();
    if (unsaved) (await persist());
    render('battle');
  });
}

/** 全自动只在当前面板/战斗有效，恢复或切聊天后需重新开启。 */
function startFullAuto(): void {
  const battle = currentBattle(), context = controller.inventoryContext(), workerEpoch = battleWorkerEpoch;
  if (!battle || battle.isOver()) return;
  if (controller.migrationReview()) throw Error('请先完成档案迁移预览');
  fullAuto.start(async () => {
    if (uiBusy) return true;
    if (runtime.canWrite && !runtime.canWrite()) return false;
    uiBusy = true; document.body.setAttribute('aria-busy', 'true');
    try {
    if (currentBattle() !== battle || context !== controller.inventoryContext() || workspaceNamespace !== adapter.namespace()
      || controller.migrationReview() || battleSaveFailed || battle.isOver()) return false;
    const progress = battleProgress(battle);
    battleSaveFailed = false;
    if (battle instanceof SmallBattle) {
      if (!battle.active) return false;
      await autoSmall(battle);
      tacticalView.selectedId = battle.active?.id; tacticalView.cell = undefined;
    } else {
      // 复用手动执行的草案校验、自动补令、阶段结算和失败回滚。
      (await resolveMassRound(battle.round, battle.seed));
    }
    if (playerDiplomacy(battle)) { fullAuto.stop(); await persist(); render('battle'); return false; }
    if (!fullAuto.running || battleSaveFailed || currentBattle() !== battle || workerEpoch !== battleWorkerEpoch) return false;
    if (battle.isOver()) {
      fullAuto.stop();
      // settleXp already awaits the final durable write. Manual settlement still
      // needs to save the completed battlefield here.
      const saved = state.xpSettled || await onBattleEnded();
      if (!saved && !battleSaveFailed && currentBattle() === battle) await persist();
      return false;
    }
    if (battleSaveFailed || currentBattle() !== battle || !(await persist())) return false;
    if (!battle.isOver() && progress === battleProgress(battle)) throw Error('自动行动没有推进回合，已暂停，可手动处理');
    return !battle.isOver();
    } finally {
      uiBusy = false; document.body.removeAttribute('aria-busy');
      if (!fullAuto.running) render('battle');
      if (smallResumeRequested) void resumeSmallTurnIfNeeded();
    }
  }, () => render('battle'), (error) => {
    // 异常时撤回到已保存战场，避免保留只执行了一半的行动。
    restore(); toast('全自动已暂停：' + (error instanceof Error ? error.message : String(error)));
  });
}

/** 战斗结束统一收口：经验自动入账（可选）+ 存活单位落库。输出由玩家点按钮以 user 楼层发送 */
async function onBattleEnded(): Promise<boolean> {
  const b = currentBattle();
  if (!b || !b.isOver()) return false;
  if (b instanceof SmallBattle) {
    if (!b.log.some(entry => entry.kind === 'battle-end')) {
      const winner = b.winner();
      b.log.push({ round: b.round, kind: 'battle-end', text: winner === 'ally' ? '⚔ 战斗胜利' : winner === 'neutral' ? '第三方获胜，我方失败' : winner === 'draw' ? '僵局' : '⚔ 战斗失败' });
    }
    b.finalizeCasualties();
  }
  if (state.autoSettleXp && !state.xpSettled && state.saveReceipt?.status !== 'failed') {
    try {
      await settleXp();
      return true;
    } catch (error) {
      toast(`战果未提交：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return false;
}

/** 军团：仅实际指挥者无法下令时自动军令。 */
function massAutoCommand(): boolean {
  const b = state.mass;
  if (!b) return false;
  return !b.manualCommandAllowed;
}

// ---------- 渲染 ----------

/** 渲染前捕获生成器表单当前值（render 会重建 DOM，必须回填防止选择被重置） */
type RenderScope = 'all' | 'battle' | 'view' | 'none';
const dirtyWorkspaces = new Set<WorkspaceTab>(WORKSPACES.map(([id]) => id));
const battleCamera = new BattleCamera();
let renderedNamespace: string | undefined;
let lastTraceKey = '';
// Render helpers share one private snapshot and one ID index for this synchronous
// render only. Large reports/backups must not be cloned once per narrative event.
let renderSave: ReturnType<typeof controller.snapshot> | undefined;
let renderIds: ReturnType<typeof narrativeIds> | undefined;
let rendering = false;
function viewSave() {
  const read = () => controller.snapshot(workspaceTab === 'battle' ? ['promptSettings', 'narrativeIdState'] : undefined);
  return rendering ? renderSave ??= read() : read();
}
function viewIds() {
  const build = () => narrativeIds({ ...viewSave(), battle: battlePersist(), storage: state.storage, inventory: state.inventory });
  return rendering ? renderIds ??= build() : build();
}
const { renderNarrativeProposals, renderPending, storageRecordByRef } =
  createNarrativeView(panel, viewIds, narrativeDrafts, controller.capabilities);

function render(scope: RenderScope = 'all', tacticalQuery?: TacticalQuerySource): void {
  rendering = true;
  try { withBattleReportQueries(() => renderWorkspace(scope, tacticalQuery)); }
  finally { rendering = false; renderSave = undefined; renderIds = undefined; }
}
function renderWorkspace(scope: RenderScope, tacticalQuery?: TacticalQuerySource): void {
  const app = $('#app'), winScroll = window.scrollY;
  const contextChanged = renderedNamespace !== workspaceNamespace;
  if (contextChanged) { renderedNamespace = workspaceNamespace; dirtyWorkspaces.clear(); WORKSPACES.forEach(([id]) => dirtyWorkspaces.add(id)); battleCamera.reset(); lastTraceKey = ''; app.replaceChildren(); }
  if (scope === 'all') WORKSPACES.forEach(([id]) => dirtyWorkspaces.add(id));
  else if (scope === 'battle') (['battle','reports','units','inventory','settings'] as WorkspaceTab[]).forEach(id => dirtyWorkspaces.add(id));
  else if (scope === 'view') dirtyWorkspaces.add(workspaceTab);
  if (!app.querySelector('.workspace-main')) app.innerHTML = `<header class="app-header"><div class="app-brand"><span class="brand-emblem" aria-hidden="true">阵</span><div><h1></h1><p></p></div></div><div class="app-state"></div></header><div id="workspace-navigation"></div><div id="workspace-notices"></div><main class="workspace-main">${WORKSPACES.map(([id]) => workspacePage(id, workspaceTab, '')).join('')}</main><div id="workspace-dialog"></div>`;
  const title = app.querySelector<HTMLElement>('.app-brand h1')!;
  const subtitle = app.querySelector<HTMLElement>('.app-brand p')!;
  const name = panelTitle(), tagline = ui('你的队伍，你的战场');
  if (title.textContent !== name) title.textContent = document.title = name;
  if (subtitle.textContent !== tagline) subtitle.textContent = tagline;
  const pendingCount = state.proposals.filter(p => ['pending','failed','unresolved'].includes(p.status)).length;
  const nav = app.querySelector<HTMLElement>('#workspace-navigation')!;
  const navHtml = workspaceNavigation(workspaceTab, pendingCount);
  if (nav.innerHTML !== navHtml) nav.innerHTML = navHtml;
  const saving = battleSaving || !!runtime.saving?.(), blocked = saving ? undefined : runtime.writeBlockReason?.();
  const saveMessage = saving ? ui('保存中…') : blocked ? esc(ui(blocked))
    : state.saveReceipt?.status === 'failed' ? ui('未保存：{error}', { error: esc(ui(state.saveReceipt.error ?? '存储不可用')) })
    : ui(state.saveReceipt?.memoryOnly ? '开局已保存' : state.saveReceipt?.status === 'local-only' ? '已保存本地 · 酒馆待确认' : state.saveReceipt ? '已保存' : '准备就绪');
  const enabled = runtime.isEnabled?.() !== false;
  const toggle = runtime.setEnabled ? `<button data-action="plugin-toggle" aria-label="${ui('当前聊天启用战阵')}" aria-pressed="${enabled}">${ui(enabled ? '战阵：开' : '战阵：关')}</button>` : '';
  const language = uiLanguage() === 'en' ? 'zh-CN' : 'en';
  const statusHtml = `<div class="app-save"><span data-role="save-status" class="${blocked || state.saveReceipt?.status === 'failed' ? 'save-failed' : ''}">${enabled ? saveMessage : ''}</span>${enabled && state.saveReceipt?.status === 'failed' ? `<button data-action="save-retry">${ui('重试保存')}</button>` : ''}${enabled && blocked && runtime.reloadArchive ? `<button data-action="archive-reload">${ui('重新读取存档')}</button>` : ''}</div><div class="app-controls"><button data-action="language-toggle" lang="${language}">${language === 'en' ? 'English' : '简体中文'}</button>${toggle}<button data-action="theme-toggle" aria-label="${ui('切换深浅主题')}">${ui('明暗')}</button></div>`;
  const status = app.querySelector('.app-state')!;
  if (status.innerHTML !== statusHtml) status.innerHTML = statusHtml;
  for (const region of app.querySelectorAll<HTMLElement>('#workspace-navigation, #workspace-notices, .workspace-main, #workspace-dialog')) region.hidden = !enabled;
  if (!enabled) return;
  const latest = state.proposals.at(-1), failure = latest && ['rejected','stale','unresolved'].includes(latest.status) ? latest.reason : undefined;
  const notices = app.querySelector<HTMLElement>('#workspace-notices')!;
  const noticeHtml = (controller.migrationReview() ? renderMigrationReview() : '') + (pendingCount ? `<div class="workspace-notice"><span>${ui('剧情带来 {count} 项待处理变更', { count: pendingCount })}</span><button data-action="workspace-tab" data-tab="units">${ui("查看变更")}</button></div>` : '') + (failure ? `<div class="workspace-notice narrative-alert" role="alert"><span>${esc(failure.slice(0,160))}</span><button data-action="narrative-review">${ui("查看记录")}</button></div>` : '');
  if (notices.innerHTML !== noticeHtml) updateRegion(notices, noticeHtml);
  for (const page of app.querySelectorAll<HTMLElement>('[data-workspace]')) {
    const hidden = page.dataset.workspace !== workspaceTab; if (page.hidden !== hidden) page.hidden = hidden;
  }
  const b = currentBattle();
  // 自动推进时不打断其他页的输入；其内容在返回/主动操作时刷新。
  if (dirtyWorkspaces.has(workspaceTab) && !(scope === 'battle' && !['battle','reports'].includes(workspaceTab))) {
    let content = '';
    if (workspaceTab === 'battle') {
      const battleContent = !b ? renderBattlePreparation()
        : b instanceof SmallBattle ? renderTacticalBattle(b, tacticalView, tacticalAutomation(b), tacticalQuery ?? tacticalQueries)
        : renderFormationBattle(b, formationView, state.orderDraft, massAutoCommand(), u => unitDetailHtml(panel, u, battleFieldTags()), massOrderPreviewText, formationQueries);
      content = (b ? renderBattleToolbar(b) : '') + (b?.isOver() ? renderBattleExit(b) : '') + battleContent + renderXp(panel);
    } else if (workspaceTab === 'units') {
      content = renderNarrativeProposals() + renderRoster(panel, viewSave(), {
        native: !!runtime.native, scanBusy: !!aiScanDialog?.busy, templates, skillExamples,
        ...rosterEditor.view(), classMigrationDismissed,
      }) + renderUnitConversion() + (state.pending.length ? renderPending() : '');
    }
    else if (workspaceTab === 'inventory') content = inventoryPanel.render();
    else if (workspaceTab === 'reports') content = renderLog() || `<section class="workspace-empty"><h2>${ui("战报会保存在这里")}</h2><p>${ui("完成战斗并归档后，可以随时查看或发送叙述。")}</p></section>`;
    else content = renderWorkspaceSettings();
    updateRegion(app.querySelector<HTMLElement>(`[data-workspace="${workspaceTab}"]`)!, content);
    if (workspaceTab === 'units') templates?.bind(app, {
      read: () => captureUnitDraft('gen', state.form),
      replace: rosterEditor.replaceDraft,
      render: () => render('view'),
    });
    if (workspaceTab === 'settings') skillExamples?.bind(app, () => dirtyWorkspaces.add('units'));
    dirtyWorkspaces.delete(workspaceTab);
  }
  const dialog = app.querySelector<HTMLElement>('#workspace-dialog')!, dialogHtml = renderDiplomacyDialog() || renderLetterDialog() || renderLlmNotes() || renderAiScanDialog() || renderLoadoutSkills();
  if (dialog.innerHTML !== dialogHtml) updateRegion(dialog, dialogHtml);
  window.scrollTo(0, winScroll);
  if (workspaceTab === 'battle' && b) {
    const target = state.small ? app.querySelector<HTMLElement>('.grid-cell.selected') : app.querySelector<HTMLElement>('.formation-piece.active');
    if (scope !== 'view' && !fullAuto.running) battleCamera.update(battleIdOf(b), state.small?.active?.id ?? formationView.selectedId ?? 'mass', target ?? undefined);
    const trace = traceLocations(b);
    if (trace && trace.key !== lastTraceKey) { lastTraceKey = trace.key; replayBattleTrace(); }
  }
}
function renderBattleToolbar(b: SmallBattle | MassBattle): string {
  const actor=b instanceof SmallBattle?b.active:b.combatants.find(u=>u.id===formationView.selectedId)??b.combatants.find(u=>u.side==='ally'&&u.status==='ready'&&!b.isAttached(u.id));
  const finish = `<div class="battle-finish-actions">${!b.isOver() ? `<button data-action="battle-finish" data-reason="ceasefire">${ui("停止交战并结算")}</button><button class="danger" data-action="battle-finish" data-reason="surrender">${ui("投降并结算")}</button>` : ''}<button data-action="llm-notes">${ui("llm笔记")}</button>${!b.isOver() ? `<button data-action="letter-open" ${letterRecipients(b).length ? '' : 'disabled'}>${ui("发信")}</button>` : ''}</div>`;
  return `<div class="battle-toolbar"><label class="battle-lethality" title="${ui("本场此后双方生命归零只会濒死失能，编队减员算可救伤兵；取消勾选改回致命。已阵亡的不会复活，已经濒死的保持濒死。")}"><input type="checkbox" data-role="non-lethal" ${b.nonLethal?'checked':''} ${b.isOver()?'disabled':''}>${ui("非致命")}</label>${cannonAmmoControl(actor,b.isOver()||actor?.side!=='ally')}${renderContextStatus()}${b instanceof SmallBattle && b.battlefield ? '' : `<label class="battle-auto"><input type="checkbox" aria-label="${ui("全自动战斗（含主控）")}" data-role="full-auto-battle" ${fullAuto.running ? 'checked' : ''} ${b.isOver() ? 'disabled' : ''}>${ui(fullAuto.running ? '自动推进中 · 点击暂停' : '全自动战斗（含主控）')}</label>`}<label class="battle-tactic" title="${ui("AI替我方单位行动时的取舍：托管、代打本次和全自动都按它")}">${ui("AI策略")} <select data-role="battle-tactic" ${b.isOver() ? 'disabled' : ''}>${Object.entries(TACTICAL_PREFERENCES).map(([id,name]) => `<option value="${esc(id)}" ${b.allyTactic === id ? 'selected' : ''}>${ui(name)}</option>`).join('')}</select></label>${finish}</div>`;
}
function renderRoundIntents(b: SmallBattle | MassBattle, intents: import('./llm-command.js').RoundIntents | undefined): string {
  const labels = { attack: '进攻', advance: '推进', hold: '驻守', withdraw: '后撤', support: '支援', open_gate: '开门', close_gate: '关门', use_ability: '使用技能或道具' };
  const name = (id: string) => b.combatants.find(u => u.id === id)?.name ?? id;
  return `<h4>${ui("本轮意图")}</h4>` + (intents ? `<p>第${intents.round}轮</p><ul>` + Object.entries(intents.units).map(([id, intent]) => {
    const cell = intent.cell !== undefined && b instanceof SmallBattle && b.battlefield ? `(${intent.cell % b.battlefield.width},${Math.floor(intent.cell / b.battlefield.width)})` : '';
    const ability = intent.abilityId && b.combatants.find(u => u.id === id)?.abilities.find(a => a.id === intent.abilityId)?.name;
    return `<li>${esc(name(id))}：${labels[intent.mode]} ${esc([cell, ability, intent.supportId && name(intent.supportId), intent.targetId && name(intent.targetId)].filter(Boolean).join(' · '))}</li>`;
  }).join('') + '</ul>' : `<p>${ui("尚未部署")}</p>`);
}
function renderLlmNotes(): string {
  const battle = currentBattle();
  if (!battle || llmNotesBattle !== battleIdOf(battle)) return '';
  const notes = Object.entries(state.encounterContext?.llmCommanders ?? {}).flatMap(([side, command]) => command ? [`<section class="llm-notes-side"><h3>${side === 'ally' ? '我方' : side === 'neutral' ? '第三方' : '敌军'} · ${esc(command.brief.name)}</h3><h4>${ui("人设")}</h4><p>${esc(command.brief.persona)}</p><h4>${ui("任务")}</h4><p>${esc(command.brief.mission)}</p>${renderCommanderLetters(battle, command)}<h4>${ui("总计划")}</h4><p>${esc(command.memory.plan) || '尚未制定'}</p><h4>${ui("笔记")}</h4>${command.memory.notes.length ? '<ul>' + command.memory.notes.map(note => '<li>' + esc(note) + '</li>').join('') + '</ul>' : `<p>${ui("暂无笔记")}</p>`}<h4>${ui("开局已知信息")}</h4>${command.brief.known.length ? '<ul>' + command.brief.known.map(note => '<li>' + esc(note) + '</li>').join('') + '</ul>' : `<p>${ui("以本场实际观察为准")}</p>`}${renderRoundIntents(battle, command.memory.intents)}</section>`] : []).join('');
  return `<div class="modal-backdrop" data-action="llm-notes-close"><section class="modal-card llm-notes-dialog" data-action="modal-stop" role="dialog" aria-modal="true" aria-labelledby="llm-notes-title"><div class="row"><h2 id="llm-notes-title">${ui("llm笔记")}</h2><button data-action="llm-notes-close">${ui("关闭")}</button></div>${notes || `<p>${ui("本场没有 LLM 指挥官记录。")}</p>`}</section></div>`;
}
function renderCommanderLetters(battle: SmallBattle | MassBattle, command: CommanderState): string {
  const letters = (battle.diplomacy.letters ?? []).filter(letter => letter.targets.includes(command.side)).slice(-3);
  return letters.length ? `<h4>${ui("来信")}</h4>` + letters.map(letter => `<p>opponent-1：${esc(letter.text)}<br><small>第${letter.round}大回合 · ${(command.memory.letterId ?? 0) >= letter.id ? '已送达' : '等待下次行动处理'}</small></p>`).join('') : '';
}
function letterRecipients(b = currentBattle()): ('enemy' | 'neutral')[] {
  const settings = llmSettingsView().settings;
  if (!b || b.isOver() || !settings.enabled || !settings.commandEnemy) return [];
  return (['enemy', 'neutral'] as const).filter(side => commandsFaction(settings, side) && !!stateCommanders()[side] && fightingSides(b).includes(side));
}
function renderLetterDialog(): string {
  const b = currentBattle(), draft = letterDraft;
  if (!b || !draft?.open || draft.seed !== b.seed || b.isOver()) return '';
  const targets = letterRecipients(b);
  return `<div class="modal-backdrop"><section class="modal-card" data-action="modal-stop" role="dialog" aria-modal="true" aria-labelledby="letter-title">
    <div class="row"><h2 id="letter-title">${ui("发信")}</h2><button data-action="letter-close">${ui("关闭")}</button></div>
    <label>${ui("收件方")}<select data-role="letter-target">${[...targets.map(side => ({ value: side, name: sideName(side) })), ...(targets.length > 1 ? [{ value: 'all', name: '双方' }] : [])].map(target => `<option value="${target.value}" ${draft.target === target.value ? 'selected' : ''}>${target.name}</option>`).join('')}</select></label>
    <label>${ui("内容")}<textarea data-role="letter-text" maxlength="1000" rows="5">${esc(draft.text)}</textarea></label>
    <p class="sub">${ui("记入战报，在收件方下次单位行动时送达并重新决策。")}</p><button class="primary" data-action="letter-send" data-seed="${esc(b.seed)}" ${targets.length ? '' : 'disabled'}>${ui("发送")}</button>
  </section></div>`;
}
function renderDiplomacyDialog(): string {
  const b = currentBattle(), offer = playerDiplomacy(b);
  if (!b || !offer) return '';
  const three = fightingSides(b).length > 2;
  return `<div class="modal-backdrop"><section class="modal-card" data-action="modal-stop" role="dialog" aria-modal="true" aria-labelledby="diplomacy-title">
    <h2 id="diplomacy-title">${esc(sideName(offer.from))}提出${offer.mode === 'surrender' ? '投降' : '双方撤军'}</h2>
    ${offer.text ? `<p>${esc(offer.text)}</p>` : ''}
    <p class="sub">${offer.mode === 'withdraw' ? three ? '同意后对方溃退，我方保持原状态，可自行撤离。' : '同意后双方各自撤军，本场平局。' : three ? '同意后对方全军溃退，战斗继续。' : '同意后敌方投降，我方胜利。'}</p>
    <label>${ui("回复（可选）")}<textarea data-role="diplomacy-text" data-id="${offer.id}" maxlength="1000" rows="3" placeholder="${ui("想对对方说的话")}">${esc(diplomacyReplyDraft?.seed === b.seed && diplomacyReplyDraft.id === offer.id ? diplomacyReplyDraft.text : '')}</textarea></label>
    <div class="row"><button class="primary" data-action="diplomacy-reply" data-mode="accept" data-id="${offer.id}" data-seed="${esc(b.seed)}">${ui("同意")}</button><button data-action="diplomacy-reply" data-mode="reject" data-id="${offer.id}" data-seed="${esc(b.seed)}">${ui("拒绝")}</button></div>
  </section></div>`;
}
function renderContextStatus(): string {
  const stage = llmContext.stage, retry = stage && stage.attempt > 1 ? `第${stage.attempt}次尝试` : '';
  const step = stage?.of === 2 ? `${stage.step === 'layout' ? '正在布置地图（2/2' : '正在读取正文（1/2'}${retry ? '，' + retry : ''}）…` : `正在读取正文${retry ? `（${retry}）` : ''}…`;
  const status = Object.entries(llmCommanders).filter(([, c]) => c.status && (currentBattle() ? c.statusBattle === currentBattle()!.seed : c.busy)).map(([side, c]) => `<p role="status">${side === 'neutral' ? '第三方' : '敌军'}：${esc(c.status)}${c.busy ? ` <button data-action="llm-command-stop">${ui("暂停指挥")}</button>` : ''}</p>`).join('');
  return (llmContext.busy ? `<p role="status">${step} <button data-action="llm-stop">${ui("取消读取")}</button></p>`
    : state.encounterContext ? `<p class="sub">${esc(llmContextSummary(state.encounterContext))}</p>` : '') + status;
}
function renderBattleExit(b: SmallBattle | MassBattle): string {
  const archived = state.committedOutcomeIds.includes(battleIdOf(b)), deleted=state.deletedReportIds?.includes(battleIdOf(b));
  return `<section class="battle-exit"><strong>${ui(archived ? deleted ? '战果已入账 · 归档报告已删除' : '战果已入账 · 战报已归档' : '战果尚未入账')}</strong><div class="row"><button class="primary" data-action="out-epilogue">${ui("叙述战斗终章")}</button><button data-action="out-digest">${ui("发送完整逐轮战报")}</button><button data-action="workspace-tab" data-tab="reports">${ui("查看战报")}</button><button data-action="battle-close">${ui("收兵并清理战场")}</button></div><p class="sub">${ui(archived ? deleted ? '删除报告不会撤销已入账战果，可在战报页撤销删除。' : '收兵后仍可查看和发送战报。' : '收兵时将先保存本场战果。')}</p></section>`;
}
function replayBattleTrace(eventIndex?: number): void {
  const b = currentBattle(); if (!b) return;
  const trace = traceLocations(b, eventIndex); if (!trace) return;
  const app = $('#app');
  const atCell = (cell: number | undefined) => cell === undefined ? undefined : b instanceof SmallBattle ? app.querySelector<HTMLElement>(`.grid-cell[data-cell="${cell}"]`) : app.querySelector<HTMLElement>(`[data-formation="${FORMATION_NODES[cell]?.id}"]`);
  const targets = trace.cells.map(atCell).filter((el): el is HTMLElement => !!el);
  for (const el of targets) { el.classList.remove('trace-pulse'); void el.offsetWidth; el.classList.add('trace-pulse'); }
  const overlay = app.querySelector<SVGSVGElement>('.battle-trace'); if (overlay && eventIndex === undefined) {
    const line = overlay.querySelector('line'), bounds = overlay.getBoundingClientRect(), box = overlay.viewBox.baseVal;
    const from = atCell(trace.from), to = atCell(trace.to);
    if (line && from && to && bounds.width && bounds.height) for (const [suffix, target] of [['1', from], ['2', to]] as const) {
      const rect = target.getBoundingClientRect();
      line.setAttribute('x' + suffix, String((rect.left + rect.width / 2 - bounds.left) / bounds.width * box.width));
      line.setAttribute('y' + suffix, String((rect.top + rect.height / 2 - bounds.top) / bounds.height * box.height));
    }
    overlay.classList.remove('trace-active'); void overlay.getBoundingClientRect(); overlay.classList.add('trace-active');
  }
  const event = eventIndex === undefined ? lastBattleAction(b)?.entry : publicBattleEvents(b).find(e => e.index === eventIndex)?.entry;
  const damage = event?.resolution;
  const damageTarget = damage ? atCell(event?.locations?.[damage.defenderId]) : undefined;
  if (damage && damageTarget) { const label = document.createElement('span'); label.className = 'battle-damage-float'; label.textContent = damage.finalDamage ? '−' + displayNumber(damage.finalDamage) : ui(damage.hit ? damage.penetrationFactor === 0 ? '未穿透' : '无损失' : '未命中'); damageTarget.append(label); setTimeout(() => label.remove(), 2200); }
  if (eventIndex !== undefined) battleCamera.focus(atCell(trace.to) ?? targets.at(-1));
}

function renderBattlePreparation(): string {
  const llm = llmSettingsView();
  const preview = mcpPrepared && mcpPrepared.fingerprint === preparationFingerprint() ? mcpPrepared : undefined;
  const visible = (preview?.roster ?? state.roster).filter(visibleUnitRecord), allies = visible.filter((u) => u.side === 'ally'), enemies = visible.filter((u) => u.side === 'enemy');
  const mode = preview?.setup.mode ?? effectiveMode();
  const roster = preview?.roster ?? state.roster;
  const capacityIssue = rosterUpgradeReason(roster) ?? (mode === 'mass' ? battleCapacityIssue(roster) : undefined);
  const ready = !capacityIssue && (!!preview || rosterHasBothSides());
  const escortSide = state.objectiveMode === 'intercept' ? 'enemy' : 'ally';
  const escortCandidates = state.roster.filter((u) => u.side === escortSide && u.hp > 0 && u.status === 'ready');
  const escortUnit = escortCandidates[0];
  const missionSummary = state.objectiveMode === 'escort' || state.objectiveMode === 'intercept'
    ? ui('{mission}；护送对象：{unit}。', { mission: ui(escortSide === 'ally' ? '我方护送，敌方拦截' : '敌方护送，我方拦截'), unit: escortUnit?.name ?? ui('尚未集结') })
    : state.objectiveMode === 'siege' || state.objectiveMode === 'auto' && plannedFieldTags().includes('siege')
      ? ui('{mission}；胜利点在守方后方，攻方连续控制2个完整回合获胜。', { mission: ui(state.siegeAttacker === 'ally' ? '我方进攻，敌方防守' : '我方防守，敌方进攻') })
      : state.objectiveMode === 'control' ? ui('占旗战：任一方连续控制旗点2个完整回合获胜。')
       : ui('歼灭战：击溃或消灭敌方全部作战单位获胜。');
  const missionDetails = state.objectiveMode === 'escort' || state.objectiveMode === 'intercept'
    ? ui('{target}。抵达出口则护送方胜；目标被消灭、撤离或逾期未抵达则拦截方胜。', { target: ui(state.objectiveMode === 'escort' ? '护送对象为首个我方单位，或正文明确选定的单位' : '护送对象为首个敌方单位') })
    : state.objectiveMode === 'siege' || state.objectiveMode === 'auto' && plannedFieldTags().includes('siege')
      ? ui('攻方连续控制胜利点2个完整回合获胜；胜利点位于守方纵深，守方坚持到60回合获胜。')
      : state.objectiveMode === 'control' ? ui('占领当轮不计，之后连续控制旗点2个完整回合获胜；控制中断后重新计数。')
      : ui('达到期限仍未分胜负则僵持。');
  return `<section class="battle-preparation"><span class="workspace-eyebrow">${ui("下一场交战")}</span><h2>${ui(ready ? '队伍已集结' : '先集结你的队伍')}</h2>
    ${preview ? `<p class="notice" data-role="opening-preview">${ui('已固定开局预览：{kind}', { kind: ui(preview.preview.kind === 'small' ? '小战' : '会战') })}${preview.preview.map ? ' · ' + ui('地图') + ' ' + preview.preview.map.width + '×' + preview.preview.map.height : ''} · ${preview.preview.sides.map(s => ui('{side}{cards}张卡／{people}人', {
      side: ui(s.side === 'ally' ? '我方' : s.side === 'neutral' ? '第三方' : '敌方'), cards: s.cards, people: s.personnel,
    })).join(' · ')}${ui('。点击开始交战会沿用此开局。')}</p>` : ''}
    ${capacityIssue ? `<p class="notice error" role="alert">${esc(battleReason(capacityIssue))}</p>` : ''}
    ${ready ? '' : `<p>${ui("从已有档案选人，或接收剧情中的新遭遇。")}</p>`}
    ${mode === 'small' ? `<p class="mission-summary">${esc(missionSummary)}</p>` : ''}
    <div class="preparation-stats"><div><strong>${allies.length}</strong><span>${ui("我方单位")}</span></div><div><strong>${enemies.length}</strong><span>${ui("已知敌方")}</span></div><div><strong>${ui(mode === 'mass' ? '会战' : '战术')}</strong><span>${esc(plannedFieldTags().map(tag => ui(FIELD_LABELS[tag] ?? tag)).join('/') || ui('野战'))}</span></div></div>
    <div class="row"><label><input type="checkbox" data-role="non-lethal" ${state.nonLethal?'checked':''}> ${ui("非致命战斗")}</label><label><input type="checkbox" data-role="simple-battle" ${mode === 'mass'?'checked':''}> ${ui("简易战斗")}</label></div>
    ${renderContextStatus()}${llm.error ? '<p role="alert">'+esc(llm.error)+'</p>' : ''}${llm.settings.enabled ? `<p class="sub">${ui("开战前会读取最近的正文来配置本场，可在设置中关闭。")}</p>` : ''}<div class="row"><button class="primary" data-action="${mode === 'mass' ? 'mass-start' : 'small-start'}" ${ready ? '' : 'disabled'}>${ui("开始交战")}</button><button data-action="workspace-tab" data-tab="units">${ui(ready ? '查看队伍' : '集结队伍')}</button><button data-action="workspace-tab" data-tab="inventory">${ui("整理配装")}</button></div>
    ${state.roster.every((u) => u.rulesVersion === 'v2') ? `<details class="preparation-options" data-detail-id="preparation-options"><summary>${mode === 'mass' ? ui('任务设置 · 会战歼灭') : ui('任务设置 · {layout} / {objective}', {
      layout: ui(state.mapLayout === 'indoor' ? '室内' : '野战'),
      objective: ui(state.objectiveMode === 'escort' ? '护送' : state.objectiveMode === 'intercept' ? '拦截' : state.objectiveMode === 'siege' ? '攻城' : state.objectiveMode === 'control' ? '占旗' : state.objectiveMode === 'annihilation' ? '歼灭' : plannedFieldTags().includes('siege') ? '攻城' : '歼灭'),
    })}</summary><div class="row"><label>${ui("地形")}<select data-role="context-field">${Object.entries(FIELD_LABELS).filter(([id])=>id!=='night').map(([id,label])=>`<option value="${id}" ${(state.field||'plains')===id?'selected':''}>${ui(label)}</option>`).join('')}</select></label><label>${ui("光照")}<select data-role="context-lighting"><option value="day" ${state.lighting==='day'?'selected':''}>${ui("日间")}</option><option value="night" ${state.lighting==='night'?'selected':''}>${ui("夜间")}</option></select></label>${mode === 'small' ? `<label>${ui("地图")}<select data-role="map-layout"><option value="standard" ${state.mapLayout !== 'indoor' ? 'selected' : ''}>${ui("标准野战")}</option><option value="indoor" ${state.mapLayout === 'indoor' ? 'selected' : ''}>${ui("紧凑室内")}</option></select></label><label>${ui("目标")}<select data-role="objective-mode"><option value="auto" ${state.objectiveMode === 'auto' ? 'selected' : ''}>${ui("按环境：野战歼灭／攻城夺点")}</option><option value="annihilation" ${state.objectiveMode === 'annihilation' ? 'selected' : ''}>${ui("歼灭战")}</option><option value="control" ${state.objectiveMode === 'control' ? 'selected' : ''}>${ui("占旗战")}</option><option value="siege" ${state.objectiveMode === 'siege' ? 'selected' : ''}>${ui("攻城战")}</option><option value="escort" ${state.objectiveMode === 'escort' ? 'selected' : ''}>${ui("我方护送")}</option><option value="intercept" ${state.objectiveMode === 'intercept' ? 'selected' : ''}>${ui("拦截敌方护送")}</option></select></label><label>${ui("攻城角色")}<select data-role="siege-attacker"><option value="ally" ${state.siegeAttacker === 'ally' ? 'selected' : ''}>${ui("我方进攻")}</option><option value="enemy" ${state.siegeAttacker === 'enemy' ? 'selected' : ''}>${ui("我方防守")}</option></select></label>` : ''}</div>${mode === 'small' ? `<p>${esc(missionDetails)}</p>` : ''}</details>` : ''}
    ${allies.length ? `<div class="preparation-roster">${allies.slice(0, 8).map((u) => `<span><b>${esc(battleUnitName(u))}</b><small>${ui(u.scale === 'hero' ? '生命' : '人数')} ${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}</small></span>`).join('')}${allies.length > 8 ? `<span>${ui('另有{count}支单位', { count: allies.length - 8 })}</span>` : ''}</div>` : ''}
    ${MCP_ENABLED ? playerPreparation.render(playerPreparationScope()) : ''}
  </section>`;
}
function renderEmbeddedWorldbookSettings(): string {
  const view = runtime.getWorldbookSettings?.();
  return view ? renderWorldbookSettings(view, worldbookDrafts, customWorldbookDrafts, worldbookDeleting) : '';
}
function renderWorkspaceSettings(): string {
  const saved = viewSave(), view = llmSettingsView();
  return `${skillExamples?.render() ?? ''}${mcpBridge?.render() ?? ''}${renderLlmSettings(view.settings, view.error ?? llmDiagnostic, llmWorldbookPicker.render(view.settings))}${renderEmbeddedWorldbookSettings()}${promptScopeControls(saved.promptSettings, narrativeProjectionDetails(saved, adapter.recentPromptText?.() ?? '', uiLanguage()), (saved.storage ?? []).filter(visibleUnitRecord))}${renderPromptSettings(saved.promptSettings, promptDrafts, uiLanguage())}<section><h2>${ui("显示与操作")}</h2><button data-action="theme-toggle">${ui("切换深浅主题")}</button></section>
    <section><h2>${ui("保存与恢复")}</h2><p>${ui(state.saveReceipt?.status === 'local-only' ? '目前仅确认本地副本，酒馆尚未确认保存。' : '单位档案和战报随当前聊天保存。保存失败时会在顶部显示。')}</p><button data-action="save-retry">${ui("重试保存")}</button>${controller.migrationReview() ? '' : renderMigrationReview()}</section>
    <details class="workspace-diagnostics"><summary>${ui("运行信息")}</summary><p>${ui("战斗结果由本设备计算。伤害、命中和状态的详细过程可在战报中查看。")}</p><p>${ui(controller.capabilities.injection ? '已支持在续写剧情时参考当前战斗进度。' : '当前酒馆暂不支持自动提供剧情参考。')}</p></details>`;
}
function renderMigrationReview(): string {
  const review = controller.migrationReview();
  if (review) return `<section data-role="migration-review"><h2>${ui("存档迁移预览 · 尚未改写原档")}</h2>
    <p>可读取 ${review.candidate.storage?.length ?? 0} 个档案；隔离 ${review.quarantined} 项。接受后保存档案及完整原档备份。</p>
    ${review.changes.map((change) => `<div class="sub">${esc(change)}</div>`).join('')}
    <div class="row"><button data-action="migration-export">${ui("下载原档备份")}</button><button class="primary" data-action="migration-accept">${ui("接受此预览并保存备份")}</button></div></section>`;
  const upgrade = !currentBattle() && state.storage.some(r=>r.snapshot?.rulesVersion==='v2'&&r.snapshot.damageModel!=='wounds-v2')
    ? `<section><h3>${ui("统一规则升级")}</h3><p>${ui("预览生命、技能和编队数值的调整，确认后保存原档备份。")}</p><button data-action="migration-balance">${ui("预览统一数值升级")}</button></section>` : '';
  const backups = viewSave().migrationBackups;
  return upgrade + (Array.isArray(backups) && backups.length ? `<details><summary>${ui("迁移备份与恢复")}</summary><p>${ui("恢复会替换当前聊天的战阵战斗记录，回到最近一次迁移前。请先下载当前存档。")}</p><button data-action="migration-export">${ui("下载当前完整存档")}</button><button data-action="migration-restore">${ui("恢复最近迁移前备份")}</button></details>` : '');
}

function renderUnitConversion(): string {
  if (!unitConversion || unitConversion.namespace !== adapter.namespace()) return '';
  const { before, after } = unitConversion;
  const old = before.snapshot, next = after.snapshot!;
  return `<section data-role="unit-conversion"><h2>${esc(before.name)} · 单位规则更新预览</h2><p>${ui("身份")} ${esc(before.id)}、${before.scale === 'hero' ? '生命' : '人数'} ${displayNumber(before.hp)}/${displayNumber(before.base.hpMax)}、训练${displayNumber(before.level)}、经验${displayNumber(before.xp ?? 0)}保持。更新规则会按下列效果重建装备，原档一并保留。</p>
    <table><tr><th>${ui("字段")}</th><th>${ui("原档")}</th><th>${ui("更新后")}</th></tr>
    <tr><td>${ui("武器")}</td><td>${esc(old?.weapon?.baseDice ?? '默认')} ${esc(old?.weapon?.apDice ?? '')}</td><td>${esc(next.weapon!.recipe!.mechanism)} P${next.weapon!.level} / ${esc(next.weapon!.baseDice)} / 穿透${displayNumber(next.weapon!.penetration)}</td></tr>
    <tr><td>${ui("防护")}</td><td>${ui("护甲档位")}${displayNumber(old?.armor?.tier ?? before.armorTier ?? 0)}</td><td>P${next.armor!.level} / 动能${displayNumber(next.armor!.protection!.kinetic)} 热能${displayNumber(next.armor!.protection!.thermal)} 奥术${displayNumber(next.armor!.protection!.arcane)}</td></tr>
    <tr><td>${ui("属性")}</td><td>${ui("攻")}${displayNumber(before.base.atk)} 防${displayNumber(before.base.def)}</td><td>${ui("攻")}${displayNumber(after.base.atk)} 防${displayNumber(after.base.def)}</td></tr></table>
    <div class="sub">${next.generationWarnings?.map(esc).join('；') ?? ''}</div>
    <div class="row"><button data-action="unit-conversion-export">${ui("下载此单位原档")}</button><button class="primary" data-action="unit-conversion-commit">${ui("确认上述更新规则")}</button><button data-action="unit-conversion-cancel">${ui("取消")}</button></div></section>`;
}

let classMigrationDismissed = false;

function loadoutSkillContext(id: string) {
  const current = currentBattle();
  const battle = current && !state.committedOutcomeIds.includes(battleIdOf(current)) ? current : undefined;
  const record = state.storage.find(r => r.id === id && visibleUnitRecord(r));
  const unit = battle ? battle.combatants.find(u => u.id === id && u.side === 'ally') : record?.snapshot && { ...record.snapshot, resourceModel: 'endurance-v2' as const };
  return { battle, record, unit };
}

function renderLoadoutSkills(): string {
  const draft = loadoutSkills;
  if (!draft) return '';
  const { battle, record, unit } = loadoutSkillContext(draft.id);
  const stale = !unit || draft.namespace !== adapter.namespace() || draft.battleId !== (battle && battleIdOf(battle))
    || (battle ? draft.factRevision !== state.factRevision : record?.revision !== draft.revision);
  const reason = battle ? battleSkillChangeReason(battle, draft.id) : undefined, locked = !!reason;
  const skills = unit ? learnedSkills(unit) : [];
  return `<div class="modal-backdrop" data-action="loadout-skills-close"><section class="modal-card loadout-skill-dialog" data-action="modal-stop" role="dialog" aria-modal="true" aria-labelledby="loadout-skill-title">
    <h2 id="loadout-skill-title">技能选择 · ${esc(unit?.name ?? '单位已不可用')}</h2>
    <p data-role="loadout-skill-count" aria-live="polite">${ui("已选")} ${draft.selected.filter(id => !draft.deleted.includes(id)).length} 项 · 勾选准备上场的已学技能${draft.deleted.length ? ` · 待删除 ${draft.deleted.length} 项，保存后生效` : ''}</p>
    ${stale || locked ? `<p class="grid-reason">${stale ? '档案已更新，请关闭后重新选择。' : esc(reason!)}</p>` : ''}
    <div class="loadout-skill-list">${skills.map(skill => {
      const deleted = draft.deleted.includes(skill.id), checked = !deleted && draft.selected.includes(skill.id);
      return `<div class="loadout-skill-row${deleted ? ' pending-delete' : ''}"><label class="loadout-skill-choice"><input type="checkbox" data-role="loadout-skill" data-id="${esc(skill.id)}" ${checked ? 'checked' : ''} ${stale || locked || deleted ? 'disabled' : ''}><span><b>${esc(skill.name)}</b><small>${esc(ui(skillDefinitionName(skill.definitionId ?? skill.id)))} · L${skill.power ?? 5}${esc(enhancementLabel(skill.bonuses))}${skill.cost ? ' · ' + esc(ui(resourceLabel(skill.cost.resource))) + ' ' + displayNumber((unit ? abilityCost(unit, skill)!.amount : skill.cost.amount)) : ''}</small>${skill.desc ? `<small>${esc(abilityDescription(skill))}</small>` : ''}${deleted ? `<small>${ui("待删除，保存后生效")}</small>` : ''}</span></label><button class="${deleted ? '' : 'danger'}" data-action="loadout-skill-delete" data-id="${esc(skill.id)}" aria-label="${deleted ? '撤销删除' : '删除技能'}：${esc(skill.name)}" ${stale || locked || battle ? 'disabled' : ''}>${deleted ? '撤销删除' : '删除技能'}</button></div>`;
    }).join('') || `<p class="sub">${ui("这个单位还没有已学技能。")}</p>`}</div>
    <p class="sub">${ui("准备技能数量不限；装备和物品附带的能力随配装提供。")}${battle ? '战斗结束并提交战果后可删除已学技能。' : '删除只移除所选技能，保存前可撤销。'}</p>
    <div class="row"><button class="primary" data-action="loadout-skills-save" ${stale || locked ? 'disabled' : ''}>${draft.deleted.length ? '保存更改' : '保存选择'}</button><button data-action="loadout-skills-close">${ui("取消")}</button></div>
  </section></div>`;
}

function massOrderPreviewText(b: MassBattle, order: Order): string {
  const result = formationQueries.preview(b, order);
  if (result.reason) return ui("不可下达：{reason}", { reason: battleReason(result.reason) });
  const unit = b.byId(order.unitId);
  const fatigueUnit = order.type === 'ability' && order.abilityActorId ? b.byId(order.abilityActorId) : unit;
  const skill = order.type === 'ability' ? fatigueUnit.abilities.find(a => a.id === order.abilityId) : undefined;
  const exertion = (skill ? skillExertion(fatigueUnit, skill) : order.type === 'charge' ? 2 : ['hold', 'brace', 'retreat'].includes(order.type) ? 0 : 1) + (result.extraFatigue ?? 0);
  const fatigue = resourceRound(fatigueAfter(fatigueUnit, exertion, order.type === 'hold' && !order.haste) - fatigueUnit.fatigue);
  const aerialRange = result.distance !== undefined && result.rangeDistance !== undefined && result.rangeDistance > result.distance
    ? ui(" · 阵距{distance}+对空{air}=射程距离{range}", { distance: result.distance, air: result.rangeDistance - result.distance, range: result.rangeDistance }) : '';
  const cost = ui("占用编队本轮任务") + aerialRange + (fatigue ? ui(" · {actor}疲劳{fatigue}", { actor: fatigueUnit.id !== unit.id ? ui('使用者') : '', fatigue: approxDelta(fatigue) }) : '');
  const place = (node: typeof FORMATION_NODES[number]) => [ui(node.side === 'ally' ? '我方' : '敌方'), ui(node.wing), ui(({ front: '前线', rear: '支援', reserve: '预备' })[node.rank])].join(uiLanguage() === 'en' ? ' · ' : '');
  if (result.destination) return cost + ui(" · 到达{place}{layer}（阶段状态与容量变化可能调整路径）", { place: place(result.destination), layer: ui(result.layer === 'air' ? '空域' : '地面') }) + (result.reactions?.length ? ui(" · 起飞可能遭{units}借机", { units: result.reactions.join(ui('、')) }) : '');
  if (result.moraleAfter !== undefined) return cost + ui(" · 有效士气{before}→{after}", { before: displayNumber(result.moraleBefore), after: displayNumber(result.moraleAfter) }) + (result.rallyChance !== undefined ? ui(" · 基础重整成功率{percent}%", { percent: Math.round(result.rallyChance * 100) }) : ui(" · 惊退风险{percent}%", { percent: Math.round((result.breakChance ?? 0) * 100) }));
  if (result.healing !== undefined) return cost + ui(" · 预计恢复{amount}，以目标可恢复生命或伤兵为上限", { amount: displayNumber(result.healing) });
  const fall = result.fallDamage !== undefined ? ` · ${result.fallChance !== undefined && result.fallChance < 1 ? '迫降概率' + Math.round(result.fallChance * 100) + '%' : '将迫降'}，额外坠落损失至多${displayNumber(result.fallDamage)}${result.forcedLanding ? '，预计落点' + place(result.forcedLanding) : '，已知范围无落点，预计撤出'}` : '';
  return result.preview ? `${cost}${result.weaponName ? ui(" · 使用{weapon}", { weapon: result.weaponName }) : ''}${result.approach && !result.landing ? ui(" · 冲锋接近至{place}", { place: place(result.approach) }) : ''}${result.vehicleMove ? ui(" · 短移至{place}稳定射击", { place: place(result.vehicleMove) }) + (result.reactions?.length ? '，可能遭' + result.reactions.join('、') + '借机' : '') : ''}${result.withdrawal ? ui(" · 自动后撤至{place}射击", { place: place(result.withdrawal) }) : ''}${result.landing ? ui(" · 先降落至{place}扑击", { place: place(result.landing) }) : ''}${result.preview.onHit ? ' · ' + result.preview.onHit : ''}${result.areaTargets?.length ? ui(" · 波及{targets}", { targets: result.areaTargets.join(ui('、')) }) : ''}${result.effects?.length ? ' · ' + result.effects.map(effect => ui(effect)).join(ui('；')) : ''}${fall}${ui("（阶段行动可能改变结果）")}` : cost + fall + (result.effects?.length ? ' · ' + result.effects.map(effect => ui(effect)).join(ui('；')) : '');
}

/** 构造【战阵·角色状态】+【战场存活单位】注入文案：给 AI 每次回复前看的上下文 */
function buildContextInject(): string {
  const lines: string[] = [];
  const hero = protagonistUnit();
  if (hero) {
    const prog = xpProgress(hero);
    const xpS = prog ? `本级${xpText(prog.current, 'down')}/${prog.next}` : '已满级';
    const eq: string[] = [];
    if (hero.weapon) eq.push(`武器：${hero.weapon.name}(${hero.weapon.baseDice}${hero.weapon.apDice ? '+破甲' + hero.weapon.apDice : ''})`);
    if (hero.armor) eq.push(`护甲：${hero.armor.name}(${hero.armor.tier}档)`);
    if (hero.gear?.length) eq.push(`佩戴：${hero.gear.map((g) => g.name).join('、')}`);
    lines.push(`【战阵·角色状态】name=${hero.name}（等级${hero.level}）`);
    lines.push(`属性：攻${displayNumber(hero.base.atk)}/防${displayNumber(hero.base.def)}/速${displayNumber(hero.base.spd)}/生命${displayNumber(hero.hp)}/${displayNumber(hero.base.hpMax)}｜经验 ${xpS}｜该单位士气锁定，请勿在tb修改`);
    if (eq.length) lines.push(`装备：${eq.join('；')}`);
    if (hero.traits.length) lines.push(`特质：${hero.traits.map((id) => reg.get(id)?.name ?? id).join('、')}`);
  } else {
    lines.push('【战阵·角色状态】（尚未设置主控士气锁定对象）');
  }
  const b = currentBattle();
  const alive = b
    ? knownBattleUnits(b).filter((c) => c.status !== 'dead' && c.status !== 'fled')
    : state.lastBattleUnitIds
        .map((id) => state.storage.find((r) => r.id === id))
        .filter((r): r is UnitRecord => !!r && r.status !== 'dead' && r.status !== 'fled')
        .map((r) => materializeUnitRecord(r, reg, { era: state.era }));
  if (alive.length) {
    lines.push('【战场存活单位】');
    for (const u of alive) {
      const side = u.side === 'ally' ? '我' : u.side === 'enemy' ? '敌' : '第三方';
      const mark = u.id === state.protagonistId ? '【主控】' : '';
      lines.push(`- ${mark}${u.name}（${side}·${scaleLabel(u)}等级${u.level}）${ui(u.scale === 'hero' ? '生命' : '人数')} ${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}${woundedLabel(u) ? '｜' + woundedLabel(u) : ''}${u.status !== 'ready' ? '｜' + u.status : ''}`);
    }
  } else {
    lines.push('【战场存活单位】无');
  }
  return lines.join('\n');
}

/** 战报先作为 user 消息插入；原生模式只有用户另行点击发送才生成回复。 */
async function sendToAi(text: string, label: string, reportId?: string, batch?: NarrativeBatch): Promise<void> {
  const language = uiLanguage();
  const historical=state.reports.find(r=>r.id===(reportId??batch?.battleId));
  if(historical?.supersededBy)text='【已被重战替代的历史战报：仅供对照，不代表当前战果】\n'+text;
  text = reportForDelivery(text, controller.snapshot(['promptSettings']).promptSettings, language);
  if (!text) { toast(`暂无可发送的${label}`); return; }
  if (['新增战况', '战斗终章', '结算卡（整场）', '回合纪要（整场）', '状态摘要'].includes(label)) {
    text = text.trimEnd() + '\n\n' + reportNarrationInstructions(language, label === '战斗终章');
  }
  const identity = adapter.identity();
  const namespace = adapter.namespace();
  const report = !batch && reportId ? state.reports.find((r) => r.id === reportId) : undefined;
  const prior = report?.deliveries[label];
  const deliveryId = (batch ? state.reportDeliveries[batch.battleId]?.receipts[batch.key]?.deliveryId : prior?.deliveryId) ?? randomId();
  if (prior && ['sent', 'inserted', 'unknown', 'sending'].includes(prior.status)) {
    toast('此战报已发送或投递结果待核对；不会盲目重发'); return;
  }
  const deliveryBefore = batch ? structuredClone(state.reportDeliveries) : undefined;
  if (batch) { try { beginNarrativeDelivery(state.reportDeliveries, batch); } catch (error) { toast(error instanceof Error ? error.message : String(error)); return; } }
  if (batch) state.reportDeliveries[batch.battleId]!.receipts[batch.key]!.deliveryId = deliveryId;
  if (report) report.deliveries[label] = { status: 'sending', deliveryId };
  if (!(await persist())) {
    if (deliveryBefore) state.reportDeliveries = deliveryBefore;
    if (report) report.deliveries[label] = { status: 'failed', detail: '发送前保存失败' };
    toast('未保存，尚未发送；请先重试保存'); return;
  }
  const receipt = await adapter.sendAsUser(text, { deliveryId, ...(runtime.native ? { generate: false } : {}) }).catch((error): DeliveryReceipt => ({status:'failed',detail:String(error),deliveryId}));
  if (identity !== adapter.identity() || namespace !== adapter.namespace()) return;
  // 等待宿主期间，正文通知可能已通过restore替换全部UI副本；按稳定id更新当前战报。
  const currentReport = report && (state.reports.find((r) => r.id === report.id) ?? (state.deletedReport?.report.id===report.id?state.deletedReport.report:undefined));
  if (currentReport) currentReport.deliveries[label] = receipt;
  if (batch) finishNarrativeDelivery(state.reportDeliveries, batch, receipt);
  const saved = (await persist());
  const words: Record<DeliveryReceipt['status'], string> = {
    sent: '已发送给 AI', inserted: '已作为用户消息放入聊天；请手动点击发送' , copied: '已复制，需手动粘贴发送',
    unknown: '投递结果未知，请核对聊天后处理', failed: '发送失败，可重试', sending: '发送中',
  };
  render();
  toast(`${label}${words[receipt.status]}${saved ? '' : '；回执未保存'}`);
}

function jumpToNarrativeError(element: HTMLElement): void {
  const id = element.dataset.id!, root = element.closest('.narrative-proposal');
  const draft = root?.querySelector<HTMLTextAreaElement>('[data-role="narrative-draft"]');
  if (!draft) return;
  const errors = parseProtocol(draft.value).diagnostics;
  const status = root?.querySelector<HTMLElement>('[data-role="narrative-error-position"]');
  if (!errors.length) { if (status) status.textContent = '当前草稿没有解析错误。'; return; }
  const index = (narrativeErrorIndexes.get(id) ?? 0) % errors.length, error = errors[index]!;
  narrativeErrorIndexes.set(id, index + 1);
  draft.closest('details')!.open = true;
  selectTextareaRange(draft, error.start, error.end);
  const before = draft.value.slice(0, error.start), line = before.split('\n').length, column = error.start - before.lastIndexOf('\n');
  if (status) status.textContent = `错误 ${index + 1}/${errors.length}，第${line}行、第${column}列：${error.message}`;
}
function applyUnitUpdate(s: Extract<Suggestion, { kind: 'unit-update' }>): void {
  requireArchiveWritable();
  const stored = storageRecordByRef(s.id, s.name);
  if (!stored) throw new Error(`找不到唯一档案「${s.id ?? s.name}」`);
  const clear = s.clear?.map((id) => STANDARD_CONDITIONS.find((c) => c.id === id || c.name === id)?.id ?? id);
  const next = updateUnitRecord(stored, { ...s, clear }, reg);
  state.storage = state.storage.map((r) => r.id === stored.id ? next : r);
  state.roster = state.roster.filter((u) => u.id !== stored.id || next.hp > 0)
    .map((u) => u.id === stored.id ? materializeStorageUnit(next) : u);
}

function renderLog(): string {
  const report=reportForOutput();
  return renderReportWorkspace(currentBattle(), state.reports, state.selectedReportId, state.reportDeliveries, b => renderLogEntries(state, b), {
    promptSettings:viewSave().promptSettings,
    start:state.activeBattleStart,
    restartReason:report?reportRestartReason(viewSave(),report):undefined,
    restartPreview:reportRestartPreview?.id===report?.id?reportRestartPreview:undefined,
    canUndo:!!state.deletedReport,
    native: runtime.native,
    deletedCurrent:!!currentBattle()&&!!state.deletedReportIds?.includes(battleIdOf(currentBattle()!)),
  });
}

// ---------- 事件 ----------

/** 点选格子、单位或切换行动类型只改查看状态：同步渲染，不进入保存队列，也不切换整页忙碌样式。 */
const MAP_INSPECTION = ['grid-cell', 'grid-inspect-unit', 'grid-mode'];
function inspectBattleMap(el: HTMLElement): void {
  const battle = state.small;
  if (!battle?.battlefield) return;
  battle.withReadOnlyQueries(() => {
    const act = el.dataset.action;
    const query = selectTacticalElement(battle, tacticalView, act === 'grid-cell' ? { cell: Number(el.dataset.cell) }
      : act === 'grid-mode' ? { mode: el.dataset.mode } : { unitId: el.dataset.unit }, tacticalQueries);
    render('view', query);
  });
}

async function handleAction(e: Event): Promise<void> {
  const el = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
  if (!el) return;
  const act = el.dataset.action!;
  if (act === 'llm-notes' || act === 'llm-notes-close') { if (letterDraft) letterDraft.open = false; llmNotesBattle = act === 'llm-notes' && currentBattle() ? battleIdOf(currentBattle()!) : undefined; render('view'); return; }
  if (act === 'letter-open' || act === 'letter-close') {
    const b = currentBattle();
    if (act === 'letter-open' && b && letterRecipients(b).length) {
      llmNotesBattle = undefined;
      letterDraft = letterDraft?.seed === b.seed ? { ...letterDraft, open: true } : { seed: b.seed, open: true, target: letterRecipients(b)[0]!, text: '' };
    } else if (letterDraft) letterDraft.open = false;
    render('view'); return;
  }
  if (act === 'llm-command-stop' && currentBattle()) {
    Object.values(llmCommanders).forEach(c => c.pauseRound(currentBattle()!));
    toast('已取消本次指挥，内置 AI 接管本大回合'); render('battle');
    if (state.small) void resumeSmallTurnIfNeeded();
    return;
  }
  if (act === 'llm-stop' || act === 'llm-command-stop') { stopAutomation(); toast('已取消模型请求'); render('battle'); return; }
  if (['llm-models','llm-worldbooks-refresh','llm-settings-backup','llm-settings-reset','llm-settings-clear','llm-command-params-reset'].includes(act)) { try { await actions[act]!(el); } catch (error) { toast(String(error)); } return; }
  // Navigation never joins the durable-write queue or alters its failure flag.
  if (act === 'workspace-tab') {
    const tab = el.dataset.tab;
    if (WORKSPACES.some(([id]) => id === tab)) { workspaceTab = tab as WorkspaceTab; showWorkspace(workspaceTab); render('none'); }
    return;
  }
  if (act === 'plugin-toggle') {
    stopAutomation(); narrativeScanner.cancel();
    try { await runtime.setEnabled?.(runtime.isEnabled?.() === false); }
    catch (error) { toast(error instanceof Error ? error.message : String(error)); }
    render(); return;
  }
  if (act === 'language-toggle') {
    const language = uiLanguage() === 'en' ? 'zh-CN' : 'en';
    setUiLanguage(language);
    runtime.setLanguage?.(language);
    for (const [id] of WORKSPACES) dirtyWorkspaces.add(id);
    render('view');
    document.querySelector<HTMLElement>('[data-action="language-toggle"]')?.focus({ preventScroll: true });
    return;
  }
  if (act === 'theme-toggle') { const theme = document.body.dataset.theme === 'light' ? 'dark' : 'light'; document.body.dataset.theme = theme; runtime.setTheme?.(theme); return; }
  if (act === 'loadout-skills' || act === 'loadout-skills-close') {
    if (act === 'loadout-skills') {
      const { battle, record, unit } = loadoutSkillContext(el.dataset.id!);
      if (!unit || unit.rulesVersion !== 'v2' || !battle && (record?.retired || record?.status === 'dead')) throw Error('当前单位无法选择技能');
      const reason = battle && battleSkillChangeReason(battle, unit.id); if (reason) throw Error(reason);
      if (controller.migrationReview()) throw Error('请先完成档案迁移预览');
      stopAutomation();
      const ids = new Set(learnedSkills(unit).map(a => a.id));
      loadoutSkills = { id: unit.id, revision: record?.revision, namespace: adapter.namespace(),
        battleId: battle && battleIdOf(battle), factRevision: state.factRevision, deleted: [],
        selected: (battle ? unit.preparedAbilityIds ?? [] : record?.preparedAbilityIds ?? unit.preparedAbilityIds ?? []).filter(id => ids.has(id)) };
    } else loadoutSkills = undefined;
    render('view');
    document.querySelector<HTMLElement>(act === 'loadout-skills' ? '.loadout-skill-dialog input:not(:disabled), .loadout-skill-dialog button' : '[data-action="loadout-skills"]')?.focus({ preventScroll: true });
    return;
  }
  if (act === 'loadout-skill-delete') {
    const draft = loadoutSkills;
    if (!draft || draft.namespace !== adapter.namespace()) throw Error('档案已更新，请重新选择技能');
    const { battle, record, unit } = loadoutSkillContext(draft.id);
    if (battle || draft.battleId) throw Error('战斗结束并提交战果后可删除已学技能');
    if (!record || record.revision !== draft.revision || !unit || !learnedSkills(unit).some(skill => skill.id === el.dataset.id)) throw Error('档案已更新，请重新选择技能');
    const id = el.dataset.id!;
    draft.deleted = draft.deleted.includes(id) ? draft.deleted.filter(value => value !== id) : [...draft.deleted, id];
    render('view');
    return;
  }
  if (act === 'loadout-skills-save') {
    const draft = loadoutSkills, saved = controller.snapshot();
    if (!draft || draft.namespace !== adapter.namespace()) throw Error('档案已更新，请重新选择技能');
    const { battle, unit } = loadoutSkillContext(draft.id);
    if (draft.battleId !== (battle && battleIdOf(battle))) throw Error('战斗已变化，请重新选择技能');
    if (battle) {
      if (draft.deleted.length) throw Error('战斗结束并提交战果后可删除已学技能');
      if (!unit || draft.factRevision !== state.factRevision || draft.factRevision !== (saved.factRevision ?? 0)) throw Error('战况已更新，请重新选择技能');
      const removed = setBattlePreparedSkills(battle, draft.id, draft.selected);
      for (const [unitId, order] of Object.entries(state.orderDraft)) {
        if (removedSkillOrder(draft.id, removed, { unitId, ...order })) state.orderDraft[unitId] = { type: 'hold' };
      }
      tacticalView.mode = 'weapon';
      if (!(await persist())) throw Error(state.saveReceipt?.error ?? '技能选择尚未保存，请重试');
      loadoutSkills = undefined; render(); toast('上场技能已更换');
      return;
    }
    requireArchiveWritable();
    const record = saved.storage?.find(r => r.id === draft?.id && visibleUnitRecord(r));
    if (!draft || draft.namespace !== adapter.namespace() || !record || record.revision !== draft.revision) throw Error('档案已更新，请重新选择技能');
    if (record.retired || record.status === 'dead' || record.snapshot?.rulesVersion !== 'v2') throw Error('当前单位无法选择技能');
    const learned = new Set(record.snapshot.abilities.filter(a => !a.itemSourceId && !a.equipmentSourceId).map(a => a.id));
    if (draft.selected.some(id => !learned.has(id))) throw Error('只能选择当前单位已学技能');
    const selected = draft.selected.filter(id => !draft.deleted.includes(id));
    const next = draft.deleted.length ? forgetUnitRecordSkills(record, draft.deleted, selected, reg)
      : editUnitRecord(record, { ...record, preparedAbilityIds: selected }, reg, state.era);
    const { receipt } = await controller.persistPanel({ ...saved, storage: saved.storage!.map(r => r.id === record.id ? next : r) }, saved.factRevision ?? 0);
    restore(); state.saveReceipt = receipt;
    if (receipt.status === 'failed') throw Error(receipt.error ?? '技能选择尚未保存，请重试');
    loadoutSkills = undefined;
    render('view'); toast('上场技能已保存');
    document.querySelector<HTMLElement>('[data-action="loadout-skills"]')?.focus({ preventScroll: true });
    return;
  }
  if (act.startsWith('worldbook-')) {
    try { await actions[act]?.(el); } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (act === 'grid-pan') { document.querySelector('.grid-camera')?.scrollBy({ left: Number(el.dataset.dx) * 180, behavior: 'auto' }); return; }
  if (act === 'grid-focus') { battleCamera.focus(document.querySelector<HTMLElement>('.grid-cell.selected') ?? undefined); return; }
  if (act === 'grid-overview') {
    battleCamera.browse(); tacticalView.zoom = 'fit'; tacticalView.mapScale = 1; render('view');
    const camera = document.querySelector<HTMLElement>('.grid-camera'); if (camera) changeMapScale(fitMap(camera));
    commitMapScale(); try { localStorage.setItem(MAP_ZOOM_KEY, 'fit'); } catch { /* View preference only. */ } return;
  }
  if (act === 'grid-zoom') {
    const order: MapZoom[] = ['fit', 'large', 'compact'];
    tacticalView.zoom = order[(order.indexOf(tacticalView.zoom ?? 'fit') + 1) % order.length];
    tacticalView.mapScale = 1; commitMapScale();
    try { localStorage.setItem(MAP_ZOOM_KEY, tacticalView.zoom!); } catch { /* 仅本次会话生效 */ }
    render('view'); battleCamera.focus(document.querySelector<HTMLElement>('.grid-cell.selected') ?? undefined); return;
  }
  if (act === 'modal-stop') return;
  if (act === 'narrative-error') { jumpToNarrativeError(el); return; }
  if (act === 'narrative-recognized') { try { await actions[act]?.(el); } catch (error) { toast(error instanceof Error ? error.message : String(error)); } render('view'); return; }
  if (act === 'ai-scan' || act === 'ai-scan-cancel' || act === 'ai-scan-confirm') {
    if (act === 'ai-scan-cancel') { narrativeScanner.cancel(); aiScanDialog = undefined; }
    else if (act === 'ai-scan-confirm') { await confirmAiScan(); return; }
    else { try { requireArchiveWritable(); aiScanDialog = { requirements: '', busy: false }; } catch (error) { toast(error instanceof Error ? error.message : String(error)); } }
    render('view'); return;
  }
  // 单纯查看编队不经过异步物品分发，点击内完成选中与渲染，避免连续点选排成微任务队列。
  if (act === 'formation-select-actor') {
    const b = state.mass;
    if (!b) return;
    selectFormationUnit(b, formationView, state.orderDraft, el.dataset.id!, false, true, formationQueries);
    render('view'); return;
  }
  if (act === 'ride-edit') {
    if (!(el instanceof HTMLButtonElement) || el.matches(':disabled')) return;
    el.disabled = true;
    const context = controller.inventoryContext();
    try {
      const preview = controller.previewInventory(rideEditAction(el));
      const receipt = await controller.commitInventoryPreview(preview);
      if (context !== controller.inventoryContext()) return;
      if (receipt.status === 'failed') throw Error(receipt.error ?? '保存失败');
      restore(); render();
    } catch (error) { if (context === controller.inventoryContext()) toast(error instanceof Error ? error.message : String(error)); }
    finally { el.disabled = false; }
    return;
  }
  if ((await inventoryPanel.handleAction(el))) return;
  battleSaveFailed = false;
  if (act === 'save-retry') { await actions[act]?.(el); render(); return; }
  if(['report-delete','report-restore','report-restart','report-restart-cancel','report-restart-confirm'].includes(act)) {
    try {
      if(act==='report-restart') {
        const report=state.reports.find(r=>r.id===el.dataset.id);if(!report)throw Error('战报不存在');
        const reason=reportRestartReason(controller.snapshot(),report);if(reason)throw Error(reason);
        reportRestartPreview={id:report.id,revision:state.factRevision,namespace:adapter.namespace()};
      } else if(act==='report-restart-cancel')reportRestartPreview=undefined;
      else {
        const review=reportRestartPreview;
        if(act==='report-restart-confirm'&&(!review||review.id!==el.dataset.id||review.namespace!==adapter.namespace()||review.revision!==Number(el.dataset.revision)))throw Error('重战预览已经过期');
        const receipt=act==='report-delete'?(await controller.deleteBattleReport(el.dataset.id!)):act==='report-restore'?(await controller.restoreBattleReport()):(await controller.restartBattleReport(review!.id,review!.revision,randomSeed()));
        state.saveReceipt=receipt;if(receipt.status==='failed')throw Error(receipt.error??'未保存，本次操作未生效');
        if(act==='report-restart-confirm') {
          reportRestartPreview=undefined;
          const restarted=currentBattle();
          if(restarted&&!Object.keys(state.encounterContext?.llmCommanders??{}).length) {
            const context=await prepareLlmCommanders(restarted,state.encounterContext,undefined,restarted);
            if(context?.llmCommanders) {
              state.encounterContext=context;
              if(state.activeBattleStart) state.activeBattleStart.encounterContext=savedLlmContext(context,true);
              openingSavedFor=undefined;
              if(!(await persist()))throw Error(state.saveReceipt?.error??'指挥官记录尚未保存');
              toast('旧战报未保存开局指挥记录，已重新准备LLM指挥官');
            }
          }
          Object.assign(tacticalView,{selectedId:state.small?.active?.id,targetId:undefined,cell:undefined,inspectedCell:undefined,mode:'weapon'});
          Object.assign(formationView,{selectedId:undefined,inspectedId:undefined,nodeId:undefined});
          workspaceTab='battle';showWorkspace('battle');
          if(state.small)(await runAuto());(await persist());toast('已恢复原开局，重战结果将替换原战果');
        } else toast(act==='report-delete'?'战报已删除，可撤销；已入账战果保留':'战报已恢复');
      }
    } catch(error) { toast(error instanceof Error?error.message:String(error)); }
    render('view');return;
  }
  if (act === 'formation-command-focus') {
    document.querySelector('.formation-command')?.scrollIntoView({ block: 'start' });
    return;
  }
  if (['formation-unit', 'formation-cell'].includes(act)) {
    const b = state.mass;
    if (!b) return;
    const before = JSON.stringify(state.orderDraft), editable = !massAutoCommand() && !b.isOver() && !b.planningLocked;
    try {
      if (act !== 'formation-cell') selectFormationUnit(b, formationView, state.orderDraft, el.dataset.id!, editable, false, formationQueries);
      else {
        const node = FORMATION_NODES.find((n) => n.id === el.dataset.node);
        if (node) {
          formationView.nodeId = node.id;
          const selected = formationSelection(b, formationView, state.orderDraft, formationQueries);
          const move = selected.choices.flatMap((c) => c.targets).find((t) => !t.id && t.preview.destination?.id === node.id && ['rank-forward', 'rank-back', 'shift-left', 'shift-right'].includes(t.order.type));
          if (editable && selected.actor && move) state.orderDraft[selected.actor.id] = orderDraft(move.order);
        }
      }
      if (JSON.stringify(state.orderDraft) !== before) {
        render('view'); const saved = await persist({ battleUnchanged: true }); render(saved ? 'none' : 'view'); return;
      }
    } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
    render('view'); return;
  }
  if (['unit-detail', 'role-detail', 'log-detail', 'manage-toggle', 'unit-conversion-preview', 'unit-conversion-cancel'].includes(act)) {
    try { (await actions[act]?.(el)); } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
    render(); return;
  }
  if (act === 'narrative-review') {
    workspaceTab = 'units'; showWorkspace(workspaceTab); render('none');
    const history = document.querySelector<HTMLDetailsElement>('.narrative-history');
    if (history) { history.open = true; history.scrollIntoView({ block: 'nearest' }); }
    return;
  }
  if (['gen-add', 'gen-toggle', 'storage-edit', 'storage-preview', 'manage-cancel-edit', 'builder-skill-add', 'builder-skill-remove', 'builder-cancel-preview', 'builder-confirm'].includes(act)) {
    try { await actions[act]?.(el); } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
    render(); return;
  }
  if (MAP_INSPECTION.includes(act)) { inspectBattleMap(el); return; }
  if (act === 'grid-flight' || act === 'grid-retreat') {
    tacticalView.mode = act === 'grid-retreat' ? 'retreat' : el.dataset.airborne === 'true' ? 'flight:takeoff' : 'flight:land';
    tacticalView.cell = undefined; render('view'); return;
  }
  // 相机/主题是纯视图操作，不保存、不重新渲染，也不触发自动回合。
  if (act === 'battle-replay' || act === 'battle-highlight') { replayBattleTrace(act === 'battle-highlight' ? Number(el.dataset.event) : undefined); return; }
  if (act === 'grid-command-focus') { document.querySelector('.grid-command')?.scrollIntoView({ block: 'start' }); return; }
  if (act.startsWith('out-') || act === 'delivery-generate') {
    await actions[act]?.(el); return;
  }
  if (act === 'archive-reload') {
    await runtime.reloadArchive?.(); render(); return;
  }
  if (act === 'narrative-scan' || act === 'pending-scan') {
    if (controller.migrationReview()) throw Error('请先核对并接受迁移预览，再扫描回复');
    await scanLastMessage({ manual: true });
    render(); return;
  }
  let completed = false;
  try {
    completed = await executePanelAction(act, async () => { await actions[act]?.(el); });
  } catch (err) {
    toast(`⚠ ${err instanceof Error ? err.message : String(err)}`);
  }
  render(EARLY_BATTLE_RESULT.includes(act) && completed ? 'none' : 'all');
}

/** Shared by UI buttons and game-level MCP commands, including reactions and durable auto turns. */
const EARLY_BATTLE_RESULT = ['grid-execute', 'grid-move', 'grid-endturn', 'grid-mobile-endturn', 'grid-auto', 'mass-resolve'];
async function executePanelAction(act: string, task: () => void | Promise<void>): Promise<boolean> {
  if (playerDiplomacy() && act !== 'diplomacy-reply') throw Error('请先答复投降或撤军提议');
  clearBattleQueries();
  const actionBattle = currentBattle();
  const wasSettled = state.xpSettled;
  const platformProgress = act === 'small-platform' && actionBattle instanceof SmallBattle ? battleProgress(actionBattle) : undefined;
  const identity = adapter.identity(), namespace = adapter.namespace(), context = controller.inventoryContext(), workerEpoch = battleWorkerEpoch;
  const valid = () => identity === adapter.identity() && namespace === adapter.namespace() && context === controller.inventoryContext()
    && workerEpoch === battleWorkerEpoch && (!actionBattle || currentBattle() === actionBattle);
  return executeAndSave(async () => {
    if (controller.migrationReview() && !act.startsWith('migration-') && !['log-detail', 'unit-detail', 'modal-stop'].includes(act)) throw new Error('先核对迁移预览；预览期间不会改写原档或推进战斗');
    await task();
    if (!valid()) return;
    if (state.small) prefetchCommandIntents(state.small);
    if (battleSaveFailed) { const receipt = state.saveReceipt; restore(); state.saveReceipt = receipt; render(); return; }
    const platformEndedTurn = platformProgress !== undefined && state.small && platformProgress !== battleProgress(state.small);
    if (state.small && (platformEndedTurn || ['grid-endturn', 'grid-mobile-endturn', 'grid-auto', 'small-start', 'mass-start'].includes(act)
      || smallActorBlocked(state.small))) {
      // 先保存动作及反应结果，再跳过失能行动者并执行后续自动回合。
      const active = state.small.active;
      if (active && !state.small.isOver() && (smallActorBlocked(state.small) || aiActsFor(state.small, active, allyControlDefaults()))) {
        if (!(await persistBattleResult())) return;
        await runAuto();
      }
      tacticalView.selectedId = state.small.active?.id; tacticalView.targetId = undefined; tacticalView.cell = undefined;
    }
    if (state.small?.battlefield && state.small.isOver()) (await onBattleEnded());
  }, async () => {
    if (battleSaveFailed || !valid()) return false;
    // 本次操作的结算已经等待过持久化，不能再把同一份战果写一遍。
    if (actionBattle && !wasSettled && state.xpSettled && actionBattle.isOver()) return true;
    return EARLY_BATTLE_RESULT.includes(act) && currentBattle() ? persistBattleResult() : persist();
  }, () => { if (actionBattle) restore(); });
}

/** 扫描互斥标记：事件+轮询可能同时触发，防止并发双扫导致重复录入 */

/** loader 常驻监听写入的「生成完毕待扫」标记（主窗口 localStorage，与面板同源共享） */
const SCAN_PENDING_KEY = 'tavern-battle:scan-pending';

function readScanPendingMarker(): number {
  try {
    const raw = localStorage.getItem(SCAN_PENDING_KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

function clearScanPendingMarker(): void {
  try {
    localStorage.removeItem(SCAN_PENDING_KEY);
  } catch {
    /* localStorage 不可用则忽略 */
  }
}

/** 补扫：面板关闭/重开期间完成的生成由 loader 标记驱动补一次扫描（processedRaws 去重保证幂等） */
function catchUpScan(): void {
  if (!adapter.inTavern) return;
  if (readScanPendingMarker() <= state.lastScanAt) return;
  void scanLastMessage().then((changed) => {
    if (changed && !state.editingUnit) render();
  });
}

/** 自动扫描沿用生成绑定；手动重扫刷新待处理回复，已提交来源继续去重。 */
async function scanLastMessage(opts: { manual?: boolean } = {}): Promise<boolean> {
  await controller.scan(undefined, opts);
  if (opts.manual) toast('已按完整协议与消息来源扫描；结果见剧情档案同步');
  return true;
}

/** 标记一条建议 raw 已处理（批准/拒绝都算），后续扫描不再重复录入 */
function markProcessed(raw: string): void {
  if (!state.processedRaws.includes(raw)) state.processedRaws.push(raw);
  if (state.processedRaws.length > 400) state.processedRaws = state.processedRaws.slice(-400);
}

/** 批准一条建议并落地 */
async function approveSuggestion(s: Suggestion): Promise<void> {
  if (['take', 'add', 'give', 'unit-set', 'effect', 'bless', 'unbless', 'affect', 'unaffect', 'reforge', 'learn'].includes(s.kind)) throw new Error('物品数量变更、转移、完整单位修改、改造和增减益请通过剧情档案同步整批审查，旧无来源记录不能直接执行');
  switch (s.kind) {
    case 'recover': throw new Error('战外治疗请通过剧情档案同步整批审查');
    case 'status': {
      requireArchiveWritable();
      const stored = storageRecordByRef(undefined, s.target);
      if (!stored) throw new Error('状态目标缺失或同名不唯一');
      const target = materializeStorageUnit(stored);
      target.conditions.push({ id: s.conditionId, dur: s.dur });
      const next = unitRecordFromCombatant(target, stored, { kind: 'update' });
      state.storage = state.storage.map((r) => r.id === stored.id ? next : r);
      state.roster = state.roster.map((u) => u.id === stored.id ? materializeStorageUnit(next) : u);
      toast(`${s.target} 获得状态【${s.conditionId}】${s.dur} 回合（下次战斗生效）`);
      break;
    }
    case 'xp': {
      requireArchiveWritable();
      const candidates = state.roster.filter(u => u.side === 'ally' && u.scale === 'hero');
      if (candidates.length !== 1) throw Error('经验事件需要唯一我方个体；请通过unit_set的真实id指定经验目标');
      const rosterTarget = candidates[0];
      const target = rosterTarget && state.storage.some((r) => r.id === rosterTarget.id)
        ? materializeStorageUnit(state.storage.find((r) => r.id === rosterTarget.id)!)
        : undefined;
      if (!target) throw new Error('无友方英雄可入账经验');
      const r = applyXp(target, s.amount, reg);
      const rosterIndex = state.roster.findIndex((u) => u.id === target.id);
      if (rosterIndex >= 0) state.roster[rosterIndex] = JSON.parse(JSON.stringify(target)) as Combatant;
      const storageIndex = state.storage.findIndex((u) => u.id === target.id);
      const previous = storageIndex >= 0 ? state.storage[storageIndex] : undefined;
      const record = unitRecordFromCombatant(target, previous, { transient: !!previous?.transient });
      if (storageIndex >= 0) state.storage[storageIndex] = record;
      else state.storage.push(record);
      toast(r.levelsGained > 0 ? `${target.name} +${displayNumber(s.amount)} 经验，升级 等级${r.fromLevel}→等级${r.toLevel}！` : `${target.name} +${displayNumber(s.amount)} 经验`);
      break;
    }
    case 'field': {
      // 环境声明：AI 叙述战场时输出 <field env="…"/>，面板落库供下次开战（战斗中环境已固化）
      state.field = s.env;
      state.lighting = s.light ?? (s.env === 'night' ? 'night' : 'day');
      const inBattle = !!(state.small || state.mass);
      toast(`战场环境已设为「${FIELD_LABELS[s.env] ?? s.env}」${inBattle ? '（本场已固化，下场战斗生效）' : '（开战时生效）'}`);
      break;
    }
    case 'deploy': {
      const r = storageRecordByRef(s.id, s.name);
      if (!r) throw new Error(`档案库中找不到 id=${s.id} 的单位`);
      const added = rosterEditor.deployStorageRecord(r);
      toast(added ? `已选择 ${r.name}（${displayNumber(r.hp)}/${displayNumber(r.base.hpMax)}）进入上场编制` : `${r.name} 已在上场编制中，无需重复选择`);
      break;
    }
    case 'unit-update': {
      applyUnitUpdate(s);
      toast(`已更新 ${s.name ?? s.id}${s.reason ? `：${s.reason}` : ''}`);
      break;
    }
    case 'spawn': {
      if (!Number.isInteger(s.count) || s.count < 1 || s.count > MAX_SPAWN_COUNT) throw new Error(`单次新建卡数须在 1–${MAX_SPAWN_COUNT} 之间`);
      // 正文对应层：装备/特质/人设从 AI 描述映射到生成输入（匹配不到的按曲线基准+原名生成）
      // 武器显示名：weapon="名字:种类L等级" 的名字段（旧格式无名字段则用原文）——面板一律显示它
      const weaponLabel = s.weaponName ?? s.weapon;
      const weaponId = weaponLabel
        ? Object.values(WEAPON_LIBRARY).find((w) => w.name === weaponLabel)?.id
        : undefined;
      // 护甲解析优先级：AI 显式 档位+等级（armorTier/armorLevel，减伤按它算）> 命中护甲库专有名（armorId）> 自由文本名
      const armorId = s.armor && s.armorTier === undefined
        ? Object.values(ARMOR_LIBRARY).find((a) => a.name === s.armor)?.id
        : undefined;
      const armorName = s.armorName ?? (!armorId && s.armorTier === undefined && s.armor ? s.armor : undefined);
      const traits = [...new Set((s.traits ?? [])
        .map((t) => resolveTraitId(t, reg))
        .filter((x): x is string => !!x))];
      if (s.leader) {
        // 敌方首领：统率光环
        if (!traits.includes('commander')) traits.push('commander');
      }
      // side：spawn 标签可选 ally（生成玩家/友军单位），缺省 enemy（向后兼容）
      const side = s.side ?? 'enemy';
      // 刻度：AI 显式声明个体/编队优先；缺省按当前战斗规模
      const scale = s.scale ?? (state.mode === 'mass' ? 'company' : 'hero');
      // 武器解析优先级：AI 显式 种类+等级(weaponClass+weaponLevel，伤害/射程按它算) > 命中武器库专有名(weaponId) > 自由文本名(weaponName)
      // 例如 weapon="裂颅者:斧L6" → weaponName=裂颅者（面板显示）+ weaponClass=axe + weaponLevel=6（数值来源）
      // 副武器（weapon2）：同样优先级，仅显式声明才有，种类与主武器相同
      const sidearmLabel = s.weapon2Name ?? s.weapon2;
      const sidearmId = sidearmLabel
        ? Object.values(WEAPON_LIBRARY).find((w) => w.name === sidearmLabel)?.id
        : undefined;
      for (let i = 0; i < s.count; i++) {
        (await addUnit(
          {
            name: s.name, side, archetype: s.archetype,
            scale, level: s.level, traits, era: state.era, unarmed: !weaponLabel && !s.weaponClass,
            ...(s.weaponClass
              ? { bonuses:s.bonuses,weaponBonuses:s.weaponBonuses,sidearmBonuses:s.weapon2Bonuses,armorBonuses:s.armorBonuses,weaponClass: s.weaponClass, weaponLevel: s.weaponLevel ?? 1, weaponName: weaponLabel }
              : weaponId ? { weaponId } : s.weapon ? { weaponName: s.weapon } : {}),
            ...(s.weapon2
              ? s.weapon2Class
                ? { sidearmClass: s.weapon2Class, sidearmLevel: s.weapon2Level ?? 1, sidearmName: sidearmLabel }
                : sidearmId ? { sidearmId } : { sidearmName: sidearmLabel }
              : {}),
            ...(armorId
              ? { armorId }
              : s.armorTier !== undefined
                ? { armorTier: s.armorTier }
                : armorName
                  ? { armorName }
                  : {}),
            ...(s.armorLevel ? { armorLevel: s.armorLevel } : {}),
            ...(s.skills?.length
              ? { abilityBlueprints: s.skills.map((k) => ({ id: k.blueprintId, bonuses:k.bonuses, ...(k.level ? { level: k.level } : {}), ...(k.name ? { name: k.name } : {}) })) }
              : {}),
          },
          { encounter: true },
        ));
      }
      const sideWord = side === 'ally' ? '我方' : '敌方';
      const bits = [
        weaponLabel, sidearmLabel ? `副武器${sidearmLabel}` : '', armorName ?? s.armor,
        s.skills?.length ? `技能×${s.skills.length}` : '',
        s.traits?.length ? `特质×${traits.length}` : '', s.leader ? '首领' : '',
      ].filter(Boolean).join('·');
      toast(`已生成${s.side === 'ally' ? '同伴' : '遭遇'}：${s.name}×${s.count}（${sideWord}·${scaleLabel({ scale, rulesVersion: 'v2' })}${bits ? '｜' + bits : ''}）`);
      break;
    }
  }
  markProcessed(s.raw);
  state.pending = state.pending.filter((p) => p.raw !== s.raw);
  (await persist());
}

/** 战后经验入账：击杀/参战/指挥加成写回编制单位，跨阈值自动按曲线升级 */
async function settleXp(allowUnfinished = false): Promise<void> {
  const b = currentBattle();
  if (!b || (!b.isOver() && !allowUnfinished)) throw new Error('战斗尚未结束');
  const { changes, message } = settleBattle(b, state, reg);
  Object.assign(state, changes);
  if (!(await persist())) throw new Error('战果未保存，档案提交已撤回；战斗存档记录仍在，可重试');
  render('battle');
  toast(message);
}

async function resolveMassRound(expectedRound: number, expectedSeed?: string): Promise<void> {
  clearBattleQueries();
  const b = state.mass!;
  if (expectedRound !== b.round || expectedSeed && expectedSeed !== b.seed) throw new Error('旧回合按钮已失效');
  if (playerDiplomacy(b)) return;
  const snapshot = structuredClone(b.toSnapshot()), drafts = structuredClone(state.orderDraft), valid = battleStepGuard(b);
  try {
    const settings = llmSettingsView().settings;
    if (!stateCommanders().enemy && llmCommanders.enemy.canPrepare(b, settings)) {
      await ensureBattleCommander(b, 'enemy');
      if (!valid()) return;
    }
    const commandState = state.encounterContext?.llmCommanders?.enemy, settingsKey = JSON.stringify(settings), llmCommander = llmCommanders.enemy;
    const command = llmCommander.available(b, settings, commandState)
      ? await llmCommander.mass(b, commandState!, settings, () => valid() && JSON.stringify(readLlmSettings()) === settingsKey) : undefined;
    if (!valid()) return;
    if (command?.commandState.decision) {
      state.encounterContext!.llmCommanders!.enemy = command.commandState;
      if (applyCommanderDiplomacy(b, command.commandState)) { await persist(); render('battle'); return; }
    }
    const result = b.rng instanceof SeededRng ? await battleWorker.run({ kind: 'mass', snap: snapshot, rules: b.rules,
      traits: b.traitRegistry, conditions: b.conditions.all(), summons: !!b.summonUnit,
      drafts, automatic: massAutoCommand(), expectedRound, enemyOrders: command?.orders }) : undefined;
    if (!valid()) return;
    clearBattleQueries();
    if (result) applyBattleStep(b, result); else executeMassPlan(b, drafts, massAutoCommand(), expectedRound, command?.orders);
    if (command) state.encounterContext!.llmCommanders!.enemy = command.commandState;
    state.orderDraft = {};
  } catch (error) {
    if (error instanceof CommandCancelled) return;
    if (!valid()) return;
    state.mass = MassBattle.fromSnapshot(snapshot, { traitRegistry: reg, summonUnit }); state.orderDraft = drafts;
    throw error;
  }
  if (b.isOver()) {
    if (!b.log.some((l) => l.kind === 'battle-end')) b.log.push({ round: b.round, kind: 'battle-end', text: b.winner() === 'ally' ? '会战胜利' : b.winner() === 'enemy' ? '会战失利' : '会战僵持' });
    (await onBattleEnded());
  }
}

function playerPreparationScope(): string {
  return JSON.stringify([adapter.identity(), adapter.namespace(), state.mode, state.roster, state.field, state.lighting, state.mapLayout, state.objectiveMode, state.siegeAttacker, state.protagonistId]);
}
function preparationSetup(mode = effectiveMode()): EncounterSetup {
  return { mode, field: state.field || 'plains', lighting: state.lighting,
    mapLayout: mode === 'mass' ? 'standard' : state.mapLayout,
    objectiveMode: mode === 'mass' ? 'annihilation' : state.objectiveMode, siegeAttacker: state.siegeAttacker };
}
function playerPreparationInputs() {
  const ids = narrativeIds({ ...controller.snapshot(), storage: state.storage });
  return { scope: playerPreparationScope(), roster: state.roster, protagonistId: state.protagonistId,
    setup: preparationSetup(),
    unitBindings: Object.fromEntries(state.roster.map(u => [ids.publicId(u.id), u.id])),
    sources: narrativeMapSources(recentContextMessages().slice(-llmSettingsView().settings.windowSize)).sources };
}
function applyPlayerPreparation(input: Record<string, unknown>): void {
  if (currentBattle()) throw Error('请先结束并收兵；准备配置只用于下一场');
  if (runtime.canWrite && !runtime.canWrite()) throw Error(runtime.writeBlockReason?.() ?? '档案尚未就绪');
  playerPreparation.apply(input, playerPreparationInputs()); render('view');
}
async function startContextualBattle(requestedMode:'small'|'mass'):Promise<void> {
  if (mcpPrepared && mcpPrepared.fingerprint === preparationFingerprint()) { await startMcpPrepared(mcpPrepared); return; }
  const upgrade = rosterUpgradeReason(state.roster);
  if (upgrade) throw Error(upgrade);
  if (state.roster.some(u=>u.rulesVersion==='v2'&&u.damageModel!=='wounds-v2')) {
    controller.reviewBalanceUpgrade(); restore(); render(); return;
  }
  let context:LlmEncounterContext|undefined = playerPreparation.resolve(playerPreparationScope());
  prepareRosterForBattle();
  if (!rosterHasBothSides()) throw Error('开战前必须有可参战的我方与任务所需对手');
  const settings=llmSettingsView().settings;
  const seed = randomSeed();
  let preparedField: ReturnType<typeof generatedLayeredField> | undefined;
  const setup = preparationSetup(requestedMode);
  if(settings.enabled && !context) {
    const namespace=adapter.namespace(), identity=adapter.identity(), revision=state.factRevision,
      generation=controller.inventoryContext(), settingsKey=JSON.stringify(settings), rosterKey=JSON.stringify(state.roster), setupKey=JSON.stringify([state.mode,state.field,state.lighting,state.mapLayout,state.objectiveMode,state.siegeAttacker,state.protagonistId]);
    const messages=recentContextMessages(), messagesKey=JSON.stringify(messages);
    const valid=()=>!currentBattle() && adapter.namespace()===namespace && adapter.identity()===identity && state.factRevision===revision
        && controller.inventoryContext()===generation && JSON.stringify(readLlmSettings())===settingsKey && JSON.stringify(state.roster)===rosterKey
        && JSON.stringify([state.mode,state.field,state.lighting,state.mapLayout,state.objectiveMode,state.siegeAttacker,state.protagonistId])===setupKey
        && JSON.stringify(recentContextMessages())===messagesKey && (!runtime.canWrite||runtime.canWrite());
    const unitNotes=Object.fromEntries(state.storage.filter(u=>state.roster.some(c=>c.id===u.id)).map(u=>[u.id,u.note??'']));
    const pending=llmContext.select({roster:state.roster,setup,messages,unitNotes,narrativeIdState:controller.snapshot(['narrativeIdState']).narrativeIdState,scope:JSON.stringify([identity,namespace,generation]),onStage:()=>render('battle')},state.simpleBattle === undefined ? settings : {...settings, selectBattleScale:false},valid, result => {
      if (result.mode !== 'small') return;
      const tags = [...new Set([result.field, ...(result.objectiveMode === 'siege' ? ['siege'] : []), ...(result.mapLayout === 'indoor' ? ['indoor'] : [])])];
      preparedField = generatedLayeredField(seed, result.mapLayout === 'indoor' ? 5 : 7, result.mapLayout === 'indoor' ? 7 : 13, tags,
        { roster: state.roster, attackingSide: result.siegeAttacker, design: result.mapDesign, plan: result.battlefieldPlan, unitBindings: result.unitBindings });
      preparedField = prepareBattleObjective(preparedField, state.roster, result.objectiveMode, state.protagonistId, result.siegeAttacker, result.vipId);
      if (result.layoutNotes?.length) preparedField.generation!.notes = [...result.layoutNotes, ...preparedField.generation!.notes ?? []];
    });
    render('battle');
    context=await pending;
    if (!valid()) throw Error('准备信息已变化，尚未开始战斗');
    state.mode=context.mode;state.field=context.field;state.lighting=context.lighting;
    if (context.mode === 'small') { state.mapLayout=context.mapLayout;state.objectiveMode=context.objectiveMode;state.siegeAttacker=context.siegeAttacker; }
  }
  let mode=context?.mode??requestedMode;
  if(!context) {
    const manual=encounterRequest({roster:state.roster,setup,
      settings:{...normalizeContextSettings(),battleMode:requestedMode,enemy:'manual',scene:'manual'},messages:[],windowSize:0,roles:[],phase:'preparation'}).base;
    mode=manual.mode;
  }
  const before = captureBattleArchive({
    ...controller.snapshot(), storage: state.storage, inventory: state.inventory, rosterIds: state.roster.map(u => u.id),
    protagonistId: state.protagonistId, commanderId: state.commanderId, encounterIds: [...state.encounterIds], lastBattleUnitIds: state.lastBattleUnitIds,
  });
  const battle = buildEncounter({
    roster: state.roster, setup: preparationSetup(mode), context, seed: mode === 'small' ? seed : randomSeed(),
    protagonistId: state.protagonistId, commanderId: state.commanderId, nonLethal: state.nonLethal, registry: reg, summonUnit, preparedField,
  });
  context = await prepareLlmCommanders(battle, context);
  state.activeBattleStart = captureBattleStart(battle, before, context);
  state.selectedReportId = undefined;
  state.small = battle instanceof SmallBattle ? battle : null;
  state.mass = battle instanceof MassBattle ? battle : null;
  state.encounterContext = context;
  state.xpSettled = false;
  if (state.small) {
    tacticalView.selectedId = state.small.active?.id;
    tacticalView.cell = undefined;
  }
  await persist();
  playerPreparation.clear();
}
async function ensureBattleCommander(battle: SmallBattle | MassBattle, side: 'enemy' | 'neutral'): Promise<void> {
  const context = await prepareLlmCommanders(battle, state.encounterContext, undefined, battle, side);
  if (currentBattle() === battle && context) state.encounterContext = context;
}

async function prepareLlmCommanders(battle: SmallBattle | MassBattle, context?: LlmEncounterContext,
  preparation?: { setup: EncounterSetup; roster: Combatant[] }, expectedBattle: SmallBattle | MassBattle | null = null, onlySide?: 'enemy' | 'neutral'): Promise<LlmEncounterContext | undefined> {
  const settings = llmSettingsView().settings;
  if (!settings.enabled || !settings.commandEnemy) return context;
  const identity = adapter.identity(), namespace = adapter.namespace(), generation = controller.inventoryContext(),
    fingerprint = preparationFingerprint(), settingsKey = JSON.stringify(settings), messagesKey = JSON.stringify(recentContextMessages());
  const valid = () => currentBattle() === expectedBattle && identity === adapter.identity() && namespace === adapter.namespace()
    && generation === controller.inventoryContext() && fingerprint === preparationFingerprint()
    && JSON.stringify(readLlmSettings()) === settingsKey && messagesKey === JSON.stringify(recentContextMessages()) && (!runtime.canWrite || runtime.canWrite());
  const narrative = recentContextMessages().slice(-settings.windowSize).map(m => ({ role: m.role, text: stripThinking(m.text) }));
  const setup = preparation?.setup ?? preparationSetup(), roster = preparation?.roster ?? state.roster;
  const commands: NonNullable<LlmEncounterContext['llmCommanders']> = {};
  for (const side of ['enemy', 'neutral'] as const) {
    if (onlySide && side !== onlySide || !commandsFaction(settings, side) || !battle.combatants.some(u => u.side === side && u.hp > 0 && u.status === 'ready')) continue;
    const command = await llmCommanders[side].prepare(battle, narrative, { objectiveMode: context?.objectiveMode ?? setup.objectiveMode,
      field: context?.field ?? setup.field, commander: context?.commanders?.[side] }, settings, valid);
    if (!valid()) throw Error('准备信息已变化，尚未开战');
    if (command) commands[side] = command;
  }
  if (!Object.keys(commands).length) return context;
  const base = context ?? encounterRequest({ roster, setup: { ...setup, mode: battle instanceof SmallBattle ? 'small' : 'mass' },
    settings: { ...normalizeContextSettings(), enemy: 'manual', scene: 'manual' }, messages: [], windowSize: 0, roles: [], phase: 'preparation' }).base;
  return { ...base, llmCommanders: onlySide ? {...context?.llmCommanders, ...commands} : commands };
}

const actions: Record<string, (el: HTMLElement) => void | Promise<void>> = {
  'llm-worldbooks-refresh': () => llmWorldbookPicker.refresh(),
  'storage-recover': async el => { await recoverPlayerUnits([el.dataset.id!], false); toast('战后恢复已保存，可再次加入参战队伍'); },
  'player-preparation-apply': () => applyPlayerPreparation({
    ...(playerPreparation.commanders.trim() ? { commanders: JSON.parse(playerPreparation.commanders) } : {}),
    ...(playerPreparation.battlefield.trim() ? { battlefield: JSON.parse(playerPreparation.battlefield) } : {}),
  }),
  'player-preparation-clear': () => { playerPreparation.clear(); render('view'); },
  'llm-models': async (button) => {
    const settings = readLlmSettings(), key = llmConnectionKey(settings);
    button.setAttribute('disabled', '');
    try {
      const models = await llmContext.models(settings);
      const latest = readLlmSettings();
      if (llmConnectionKey(latest) !== key) { toast('连接或模型已改变，请重新拉取'); return; }
      saveLlmSettings({...latest, models});
      llmDiagnostic = `已保存 ${models.length} 个模型；请选择要使用的模型。`;
      render('view');
    } finally { button.removeAttribute('disabled'); }
  },
  'delivery-generate': async el => {
    if (!runtime.retryGeneration || !el.dataset.delivery) throw Error('当前酒馆没有独立重试生成接口');
    const identity = adapter.identity(), namespace = adapter.namespace(), context = controller.inventoryContext();
    const receipt = await runtime.retryGeneration(el.dataset.delivery);
    if (identity !== adapter.identity() || namespace !== adapter.namespace() || context !== controller.inventoryContext()) return;
    if (el.dataset.key) finishNarrativeDelivery(state.reportDeliveries, { battleId: el.dataset.battle!, key: el.dataset.key }, receipt);
    else if (el.dataset.label) { const report = state.reports.find(item => item.id === el.dataset.battle); if (report) report.deliveries[el.dataset.label] = receipt; }
    await persist();
  },
  'llm-settings-backup': () => {
    const url = URL.createObjectURL(new Blob([llmSettingsBackup()], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'battle-model-settings-backup.json'; link.click(); URL.revokeObjectURL(url);
  },
  'llm-settings-reset': () => { resetLlmSettings(true); stopAutomation(); llmDiagnostic = '已重置选项，保留原连接'; render('view'); },
  'llm-command-params-reset': () => {
    const settings = readLlmSettings(); settings.commandThinkingOffParams = COMMAND_THINKING_OFF_PARAMS;
    delete settings.commandThinkingOffDraft;
    saveLlmSettings(settings); stopAutomation(); llmDiagnostic = '已恢复 DeepSeek 默认关闭思考参数'; render('view');
  },
  'llm-settings-clear': () => { resetLlmSettings(false); stopAutomation(); llmDiagnostic = '已清空副API配置和Key，使用手动配置'; render('view'); },
  'out-delta': async () => { const batch = makeNarrativeBatch(currentBattle() ?? undefined, reportForOutput(), state.reportDeliveries, 'delta', undefined, uiLanguage()); void (await sendToAi(batch.text, '新增战况', undefined, batch)); },
  'out-epilogue': async () => { const batch = makeNarrativeBatch(currentBattle() ?? undefined, reportForOutput(), state.reportDeliveries, 'epilogue',state.activeBattleStart,uiLanguage()); void (await sendToAi(batch.text, '战斗终章', undefined, batch)); },
  'delivery-review': (el) => { finishNarrativeDelivery(state.reportDeliveries, {battleId:el.dataset.battle!,key:el.dataset.key!}, {status:el.dataset.result === 'sent' ? 'sent' : 'failed',detail:'玩家核对聊天后确认'}); },
  'trait-source-revoke': async (el) => {
    const receipt = (await controller.revokeBlessing(el.dataset.unit!, el.dataset.source!, Number(el.dataset.revision), el.dataset.context!));
    if (receipt.status === 'failed') throw new Error(receipt.error ?? '保存失败，效果没有解除');
  },
  'unit-conversion-preview': (el) => {
    requireArchiveWritable(); const before = state.storage.find((r) => r.id === el.dataset.id)!;
    unitConversion = { namespace: adapter.namespace(), context: controller.inventoryContext(), factRevision: state.factRevision, before: structuredClone(before), after: previewUnitConversion(before, reg) };
  },
  'unit-conversion-cancel': () => { unitConversion = undefined; },
  'unit-conversion-export': () => {
    if (!unitConversion) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(unitConversion.before, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'unit-before-v2.json'; link.click(); URL.revokeObjectURL(url);
  },
  'unit-conversion-commit': async () => {
    requireArchiveWritable(); const review = unitConversion;
    if (!review || review.namespace !== adapter.namespace() || review.context !== controller.inventoryContext() || review.factRevision !== state.factRevision) throw new Error('更新规则预览已经过期');
    const original = state.storage.find((r) => r.id === review.before.id);
    if (!original || JSON.stringify(original) !== JSON.stringify(review.before)) throw new Error('单位已有新战斗记录，请重新预览');
    state.storage = state.storage.map((r) => r.id === original.id ? review.after : r);
    state.roster = state.roster.map((u) => u.id === original.id ? materializeUnitRecord(review.after, reg) : u);
    if (!(await persist())) throw new Error('保存失败，更新规则未提交');
    unitConversion = undefined;
  },
  'unit-conversion-undo': async (el) => {
    requireArchiveWritable(); const current = state.storage.find((r) => r.id === el.dataset.id)!;
    const restored = undoUnitConversion(current);
    state.storage = state.storage.map((r) => r.id === current.id ? restored : r);
    state.roster = state.roster.map((u) => u.id === current.id ? materializeUnitRecord(restored, reg) : u);
    if (!(await persist())) throw new Error('保存失败，撤销未提交');
  },
  'migration-export': () => {
    const source = controller.migrationReview()?.original ?? controller.snapshot();
    const url = URL.createObjectURL(new Blob([JSON.stringify(source, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'tavern-battle-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    link.click(); URL.revokeObjectURL(url);
  },
  'migration-balance': () => { controller.reviewBalanceUpgrade(); restore(); render(); },
  'class-migration-apply': async () => { const receipt = await controller.migrateWeaponClasses([...document.querySelectorAll<HTMLInputElement>('[data-role="class-migration-item"]:checked')].map(el => el.value), viewSave().factRevision ?? 0); if (receipt.status === 'failed') throw Error(receipt.error); restore(); },
  'class-migration-none': async () => { const receipt = await controller.migrateWeaponClasses([], viewSave().factRevision ?? 0); if (receipt.status === 'failed') throw Error(receipt.error); restore(); },
  'class-migration-later': () => { classMigrationDismissed = true; },
  'migration-accept': async () => { const receipt = (await controller.acceptMigration()); if (receipt.status === 'failed') throw new Error(receipt.error); restore(); state.saveReceipt = receipt; },
  'migration-restore': async () => { const receipt = (await controller.restoreMigrationBackup()); if (receipt.status === 'failed') throw new Error(receipt.error); restore(); state.saveReceipt = receipt; },
  ...battleActions(panel, { tacticalView, formationView, formationQueries, autoSmall, massAutoCommand, resolveMassRound, toast }),
  'worldbook-create': () => {
    const view = runtime.setWorldbookSettings?.({ create: true });
    if (!view) return;
    const item = view.items.at(-1)!;
    render('view');
    const editor = document.querySelector<HTMLDetailsElement>(`[data-detail-id="worldbook-editor-${item.id}"]`);
    if (editor) editor.open = true;
    document.getElementById(`wb-${item.id}-title`)?.focus();
  },
  'worldbook-delete': (el) => { worldbookDeleting = el.dataset.entry; render('view'); },
  'worldbook-delete-cancel': () => { worldbookDeleting = undefined; render('view'); },
  'worldbook-delete-confirm': (el) => {
    const id = el.dataset.entry;
    if (!id || id !== worldbookDeleting || !runtime.setWorldbookSettings) return;
    runtime.setWorldbookSettings({ custom: { id, delete: true } });
    worldbookDrafts.delete(id); customWorldbookDrafts.delete(id); worldbookDeleting = undefined;
    render('view');
  },
  'worldbook-save': (el) => {
    if (!runtime.setWorldbookSettings || !runtime.getWorldbookSettings) return;
    const id = el.dataset.entry; if (!id) return;
    const textarea = Array.from(document.querySelectorAll<HTMLTextAreaElement>('[data-role="worldbook-template"]')).find(item => item.dataset.entry === id);
    if (!textarea) return;
    const item = runtime.getWorldbookSettings().items.find(item => item.id === id);
    if (item?.custom) {
      const draft = captureWorldbookDraft(textarea.closest<HTMLElement>('[data-worldbook-entry]')!);
      runtime.setWorldbookSettings({ custom: { id, patch: worldbookDraftPatch(draft, textarea.value) } });
      customWorldbookDrafts.delete(id);
    } else runtime.setWorldbookSettings({ entry: { id, content: textarea.value } });
    worldbookDrafts.delete(id); render('view'); toast('已保存');
  },
  'worldbook-reset': (el) => {
    if (!runtime.setWorldbookSettings) return;
    const id = el.dataset.entry; if (!id) return;
    runtime.setWorldbookSettings({ entry: { id } });
    worldbookDrafts.delete(id); render('view'); toast('已恢复内置默认文本');
  },
  'prompt-save': async (el) => {
    const id = el.dataset.section as PromptSectionId; if (!PROMPT_SECTIONS.some((s) => s.id === id)) return;
    const settings = controller.snapshot(['promptSettings']).promptSettings ?? {};
    const template = document.querySelector<HTMLTextAreaElement>(`[data-role="prompt-template"][data-section="${id}"]`)!.value;
    const receipt = (await controller.setPromptSettings({ ...settings, sections: { ...settings.sections, [id]: { ...settings.sections?.[id], template } } }));
    if (receipt.status === 'failed') throw Error(receipt.error); promptDrafts.delete(id);
  },
  'prompt-reset': async (el) => {
    const id = el.dataset.section as PromptSectionId; if (!PROMPT_SECTIONS.some((s) => s.id === id)) return;
    const settings = controller.snapshot(['promptSettings']).promptSettings ?? {};
    const receipt = (await controller.setPromptSettings({ ...settings, sections: { ...settings.sections, [id]: { enabled: settings.sections?.[id]?.enabled } } }));
    if (receipt.status === 'failed') throw Error(receipt.error); promptDrafts.delete(id);
  },
  'prompt-select-units': async (el) => {
    const receipt = (await controller.setPromptSettings(selectPromptEntries(controller.snapshot(['promptSettings']).promptSettings, 'unit', state.storage.filter(visibleUnitRecord).map((r) => r.id), el.dataset.selected === 'true')));
    if (receipt.status === 'failed') throw Error(receipt.error);
  },
  'prompt-select-items': async (el) => {
    const save = controller.snapshot();
    const receipt = (await controller.setPromptSettings(selectPromptEntries(save.promptSettings, 'item', inventoryPanel.visibleItemIds(), el.dataset.selected === 'true')));
    if (receipt.status === 'failed') throw Error(receipt.error);
  },
  'narrative-restore-roster': async (el) => { const receipt = (await controller.restoreDeployment(el.dataset.id!)); if (receipt.status === 'failed') throw Error(receipt.error ?? '参战名单未保存'); },
  'narrative-approve': async (el) => { const receipt = (await controller.approve(el.dataset.id!)); if (receipt.status === 'failed') throw new Error(receipt.error ?? '保存失败，未提交'); },
  'narrative-correct': async (el) => {
    const id = el.dataset.id!, draft = el.closest('.narrative-proposal')?.querySelector<HTMLTextAreaElement>('[data-role="narrative-draft"]')?.value;
    if (draft === undefined) throw new Error('没有可重新解析的草稿');
    const receipt = (await controller.correctProposal(id, draft));
    if (receipt.status === 'failed') throw new Error(receipt.error ?? '草稿未保存，输入已保留');
    narrativeDrafts.delete(id); narrativeErrorIndexes.delete(id); toast('草稿已重新解析，请核对识别结果');
  },
  'narrative-recognized': (el) => {
    const p = state.proposals.find((p) => p.id === el.dataset.id);
    const draft = el.closest('.narrative-proposal')?.querySelector<HTMLTextAreaElement>('[data-role="narrative-draft"]')?.value;
    if (!p || draft === undefined) throw new Error('没有可解析的草稿');
    const repaired = recoverProtocol(draft);
    if (!repaired.text) throw Error('尚未识别到支持的事件');
    narrativeDrafts.set(p.id, repaired.text); narrativeErrorIndexes.delete(p.id);
    toast('已保留单位和可解析字段，请核对后重新解析草稿');
  },
  'narrative-reject': async (el) => { (await controller.reject(el.dataset.id!)); },
  'narrative-delete': async (el) => { const receipt = (await controller.deleteRecords(el.dataset.id ? [el.dataset.id] : undefined)); if (receipt.status === 'failed') throw new Error(receipt.error ?? '记录未删除，保存失败'); },
  'narrative-rebind': (el) => { void controller.rebind(el.dataset.id!).catch((error) => toast(String(error))); },
  'save-retry': async () => {
    if (runtime.retrySave) { state.saveReceipt = await runtime.retrySave(); restore(); render(); }
    else await persist();
  },
  'modal-stop': () => {},
  ...rosterEditor.actions,
  'role-inject': async () => {
    void (await sendToAi(buildContextInject(), '角色状态'));
  },
  'log-detail': (el) => {
    const i = parseInt(el.dataset.i!, 10);
    if (state.expandedLog.has(i)) state.expandedLog.delete(i);
    else state.expandedLog.add(i);
  },
  'small-start': async () => startContextualBattle('small'),
  'mass-start': async () => startContextualBattle('mass'),
  'battle-finish': async (el) => {
    const b = currentBattle(); if (!b) return;
    stopAutomation();
    b.finishBattle(el.dataset.reason === 'surrender' ? 'surrender' : 'ceasefire');
    state.orderDraft = {};
    await onBattleEnded();
  },
  'diplomacy-reply': async (el) => {
    const b = currentBattle(), offer = playerDiplomacy(b);
    if (!b || !offer || b.seed !== el.dataset.seed || offer.id !== Number(el.dataset.id)) throw Error('此提议已失效');
    const text = document.querySelector<HTMLTextAreaElement>('[data-role="diplomacy-text"]')?.value ?? '';
    stopAutomation();
    applyDiplomacy(b, 'ally', { mode: el.dataset.mode === 'accept' ? 'accept' : 'reject', id: offer.id, text });
    diplomacyReplyDraft = undefined;
    if (el.dataset.mode === 'accept') for (const command of Object.values(stateCommanders())) if (command) { delete command.memory.intents; delete command.decision; }
    if (await onBattleEnded() || battleSaveFailed || !(await persist())) return;
    if (!b.isOver() && !playerDiplomacy(b)) {
      if (b instanceof SmallBattle) await runAuto(); else await resolveMassRound(b.round, b.seed);
    }
    render('battle');
  },
  'letter-send': (el) => {
    const b = currentBattle();
    if (!b || b.seed !== el.dataset.seed || !letterDraft?.open || letterDraft.seed !== b.seed) throw Error('此发信窗口已失效');
    const recipients = letterRecipients(b), target = document.querySelector<HTMLSelectElement>('[data-role="letter-target"]')?.value;
    const targets = recipients.filter(side => target === 'all' || target === side);
    const text = document.querySelector<HTMLTextAreaElement>('[data-role="letter-text"]')?.value ?? letterDraft.text;
    sendPlayerLetter(b, targets, text);
    const settings = readLlmSettings();
    for (const side of targets) {
      llmCommanders[side].receiveLetter(b, settings);
      const command = stateCommanders()[side];
      if (command) { delete command.memory.intents; delete command.memory.diplomacyRound; delete command.decision; }
    }
    letterDraft = undefined; toast('已发信，将在收件方下次单位行动时送达');
  },
  'battle-close': async () => {
    const b = currentBattle();
    if (!b) throw new Error('没有进行中的战斗可清理');
    // 覆没者从编制和储存器删除；撤离者只离开当前上场编制，保留战后兵力档案以便下次调取。
    const lost = b.combatants.filter((c) => c.hp <= 0 || c.status === 'dead');
    const withdrawn = b.combatants.filter((c) => c.hp > 0 && (c.status === 'fled' || c.status === 'routing'));
    const survivors = b.combatants.filter((c) => c.hp > 0 && c.status !== 'dead' && c.status !== 'fled' && c.status !== 'routing');
    const lostIds = new Set(lost.map((c) => c.id));
    const withdrawnIds = new Set(withdrawn.map((c) => c.id));
    // 已结束战斗在归档前确保 XP 入账；进行中强制收兵只提交当前战损，不虚构结算奖励。
    if (!state.xpSettled) await settleXp(true);
    // 编制：覆没者删除；撤离者离开上场编制但保留权威档案。
    state.roster = state.roster.filter((u) => !lostIds.has(u.id) && !withdrawnIds.has(u.id));
    const rosterIds = new Set(state.roster.map((u) => u.id));
    if (state.commanderId && !rosterIds.has(state.commanderId)) state.commanderId = undefined;
    // 遭遇单位只在首次入战前是 transient；一旦活着离开战场就成为普通档案。
    for (const c of b.combatants) state.encounterIds.delete(c.id);
    // 清空战斗中单位 + 重置收尾态
    state.small = null;
    state.mass = null;
    state.xpSettled = true;
    state.activeBattleStart=undefined;
    state.orderDraft = {};
    state.mode = autoScaleMode();
    if (!(await persist())) return;
    toast(`收兵完成：失去战斗力 ${lost.length}（留档），撤离 ${withdrawn.length}，在阵 ${survivors.length}；战报已归档`);
    render();
  },
  'xp-settle': async () => {
    (await settleXp());
  },
  'pending-approve': async (el) => {
    const s = state.pending[parseInt(el.dataset.i!, 10)];
    if (!s) return;
    (await approveSuggestion(s));
  },
  'pending-reject': async (el) => {
    const s = state.pending[parseInt(el.dataset.i!, 10)];
    state.pending.splice(parseInt(el.dataset.i!, 10), 1);
    if (s) markProcessed(s.raw); // 拒绝也算处理过——不再被后续扫描翻出来
    (await persist());
  },
  'out-card': async () => {
    const b = currentBattle();
    const archived = reportForOutput();
    if (archived) { void (await sendToAi(archived.card, '结算卡（整场）', archived.id)); return; }
    if (!b) throw new Error('没有可输出的战斗');
    // 整场战斗的结算（不再只发最后一回合）：从第 1 回合到结束全部记录
    const rounds = b.log.reduce((m, l) => Math.max(m, l.round), 0);
    const text = settlementCard(b.isOver() ? b.log : b.visibleLog('ally'), rounds || b.round, state.mode === 'mass', { wholeBattle: true });
    void (await sendToAi(text, '结算卡（整场）'));
  },
  'out-digest': async () => {
    const b = currentBattle();
    const archived = reportForOutput();
    const language = uiLanguage();
    if (archived && (!b || language === 'zh-CN')) { void (await sendToAi(archivedDigest(archived), '回合纪要（整场）', archived.id)); return; }
    if (!b) throw new Error('没有可输出的战斗');
    // 回合纪要（中等详细）：每回合命中/未中/状态变化/溃退重整——比结算卡省 token
    const text = fullRoundReport(b, state.era, state.protagonistId, language);
    if (!text) throw new Error('还没有可纪要的交战事件（先打一回合）');
    void (await sendToAi(text, '回合纪要（整场）', archived?.id));
  },
  'out-inject': async () => {
    const archived = reportForOutput();
    if (archived) { void (await sendToAi(archived.summary, '状态摘要', archived.id)); return; }
    const opts = { protagonistId: state.protagonistId };
    const text = state.small
      ? smallStateSummary(state.small, state.era, reg, opts)
      : state.mass
        ? massStateSummary(state.mass, state.era, reg, opts)
        : '';
    void (await sendToAi(text, '状态摘要'));
  },
};

function reportForOutput(): BattleReport | undefined {
  const b = currentBattle();
  const id = b ? battleIdOf(b) : state.selectedReportId;
  return state.reports.find((r) => r.id === id) ?? (!b ? state.reports.at(-1) : undefined);
}

// ---------- 绑定 ----------

document.addEventListener('click', e => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
  if (!action) return;
  if (action === 'inventory-loot-open' || action === 'inventory-loot-close') {
    void inventoryPanel.handleAction((e.target as HTMLElement).closest<HTMLElement>('[data-action]')!);
    return;
  }
  if (['workspace-tab', 'plugin-toggle', 'language-toggle', 'theme-toggle', 'grid-pan', 'grid-focus', 'grid-zoom', 'grid-overview', 'modal-stop', 'llm-stop', 'llm-command-stop', 'llm-notes', 'llm-notes-close', 'letter-open', 'letter-close', 'llm-models', 'ai-scan', 'ai-scan-confirm', 'ai-scan-cancel', 'narrative-error', 'narrative-recognized'].includes(action) || action.startsWith('worldbook-')) { void handleAction(e); return; }
  if (MAP_INSPECTION.includes(action)) {
    if (uiBusy) { toast('正在保存上一项操作，请稍候…'); return; }
    try { inspectBattleMap((e.target as HTMLElement).closest<HTMLElement>('[data-action]')!); }
    catch (error) { restore(); toast(error instanceof Error ? error.message : String(error)); render(); }
    return;
  }
  // Scan/reload validate the refreshed service themselves; they must remain
  // reachable when a host metadata refresh invalidates the old panel session.
  const viewOnly = ['class-migration-later','save-retry', 'archive-reload', 'narrative-scan', 'pending-scan', 'workspace-tab', 'theme-toggle', 'grid-pan', 'grid-focus', 'grid-zoom', 'grid-inspect-unit', 'grid-cell', 'grid-mode', 'narrative-review', 'log-detail', 'unit-detail', 'role-detail', 'modal-stop', 'migration-export', 'loadout-skills', 'loadout-skills-close', 'loadout-skill-delete'].includes(action);
  const feedback = !viewOnly && /^(grid-|small-|mass-|formation-)/.test(action) ? (e.target as HTMLElement).closest<HTMLElement>('[data-action]') ?? undefined : undefined;
  if (action === 'formation-select-actor') {
    if (uiBusy) { toast('正在保存上一项操作，请稍候…'); return; }
    void handleAction(e).catch(error => { restore(); toast(error instanceof Error ? error.message : String(error)); render(); });
    return;
  }
  void panelTask(() => handleAction(e), viewOnly, feedback, ['formation-unit', 'formation-cell'].includes(action));
});
let cameraPointer: {x:number;y:number} | undefined;
document.addEventListener('pointerdown', event => { cameraPointer = event.target instanceof Element && event.target.closest('.grid-camera, .formation-map-camera') ? {x:event.clientX,y:event.clientY} : undefined; }, {passive:true});
document.addEventListener('pointermove', event => { if (cameraPointer && Math.hypot(event.clientX-cameraPointer.x,event.clientY-cameraPointer.y)>8) { battleCamera.browse(); cameraPointer=undefined; } }, {passive:true});
document.addEventListener('pointerup', () => { cameraPointer=undefined; }, {passive:true});
document.addEventListener('wheel', event => { if (event.target instanceof Element && event.target.closest('[data-workspace="battle"]')) battleCamera.browse(); }, {passive:true});

function changeMapScale(scale: number): void {
  tacticalView.mapScale = scale;
  const label = MAP_ZOOM_LABELS[tacticalView.zoom ?? 'fit'] + ' ' + Math.round(scale * 100) + '%';
  const button = document.querySelector<HTMLElement>('[data-action="grid-zoom"]');
  if (button) { button.textContent = '缩放 · ' + label; button.setAttribute('aria-label', '切换地图缩放，当前' + label); }
}
function commitMapScale(): void { try { localStorage.setItem(MAP_SCALE_KEY, String(tacticalView.mapScale ?? 1)); } catch { /* View preference only. */ } }
installMapGestures(document, { change: changeMapScale, commit: commitMapScale, browse: () => battleCamera.browse() });
document.addEventListener('input', e => {
  const el=e.target;
  if (el instanceof HTMLTextAreaElement && el.dataset.role === 'letter-text') {
    if (letterDraft) letterDraft.text = el.value;
    return;
  }
  if (el instanceof HTMLTextAreaElement && el.dataset.role === 'diplomacy-text') {
    const b = currentBattle(), offer = playerDiplomacy(b);
    if (b && offer) diplomacyReplyDraft = { seed: b.seed, id: offer.id, text: el.value };
    return;
  }
  if (el instanceof HTMLTextAreaElement && el.dataset.role === 'llm-command-params') {
    const status = el.closest('details')?.querySelector('[data-role="llm-command-params-status"]');
    try {
      const settings = readLlmSettings();
      if (settings.commandThinking !== 'off') return;
      parseCommandParameters(el.value);
      settings.commandThinkingOffParams = el.value;
      delete settings.commandThinkingOffDraft;
      saveLlmSettings(settings); el.setCustomValidity(''); llmDiagnostic = '已保存';
      stopAutomation();
      if (status) status.textContent = '已保存附加参数，将原样发送';
    } catch (error) {
      const message = error instanceof Error ? error.message : '保存失败';
      try { const settings = readLlmSettings(); settings.commandThinkingOffDraft = el.value; saveLlmSettings(settings); }
      catch { /* The original valid parameters remain unchanged if storage is unavailable. */ }
      el.setCustomValidity(message); if (status) status.textContent = '草稿已保留：' + message + '；请求仍使用上一份有效参数';
    }
    return;
  }
  if (!(el instanceof HTMLInputElement) || !['llm-url','llm-token','llm-model','llm-window'].includes(el.dataset.role ?? '')) return;
  try {
    const settings=readLlmSettings();
    if(el.dataset.role==='llm-window') {
      const value=Number(el.value); if(!Number.isInteger(value)||value<1||value>100) { el.setCustomValidity('层数须为 1–100 的整数'); return; }
      el.setCustomValidity(''); settings.windowSize=value;
    } else if(el.dataset.role==='llm-url') settings.url=el.value;
    else if(el.dataset.role==='llm-token') settings.token=el.value;
    else settings.model=el.value;
    saveLlmSettings(settings); stopAutomation(); llmDiagnostic='已保存';
  } catch(error) { toast(error instanceof Error ? error.message : '保存失败'); }
});
document.addEventListener('input', (e) => {
  if (!(e.target instanceof Element)) return;
  if (e.target instanceof HTMLTextAreaElement && e.target.dataset.playerPreparation) {
    const field = e.target.dataset.playerPreparation;
    if (field === 'commanders' || field === 'battlefield') playerPreparation[field] = e.target.value;
    return;
  }
  if (e.target instanceof HTMLTextAreaElement && e.target.dataset.role === 'prompt-template') { promptDrafts.set(e.target.dataset.section!, e.target.value); return; }
  if (e.target instanceof HTMLElement && e.target.dataset.role === 'worldbook-field') {
    customWorldbookDrafts.set(e.target.dataset.entry!, captureWorldbookDraft(e.target.closest<HTMLElement>('[data-worldbook-entry]')!));
    return;
  }
  if (e.target instanceof HTMLTextAreaElement && e.target.dataset.role === 'worldbook-template') { worldbookDrafts.set(e.target.dataset.entry!, e.target.value); return; }
  if (e.target instanceof HTMLTextAreaElement && e.target.dataset.role === 'narrative-draft') { narrativeDrafts.set(e.target.dataset.id!, e.target.value); narrativeErrorIndexes.delete(e.target.dataset.id!); return; }
  if (e.target instanceof HTMLTextAreaElement && e.target.dataset.role === 'ai-scan-requirements' && aiScanDialog) { aiScanDialog.requirements = e.target.value; return; }
  inventoryPanel.capture(e.target);
  if (e.target.closest('[data-builder-form]') && !(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) { rosterEditor.captureChanges(); document.querySelectorAll('[data-role="builder-preview"]').forEach((el) => el.remove()); }
});
async function handleChange(e: Event): Promise<void> {
  if(e.target instanceof HTMLSelectElement&&e.target.dataset.role==='cannon-ammo'){
    const b=currentBattle(),unit=b?.combatants.find(u=>u.id===(e.target as HTMLSelectElement).dataset.unit);
    if(!b||b.isOver()||!unit||unit.artilleryModel||unit.side!=='ally'||!['auto','he','ap'].includes(e.target.value))return;
    const previous=unit.cannonAmmo;unit.cannonAmmo=e.target.value==='auto'?undefined:e.target.value as 'he'|'ap';if(!(await persist()))unit.cannonAmmo=previous;render('battle');return;
  }
  if (e.target instanceof HTMLInputElement && e.target.dataset.role === 'simple-battle' && !currentBattle()) {
    state.simpleBattle = e.target.checked;
    state.mode = autoScaleMode();
    mcpPrepared = undefined; playerPreparation.clear(); llmContext.cancel();
    await persist(); render('battle'); return;
  }
  if (e.target instanceof HTMLInputElement && e.target.dataset.role === 'non-lethal') {
    const checked = e.target.checked, b = currentBattle();
    if (b) {
      // 战中切换只改之后的倒地与减员（见 setNonLethal），同时作为下一场的默认。
      if (!b.isOver()) await executePanelAction('battle-non-lethal', () => { b.setNonLethal(checked); state.nonLethal = checked; });
      render('battle'); return;
    }
    const previous=state.nonLethal;state.nonLethal=checked;
    if(!(await persist()))state.nonLethal=previous;
    render('battle');return;
  }
  if (e.target instanceof HTMLSelectElement && e.target.dataset.role === 'battle-tactic') { const b = currentBattle(); if (b && !b.isOver()) { b.allyTactic = normalizeTactic(e.target.value); (await persist()); render('battle'); } return; }
  if (e.target instanceof HTMLSelectElement && e.target.dataset.role === 'prompt-scope' || e.target instanceof HTMLInputElement && e.target.dataset.role === 'prompt-pin') {
    const el = e.target as HTMLInputElement, settings = controller.snapshot(['promptSettings']).promptSettings ?? {};
    if (el.dataset.role === 'prompt-pin') { const ids = new Set(settings.pinnedUnitIds ?? []); if (el.checked) ids.add(el.dataset.id!); else ids.delete(el.dataset.id!); settings.pinnedUnitIds = [...ids]; }
    else if (el.dataset.kind === 'unit') settings.unitScope = el.value as 'manual' | 'roster' | 'scene'; else settings.itemScope = el.value as 'all' | 'carried' | 'scene';
    state.saveReceipt = (await controller.setPromptSettings(settings)); render(); return;
  }
  if (e.target instanceof HTMLInputElement && ['prompt-enabled', 'prompt-unit', 'prompt-item'].includes(e.target.dataset.role ?? '')) {
    const input = e.target, settings = controller.snapshot(['promptSettings']).promptSettings ?? {};
    const id = input.dataset.section as PromptSectionId;
    const next = input.dataset.role === 'prompt-enabled'
      ? { ...settings, sections: { ...settings.sections, [id]: { ...settings.sections?.[id], enabled: input.checked } } }
      : selectPromptEntries(settings, input.dataset.role === 'prompt-unit' ? 'unit' : 'item', [input.dataset.id!], input.checked);
    const receipt = (await controller.setPromptSettings(next)); state.saveReceipt = receipt; if (receipt.status === 'failed') toast(receipt.error ?? '设置未保存'); render(); return;
  }

  if (e.target instanceof Element && inventoryPanel.handleChange(e.target)) return;
  const el = e.target as HTMLElement;
  const role = (el as HTMLElement).dataset?.role;
  if (el.closest('[data-builder-form]')) {
    const oldBody = state.form.body; rosterEditor.captureChanges();
    if (role === 'gen-body') for (const slot of ['primary', 'sidearm', 'armor', 'shieldGear'] as const) if (state.form[slot].body === oldBody) state.form[slot].body = state.form.body;
    if (el instanceof HTMLSelectElement || el instanceof HTMLInputElement && el.type === 'checkbox') render();
    return;
  }
  if (role === 'formation-haste' && state.mass) {
    if (massAutoCommand() || state.mass.isOver() || state.mass.planningLocked) return;
    const actor = formationSelection(state.mass, formationView, state.orderDraft, formationQueries).actor;
    if (actor) { const value = (el as HTMLSelectElement).value; const [type, targetId, abilityId, abilityActorId] = value ? JSON.parse(value) : []; state.mass.setHasteOrder(value ? { unitId: actor.id, type, targetId, abilityId, abilityActorId } : undefined, actor.id); await persist(); render('view'); }
    return;
  }
  if ((role === 'formation-order' || role === 'formation-target') && state.mass) {
    if (massAutoCommand() || state.mass.isOver() || state.mass.planningLocked) return;
    try {
      if (role === 'formation-order') setFormationChoice(state.mass, formationView, state.orderDraft, (el as HTMLSelectElement).value, formationQueries);
      else selectFormationUnit(state.mass, formationView, state.orderDraft, (el as HTMLSelectElement).value, true, false, formationQueries);
      render('view'); const saved = await persist({ battleUnchanged: true }); render(saved ? 'none' : 'view'); return;
    } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
    render('view'); return;
  }
  if (role === 'grid-unit' || role === 'grid-mode' || role === 'grid-target') {
    const battle = state.small;
    if (battle?.battlefield) battle.withReadOnlyQueries(() => {
      const query = selectTacticalElement(battle, tacticalView,
        role === 'grid-mode' ? { mode: (el as HTMLSelectElement).value } : { unitId: (el as HTMLSelectElement).value, actor: role === 'grid-unit' }, tacticalQueries);
      render('view', query);
    });
    else render('view');
  } else if (role === 'story-sync') {
    (await controller.setStorySync((el as HTMLInputElement).checked));
  } else if (role === 'report-select') {
    reportRestartPreview=undefined;
    state.selectedReportId = (el as HTMLSelectElement).value; render();
  } else if (role === 'mode') {
    state.mode = (el as HTMLSelectElement).value as 'small' | 'mass';
    render();
  } else if (role === 'siege-attacker') {
    state.siegeAttacker = (el as HTMLSelectElement).value === 'enemy' ? 'enemy' : 'ally'; (await persist()); render();
  } else if (role === 'full-auto-battle') {
    try { if ((el as HTMLInputElement).checked) { battleSaveFailed = false; startFullAuto(); } else fullAuto.stop(); }
    catch (error) { fullAuto.stop(); toast(error instanceof Error ? error.message : String(error)); }
    render();
  } else if (role === 'auto-turn' || role === 'ally-ai') {
    const b = state.small;
    await executePanelAction(role, async () => {
      applyAllyControl(role, (el as HTMLInputElement).checked, el.dataset.id);
      if (b && !b.isOver()) (await runAuto()); // 轮到托管单位时立即交给AI
    });
    render();
  } else if (role === 'auto-approve') {
    state.autoApprove = (el as HTMLInputElement).checked;
    (await controller.setStorySync(state.autoApprove));
    render();
  } else if (role === 'auto-settle') {
    state.autoSettleXp = (el as HTMLInputElement).checked;
    (await persist());
    render();
  } else if (role === 'context-field' || role === 'context-lighting') {
    if(currentBattle())return;
    const value=(el as HTMLSelectElement).value;
    if(role==='context-field')state.field=Object.hasOwn(FIELD_LABELS,value)&&value!=='night'?value:'plains';else state.lighting=value==='night'?'night':'day';
    await persist();render();
  } else if (role === 'map-layout' || role === 'objective-mode') {
    if (currentBattle()) return;
    const value = (el as HTMLSelectElement).value;
    if (role === 'map-layout') state.mapLayout = value === 'indoor' ? 'indoor' : 'standard';
    else state.objectiveMode = normalizeObjectiveMode(value);
    (await persist());
  } else if (role === 'deploy-zone' || role === 'deploy-rank') {
    if (currentBattle()) return;
    const id = el.dataset.unit!;
    const unit = state.roster.find((u) => u.id === id);
    if (!unit) return;
    const value = (el as HTMLSelectElement).value;
    if (role === 'deploy-zone') {
      unit.tags = [...unit.tags.filter((t) => !t.startsWith('zone:')), ...(value ? [`zone:${value}`] : [])];
    } else {
      unit.tags = [...unit.tags.filter((t) => !t.startsWith('rank:')), `rank:${value}`];
    }
    const stored = state.storage.find((r) => r.id === id);
    if (stored) {
      stored.zone = formationZone(unit);
      stored.rank = formationRank(unit);
    }
    (await persist());
  }
}
document.addEventListener('change', e => {
  if (e.target instanceof HTMLSelectElement && e.target.dataset.role === 'letter-target') {
    if (letterDraft) letterDraft.target = e.target.value;
    return;
  }
  if (e.target instanceof HTMLElement && e.target.dataset.role === 'worldbook-field') {
    customWorldbookDrafts.set(e.target.dataset.entry!, captureWorldbookDraft(e.target.closest<HTMLElement>('[data-worldbook-entry]')!));
    if (e.target.dataset.field === 'constant') render('view');
    return;
  }
  if (e.target instanceof HTMLInputElement && e.target.dataset.role === 'worldbook-entry-enabled') {
    try { runtime.setWorldbookSettings?.({ custom: { id: e.target.dataset.entry!, patch: { enabled: e.target.checked } } }); render('view'); }
    catch (error) { toast(error instanceof Error ? error.message : '保存失败'); render('view'); }
    return;
  }

  if (e.target instanceof HTMLInputElement && e.target.dataset.role === 'loadout-skill') {
    const id = e.target.dataset.id, draft = loadoutSkills;
    if (!id || !draft || uiBusy || draft.deleted.includes(id)) return;
    const selected = draft.selected.filter(value => value !== id);
    if (e.target.checked) selected.push(id);
    draft.selected = selected; render('view');
    return;
  }
  if (e.target instanceof HTMLInputElement && e.target.dataset.role === 'worldbook-enabled') {
    if (!runtime.setWorldbookSettings) return;
    try { runtime.setWorldbookSettings({ enabled: e.target.checked }); render('view'); }
    catch (error) { toast(error instanceof Error ? error.message : '世界书设置保存失败'); }
    return;
  }
  if (e.target instanceof HTMLSelectElement && e.target.dataset.role === 'llm-worldbook') {
    if (e.target.value) void llmWorldbookPicker.choose(e.target.value);
    return;
  }
  if (e.target instanceof HTMLSelectElement && e.target.dataset.role === 'llm-worldbook-mode') {
    try {
      const settings = readLlmSettings();
      settings.worldbookMode = e.target.value === 'character' ? 'character' : 'manual';
      saveLlmSettings(settings); stopAutomation(); llmDiagnostic = '已保存'; render('view');
    } catch (error) { toast(error instanceof Error ? error.message : '世界书模式保存失败'); }
    return;
  }
  if (e.target instanceof HTMLInputElement && ['llm-worldbook-all', 'llm-worldbook-entry'].includes(e.target.dataset.role ?? '')) {
    try {
      const settings = readLlmSettings();
      settings.worldbooks = llmWorldbookPicker.update(settings.worldbooks ?? [], e.target.dataset.role === 'llm-worldbook-all' ? undefined : e.target.dataset.id, e.target.checked);
      saveLlmSettings(settings); stopAutomation(); llmDiagnostic = '已保存'; render('view');
    } catch (error) { toast(error instanceof Error ? error.message : '世界书选择保存失败'); }
    return;
  }
  if (e.target instanceof HTMLInputElement && ['llm-enemy-command', 'llm-faction-enemy', 'llm-faction-neutral', 'llm-map-design', 'llm-vip'].includes(e.target.dataset.role ?? '')) {
    try {
      const settings = readLlmSettings();
      if (e.target.dataset.role === 'llm-map-design') settings.designMap = e.target.checked;
      else if (e.target.dataset.role === 'llm-vip') settings.selectVip = e.target.checked;
      else if (e.target.dataset.role === 'llm-enemy-command') settings.commandEnemy = e.target.checked;
      else {
        const side = e.target.dataset.role === 'llm-faction-enemy' ? 'enemy' : 'neutral';
        settings.commandFactions = { ...settings.commandFactions, [side]: e.target.checked };
      }
      saveLlmSettings(settings); stopAutomation(); llmDiagnostic = '已保存'; render('view');
    } catch (error) { toast(error instanceof Error ? error.message : '保存失败'); }
    return;
  }
  if (e.target instanceof HTMLSelectElement && ['llm-mode', 'llm-model-list', 'llm-command-thinking', 'llm-command-interval'].includes(e.target.dataset.role ?? '')) {
    try {
      const settings = readLlmSettings();
      if (e.target.dataset.role === 'llm-mode') settings.enabled = e.target.value === 'llm';
      else if (e.target.dataset.role === 'llm-command-thinking') settings.commandThinking = e.target.value === 'off' ? 'off' : 'auto';
      else if (e.target.dataset.role === 'llm-command-interval') settings.commandInterval = e.target.value === 'situation' ? 'situation' : 'round';
      else settings.model = e.target.value;
      saveLlmSettings(settings); stopAutomation(); llmDiagnostic = '已保存'; render('view');
    } catch (error) { toast(error instanceof Error ? error.message : '保存失败'); }
    return;
  }
  if ((e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && e.target.dataset.role?.startsWith('llm-')) return;

  if (e.target instanceof HTMLInputElement && e.target.dataset.role === 'full-auto-battle' && !e.target.checked) {
    stopAutomation(); render('battle'); return;
  }
  // AI连续行动时托管开关也立即生效：下一个单位按新设置决定是否继续，行动结束后补存。
  if (e.target instanceof HTMLInputElement && ['auto-turn', 'ally-ai'].includes(e.target.dataset.role ?? '') && uiBusy && !controller.migrationReview()) {
    applyAllyControl(e.target.dataset.role!, e.target.checked, e.target.dataset.id);
    allyControlUnsaved = smallResumeRequested = true; render('battle'); return;
  }
  // Text/number drafts are captured on input. Making the document inert during
  // their blur/change steals focus from the next field before typing begins.
  if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') {
    if (e.target.closest('[data-builder-form]')) return;
    if (inventoryPanel.handleChange(e.target)) return;
  }
  // 地图下拉选择与点选按钮走同一只读路径，不清缓存、不进入保存锁。
  if (e.target instanceof HTMLSelectElement && ['grid-unit', 'grid-mode', 'grid-target'].includes(e.target.dataset.role ?? '')) {
    if (uiBusy) { toast('正在保存上一项操作，请稍候…'); return; }
    void handleChange(e).catch(error => { restore(); toast(error instanceof Error ? error.message : String(error)); render(); });
    return;
  }
  void panelTask(() => handleChange(e), false, undefined, e.target instanceof HTMLSelectElement && ['formation-order', 'formation-target'].includes(e.target.dataset.role ?? ''));
});

async function runMcpGameTask(task: () => Promise<void>): Promise<void> {
  let entered = false, failure: unknown;
  await panelTask(async () => {
    entered = true; battleSaveFailed = false;
    try { await task(); }
    catch (error) { failure = error; throw error; }
    finally { render(); }
  });
  if (!entered) throw Error(runtime.writeBlockReason?.() ?? '游戏正在处理其他操作');
  if (failure) throw failure;
}
async function mcpGameAct(actorId: string, action: GameAction): Promise<void> {
  const b = state.small;
  if (!b) throw Error('当前不是小战，请使用 battle_orders');
  const event = action.type === 'end_turn' ? 'grid-endturn' : action.type === 'auto' ? 'grid-auto' : 'grid-execute';
  const saved = await executePanelAction(event, () => { executeSmallGameAction(b, actorId, action); });
  if (!saved) throw Error(state.saveReceipt?.error ?? '行动保存尚未确认，请读取状态并核实保存，不要重复执行');
  tacticalView.selectedId = state.small?.active?.id; tacticalView.cell = undefined;
}
interface McpPrepared {
  previewId: string;
  fingerprint: string;
  setup: EncounterSetup;
  records: UnitRecord[];
  roster: Combatant[];
  protagonistId?: string;
  commanderId?: string;
  context?: LlmEncounterContext;
  battle: SmallBattle | MassBattle;
  preview: ReturnType<typeof encounterPreview>;
}
function preparationFingerprint(): string {
  return JSON.stringify([controller.inventoryContext(), adapter.identity(), adapter.namespace(), state.storage, state.inventory,
    state.roster, state.protagonistId, state.commanderId, state.mode, state.field, state.lighting, state.mapLayout, state.objectiveMode, state.siegeAttacker, state.nonLethal, playerPreparation.commanders, playerPreparation.battlefield]);
}
function prepareMcpEncounter(args: Record<string, unknown>): McpPrepared {
  if (currentBattle()) throw Error('已有战斗，请先结束并收兵');
  const rawSetup = args.setup as Record<string, unknown> | undefined;
  const allowed: Record<string, readonly string[]> = { mode: ['small','mass'], field: Object.keys(FIELD_LABELS), lighting: ['day','night'], mapLayout: ['standard','indoor'], objectiveMode: ['auto','annihilation','siege','control','escort','intercept'], siegeAttacker: ['ally','enemy'] };
  if (rawSetup) for (const [key, value] of Object.entries(rawSetup)) if (!allowed[key]?.includes(String(value))) throw Error('setup.' + key + ' 无效');
  const deployment = args.deployment === undefined ? state.roster.map(u => ({ unitId: u.id })) : args.deployment;
  if (!Array.isArray(deployment) || !deployment.length) throw Error('deployment 须包含参战单位，每项包含 unitId 和可选 side');
  const entries = deployment as { unitId: string; side?: 'ally' | 'enemy' }[];
  if (entries.some(e => !e || typeof e.unitId !== 'string' || e.side !== undefined && !['ally','enemy'].includes(e.side)) || new Set(entries.map(e => e.unitId)).size !== entries.length) throw Error('deployment.unitId 须唯一，side 须为 ally 或 enemy');
  if (args.recovery !== undefined && args.recovery !== 'none' && args.recovery !== 'recoverable') throw Error('recovery 须为 none 或 recoverable');
  if (args.recovery === 'recoverable' && args.deployment === undefined) throw Error('请选择要恢复的参战单位');
  const records = structuredClone(state.storage);
  for (const entry of entries) {
    const index = records.findIndex(r => r.id === entry.unitId); if (index < 0) throw Error('deployment.unitId 不存在：' + entry.unitId);
    let record = records[index]!;
    if (args.recovery === 'recoverable') record = recoverUnitRecord(record, reg);
    if (entry.side && entry.side !== record.side) record = editUnitRecord(record, { ...record, side: entry.side }, reg);
    records[index] = record;
  }
  const roster = deployedRoster(records, entries.map(e => e.unitId));
  if (roster.some(u => u.rulesVersion === 'v2' && u.damageModel !== 'wounds-v2')) throw Error('参战档案需要先在界面完成规则迁移预览');
  const setup = { ...preparationSetup(rawSetup?.mode as EncounterSetup['mode'] | undefined), ...rawSetup } as EncounterSetup;
  const protagonistId = args.protagonistId === undefined ? state.protagonistId : String(args.protagonistId);
  if (protagonistId && !records.some(r => r.id === protagonistId && r.side === 'ally')) throw Error('protagonistId 须为已建档我方单位 ID');
  const requestedCommander = args.commanderId ?? state.commanderId;
  if (args.commanderId !== undefined && !roster.some(u => u.id === requestedCommander && u.side === 'ally')) throw Error('commanderId 须为参战我方单位 ID');
  const commanderId = roster.find(u => u.id === requestedCommander && u.side === 'ally')?.id ?? roster.find(u => u.side === 'ally')?.id;
  const draft = new PlayerPreparation(), inputs = playerPreparationInputs(), ids = narrativeIds({ ...controller.snapshot(), storage: records });
  // A direct MCP preparation is authoritative; omitted intent means the normal random generator.
  draft.apply(args, { ...inputs, scope: 'mcp-plan', setup, roster, protagonistId, unitBindings: Object.fromEntries(roster.map(u => [ids.publicId(u.id), u.id])) });
  const context = draft.resolve('mcp-plan');
  const battle = buildEncounter({ roster, setup, context, protagonistId, commanderId, nonLethal: state.nonLethal, seed: randomSeed(), registry: reg, summonUnit });
  return { previewId: randomId(), fingerprint: preparationFingerprint(), setup, records, roster, protagonistId, commanderId, context, battle, preview: encounterPreview(battle, setup) };
}
async function startMcpPrepared(plan: McpPrepared): Promise<void> {
  if (currentBattle() || plan.fingerprint !== preparationFingerprint()) throw Error('预览已过期：队伍、任务或档案已变化，请重新 battle_plan');
  const before = captureBattleArchive({ ...controller.snapshot(), storage: state.storage, inventory: state.inventory, rosterIds: state.roster.map(u => u.id), protagonistId: state.protagonistId, commanderId: state.commanderId, encounterIds: [...state.encounterIds], lastBattleUnitIds: state.lastBattleUnitIds });
  const context = await prepareLlmCommanders(plan.battle, plan.context, { setup: plan.setup, roster: plan.roster });
  Object.assign(state, plan.setup); state.storage = plan.records; state.roster = plan.roster;
  state.protagonistId = plan.protagonistId; state.commanderId = plan.commanderId;
  state.small = plan.battle instanceof SmallBattle ? plan.battle : null;
  state.mass = plan.battle instanceof MassBattle ? plan.battle : null;
  state.activeBattleStart = captureBattleStart(plan.battle, before, context); state.selectedReportId = undefined;
  state.encounterContext = context; state.xpSettled = false; state.orderDraft = {};
  tacticalView.selectedId = state.small?.active?.id; tacticalView.cell = undefined;
  mcpPrepared = undefined; playerPreparation.clear();
  if (!(await persist())) throw Error(state.saveReceipt?.error ?? '开战保存尚未确认');
}
async function mcpGameStart(args: Record<string, unknown>): Promise<void> {
  let plan: McpPrepared;
  if (args.previewId !== undefined) {
    if (!mcpPrepared || args.previewId !== mcpPrepared.previewId) throw Error('previewId 不存在或已使用，请重新 battle_plan');
    if (['setup','deployment','recovery','commanders','battlefield','protagonistId','commanderId'].some(key => args[key] !== undefined)) throw Error('确认 previewId 时不能同时修改准备参数，请先重新预览');
    plan = mcpPrepared;
  } else plan = prepareMcpEncounter(args);
  const saved = await executePanelAction(plan.setup.mode === 'mass' ? 'mass-start' : 'small-start', () => startMcpPrepared(plan));
  if (!saved) throw Error(state.saveReceipt?.error ?? '开战保存尚未确认');
}
async function mcpGameOrders(orders: Order[], resolve: boolean): Promise<void> {
  const b = state.mass;
  if (!b || b.isOver() || b.planningLocked) throw Error('当前不是可下令的会战计划阶段');
  if (massAutoCommand()) throw Error('当前由系统指挥，玩家没有手动军令权限');
  const visible = new Set(b.visibleCombatants('ally').map(u => u.id));
  for (const order of orders) {
    if (!b.combatants.some(u => u.id === order.unitId && u.side === 'ally') || order.abilityActorId && !b.combatants.some(u => u.id === order.abilityActorId && u.side === 'ally')) throw Error('军令只能操作我方单位');
    if (order.targetId && !order.targetId.startsWith('zone:') && !visible.has(order.targetId)) throw Error('军令目标不在玩家可见范围内');
    if (order.type === 'ability' && !battleAbilities(b.byId(order.abilityActorId ?? order.unitId)).some(a => a.id === order.abilityId)) throw Error('军令技能未准备或不属于指定行动者');
  }
  const drafts = state.orderDraft;
  const saved = await executePanelAction('mass-resolve', async () => {
    if (resolve) {
      state.orderDraft = Object.fromEntries(orders.map(o => [o.unitId, orderDraft(o)]));
      try { await resolveMassRound(b.round, b.seed); } catch (error) { state.orderDraft = drafts; throw error; }
    } else {
      const result = b.replaceOrders(orders, b.round); if (!result.ok) throw Error(result.reason);
    }
  });
  if (!saved) throw Error(state.saveReceipt?.error ?? '军令或回合结果尚未确认保存');
}
async function recoverPlayerUnits(unitIds: string[], deploy: boolean): Promise<void> {
  const b = currentBattle();
  if (b && !b.isOver()) throw Error('战斗尚未结束；请使用战斗中的治疗或复苏技能');
  const ids = [...new Set(unitIds)];
  if (ids.some(id => !state.storage.some(record => record.id === id))) throw Error('unitIds 包含不存在的档案');
  // Validate before closing so a malformed recovery request cannot close a valid battle.
  for (const id of ids) recoverUnitRecord(state.storage.find(record => record.id === id)!, reg);
  if (b) { await actions['battle-close']!(document.createElement('button')); if (battleSaveFailed) throw Error('收兵保存尚未确认'); }
  const recovered = new Map(ids.map(id => [id, recoverUnitRecord(state.storage.find(record => record.id === id)!, reg)]));
  state.storage = state.storage.map(record => recovered.get(record.id) ?? record);
  for (const id of ids) if (deploy || state.roster.some(unit => unit.id === id)) state.roster = deployUnitRecord(state.storage, state.roster, id, reg);
  if (!(await persist())) throw Error(state.saveReceipt?.error ?? '战后恢复保存尚未确认');
}
function gameScope(): string { return JSON.stringify([adapter.identity(), adapter.namespace(), runtime.native ? JSON.parse(controller.inventoryContext()).slice(0, 2) : undefined]); }
const liveMcpGame = new McpGameApi({
  environment: () => 'live', scope: gameScope,
  context: () => controller.inventoryContext(), battle: currentBattle, roster: () => state.roster,
  archive: () => state.storage.filter(record => !currentBattle() || record.side === 'ally' || visibleUnitRecord(record)).map(record => ({ id: record.id, name: record.name, side: record.side, hp: record.hp, hpMax: record.base.hpMax, status: record.status, retired: !!record.retired, deployed: state.roster.some(unit => unit.id === record.id), canRecover: !record.retired && record.status !== 'dead' && (record.hp > 0 || record.status === 'dying') })),
  preparation: () => ({ ...playerPreparation.help(playerPreparationInputs()),
    preview: mcpPrepared && mcpPrepared.fingerprint === preparationFingerprint() ? { previewId: mcpPrepared.previewId, ...mcpPrepared.preview } : undefined }),
  busy: () => uiBusy || llmContext.busy || fullAuto.running || !!aiScanDialog?.busy,
  blockReason: () => runtime.writeBlockReason?.() ?? (controller.migrationReview() ? '请先核对档案迁移预览' : undefined),
  saveStatus: () => state.saveReceipt, massAutomatic: massAutoCommand,
  automation: () => ({ running: fullAuto.running, settling: uiBusy }),
  selection: () => ({ unitId: state.small ? tacticalView.selectedId : formationView.selectedId, cell: tacticalView.inspectedCell }),
  setAutomation: running => {
    if (running) {
      const b = currentBattle(); if (!b || b.isOver()) throw Error('需要进行中的战斗才能启动全自动');
      battleSaveFailed = false; startFullAuto();
    } else fullAuto.stop();
    render('battle');
  },
  run: runMcpGameTask, act: mcpGameAct, start: mcpGameStart, orders: mcpGameOrders, recover: recoverPlayerUnits,
  plan: async args => { mcpPrepared = prepareMcpEncounter(args); return { previewId: mcpPrepared.previewId, ...mcpPrepared.preview }; },
});
const mcpSandbox = new McpSandbox(gameScope, () => adapter.namespace() ?? 'standalone', reg, summonUnit);
window.addEventListener('pagehide', () => mcpSandbox.stop());
export const mcpGame = {
  state: (args: Record<string, unknown> = {}) => (mcpSandbox.active ? mcpSandbox.api : liveMcpGame).state(args),
  handle: async (operation: string, args: Record<string, unknown>) => {
    if (operation === 'game_sandbox') return mcpSandbox.control(args);
    return (mcpSandbox.active ? mcpSandbox.api : liveMcpGame).handle(operation, args);
  },
};

// The bridge is inert until paired. Original UI tools and the domain API coexist.
// While MCP is hidden, no bridge is created, so its settings section never renders.
if (MCP_ENABLED) {
  mcpBridge = new McpPanelBridge({
    game: mcpGame,
    roots: () => {
      const app = document.querySelector<HTMLElement>('#app')!;
      if (!runtime.native || window.parent === window) return [app];
      const shell = window.parent.document.getElementById('tavern-battle-native-panel');
      const entry = window.parent.document.getElementById('tavern-battle-native-entry');
      return [...(entry ? [entry] : []), ...(shell ? [shell] : []), ...(!shell?.hidden && !shell?.querySelector('main')?.hidden ? [app] : [])];
    },
    context: () => JSON.stringify([adapter.identity(), adapter.namespace(), controller.inventoryContext()]),
    busy: () => uiBusy || llmContext.busy || fullAuto.running || !!aiScanDialog?.busy || runtime.native && !!window.parent.document.querySelector('#tavern-battle-native-panel .tb-status button:disabled, #tavern-battle-native-panel .tb-status input:disabled'),
    help: () => playerPreparation.help(currentBattle() ? undefined : playerPreparationInputs()),
    prepare: applyPlayerPreparation,
  }, () => { if (workspaceTab === 'settings') render('view'); });
  const stopMcpBridge = mcpBridge.install();
  window.addEventListener('pagehide', event => { if (!event.persisted) stopMcpBridge(); });
}

// 聊天/角色卡切换：重新同步存档（事件 + 轮询双保险都在适配层内处理）
const stopControllerView = controller.listen((_saved: NarrativeSave, receipt?: SaveReceipt) => {
  restore();
  if (receipt) {
    state.saveReceipt = receipt;
    if (receipt.status !== 'failed') battleSaveFailed = false;
  }
  state.lastInvalid = [];
  render();
  void resumeSmallTurnIfNeeded();
});
window.addEventListener('pagehide', event => { if (!event.persisted) stopControllerView(); });
window.addEventListener('message', (event: MessageEvent) => {
  if (event.source === window.parent && event.origin === location.origin && event.data?.type === 'tb:panel-hidden') {
    const wasRunning = fullAuto.running; pauseAutomation(); if (wasRunning) render('battle');
  }
});
let formationResizeFrame = 0;
window.addEventListener('resize', () => {
  cancelAnimationFrame(formationResizeFrame);
  formationResizeFrame = requestAnimationFrame(() => {
    const camera = document.querySelector<HTMLElement>('.formation-map-camera');
    const selected = camera?.querySelector<HTMLElement>('.formation-piece.active');
    if (camera && selected && camera.offsetParent) {
      camera.scrollTop += selected.getBoundingClientRect().top - camera.getBoundingClientRect().top - (camera.clientHeight - selected.offsetHeight) / 2;
    }
  });
});

// 新消息（AI 回复后）：自动扫描待审标签（事件 + 轮询兜底；已处理的 raw 不会重复录入）。
// 生成未定稿（部分版本的 MESSAGE_RECEIVED 早于流式结束）不扫半截文本——
// GENERATION_ENDED / 生成结束后的轮询周期会再触发完整扫描。
// 界面只在确有变化时刷新——避免编辑编制时被无关重渲染打断。

// loader 常驻监听的戳动：面板开着时，宿主「生成完毕」事件直接通知本窗立刻扫描
window.addEventListener('message', (e: MessageEvent) => {
  if (e.source !== window.parent || e.origin !== window.location.origin) return;
  if ((e.data as { type?: string } | null)?.type !== 'tb:scan-now') return;
  if (adapter.isGenerating()) return;
  clearScanPendingMarker();
  void scanLastMessage().then((changed) => {
    if (changed && !state.editingUnit) render();
  });
});

// 玩家点击发送、AI 生成前：静默注入编制储存器单位清单 + 战前后态势。
// 只在宿主支持 setExtensionPrompt 时生效；失败自动降级（不注入不报错，面板状态标签提示）。

restore();
render();
void resumeSmallTurnIfNeeded();
// 面板（重）打开：补扫关闭期间完成的生成（无标记或标记不比上次扫描新则不动）
catchUpScan();

document.addEventListener('keydown', event => {
  const dialog = document.querySelector<HTMLElement>('.inventory-editor'); if (!dialog) return;
  if (event.key === 'Escape') { event.preventDefault(); void inventoryPanel.handleAction(dialog.querySelector<HTMLElement>('[data-action="inventory-close-draft"]')!); return; }
  if (event.key !== 'Tab') return;
  const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]')].filter(el => el.getClientRects().length);
  if (!controls.length) return;
  const first = controls[0]!, last = controls.at(-1)!;
  if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
});
