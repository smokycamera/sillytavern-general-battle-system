import { setUiLanguage, ui, uiLanguage } from './ui-language.js';
import { BODY_LABELS, isVehicleBody } from '../../engine/src/vehicle-size.js';
import { isVolleyMode, optionWeaponMode, type WeaponMode } from '../../engine/src/equipment-batches.js';
import { unitModifierSummary } from './numeric-description.js';
import { equipmentCapacity } from '../../engine/src/equipment-load.js';
import { displayNumber } from '../../engine/src/display-number.js';
import { armsStatusLabels, shieldDetail, isArmsV2, energyOverloadThreshold } from '../../engine/src/arms.js';
import { diceAvg } from '../../engine/src/data/weapons.js';
import { classMigrationCandidates } from './arms-v2.js';
import { classMismatchHint } from '../../engine/src/data/weapons.js';
import { prepareTraitLevelModel } from '../../engine/src/trait-level-model.js';
import { abilityUsed, abilityUseLimit } from '../../engine/src/ability-state.js';
import { McpPanelBridge } from './mcp-bridge.js';
import { MCP_ENABLED } from './mcp-flag.js';
import { McpGameApi, executeSmallGameAction, type GameAction } from './mcp-game.js';
import { recoverUnitRecord } from './post-battle-recovery.js';
import { buildEncounter, encounterPreview } from './game-encounter.js';
import { setMoraleLock } from '../../engine/src/morale.js';
import { McpSandbox } from './mcp-sandbox.js';
import { PlayerPreparation } from './player-preparation.js';
import { narrativeMapSources } from './narrative-map-source.js';
import { instanceVarianceLabel } from '../../engine/src/instance-variance.js';
import { hitChanceText, hitDamageText, hitDamageDetails } from './damage-preview.js';
import { version } from '../../package.json';
import { renderWorldbookSettings, captureWorldbookDraft, worldbookDraftPatch, type WorldbookDraft } from './worldbook-settings.js';
import { randomId } from '../../host/src/browser-compat.js';
import { equipmentLoadLabel } from '../../engine/src/body.js';
import { LlmContextController, llmContextSummary, type LlmEncounterContext } from './llm-context.js';
import { LlmCommandController, CommandCancelled } from './llm-command.js';
import type { CommanderState } from './llm-command.js';
import { applyDiplomacy, fightingSides, incomingDiplomacy, sideName, sendPlayerLetter, latestLetter } from '../../engine/src/diplomacy.js';
import { LlmIntentPlanner, intentForces } from './llm-intents.js';
import type { UnitIntent } from '../../engine/src/index.js';
import { COMMAND_PROMPTS } from './llm-command-prompts.js';
import { savedLlmContext } from './llm-save-context.js';
import { prepareArmorWearModel } from '../../engine/src/armor-wear.js';
import { prepareRegenerationModel } from '../../engine/src/regeneration-model.js';
import { stripThinking } from './protocol-syntax.js';
import { controlPolicy } from '../../engine/src/battle-control.js';
import { LlmNarrativeScanController } from './llm-narrative-scan.js';
import { parseProtocol, recoverProtocol } from './protocol.js';
import { commandsFaction, readLlmSettings, saveLlmSettings, llmConnectionKey, llmSettingsView, llmSettingsBackup, resetLlmSettings, parseCommandParameters, COMMAND_THINKING_OFF_PARAMS } from './llm-settings.js';
import { setLlmWorldbookSource } from './llm-worldbooks.js';
import { LlmWorldbookPicker } from './llm-worldbooks-view.js';
import { renderLlmSettings } from './llm-settings-view.js';
import { encounterRequest, normalizeContextSettings, type EncounterSetup } from './jev-context.js';
import { enhancementLabel, trainingEdge, trainingDamage } from '../../engine/src/enhancements.js';
import { renderReportWorkspace } from './report-view.js';
import { captureBattleArchive, captureBattleStart, reportRestartReason, type BattleStart, type DeletedReport } from './report-history.js';
import { prepareCombatModel, strengthDescription, memberDurability } from '../../engine/src/combat-model.js';
import {hasMemberHealth} from '../../engine/src/member-health.js';
import {anchoredWeapon,anchoredWeaponLabel,anchoredProtection,armorEffectLabel} from '../../engine/src/power-anchors.js';
import {memberHealthPanel,cannonAmmoControl} from './combat-model-view.js';
import { upgradeCombatSkills } from '../../engine/src/skill-upgrade.js';
import { MAX_PREPARED_SKILLS, skillDefinitionName } from '../../engine/src/skill-catalog.js';
import { zoneEffectDescription } from '../../engine/src/zone-skills.js';
import { moveEffectDescription } from '../../engine/src/skill-movement.js';
import './battle-ui.css';
import './map-ui.css';
import './terrain-painted.css';
import { updateRegion, BattleCamera, selectTextareaRange } from './view-dom.js';
import { installMapGestures, fitMap, mapScale } from './map-gestures.js';
import { executeMassPlan, executeAndSaveAsync as executeAndSave } from './battle-execution.js';
import { TACTICAL_PREFERENCES, normalizeTactic } from '../../engine/src/tactical-preference.js';
import { battleIdOf, knownBattleUnits, publicBattleEvents, withBattleReportQueries, battleEpilogue, archivedNarrativeEvents, archivedDigest, reportForDelivery, reportNarrationInstructions, makeNarrativeBatch, beginNarrativeDelivery, finishNarrativeDelivery, completedBattleRounds, fullRoundReport, type BattleReport, type BattleDeliveries, type NarrativeBatch } from './battle-reports.js';
import { battleLogText, lastBattleAction, traceLocations } from './battle-presentation.js';
import { promptScopeControls } from './prompt-settings.js';
import { narrativeProjectionDetails } from './narrative-controller.js';
import { narrativeIds, normalizeHandle } from './narrative-ids.js';
import { calibrateAutocannon, calibrateWeaponHands } from '../../engine/src/gen/equipment.js';
import { gridWeaponRange } from '../../engine/src/small/weapon-range.js';
import { formationWeaponRange } from '../../engine/src/melee.js';
import { movementLabel } from '../../engine/src/tactics.js';
const resourceLabel = (key: string) => key === 'SP' ? '精力' : key === 'reserve' ? '预备兵力' : key.startsWith('item:') ? '道具' : key;
import { spCapacity, abilityCost, spRecovery, prepareResourceModel, skillExertion, resourceRound } from '../../engine/src/resources.js';
import { PROMPT_SECTIONS, promptSelected, selectPromptEntries, renderPromptSettings, type PromptSectionId } from './prompt-settings.js';
import { needsNarrativeDeploymentRestore } from './narrative-state.js';
import { AutoBattleLoop, battleProgress, yieldBattleFrame } from './auto-battle.js';
import { BattleWorker } from './battle-worker.js';
import { applyBattleStep, seededReinforcement } from './battle-step.js';
import { SeededRng } from '../../engine/src/rng.js';
import { newUnitDraft, unitDraftFromRecord, buildUnit, editUnitBuild, type UnitDraft } from './unit-builder.js';
import { MAX_SPAWN_COUNT } from './narrative-limits.js';
import { extendSmallRoundLimit, upgradeDefaultObjective, normalizeObjectiveMode, prepareBattleObjective, battleCapacityIssue, type BattleObjectiveMode } from './battle-setup.js';
import { unitForm, captureUnitDraft, buildPreview } from './unit-form.js';
import { playerTraitDescription, playerTraitLevelDescription } from './player-trait-description.js';
import { BODY, effectiveProtection, looseFormation, ABILITY_BLUEPRINTS, itemsV15, isGradedTrait, gradedTraitEnabled, traitLevel, traitDisplayName, traitPenetrationBonus, postureActive, type Trait } from '../../engine/src/index.js';
import { battleReason, battleUnitName } from './battle-display.js';
import { abilityDescription, itemValueSummary } from './item-description.js';
/**
 * 战阵 · 面板主程序
 * 编排：编制管理（造怪器）→ 小规模战斗 / 军团会战 → 结算卡与状态输出；
 * 结算卡/回合纪要/状态摘要以 user 楼层发给 AI；轻量扩展提示词同步连续编制、
 * 战利品与战前后态势。战场环境由 AI <field> 标签声明，英雄与连队统一经验成长，
 * 武器/护甲/技能统一「名字:种类L等级」解析。
 */

import {
  generateUnit, traitCatalog, traitRegistry, resolveTraitId,
  SmallBattle, MassBattle, battleXpAwardsForBothSides, applyXp, xpProgress, approx, approxDelta,
  armorDR, fieldModsFor, LITE_D20,
  V5_D20, V6_D20, V11_OVERFLOW_D20, V12_OVERFLOW_D20, V30_OVERFLOW_D20, V32_OVERFLOW_D20, V33_OVERFLOW_D20, V34_OVERFLOW_D20, V36_OVERFLOW_D20, independentSkillDamageScale, prepareArmsModel, prepareTraitModel, prepareSkillModel, prepareItemModel, isAirborne, abilityUsabilityReason,
  generatedField, generatedLayeredField, randomSeed, hasFlightAbility, woundedLabel, regenerationAmount, moraleLabel,
  FORMATION_NODES, formationNode, concealmentLabel,
  type Combatant, type GenerateInput, type Order, type BattleLogEntry, type Side,
  type Category, type Ability, categoryLabel, CATEGORY_LABELS,
  smallStateSummary, massStateSummary, settlementCard, unitCardLine,
  battleIntroSummary, battleAftermathSummary, roundDigest, isRangedCapable,
  STANDARD_CONDITIONS, standardConditionMap, skillConditionDescription,
  activeTraitIds, equipmentTraitIds, autoTraitLabel, traitPrerequisiteReason, traitSourceActive, traitStatAdjustments, worksLabel,
  scaleLabel, postureLabel, fatigueAfter, fatigueLimit, fatiguePenalty, environmentTags,
  WEAPON_LIBRARY, ARMOR_LIBRARY, WEAPON_CLASSES, calibrateWeaponRange,
} from '../../engine/src/index.js';
import type { SaveScope, SaveReceipt, DeliveryReceipt } from './tavern.js';
import { createPanelRuntime } from './panel-runtime.js';
import { type LootType, type Suggestion } from './tags.js';
import { migrateSavedSuggestion } from './saved-suggestion.js';
import type { NarrativeProposal, NarrativeSave } from './narrative-state.js';
import { FALLEN_GEAR_FLOORS, prepareInventoryState, type InventoryItem } from './inventory-state.js';
import { prepareBattleItems } from './battle-items.js';
import { rideEditor, rideEditAction } from './ride-editor.js';
import { platformUnits } from './platform-records.js';
import { InventoryPanel } from './inventory-view.js';
import { itemSpecificationLabel } from './item-spec.js';
import { WORKSPACES, workspaceNavigation, workspacePage, showWorkspace, type WorkspaceTab } from './workspace-view.js';
import { renderFormationBattle } from './formation-view.js';
import { battleAbilities, battleSkillChangeReason, learnedSkills, removedSkillOrder, setBattlePreparedSkills } from './battle-skills.js';
import { formationSelection, selectFormationUnit, setFormationChoice, orderDraft, FormationQueryCache, type FormationView, type OrderDrafts } from './formation-orders.js';
import { rideControls, renderTacticalBattle, selectTacticalElement, tacticalCellConfirmation, TacticalQueryCache, MAP_ZOOM_LABELS, type MapZoom, type TacticalView, type TacticalQuerySource, type TacticalAutomation } from './tactical-view.js';
import { aiActsFor, aiControlledAllyIds, resetAllyAi, setUnitAi, type AllyControlDefaults } from './ally-control.js';
import {
  PANEL_SAVE_SCHEMA_VERSION,
  battleOutcomeId,
  commitBattleOutcome,
  materializeUnitRecord,
  migratePanelUnits,
  unitRecordFromCombatant,
  updateUnitRecord,
  deployUnitRecord,
  editUnitRecord,
  forgetUnitRecordSkills,
  previewUnitConversion,
  undoUnitConversion,
  blueprintIdForCategory,
  type UnitRecord,
} from './unit-state.js';

// 防重复初始化：同一窗口内模块被执行两次时，事件监听会翻倍（点一次按钮录两次的元凶之一）
const gw = window as unknown as Record<string, unknown>;
if (gw.__tavernBattlePanelMain) {
  throw new Error('战阵面板已初始化，跳过重复加载');
}
gw.__tavernBattlePanelMain = true;
const runtime = createPanelRuntime();
setUiLanguage(runtime.getLanguage?.() ?? 'zh-CN');
const panelTitle = () => ui('通用战斗系统v{version}', { version });
const { adapter, controller, resident } = runtime;
setLlmWorldbookSource(runtime.worldbooks);
const llmWorldbookPicker = new LlmWorldbookPicker(runtime.worldbooks, () => render('view'));
document.body.dataset.native = String(!!runtime.native);
if (runtime.getTheme) document.body.dataset.theme = runtime.getTheme();
const inventoryPanel = new InventoryPanel(controller, visibleUnitRecord, runtime.lootVault);
if (!resident) window.addEventListener('pagehide', event => { if (!event.persisted) controller.dispose(); });
const reg = traitRegistry();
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
let builderEditDraft: UnitDraft | undefined;
let builderSeed = randomId();
let builderPreview: { namespace?: string; context: string; factRevision: number; signature: string; unit: Combatant; record?: UnitRecord; previousRevision?: number } | undefined;
let unitConversion: { namespace?: string; context: string; factRevision: number; before: UnitRecord; after: UnitRecord } | undefined;
let reportRestartPreview: { id: string; revision: number; namespace?: string } | undefined;
let loadoutSkills: { id: string; revision?: number; namespace?: string; selected: string[]; deleted: string[]; battleId?: string; factRevision?: number } | undefined;

// ---------- 战场环境 ----------

/** 环境标签 → 显示名（AI 用 <field env="…"/> 声明，面板解析落库，开战时固化进快照） */
const FIELD_LABELS: Record<string, string> = { plains: '野战', urban: '巷战', siege: '攻城', night: '夜战', forest: '森林', mountain: '山地', sea: '海洋', cosmos: '太空' };
function plannedFieldTags(): string[] { return environmentTags([...(state.field ? [state.field] : []), ...(state.lighting === 'night' ? ['night'] : [])]); }
function fieldLabel(tags: string[]): string {
  return tags.map((t) => FIELD_LABELS[t] ?? t).join('/');
}
/** 当前生效的环境标签：进行中的战斗优先，否则用 AI 声明的环境 */
function battleFieldTags(): string[] {
  if (state.small) return state.small.fieldTags;
  if (state.mass) return state.mass.fieldTags;
  return plannedFieldTags();
}

// ---------- 应用状态 ----------

/** 兼容现有 UI 命名；持久化权威类型已移到 unit-state.ts。 */
export type RosterUnit = UnitRecord;

interface AbilityDialogState {
  battle: 'small' | 'mass';
  actorId: string;
  abilityId: string;
  suggestedTargetId?: string;
}


interface AppState {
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
  smallTarget: string;
  idSeq: number;
  /** 持久主控绑定：只赋予满士气锁定，标记供展示。 */
  protagonistId?: string;
  /** 我方主指挥单位 id，独立于主控。 */
  commanderId?: string;
  /** 「AI托管·我方」：我方单位默认交给AI；单位的单独设置随战斗保存。 */
  autoTurn: boolean;
  /** 保存作用域：chat=每聊天一份；character=跟随角色卡 */
  saveScope: SaveScope;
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
  /** 战后经验自动入账（写回编制并按曲线自动升级） */
  autoSettleXp: boolean;
  simpleBattle?: boolean;
  nonLethal: boolean;
  /** 军团：每回合自动为我方无令单位下达军令（命令记忆优先，启发补全） */
  autoAllyOrders: boolean;
  /** 军团命令记忆：单位 id → 上次指令（跨回合/跨战斗复用） */
  orderMemory: OrderDrafts;
  /** 战场环境标签（AI <field> 声明落库，开战时固化进战斗快照） */
  field: string;
  lighting: 'day' | 'night';
  /** 造怪器表单状态（render 重建 DOM 时回填，防止用户输入丢失） */
  form: UnitDraft;
  /** 造怪器二阶面板是否展开（默认折叠，render 重建时保持） */
  genOpen: boolean;
  /** 战场参战单位列表是否展开（可收起，避免长列表刷屏） */
  unitsOpen: boolean;
  /** 单位详情卡展开集合（key = 单位 id），战斗内/编制共用 */
  expandedUnits: Set<string>;
  /** 日志明细展开集合（key = 日志索引），展开完整数值管线 */
  expandedLog: Set<number>;
  /** 编制管理子界面是否展开 */
  manageOpen: boolean;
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
  /** 大项折叠状态：section id → 是否收起（默认展开 ①②，其余收起） */
  collapsed: Record<string, boolean>;
  /** 回合快照（第 N 回合末状态摊开）是否展开 */
  snapOpen: boolean;
  /** 静默注入是否已启用（宿主支持 setExtensionPrompt 时 true，用于状态提示） */
  injectEnabled: boolean;
  /** 技能先预览后确认，不进入持久存档。 */
  abilityDialog: AbilityDialogState | null;
  /** 已提交 XP 的稳定 battle id；比单个布尔值可靠，可阻止恢复/重复点击造成双倍入账。 */
  committedOutcomeIds: string[];
  /** 旧存档逐条迁移的可见告警与未改写原始备份。 */
}

const state: AppState = {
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
  smallTarget: '',
  idSeq: 1,
  autoTurn: false,
  saveScope: 'chat',
  pending: [],
  lastInvalid: [],
  processedRaws: [],
  lastScanAt: 0,
  inventory: [],
  xpSettled: false,
  autoSettleXp: true,
  nonLethal: false,
  autoAllyOrders: true,
  orderMemory: {},
  field: '',
  lighting: 'day',
  genOpen: false,
  unitsOpen: true,
  expandedUnits: new Set<string>(),
  expandedLog: new Set<number>(),
  manageOpen: false,
  editingUnit: null,
  autoApprove: false,
  encounterIds: new Set<string>(),
  lastBattleUnitIds: [],
  storage: [],
  orderDraft: {},
  collapsed: {},
  snapOpen: true,
  injectEnabled: false,
  abilityDialog: null,
  committedOutcomeIds: [],
  form: newUnitDraft(),
};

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
  // v2 起 storage 是持久权威源；新生成但尚未入 storage 的旧路径在保存前补齐一次。
  for (const unit of state.roster) {
    if (!state.storage.some((r) => r.id === unit.id)) {
      state.storage.push(
        unitRecordFromCombatant(unit, undefined, { transient: state.encounterIds.has(unit.id) }),
      );
    }
  }
  for (const key of ['protagonistId','commanderId'] as const) if (state[key] && !state.storage.some(r => r.id === state[key] && r.side === 'ally')) state[key] = undefined;
  synchronizeMoraleLock();
  const write = (await controller.persistPanel({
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
      mode: state.mode, field: state.field, lighting: state.lighting, smallTarget: state.smallTarget,
      mapLayout: state.mapLayout, objectiveMode: state.objectiveMode, siegeAttacker: state.siegeAttacker,
      xpSettled: state.xpSettled, manageOpen: state.manageOpen,
      processedRaws: state.processedRaws, orderMemory: state.orderMemory,
      lastScanAt: state.lastScanAt,
      autoSettleXp: state.autoSettleXp, simpleBattle: state.simpleBattle, nonLethal: state.nonLethal, autoAllyOrders: state.autoAllyOrders, unitsOpen: state.unitsOpen,
      encounterIds: [...state.encounterIds],
      storage: state.storage, orderDraft: state.orderDraft, collapsed: state.collapsed,
      snapOpen: state.snapOpen,
      committedOutcomeIds: state.committedOutcomeIds,
      battle: battlePersist(),
    }, state.factRevision, { memoryOnly }));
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

/** 战斗快照：把进行中/已结束的战场（含日志）序列化存档，关窗后可完整恢复 */
function battlePersist(): { kind: 'small' | 'mass'; snap: Record<string, unknown> } | null {
  if (state.small) return { kind: 'small', snap: state.small.toSnapshot() };
  if (state.mass) return { kind: 'mass', snap: state.mass.toSnapshot() };
  return null;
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
        orderDraft: state.orderDraft, orderMemory: state.orderMemory,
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

interface SavedPanel {
  encounterContext?: LlmEncounterContext;
  activeBattleStart?: BattleStart;
  deletedReport?: DeletedReport;
  deletedReportIds?: string[];
  factRevision?: number;
  proposals?: NarrativeProposal[];
  storySync?: boolean;
  reports?: BattleReport[];
  reportDeliveries?: BattleDeliveries;
  selectedReportId?: string;
  schemaVersion?: number;
  rosterIds?: string[];
  roster?: Combatant[]; idSeq?: number;
  protagonistId?: string; commanderId?: string;
  autoTurn?: boolean; saveScope?: SaveScope; autoApprove?: boolean;
  pending?: Suggestion[]; inventory?: InventoryItem[];
  /** v1 兼容：旧版保存整份战斗单位；v2 只保存 id。 */
  savedCombatants?: Combatant[];
  lastBattleUnitIds?: string[];
  mode?: 'small' | 'mass'; field?: string; lighting?: 'day' | 'night'; smallTarget?: string;
  mapLayout?: 'standard' | 'indoor'; objectiveMode?: BattleObjectiveMode; siegeAttacker?: 'ally' | 'enemy';
  xpSettled?: boolean; manageOpen?: boolean;
  processedRaws?: string[]; orderMemory?: AppState['orderMemory'];
  lastScanAt?: number;
  autoSettleXp?: boolean; simpleBattle?: boolean; nonLethal?: boolean; autoAllyOrders?: boolean; unitsOpen?: boolean;
  encounterIds?: string[];
  storage?: RosterUnit[]; orderDraft?: OrderDrafts;
  collapsed?: Record<string, boolean>; snapOpen?: boolean;
  committedOutcomeIds?: string[];
  battle?: { kind: 'small' | 'mass'; snap: Record<string, unknown> } | null;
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
    tacticalView.selectedId = undefined; tacticalView.targetId = undefined; tacticalView.cell = undefined; tacticalView.inspectedCell = undefined; tacticalView.confirmCell = undefined; tacticalView.mode = 'weapon';
    state.editingUnit = null; state.editingDraft = undefined; state.abilityDialog = null; unitConversion = undefined;
    loadoutSkills = undefined;
    builderEditDraft = undefined; builderPreview = undefined; builderSeed = randomId(); state.form = newUnitDraft();
  }
  const snapshot = controller.snapshot();
  const saved = Object.keys(snapshot).length ? snapshot as SavedPanel : undefined;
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
    state.idSeq = 1; state.field = ''; state.lighting = 'day'; state.orderDraft = {}; state.orderMemory = {};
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
  state.autoTurn = !!saved.autoTurn;
  state.saveScope = saved.saveScope === 'character' ? 'character' : 'chat';
  state.autoApprove = saved.autoApprove ?? saved.storySync ?? false;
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
  state.smallTarget = typeof saved.smallTarget === 'string' ? saved.smallTarget : '';
  state.xpSettled = !!saved.xpSettled;
  state.manageOpen = !!saved.manageOpen;
  state.processedRaws = Array.isArray(saved.processedRaws) ? saved.processedRaws.slice(-400) : [];
  state.lastScanAt = Number.isFinite(saved.lastScanAt) ? (saved.lastScanAt as number) : 0;
  state.orderMemory = saved.orderMemory && typeof saved.orderMemory === 'object' ? saved.orderMemory : {};
  state.autoSettleXp = saved.autoSettleXp ?? true;
  state.autoAllyOrders = saved.autoAllyOrders ?? true;
  state.unitsOpen = saved.unitsOpen ?? true;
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
  state.collapsed = saved.collapsed && typeof saved.collapsed === 'object' ? saved.collapsed : {};
  state.snapOpen = saved.snapOpen ?? true;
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
  openingSavedFor = restoredBattle ?? undefined;
  if(!restoredBattle)for(const unit of state.roster)if(unit.rulesVersion==='v2'){prepareSkillModel(unit,V30_OVERFLOW_D20);prepareCombatModel(unit,unit.damageModel==='wounds-v2'?V6_D20:V5_D20);prepareArmorWearModel(unit,V33_OVERFLOW_D20);prepareRegenerationModel(unit,V30_OVERFLOW_D20);upgradeCombatSkills(unit);prepareResourceModel(unit,V11_OVERFLOW_D20);prepareArmsModel(unit,V34_OVERFLOW_D20);prepareTraitModel(unit,V30_OVERFLOW_D20);prepareItemModel(unit,V30_OVERFLOW_D20);prepareTraitLevelModel(unit,{...V36_OVERFLOW_D20,traitLevelModel:unit.traitLevelModel,healingModel:unit.healingModel,controlModel:unit.controlModel});}
  if (restoredBattle && state.xpSettled) {
    const id = battleOutcomeId(state.mass ? 'mass' : 'small', restoredBattle.seed);
    if (!state.committedOutcomeIds.includes(id)) state.committedOutcomeIds.push(id);
  }
  // 无进行中战斗时规模由编制推导（出现连队→军团）；有战斗则跟随战斗刻度
  state.mode = state.small ? 'small' : state.mass ? 'mass' : (saved.mode ?? autoScaleMode());
  if (!state.small && !state.mass) state.mode = autoScaleMode();
  synchronizeMoraleLock();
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

/** 大项折叠开关：读 state.collapsed，默认展开 those in defaultOpen */
function isSecCollapsed(id: string): boolean {
  return state.collapsed[id] ?? false;
}
function secToggleHtml(id: string, label: string): string {
  const open = !isSecCollapsed(id);
  return `<div class="sec-toggle" data-action="section-toggle" data-sec="${id}">${open ? '▾' : '▸'} ${label}</div>`;
}
function wrapSection(id: string, label: string, body: string): string {
  if (isSecCollapsed(id)) return `<section>${secToggleHtml(id, label)}</section>`;
  return `<section>${secToggleHtml(id, label)}${body}</section>`;
}

function esc(s: unknown): string {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** 单位序号：id 形如 「名字-7」，同名单位靠 #7 区分 */
function unitSeq(u: Combatant): string {
  const m = u.id.match(/-(\d+)$/);
  return m ? m[1]! : '';
}

/** 单位显示名：同名单位带 #序号，选择列表里再附等级/血量便于区分 */
function unitLabel(u: Combatant, extra = ''): string {
  const seq = unitSeq(u);
  return `${u.name}${seq ? ` #${seq}` : ''}${extra}`;
}

function formationZone(u: Combatant): '左翼' | '中军' | '右翼' | undefined {
  const zone = u.tags.find((t) => t.startsWith('zone:'))?.slice(5);
  return zone === '左翼' || zone === '中军' || zone === '右翼' ? zone : undefined;
}

function formationRank(u: Combatant): 'front' | 'rear' | 'reserve' | undefined {
  const rank = u.tags.find((t) => t.startsWith('rank:'))?.slice(5);
  return rank === 'front' || rank === 'rear' || rank === 'reserve' ? rank : undefined;
}

function defaultRank(u: Pick<Combatant, 'archetype'>): 'front' | 'rear' | 'reserve' {
  return u.archetype === 'ranged' ? 'rear' : u.archetype === 'mobile' ? 'reserve' : 'front';
}

async function addUnit(input: GenerateInput, opts: { encounter?: boolean } = {}): Promise<void> {
  // 特质去重：AI 标签/面板勾选可能重复给同一特质
  const { unit } = generateUnit({ ...input, rulesVersion: 'v2', damageModel: 'wounds-v2', numericModel: 'graded-v1', loadModel: 'capacity-v2', era: undefined, traits: [...new Set(input.traits)] }, { registry: reg, skillModel: 'skills-v4' });
  prepareSkillModel(unit, V30_OVERFLOW_D20); prepareCombatModel(unit, V33_OVERFLOW_D20); upgradeCombatSkills(unit); prepareResourceModel(unit, V11_OVERFLOW_D20); prepareArmsModel(unit, V34_OVERFLOW_D20); prepareTraitModel(unit, V30_OVERFLOW_D20); prepareItemModel(unit, V30_OVERFLOW_D20); prepareTraitLevelModel(unit, V36_OVERFLOW_D20);
  // id 去重
  state.idSeq++;
  state.roster.push(unit);
  state.storage.push(unitRecordFromCombatant(unit, undefined, { transient: !!opts.encounter }));
  if (opts.encounter) state.encounterIds.add(unit.id);
  // 只为下一战推荐模式，保持已有单位的身份与刻度。
  state.mode = autoScaleMode();
  (await persist());
}

/** 储存器档案实体化为本场编制，保留稳定 id、当前兵力、状态和玩家编辑过的基础属性。 */
function materializeStorageUnit(r0: RosterUnit): Combatant {
  const unit=materializeUnitRecord(r0, reg, { era: state.era });
  if(unit.rulesVersion==='v2'){prepareSkillModel(unit,V30_OVERFLOW_D20);prepareCombatModel(unit,unit.damageModel==='wounds-v2'?V6_D20:V5_D20);prepareArmorWearModel(unit,V33_OVERFLOW_D20);prepareRegenerationModel(unit,V30_OVERFLOW_D20);upgradeCombatSkills(unit);prepareResourceModel(unit,V11_OVERFLOW_D20);prepareArmsModel(unit,V34_OVERFLOW_D20);prepareTraitModel(unit,V30_OVERFLOW_D20);prepareItemModel(unit,V30_OVERFLOW_D20);prepareTraitLevelModel(unit,V36_OVERFLOW_D20);}
  return unit;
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
  if (b && !state.committedOutcomeIds.includes(battleOutcomeId(state.mass ? 'mass' : 'small', b.seed))) {
    throw new Error('战斗中或战果未提交：先结算/收兵，再更新长期档案');
  }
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
      const result = b.rules.resolutionVersion === 'v2' && b.rng instanceof SeededRng ? await battleWorker.run({ kind: 'small',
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
  state.abilityDialog = null;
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
      const saved = await onBattleEnded();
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

/** 军团命令记忆落地：为所有无令我方单位重发上次指令（目标阵亡时自动换最近敌军） */
function issueMemoryOrders(): number {
  const b = state.mass;
  if (!b) return 0;
  let n = 0;
  for (const u of b.readyUnits('ally')) {
    if (b.orders.has(u.id)) continue;
    const previous = b.previousOrders.get(u.id);
    const mem = b.rules.resolutionVersion === 'v2' && previous && !previous.automatic ? previous : state.orderMemory[u.id];
    if (!mem) continue;
    let targetId = mem.targetId;
    const targetOk =
      !!targetId && b.combatants.some((c) => c.id === targetId && c.side === 'enemy' && c.status === 'ready');
    if (!targetOk) {
      const foes = b.visibleCombatants('ally').filter((c) => c.side === 'enemy' && c.status === 'ready');
      targetId = foes[0]?.id;
    }
    const r = b.issue({ unitId: u.id, type: mem.type, targetId });
    if (r.ok) n++;
  }
  return n;
}

// ---------- 渲染 ----------

/** 渲染前捕获生成器表单当前值（render 会重建 DOM，必须回填防止选择被重置） */
function captureForm(): void {
  state.form = captureUnitDraft('gen', state.form);
  if (builderEditDraft) builderEditDraft = captureUnitDraft('edit', builderEditDraft, { managed: state.editingDraft?.equipmentManaged });
}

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
      const battleContent = state.small?.battlefield ? renderTacticalBattle(state.small, tacticalView, tacticalAutomation(state.small), tacticalQuery ?? tacticalQueries) : b ? state.mass ? renderMass() : renderSmall() : renderBattlePreparation();
      content = (b ? renderBattleToolbar(b) : '') + (b?.isOver() ? renderBattleExit(b) : '') + battleContent + renderXp();
    } else if (workspaceTab === 'units') content = renderNarrativeProposals() + renderConfig() + renderRole() + renderManage() + renderUnitConversion() + (state.pending.length ? renderPending() : '');
    else if (workspaceTab === 'inventory') content = inventoryPanel.render();
    else if (workspaceTab === 'reports') content = renderLog() || `<section class="workspace-empty"><h2>${ui("战报会保存在这里")}</h2><p>${ui("完成战斗并归档后，可以随时查看或发送叙述。")}</p></section>`;
    else content = renderWorkspaceSettings();
    updateRegion(app.querySelector<HTMLElement>(`[data-workspace="${workspaceTab}"]`)!, content);
    dirtyWorkspaces.delete(workspaceTab);
  }
  const dialog = app.querySelector<HTMLElement>('#workspace-dialog')!, dialogHtml = renderDiplomacyDialog() || renderLetterDialog() || renderLlmNotes() || renderAiScanDialog() || renderLoadoutSkills() || renderAbilityDialog();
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
  return `<div class="battle-toolbar"><label class="battle-lethality" title="${ui("本场此后双方生命归零只会濒死失能，编队减员算可救伤兵；取消勾选改回致命。已阵亡的不会复活，已经濒死的保持濒死。")}"><input type="checkbox" data-role="non-lethal" ${b.nonLethal?'checked':''} ${b.isOver()?'disabled':''}>${ui("非致命")}</label>${cannonAmmoControl(actor,b.isOver()||actor?.side!=='ally')}${renderContextStatus(true)}${b instanceof SmallBattle && b.battlefield ? '' : `<label class="battle-auto"><input type="checkbox" aria-label="${ui("全自动战斗（含主控）")}" data-role="full-auto-battle" ${fullAuto.running ? 'checked' : ''} ${b.isOver() ? 'disabled' : ''}>${ui(fullAuto.running ? '自动推进中 · 点击暂停' : '全自动战斗（含主控）')}</label>`}<label class="battle-tactic" title="${ui("AI替我方单位行动时的取舍：托管、代打本次和全自动都按它")}">${ui("AI策略")} <select data-role="battle-tactic" ${b.isOver() || b.rules.resolutionVersion !== 'v2' ? 'disabled' : ''}>${Object.entries(TACTICAL_PREFERENCES).map(([id,name]) => `<option value="${esc(id)}" ${b.allyTactic === id ? 'selected' : ''}>${ui(name)}</option>`).join('')}</select></label>${finish}</div>`;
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
function renderContextStatus(liveOnly = false): string {
  const stage = llmContext.stage, retry = stage && stage.attempt > 1 ? `第${stage.attempt}次尝试` : '';
  const step = stage?.of === 2 ? `${stage.step === 'layout' ? '正在布置地图（2/2' : '正在读取正文（1/2'}${retry ? '，' + retry : ''}）…` : `正在读取正文${retry ? `（${retry}）` : ''}…`;
  const status = Object.entries(llmCommanders).filter(([, c]) => c.status && (currentBattle() ? c.statusBattle === currentBattle()!.seed : c.busy)).map(([side, c]) => `<p role="status">${side === 'neutral' ? '第三方' : '敌军'}：${esc(c.status)}${c.busy ? ` <button data-action="llm-command-stop">${ui("暂停指挥")}</button>` : ''}</p>`).join('');
  return (llmContext.busy ? `<p role="status">${step} <button data-action="llm-stop">${ui("取消读取")}</button></p>`
    : !liveOnly && state.encounterContext ? `<p class="sub">${esc(llmContextSummary(state.encounterContext))}</p>` : '') + status;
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
  const mode = preview?.setup.mode ?? effectiveMode(), capacityIssue = mode === 'mass' ? battleCapacityIssue(preview?.roster ?? state.roster) : undefined, ready = !!preview || rosterHasBothSides() && !capacityIssue;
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
  return `${mcpBridge?.render() ?? ''}${renderLlmSettings(view.settings, view.error ?? llmDiagnostic, llmWorldbookPicker.render(view.settings))}${renderEmbeddedWorldbookSettings()}${promptScopeControls(saved.promptSettings, narrativeProjectionDetails(saved, adapter.recentPromptText?.() ?? '', uiLanguage()), (saved.storage ?? []).filter(visibleUnitRecord))}${renderPromptSettings(saved.promptSettings, promptDrafts, uiLanguage())}<section><h2>${ui("显示与操作")}</h2><button data-action="theme-toggle">${ui("切换深浅主题")}</button></section>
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

function renderConfig(): string {
  const battle = currentBattle();
  const units = battle ? knownBattleUnits(battle) : state.roster;
  const rosterIndex = new Map(state.roster.map((u, i) => [u.id, i]));
  const rideUnits = battle ? [] : platformUnits(state.storage.filter(r => r.snapshot && visibleUnitRecord(r)));
  const present = new Set(units.map(u => u.id));
  const groups = new Map<string, Combatant[]>();
  for (const u of units) {
    const carrier = u.ride?.platformId;
    const key = carrier && present.has(carrier) ? carrier : u.id;
    const group = groups.get(key) ?? [];
    if (key === u.id) group.unshift(u); else group.push(u);
    groups.set(key,group);
  }
  const cards = [...groups.values()].map(group => {
    const carrier = group[0]!, riders = group.slice(1);
    const summary = battle && riders.length ? '<div class="sub">' + ui('乘员：') + riders.map(u => esc(u.name) + ' ×' + (u.scale === 'hero' ? 1 : u.hp)).join('、') + '</div>' : '';
    const html = unitHtml(carrier,rosterIndex.get(carrier.id) ?? -1,!!battle,battle ? summary : rideEditor(carrier.id,rideUnits));
    return riders.length ? '<section class="team-transport-group" aria-label="'+esc(carrier.name)+'">'+html+'</section>' : html;
  }).join('');
  if (battle) return `<section class="team-workspace"><h2>${ui("参战队伍")}</h2><div class="units">${cards}</div></section>`;
  return `<section class="team-workspace"><div class="section-heading"><div><h2>${ui("参战队伍")}</h2><p class="sub">${ui("沿用当前生命、人数与装备。")}</p></div><div class="row"><button data-action="ai-scan" ${aiScanDialog?.busy ? 'disabled' : ''}>${ui("AI扫描")}</button><button data-action="gen-toggle">${ui(state.genOpen ? '收起新建' : '添加单位')}</button></div></div>
    <div class="gen-details">${state.genOpen ? `<div class="gen-body"><h3>${ui("新建单位")}</h3>${unitForm('gen', state.form, reg)}<div class="row"><button class="primary" data-action="gen-add">${ui("预览单位")}</button></div>${builderPreview && !builderPreview.record ? buildPreview(builderPreview.unit) : ''}</div>` : ''}</div>
    <div class="units">${cards || `<div class="workspace-empty"><p>${ui("尚未集结队伍。添加新单位，或从下方档案中选择。")}</p></div>`}</div>
    ${units.length ? `<details class="team-tools"><summary>${ui("编制工具")}</summary><button data-action="gen-clear">${ui("清空参战名单")}</button></details>` : ''}</section>`;
}

function archName(a: string): string {
  // 单位种类由 AI 输出，名称始终用中性词汇（不再随时代皮肤切换成 火枪兵/炮兵 等）
  const names: Record<string, string> = { infantry: '步兵（抗线）', ranged: '远程（输出）', mobile: '机动（冲锋）' };
  return ui(names[a] ?? a);
}

const sideNames = { ally: '我方', enemy: '敌方', neutral: '第三方' } as const;
const unitStatusNames = { ready: '可战', dying: '濒死', dead: '阵亡', routing: '溃逃中', fled: '已撤离' } as const;

function visibleUnitRecord(u: { id: string; side: Side }): boolean {
  const b = currentBattle();
  return !b || b.isOver() || b.rules.resolutionVersion !== 'v2' || u.side === 'ally' || b.visibleCombatants('ally').some((c) => c.id === u.id);
}
function unitHtml(u: Combatant, index: number, inBattle: boolean, ride = ''): string {
  if (!visibleUnitRecord(u)) return '';
  const battle = currentBattle(); const physical = inBattle && battle && isMassBattle(battle) ? battle.effectiveUnit(u) : u; const concealment = battle && concealmentLabel(battle.observationContext(), u);
  const pressure = inBattle && battle?.rules.resolutionVersion === 'v2' ? moraleLabel({ ...battle.observationContext(), units: battle.visibleCombatants('ally') }, u, reg) : '';
  const isActive = inBattle && state.small?.active?.id === u.id;
  const cls = [`unit`, u.side, u.status === 'dead' ? 'dead' : '', u.status === 'routing' ? 'routing' : '', u.status === 'fled' ? 'fled' : '', isActive ? 'active' : ''].join(' ');
  const statusWord = u.status === 'dead' ? ' †' : u.status === 'ready' ? '' : ' ' + (u.status === 'dying' ? '‼' : '') + ui(unitStatusNames[u.status]);
  const morale = u.morale !== undefined ? ' ' + ui('士气{value}', { value: displayNumber(u.morale) }) : '';
  const fat = fatiguePenalty(u) > 0 ? ' ' + ui('疲劳{value}', { value: Math.floor(u.fatigue) }) : '';
  const engage = u.engagedWith.length ? ' ⚔' : '';
  const pos = inBattle && u.pos !== undefined ? '｜' + ui('阵位{value}', { value: u.pos }) : '';
  const marks = `${u.id === state.protagonistId ? '<span class="badge">★</span>' : ''}${u.side === 'ally' && u.id === state.commanderId ? '<span class="badge">⚑</span>' : ''}`;
  const seq = unitSeq(u);
  const encTag = !inBattle && state.encounterIds.has(u.id) ? `<span class="tag">${ui("遭遇")}</span>` : '';
  const prog = u.rulesVersion === 'v2' || u.scale !== 'mook' ? xpProgress(u) : null;
  let xpTxt = '';
  if ((u.rulesVersion === 'v2' || u.scale !== 'mook') && u.xp !== undefined && !inBattle) {
    xpTxt = prog ? `｜${ui("本级经验")} ${xpText(prog.current, 'down')}/${prog.next}` : `｜${ui("累计经验")} ${xpText(u.xp ?? 0, 'down')}${ui("（满级）")}`;
  }
  const rosterCtl = !inBattle
    ? `<details class="unit-tools"><summary>${ui("单位操作")}</summary><div class="row">
        ${u.side === 'ally' ? `<button data-action="roster-proto" data-id="${esc(u.id)}">${ui(u.id === state.protagonistId ? '主控·满士气锁定（点击取消）' : '设为主控（锁满士气）')}</button><button data-action="roster-commander" data-id="${esc(u.id)}">${ui(u.id === state.commanderId ? '当前指挥' : '设为指挥')}</button>` : ''}
        <button data-action="roster-del" data-i="${index}">${ui("移出参战名单")}</button>
      </div></details>`
    : '';
  const expanded = state.expandedUnits.has(u.id);
  const level = ui(isVehicleBody(u.body) ? '平台等级{value}' : '训练{value}', { value: u.level });
  const training = !inBattle && u.rulesVersion === 'v2'
    ? ui(scaleLabel(u)) + ' · ' + level + esc(enhancementLabel(u.bonuses, ui)) + ' · '
    : ui('等级{value}', { value: u.level }) + (u.archetype ? '·' + archName(u.archetype) : '') + '｜';
  return `<div class="${cls}" data-unit="${esc(u.id)}">
    <div class="nm">${marks}${esc(u.name)}${seq ? `<span class="seq">#${seq}</span>` : ''}${encTag}${statusWord}</div>
    <div class="st">${training}${ui(u.scale === 'hero' ? '生命' : '人数')} <b class="hp-value">${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}</b>${!inBattle && u.rulesVersion === 'v2' ? '' : morale + fat + engage + pos + (isAirborne(physical) ? ' · ' + ui('空中') : '') + xpTxt}</div>
    ${hasMemberHealth(u)?`<div class="sub">${esc(strengthDescription(u, ui))}</div>`:''}${woundedLabel(u) ? `<div class="sub">${esc(woundedLabel(u, false, ui))}</div>` : ''}
    ${prog ? `<div class="xpbar" title="${ui('本级经验 {current}/{next} · 累计{total}', { current: xpText(prog.current, 'down'), next: prog.next, total: xpText(u.xp ?? 0, 'down') })}"><i style="width:${Math.min(100, Math.round((prog.current / prog.next) * 100))}%"></i></div>` : ''}
    ${concealment ? `<div class="sub">${esc(concealment)}</div>` : ''}
    ${pressure ? `<div class="sub morale-pressure">${esc(pressure)}</div>` : ''}
    <div class="row" style="margin-top:2px"><button data-action="unit-detail" data-id="${esc(u.id)}">${ui(expanded ? '收起详情' : '详情')}</button></div>
    ${expanded ? `<div class="unit-detail">${unitDetailHtml(u, battleFieldTags())}</div>` : ''}
    ${ride}
    ${rosterCtl}
  </div>`;
}

/** 单位详情：属性 + 装备（含实际减伤）+ 技能 + 特质 + 环境修正 + 生成审计 */
function unitDetailHtml(u: Combatant, fieldTags: string[]): string {
  const rows: string[] = [];
  const modern=u.combatModel==='cohort-v2',protection=(channel:'kinetic'|'thermal'|'arcane')=>modern?anchoredProtection(u,channel):effectiveProtection(u,channel);
  if (u.tacticalPose) rows.push(`<div class="eq"><b>${esc(postureLabel(u, standardConditionMap())!)}</b> · 正面防御提高2，盾墙/拒马按实际装备与受击方式启用；侧后方可绕过</div>`);
  const worksUnit = currentBattle()?.combatants.find((c) => c.id === u.id), works = worksUnit && worksLabel(worksUnit);
  if (works) rows.push(`<div class="eq" data-role="works"><b>${ui("工事")}</b> ${esc(works)}</div>`);
  rows.push(`<div class="stat-grid">`);
  const atkPlus = (u.base.atk >= 0 ? '+' : '') + displayNumber(u.base.atk);
  rows.push(`<span>${ui("攻")} <b>${atkPlus}</b></span>`);
  rows.push(`<span>${ui("防")} <b>${displayNumber(u.base.def)}</b></span>`);
  rows.push(`<span>${ui("速")} <b>${displayNumber(u.base.spd)}</b></span>`);
  if (modern) rows.push(`<div class="sub">${ui('{label}：命中／规避 +{edge} · 输出 ×{damage}', {
    label: ui(isVehicleBody(u.body) ? '平台加成' : '训练加成'), edge: trainingEdge(u.level),
    damage: approx(trainingDamage(u.level, currentBattle()?.rules ?? V30_OVERFLOW_D20), 2),
  })}${u.bonuses ? ' · ' + ui('单位强化') + esc(enhancementLabel(u.bonuses, ui)) : ''}</div>`);
  rows.push(`<span>${ui(u.scale === 'hero' ? '生命' : isVehicleBody(u.body) ? '载具数' : '人数')} <b>${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}</b></span>`);
  if(u.combatModel&&u.scale!=='hero')rows.push(`<span>${ui(isVehicleBody(u.body) ? '单个载具最大生命' : '单个成员最大生命')} <b>${displayNumber(memberDurability(u))}</b></span>`);
  if (u.base.moraleMax !== undefined) rows.push(`<span>${ui("士气")} <b>${displayNumber(u.base.moraleMax)}</b></span>`);
  if (woundedLabel(u)) rows.push(`<span>${esc(woundedLabel(u, false, ui))}</span>`);
  if (u.rulesVersion === 'v2' && activeTraitIds(u).includes('regen')) rows.push(`<span>${ui("本次结算可再生")} <b>${displayNumber(regenerationAmount(u, reg))}</b></span>`);
  rows.push(`</div>`);
  rows.push(memberHealthPanel(u));
  if (u.combatModel && u.scale !== 'hero') rows.push(`<details><summary>${ui("编队规则")}</summary><p>${ui("人数与成员耐久分别结算。参战规模随现员增长，地形与阵位限制展开；减员后火力同步下降。")}</p></details>`);

  // 装备（武器/护甲，hero 刻度）
  for(const label of armsStatusLabels(u, false))rows.push('<div class="sub">'+esc(label)+'</div>');
  if (u.weapon) {
    const atkTimes = u.weapon.attacks && u.weapon.attacks > 1 ? ` ×${u.weapon.attacks}` : '';
    const reload = u.weapon.reload ? ' ' + ui('装填{value}', { value: u.weapon.reload }) : '';
    const projected = anchoredWeapon(u.weapon,u.cannonAmmo,u.damageModel)!, segment = (diceAvg(projected.baseDice)+(projected.apDice?diceAvg(projected.apDice):0))*(projected.damageScale??1);
    // R15 重击：基础单段命中均值不低于同级能量盾的过载阈值。
    const overload = isArmsV2(u.armsModel) && segment >= energyOverloadThreshold(u.weapon.recipe?.power ?? u.weapon.level ?? 5) ? ' · ' + ui('能让能量盾过载') : '';
    const range = ui('格子射程{grid}／会战{formation}阵距', {grid:gridWeaponRange(u.weapon,true,u.armsModel), formation:formationWeaponRange(u.weapon)});
    if(modern)rows.push(`<div class="eq"><b>${ui("武器")}</b> ${esc(u.weapon.name)} L${u.weapon.level??5}${esc(enhancementLabel(u.weapon.recipe?.bonuses, ui))}：${esc(anchoredWeaponLabel(projected,u.damageModel,u.artilleryModel,u.sprayerDamageMultiplier,u.sprayerGroupDamageMultiplier,ui))}${overload} · ${range}${reload}</div>`);
    else rows.push(`<div class="eq"><b>${ui("武器")}</b> ${esc(u.weapon.name)}：${esc(u.weapon.baseDice)}${u.weapon.apDice ? ` +破甲${esc(u.weapon.apDice)}` : ''}｜射程${u.rulesVersion === 'v2' ? gridWeaponRange(u.weapon, false) + '格／会战' + (u.weapon.range ?? 0) + '阵距' : u.weapon.range ?? 0}${atkTimes}${reload}${u.rulesVersion === 'v2' ? ' · 穿透' + displayNumber(u.weapon.penetration ?? 0) + ' · ' + ({ kinetic: '动能', thermal: '热能', arcane: '奥术' })[u.weapon.channel ?? 'kinetic'] : u.weapon.tags?.length ? '｜' + esc(u.weapon.tags.join(',')) : ''}</div>`);
  }
  if (u.armor) {
    if (u.armor.protection) {
      const protectionStats = (['kinetic', 'thermal', 'arcane'] as const).map(channel =>
        ui('{label}{value}', {label:ui(({ kinetic: '动能', thermal: '热能', arcane: '奥术' })[channel]), value:displayNumber(protection(channel))})).join(' / ');
      const effect = modern ? armorEffectLabel(u, ui) : '';
      rows.push(`<div class="eq"><b>${ui("通道防护")}</b> L${u.armor.level??5}${esc(enhancementLabel(u.armor.recipe?.bonuses, ui))} · ${protectionStats}${effect ? ' · ' + esc(effect) : ''} · ${ui('负重{value}', {value:displayNumber(u.armor.load ?? 0)})}</div>`);
    } else {
    const tierNames = ['无甲', '轻甲', '中甲', '重甲', '超重甲'];
    // 实际减伤 = (基础档+特质档修正，封顶4档) 表值 × 护甲效率，最终封顶 90%
    const rules = state.mass ? state.mass.rules : LITE_D20;
    const dr = Math.round(armorDR(u, rules, reg) * 100);
    let tierBonus = 0;
    for (const id of u.traits) {
      for (const e of reg.get(id)?.effects ?? []) if (e.kind === 'armorTier') tierBonus += e.value;
    }
    const overflow = (u.armor.tier ?? 0) + tierBonus > 4;
    const gapHint = (u.armor.tier ?? 0) > 0
      ? `<span class="dim">｜等级差压制：武器每低于护甲 1 级再 +4% 减伤（合计封顶 90%）</span>`
      : '';
    rows.push(`<div class="eq"><b>${ui("护甲")}</b> ${esc(u.armor.name)}：${tierNames[u.armor.tier] ?? u.armor.tier}档${u.armor.drScale && u.armor.drScale !== 1 ? `（效率×${displayNumber(u.armor.drScale)}）` : ''}｜实际减伤 <b>${dr}%</b>${gapHint}${overflow ? '<span class="dim">（特质护甲加成超出4档上限，溢出无效）</span>' : ''}</div>`);
    }
  }
  if (u.shield && u.rulesVersion === 'v2') rows.push(`<div class="eq"><b>${ui("盾")}</b> ${esc(u.shield.name ?? ui('盾牌'))}${esc(enhancementLabel(u.shield.recipe?.bonuses, ui))}：${esc(shieldDetail(u, ui))}</div>`);
  if (u.gear?.length) {
    rows.push(`<div class="eq"><b>${ui("佩戴")}</b> ${u.gear.map((g) => esc(g.name) + '（' + esc(itemValueSummary(g, g.name)) + '）').join('、')}</div>`);
  }

  // 技能
  if (u.abilities.length) {
    rows.push(`<b class="detail-label">${ui("技能")}</b>`);
    rows.push(`<div class="detail-list">${u.abilities.map((a) => `<div><b>${esc(a.name)}</b> L${a.power??5}${esc(enhancementLabel(a.bonuses))}${a.desc && (u.rulesVersion !== 'v2' || a.effectVersion) ? ` <span class="dim">${esc(abilityDescription(a))}</span>` : ''}<div class="sub">${abilityEffectLabel(a, u).map(esc).join('；')}</div>${u.rulesVersion === 'v2' ? '<span class="dim"> · ' + ui('已学') + ' · ' + esc(battleReason(abilityUsabilityReason(u, a) ?? '已准备可用')) + (a.cost ? ' · ' + esc(ui(resourceLabel(a.cost.resource))) + ' ' + displayNumber(abilityCost(u, a)!.amount) : '') + '</span>' : ''}</div>`).join('')}</div>`);
  }
  if (u.barrier) {
    const layers = u.barrier.stacking === 'layers-v1' ? u.barrier.grants : undefined;
    const details = layers?.filter(g => !g.legacy).map(g => {
      const source = g.effectSourceId ? u.traitSources?.find(s => s.id === g.effectSourceId) : undefined;
      const duration = g.battleLong ? '本场' : source ? source.duration.kind === 'permanent' ? '永久' : source.remaining + (source.duration.kind === 'battles' ? '场' : '轮') : g.duration + '轮';
      return (g.defenses?.[0] ? 'L' + g.defenses[0].power + ' ' : '') + displayNumber(g.remaining) + '点 / ' + duration;
    });
    if (layers?.some(g => g.legacy)) details!.push('旧保护组 ' + displayNumber(Math.max(...layers.filter(g => g.legacy).map(g => g.remaining))) + '点，沿用各来源原期限');
    rows.push('<p class="sub">屏障 '+displayNumber(u.barrier.remaining)+' 点 · '+(details ? esc(details.join('；')) : '剩余 '+u.barrier.duration+' 轮')+'</p>');
  }
  if (u.weapon?.recipe?.stabilized) rows.push('<div class="sub">车载行进稳定 · 移动射击免罚 · 仍须装填且可能遭近战借机</div>');
  if (u.rulesVersion === 'v2') rows.push(`<div class="sub">${esc(equipmentLoadLabel(u, ui))}</div>`);
  if (u.numericModel && u.bonuses) rows.push('<div class="sub">本体修正：'+esc(unitModifierSummary(u))+'</div>');
  if (u.rulesVersion === 'v2' && u.body && u.body !== 'human') rows.push(`<div class="sub">${ui(BODY_LABELS[u.body])}${u.armor?.protection ? '' : ' · 有效防护 ' + displayNumber(protection('kinetic')) + '/' + displayNumber(protection('thermal')) + '/' + displayNumber(protection('arcane')) + '（动能/热能/奥术）'} · 负重容量${equipmentCapacity(u)}</div>`);
  if (looseFormation(u)) rows.push('<div class="sub">疏散队形 · 未接敌时范围暴露减半 · 近战展开减半、防御降低1；固守后收拢</div>');
  if (u.rulesVersion === 'v2') rows.push('<div class="sub">' + ui('移动 {movement} · 基础速度{tier}档 · 精力 {current}/{capacity}', {
    movement: movementLabel(u, plannedFieldTags(), ui), tier: u.speedTier ?? BODY[u.body ?? 'human'].movement,
    current: approx(u.resources.SP ?? 0, 1, 'down'), capacity: displayNumber(spCapacity(u)),
  }) + (u.resourceModel ? ui(' · 自然恢复 {recovery}/轮 · 空过休整恢复×3 · 疲劳 {fatigue}/{limit}', {
    recovery: approx(spRecovery({ ...u, status: 'ready', resources: { ...u.resources, SP: 0 } })),
    fatigue: approx(u.fatigue, 1, 'down'), limit: displayNumber(fatigueLimit(u)),
  }) : '') + '</div>');
  if(u.combatModel&&u.scale==='hero'&&u.moraleState?.damagePenalty)rows.push('<p class="sub">累计受创压力 '+displayNumber(u.moraleState.damagePenalty)+'，影响本场士气；不溃能力免疫惊退。</p>');
  if (u.mount) rows.push('<div class="sub">' + ui('骑乘 · 占格更大 · 机动提高') + '</div>');
  for (const gear of [u.weapon, u.sidearm, u.shield]) if (gear?.recipe && gear.name) { const hint = classMismatchHint(gear.name, gear.recipe.mechanism, ui); if (hint) rows.push('<div class="sub">' + esc(hint) + '</div>'); if (gear.recipe.variance) rows.push('<div class="sub">' + esc(gear.name + ' · ' + instanceVarianceLabel(gear.recipe.variance, ui)) + '</div>'); }
  if (u.weapon?.recipe) {
    const recipe = u.weapon.recipe;
    const facts = [
      ui('{label}{level}', { label: ui(isVehicleBody(u.body) ? '平台等级' : '训练'), level: u.level }),
      ui('装备等级{level}', { level: recipe.power }) + enhancementLabel(recipe.bonuses, ui),
      ui('体型{body}', { body: ui(BODY_LABELS[u.body ?? 'human']) }),
      ui('品质{value}', { value: recipe.quality ?? '—' }),
      ui(WEAPON_CLASSES[recipe.mechanism]?.name ?? recipe.mechanism),
      ui('穿透{value}', { value: displayNumber((modern ? anchoredWeapon(u.weapon, u.cannonAmmo, u.damageModel)?.penetration : u.weapon.penetration) ?? 0) }),
      ui('物品编号 {id}', { id: u.weapon.id }),
    ];
    rows.push(`<details><summary>${ui("装备属性")}</summary><div class="sub">${esc(facts.join(' · '))}</div></details>`);
  }
  if (u.generationWarnings?.length) rows.push(`<details><summary>${ui("生成说明")}</summary><div class="sub">${u.generationWarnings.map(esc).join('；')}</div></details>`);

  // 特质
  const equipmentTraits = equipmentTraitIds(u);
  if (equipmentTraits.length) rows.push(`<div class="eq" data-role="equipment-traits"><b>${ui("装备自动特质")}</b> ${equipmentTraits.map(id => esc(autoTraitLabel(id, u))).join('、')} · 来自${esc(equipmentTraits.includes('loose-formation') && !equipmentTraits.some(id => id !== 'loose-formation') ? u.weapon?.name ?? '主武器' : u.armor?.name ?? '护甲')}</div>`);
  const traitAdjustments = Object.entries(traitStatAdjustments(u, reg));
  if (traitAdjustments.length) rows.push(`<div class="eq"><b>${ui("当前特质修正")}</b> ${traitAdjustments.map(([key, value]) => `${({ atk: '攻击', def: '防御', spd: '先攻速度', morale: '士气' } as Record<string, string>)[key]}${value > 0 ? '+' : ''}${displayNumber(value)}`).join(' · ')}</div>`);
  if (activeTraitIds(u).length) {
    // 前提不满足的特质照常列出，但标明未生效及原因（如个体写了骑射却没有坐骑）。
    const currentWeapon = anchoredWeapon(u.weapon, u.cannonAmmo, u.damageModel) ?? u.weapon;
    const penetrationBonus = () => traitPenetrationBonus(u, currentWeapon, !!currentWeapon?.tags?.includes('ranged'), currentWeapon?.penetration ?? 0);
    const inactive = (id: string) => u.rulesVersion === 'v2' ? traitPrerequisiteReason(u, id)
      ?? (id === 'shield-wall' && !postureActive(u, standardConditionMap()) ? '尚未有效固守或当前不能行动；仅正面远程命中触发'
        : id === 'ap-weapon' && penetrationBonus() === 0 ? '当前武器无法增加穿透' : undefined) : undefined;
    const active = activeTraitIds(u), shown = (id: string) => traitDisplayName(u, id, ui(reg.get(id)?.name ?? id), active);
    const names = active.map((id) => shown(id) + (inactive(id) ? ui('（未生效）') : '')).join('、');
    rows.push(`<div class="eq"><b>${ui("特质")}</b> ${esc(names)}</div>`);
    // 已完成分级的特质按各自规则门控显示累计效果。
    const effect = (id: string, trait: Trait) => gradedTraitEnabled(u, id) ? playerTraitLevelDescription(id, traitLevel(u, id, active), u.traitLevelModel, u.commandRangeModel, u.recoveryModel, u.flightModel) + (id === 'ap-weapon' ? ui('；当前主武器实际穿透+{value}', { value: displayNumber(penetrationBonus()) }) : '') : ui(playerTraitDescription(trait));
    rows.push(`<details><summary>${ui("特质效果")}</summary>${active.map((id) => { const trait = reg.get(id), reason = inactive(id); return `<div>${esc(shown(id))}：${reason ? `<b>${ui("未生效：")}${esc(battleReason(reason))}</b>${ui('。')}` : ''}${esc(trait ? effect(id, trait) : '未知定义')}</div>`; }).join('')}</details>`);
  }
  const currentSources = u.traitSources?.filter(source => traitSourceActive(u, source)) ?? [];
  if (currentSources.length) {
    rows.push(`<div class="trait-sources" data-role="trait-sources">${currentSources.map((source) => {
      const duration = source.duration.kind === 'permanent' ? '永久' : `剩余${displayNumber(source.remaining)}${source.duration.kind === 'rounds' ? '个战斗整轮' : '场战斗'}`;
      const effects = (source.conditionIds ?? []).map((id) => {
        const def = standardConditionMap().get(id), condition = u.conditions.find(c => c.effectSourceId === source.id && c.id === id);
        if (source.conditions !== undefined && !condition) return '';
        const description = condition ? skillConditionDescription({ op: 'condition', conditionId: id, dur: condition.dur, magnitude: condition.magnitude, potency: condition.potency, defensePower: condition.defensePower }, u) : def?.desc ?? '';
        return `<div><b>${esc(def?.name ?? id)}</b>：${esc(description)}</div>`;
      }).join('');
      return `<div><b>${esc(source.name)}</b> · ${duration}<div>${source.traitIds.map((id) => esc(reg.get(id)?.name ?? id) + (source.traitLevels?.[id] === undefined ? '' : 'L' + source.traitLevels[id])).join('、')}</div>${effects}${source.kind !== 'equipment' && !currentBattle() ? `<button data-action="trait-source-revoke" data-unit="${esc(u.id)}" data-source="${esc(source.id)}" data-revision="${state.factRevision}" data-context="${esc(controller.inventoryContext())}">${ui("解除此效果")}</button>` : ''}</div>`;
    }).join('')}</div>`);
  }

  // 环境修正（fieldMod 特质 × 当前战场环境）
  if (fieldTags.length) {
    const mods = fieldModsFor(u, fieldTags, reg);
    if (mods.length) {
      const parts = mods.map((m) => `${m.kind === 'atk' ? '攻' : m.kind === 'def' ? '防' : '士气'}${m.value > 0 ? '+' : ''}${displayNumber(m.value)}`);
      rows.push(`<div class="eq"><b>${ui("环境")}</b> ${esc(fieldLabel(fieldTags))}：${parts.join('，')}</div>`);
    }
  }

  // 状态（战斗内）
  if (u.conditions.length) {
    rows.push(`<div class="eq"><b>${ui("状态")}</b> ${u.conditions.filter((c) => c.dur > 0).map((c) => esc(standardConditionMap().get(c.id)?.name ?? c.id) + ' ' + c.dur + '次').join('、')}</div>`);
  }

  // 生成审计
  if (u.genAudit) {
    rows.push(`<details><summary>${ui("生成计算依据")}</summary><div class="eq dim"><b>${ui("随机记录号")}</b> <code>${esc(u.genAudit.seed)}</code>${u.genAudit.variance ? '<br>' + esc(instanceVarianceLabel(u.genAudit.variance, ui)) : ''}${u.genAudit.deltas && Object.keys(u.genAudit.deltas).length ? `｜浮动：${esc(JSON.stringify(u.genAudit.deltas))}` : ''}</div></details>`);
  }
  return rows.join('');
}

/** 小规模战场一维轨道地图：pos 0~5，我方在左（0~2），敌方在右（3~5）。
 *  每个阵位格显示停在里面的单位（名字缩写）；正在行动者高亮。 */
function renderSmallMap(b: SmallBattle): string {
  const cellLabels = ['接战', '近距', '中距', '中距', '远距', '远距'];
  let cells = '';
  for (let pos = 0; pos <= 5; pos++) {
    const here = b.combatants.filter((c) => c.status !== 'dead' && c.status !== 'fled' && c.pos === pos);
    const unitsHere = here
      .map((u) => {
        const sideCls = u.side === 'ally' ? 'ally' : 'enemy';
        const activeCls = b.active?.id === u.id ? ' map-active' : '';
        const seq = unitSeq(u);
        return `<span class="map-unit ${sideCls}${activeCls}" data-unit="${esc(u.id)}" title="${esc(unitLabel(u))}｜生命 ${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}">${esc(u.name.slice(0, 3))}${seq ? '#' + seq : ''}</span>`;
      })
      .join(' ');
    const band = cellLabels[pos];
    cells += `<div class="map-cell"><div class="map-band">${band}${pos === 0 || pos === 5 ? '⛔' : ''}</div><div class="map-slot">${unitsHere || '—'}</div></div>`;
  }
  // 距离带图例（左右两军）
  const sideLegend =
    b.combatants.filter((c) => c.side === 'ally' && c.status !== 'dead').length > 0
      ? `<div class="map-side ally">${ui("我方（左）")}</div>`
      : '';
  return `<div class="map"><div class="map-track">${cells}</div><div class="map-sidebar">${sideLegend}<div class="map-side enemy">${ui("敌方（右）")}</div></div></div>`;
}

/** 军团分区地图：按 zone 分组显示各单位；当前接战（engagedWith）标记 ⚔，行动者高亮 */
function renderMassMap(b: MassBattle): string {
  if (b.rules.resolutionVersion === 'v2') return `<div class="formation-grid">${[...FORMATION_NODES].sort((a, b) => a.y - b.y || a.x - b.x).map((node) => `<div class="formation-node ${node.side}" data-formation="${node.id}"><b>${node.side === 'ally' ? '我方' : '敌方'} ${node.wing} · ${{ front: '前线', rear: '支援', reserve: '预备' }[node.rank]}</b>${b.visibleCombatants('ally').filter((u) => !b.isAttached(u.id) && u.status === 'ready' && formationNode(u).id === node.id).map((u) => `<button data-action="unit-detail" data-id="${esc(u.id)}">${u.side === 'ally' ? '我军' : '敌军'}${isAirborne(u) ? '空中' : ''} · ${esc(battleUnitName(u))} ${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}${b.attached.get(u.id) ? ' · 随队' + esc(b.byId(b.attached.get(u.id)!).name) : ''}</button>`).join('') || '<span class="sub">' + (node.side === 'enemy' ? '未观测到部队' : '空位') + '</span>'}</div>`).join('')}</div><div class="sub">${ui("战线控制：")}${Object.entries(b.frontControl).map(([wing, side]) => `${wing} ${{ ally: '我方', enemy: '敌方', contested: '争夺', empty: '空缺' }[side]}`).join('｜')}</div>`;
  const zones = b.zones ?? ['中军'];
  const blocks = zones
    .map((z) => {
      const inZone = b.combatants.filter((c) => c.status !== 'dead' && c.status !== 'fled' && b.zoneOf(c) === z);
      const rankRows = ([['front', '前排'], ['rear', '后排'], ['reserve', '预备']] as const).map(([rank, rankName]) => {
        const unitsHere = inZone.filter((u) => b.rankOf(u) === rank).map((u) => {
          const sideCls = u.side === 'ally' ? 'ally' : 'enemy';
          const engage = u.engagedWith.length ? ' ⚔' : '';
          const deadCls = u.status === 'dead' ? ' dead' : '';
          const seq = unitSeq(u);
          return `<span class="map-unit ${sideCls}${deadCls}" data-unit="${esc(u.id)}" title="${esc(unitLabel(u))}｜兵力${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}${u.morale !== undefined ? ' 士气' + displayNumber(u.morale) : ''}">${esc(u.name.slice(0, 3))}${seq ? '#' + seq : ''}${engage}</span>`;
        }).join(' ');
        return `<div class="map-band">${rankName}</div><div class="map-zone-slot">${unitsHere || '—'}</div>`;
      }).join('');
      return `<div class="map-zone"><div class="map-zone-name">${esc(z)}</div>${rankRows}</div>`;
    })
    .join('');
  return `<div class="map map-zones"><div class="map-track">${blocks}</div></div>`;
}

/** 参战单位区（可收起）：小规模/军团共用。同名单位靠 #序号 区分。 */
function renderUnitsBlock(unitsHtml: string, allyCount: number, enemyCount: number, neutralCount = 0): string {
  return `
    <div class="gen-head" data-action="units-toggle">已知参战单位（我方 ${allyCount} · 已发现敌方 ${enemyCount}${neutralCount ? ' · 已发现第三方 ' + neutralCount : ''}）<span class="gen-caret">${state.unitsOpen ? '▾' : '▸'}</span></div>
    ${state.unitsOpen ? `<div class="units">${unitsHtml || `<span class="sub">${ui("无参战单位")}</span>`}</div>` : ''}`;
}

/** 每轮战斗后的单位实时情况摊开（第 N 回合末状态）。b.isOver 时显示战后终态。 */
function roundSnapshotHtml(b: SmallBattle | MassBattle): string {
  const mass = isMassBattle(b);
  const header = b.isOver() ? '▼ 战后单位终态' : `▼ 第 ${b.round} 回合末 · 各单位实时情况`;
  const row = (u: Combatant): string => {
    const marks = `${u.id === state.protagonistId ? '★' : ''}${!mass && u.side === 'ally' && u.id === state.commanderId ? '⚑' : ''}`;
    const status = u.status !== 'ready' ? `｜${u.status === 'dead' ? '†倒下' : u.status === 'fled' ? '↩撤离' : u.status === 'routing' ? '溃逃' : u.status === 'dying' ? '濒死' : u.status}` : '';
    const engage = u.engagedWith.length ? '⚔' : '';
    let geo = '';
    if (mass) {
      const zb = b as MassBattle;
      const rank = zb.rankOf(u) === 'front' ? '前排' : zb.rankOf(u) === 'rear' ? '后排' : '预备队';
      geo = zb.zones ? `${zb.zoneOf(u)}·${rank}·` : `${rank}·`;
    } else {
      const sb = b as SmallBattle;
      const d = sb.distToNearestFoe(u) === Infinity ? 99 : sb.distToNearestFoe(u);
      geo = `距敌${bandLabel(d)}：`;
    }
    const morale = u.morale !== undefined ? ` 士气${displayNumber(u.morale)}` : '';
    const hp = mass ? ` 兵力${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}` : ` 生命${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}`;
    const conds = u.conditions.length ? ` [${u.conditions.map((c) => c.id).join(',')}]` : '';
    const fatigue = fatiguePenalty(u) > 0 ? ` 疲劳${approx(u.fatigue, 1, 'down')}` : '';
    return `<div class="snapshot-line"><b>${marks}${esc(u.name)}</b> <span class="dim">${geo}${u.side === 'ally' ? '我' : '敌'}${engage}${hp}${morale}${fatigue}${conds}${status}</span></div>`;
  };
  return `<div class="gen-head" data-action="snapshot-toggle">${header}<span class="gen-caret">${state.snapOpen ? '▾' : '▸'}</span></div>
    ${state.snapOpen ? `${knownBattleUnits(b).filter((c) => c.status !== 'dead').map(row).join('') || `<span class="sub">${ui("无存活单位")}</span>`}` : ''}`;
}

/** 距离/翼说明（常在提示，解释各类别的实际作用）。 */
function distanceLegendHtml(mass: boolean): string {
  const legend = mass
    ? `战前可为连队指定左/中/右翼与前排/后排/预备队。前排会掩护同翼后排和预备队；预备队需先前移才能参战。回合中可用「前移/后撤一列」或消耗 1CP 横移相邻翼；接战后需先撤退才能变阵。近战/冲锋只能打<b>${ui("同翼或相邻翼")}</b>的可及前线，远程齐射/魔法不受翼限制。`
    : `阵位 0~5：0=接战 1=近距 2~3=中距 4+=远距。每件武器/技能各有最小与最大射程；枪械和坦克炮可抵近射击但有命中惩罚，弓弩/间接火力仍有最小射程。距离≥2 可冲锋/撤离；后撤被贴身会吃借机攻击。移动只耗移动额度，之后仍可射击（通常 −2，骑射免疫）。`;
  return `<div class="sub" style="margin-top:2px">${legend}</div>`;
}

function bandLabel(d: number): string {
  return d <= 0 ? '接战' : d === 1 ? '近距' : d <= 3 ? '中距' : '远距';
}

function isMassBattle(b: SmallBattle | MassBattle): b is MassBattle {
  return (b as MassBattle).cp !== undefined;
}

/** 编制管理子界面：编制单位与战场遭遇（AI spawn 投放）分栏管理，可展开查看/编辑详细属性与装备。
 *  仅在非战斗时可用（战斗态单位是快照，不应就地改）。 */
let classMigrationDismissed = false;
function renderClassMigration(): string {
  const candidates = classMigrationDismissed ? [] : classMigrationCandidates(viewSave());
  return candidates.length ? `<section><h3>${ui("武器类别更新（2.2）")}</h3>` + candidates.map(c => '<label class="check-field" style="display:flex;gap:.5em;margin:.5em 0"><input type="checkbox" data-role="class-migration-item" value="' + esc(c.item.id) + '" checked>' + esc(c.owner + '·' + c.item.name + '：' + c.from + ' → ' + c.to) + '</label>').join('') + `<div class="row"><button data-action="class-migration-apply">${ui("应用所选")}</button><button data-action="class-migration-none">${ui("全部不改")}</button><button data-action="class-migration-later">${ui("以后再说")}</button></div></section>` : '';
}
function renderManage(): string {
  const saved = viewSave(), promptSettings = saved.promptSettings;
  const { publicId } = narrativeIds({ ...saved, storage: state.storage, inventory: state.inventory });
  const tierNames = ['无甲', '轻甲', '中甲', '重甲', '超重甲'];
  const catKeys = Object.keys(CATEGORY_LABELS) as Category[];
  const storedRecords = state.storage.filter((r) => !r.transient && visibleUnitRecord(r));

  // ---------- 储存器条目编辑器（RosterUnit 全字段可改） ----------
  const storageRow = (r: RosterUnit): string => {
    const editing = state.editingUnit === r.id;
    if (editing && state.editingDraft) r = state.editingDraft;
    const isEditingSome = !!state.editingUnit;
    const deployed = state.roster.some((u) => u.id === r.id);
    const summary = [
      ui('{scale}等级{level}', { scale: ui(scaleLabel({ scale: r.scale, rulesVersion: r.snapshot?.rulesVersion })), level: r.level }),
      r.scale !== 'mook' || r.snapshot?.rulesVersion === 'v2' ? ui('经验{value}', { value: displayNumber(r.xp ?? 0) }) : '',
      archName(r.archetype ?? 'infantry'),
      ui('攻{attack}防{defense}速{speed}', { attack: displayNumber(r.base.atk), defense: displayNumber(r.base.def), speed: displayNumber(r.base.spd) }),
      ui('{label}{current}/{max}', { label: ui(r.scale === 'hero' ? '生命' : '人数'), current: displayNumber(r.hp), max: displayNumber(r.base.hpMax) }),
      r.morale !== undefined ? ui('士气{current}/{max}', { current: displayNumber(r.morale), max: displayNumber(r.base.moraleMax) }) : '',
      r.status && r.status !== 'ready' ? ui(unitStatusNames[r.status]) : '',
      r.zone ? ui(r.zone) + '/' + ui(r.rank === 'rear' ? '后排' : r.rank === 'reserve' ? '预备队' : '前排') : '',
    ].filter(Boolean).join('·');
    const line = `<div class="manage-row">
        <span class="tag ${r.side}">${ui(sideNames[r.side])}</span>
        <b>${esc(r.name)}</b><span class="sub">${esc(publicId(r.id))}</span><label><input type="checkbox" data-role="prompt-unit" data-id="${esc(r.id)}" ${promptSelected(promptSettings, 'unit', r.id) ? 'checked' : ''}>${ui("发送给AI")}</label>
        <span class="dim">${esc(summary)}</span>
        <button data-action="storage-edit" data-id="${esc(r.id)}" ${isEditingSome && !editing ? 'disabled' : ''}>${ui(editing ? '编辑中' : '编辑')}</button>
        ${r.snapshot?.rulesVersion !== 'v2' ? `<button data-action="unit-conversion-preview" data-id="${esc(r.id)}">${ui("预览规则更新")}</button>` : r.legacyRecord && r.revision === (r.legacyRecord.revision ?? 1) + 1 ? `<button data-action="unit-conversion-undo" data-id="${esc(r.id)}">${ui("撤销刚才更新规则")}</button>` : ''}
        ${woundedLabel(r) || r.retired ? `<span class="sub">${esc(woundedLabel(r, false, ui))}${r.retired ? ' · ' + ui('已解散') : ''}</span>` : ''}
        <button data-action="storage-into" data-id="${esc(r.id)}" ${deployed || r.retired || r.hp <= 0 || r.status === 'dying' ? 'disabled' : ''} title="${ui("加入本场参战队伍")}">${ui(deployed ? '已参战' : '→参战队伍')}</button>
        <button data-action="storage-recover" data-id="${esc(r.id)}" ${currentBattle() || r.retired || r.status === 'dead' ? 'disabled' : ''} title="${ui("收兵后治疗可恢复的生命或伤兵、恢复士气并解除濒死；不补回永久阵亡人数")}">${ui("战后恢复")}</button>
        <button data-action="storage-del" data-id="${esc(r.id)}" class="danger" title="${runtime.native
          ? ui('删除档案。可回收装备在后台暂留{count}层消息，供剧情配发。', { count: saved.fallenGearFloors ?? FALLEN_GEAR_FLOORS })
          : ui('删除档案及参战引用，同时删除已装备的主武器、副武器、护甲和盾牌')}">${ui(runtime.native
          ? '删除档案（装备暂留）' : '直接删除（含已装备）')}</button>
      </div>`;
    if (!editing) return line;
    if (r.snapshot?.rulesVersion === 'v2' && builderEditDraft) return `${line}<div class="manage-edit">${unitForm('edit', builderEditDraft, reg, { editing: true, managed: r.equipmentManaged })}<div class="row"><button class="primary" data-action="storage-preview" data-id="${esc(r.id)}">${ui("预览修改")}</button><button data-action="manage-cancel-edit">${ui("取消编辑")}</button></div>${builderPreview?.record?.id === r.id ? buildPreview(builderPreview.unit, r.snapshot) : ''}</div>`;
    const skillRows = (r.skills ?? []).map((sk, j) => `<div class="row">
        ${r.snapshot?.rulesVersion === 'v2' ? `<label><input type="checkbox" data-role="s-prepared" data-j="${j}" ${r.preparedAbilityIds?.includes(sk.blueprintId ?? '') ? 'checked' : ''}>${ui("准备")}</label>` : ''}
        <select data-role="s-cat" data-j="${j}">${catKeys.map((c) => `<option value="${esc(c)}" ${sk.category === c ? 'selected' : ''}>${ui(CATEGORY_LABELS[c])}</option>`).join('')}</select>
        <input type="text" data-role="s-name" data-j="${j}" value="${esc(sk.name ?? '')}" placeholder="${ui("技能名（可省略）")}" style="width:90px">
        <input type="number" data-role="s-lv" data-j="${j}" min="1" max="10" value="${sk.level ?? ''}" placeholder="L" style="width:44px">
        <span class="del" data-action="storage-skill-del" data-id="${esc(r.id)}" data-j="${j}" style="cursor:pointer">✕</span>
      </div>`).join('');
    const skillAdd = `<button data-action="storage-skill-add" data-id="${esc(r.id)}">${ui("＋技能")}</button>`;
    const traitOpts = traitCatalog(reg)
      .flatMap((g) => g.traits.map((t) => t))
      .map((t) => `<option value="${esc(t.id)}" ${(r.traits ?? []).includes(t.id) ? 'selected' : ''}>${t.name}</option>`)
      .join('') || `<option value="">${ui("（无特质）")}</option>`;
    return `${line}<div class="manage-edit">
        <div class="row">
          <label>${ui("名称")}</label><input type="text" data-role="s-name0" value="${esc(r.name)}">
          <label>${ui("原型")}</label>
          <select data-role="s-arch">${(['infantry', 'ranged', 'mobile'] as const).map((a) => `<option value="${esc(a)}" ${r.archetype === a ? 'selected' : ''}>${archName(a)}</option>`).join('')}</select>
          <label>${ui("等级")}</label><input type="number" data-role="s-level" min="1" max="10" value="${esc(r.level)}" style="width:52px">
          <label>${ui("刻度")}</label>
          <select data-role="s-scale"><option value="hero" ${r.scale === 'hero' ? 'selected' : ''}>${ui("个体")}</option>${r.scale === 'mook' ? `<option value="mook" selected>${ui("编队")}</option>` : ''}<option value="company" ${r.scale === 'company' ? 'selected' : ''}>${ui("编队")}</option></select>
        </div>
        <div class="row">
          <label>${ui("攻")}</label><input type="number" data-role="s-atk" value="${esc(r.base.atk)}" style="width:52px">
          <label>${ui("防")}</label><input type="number" data-role="s-def" value="${esc(r.base.def)}" style="width:52px">
          <label>${ui("速")}</label><input type="number" data-role="s-spd" value="${esc(r.base.spd)}" style="width:52px">
          <label>${ui(r.scale === 'hero' ? '当前生命' : '当前人数')}</label><input type="number" data-role="s-hp-current" min="0" value="${esc(r.hp)}" style="width:68px">
          <label>${ui("上限")}</label><input type="number" data-role="s-hp" min="1" value="${esc(r.base.hpMax)}" style="width:68px">
          <label>${ui("当前士气")}</label><input type="number" data-role="s-morale-current" min="0" value="${r.morale ?? ''}" placeholder="—" style="width:52px">
          <label>${ui("士气上限")}</label><input type="number" data-role="s-morale" min="1" value="${r.base.moraleMax ?? ''}" placeholder="—" style="width:52px">
          <label>${ui("状态")}</label><select data-role="s-status">${([['ready', '可战'], ['fled', '已撤离'], ['routing', '溃逃'], ['dying', '濒死']] as const).map(([v, n]) => `<option value="${esc(v)}" ${r.status === v ? 'selected' : ''}>${ui(n)}</option>`).join('')}</select>
        </div>
        <div class="row">
          <label>${ui("侧别")}</label><select data-role="s-side"><option value="ally" ${r.side === 'ally' ? 'selected' : ''}>${ui("我方")}</option><option value="enemy" ${r.side === 'enemy' ? 'selected' : ''}>${ui("敌方")}</option><option value="neutral" ${r.side === 'neutral' ? 'selected' : ''}>${ui("第三方")}</option></select>
          <label>${ui("武器名")}</label><input type="text" data-role="s-weapon" value="${esc(r.weaponName ?? '')}" ${r.equipmentManaged ? 'readonly' : ''} placeholder="${ui("任意名字")}" style="width:90px">
          <label>${ui("武器类")}</label>
          <select data-role="s-wclass" ${r.equipmentManaged ? 'disabled' : ''}><option value="">${ui("（自动）")}</option>${(Object.keys(WEAPON_CLASSES) as string[]).map((k) => `<option value="${esc(k)}" ${r.weaponClass === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <label>${ui("武等级")}</label><input type="number" data-role="s-wlv" min="1" max="10" value="${r.weaponLevel ?? ''}" ${r.equipmentManaged ? 'readonly' : ''} placeholder="${ui("按等级")}" style="width:48px">
        </div>
        <div class="row">
          <label>${ui("护甲")}</label>
          <select data-role="s-armor" ${r.equipmentManaged ? 'disabled' : ''}>${tierNames.map((t, i) => `<option value="${esc(i)}" ${r.armorTier === i ? 'selected' : ''}>${ui(t)}</option>`).join('')}<option value="" ${r.armorTier === undefined ? 'selected' : ''}>${ui("（自动）")}</option></select>
          <label>${ui("甲等级")}</label><input type="number" data-role="s-alv" min="1" max="10" value="${r.armorLevel ?? ''}" ${r.equipmentManaged ? 'readonly' : ''} placeholder="${ui("按等级")}" style="width:48px">
        </div>
        ${r.equipmentManaged ? `<p class="sub">${ui("在「配装」页更换或编辑装备。")}</p>` : ''}
        <div class="eq dim">${ui("技能（类别·名·等级）：")}</div>
        ${r.snapshot?.rulesVersion === 'v2' ? `<label>${ui("随队预备份额（最多2）")}<input type="number" data-role="s-reserve" min="0" max="2" value="${r.snapshot.resources.reserve ?? 0}"></label>` : ''}
        ${skillRows || `<span class="sub">${ui("无技能")}</span>`}
        ${skillAdd}
        <div class="eq dim">${ui("特质：")}</div>
        <select data-role="s-traits" multiple size="3">${traitOpts}</select>
        <div class="row"><input type="text" data-role="s-note" value="${esc(r.note ?? '')}" placeholder="${ui("备注（可选）")}" style="flex:1;min-width:120px"></div>
        <div class="row">
          <button class="primary" data-action="storage-save" data-id="${esc(r.id)}">${ui("保存")}</button>
          <button data-action="manage-cancel-edit">${ui("取消")}</button>
          <span class="sub">${ui("改的是档案库档案；点「→编制」才作为上场单位。")}</span>
        </div>
      </div>`;
  };

  const storageBlock = storedRecords.length
    ? `<div class="manage-list">${storedRecords.map((r) => storageRow(r)).join('') || `<span class="sub">${ui("档案库为空——战斗中出现且未死的单位会自动存入")}</span>`}</div>`
    : `<span class="sub">${ui("档案库为空——战斗中出现且未死的单位会自动存入")}</span>`;

  // ---------- 上场编制（roster）----------
  const rosterRow = (u: Combatant, i: number): string => {
    const marks = `${u.id === state.protagonistId ? '★' : ''}${u.side === 'ally' && u.id === state.commanderId ? '⚑' : ''}`;
    const seq = unitSeq(u);
    return `<div class="manage-row">
        <span class="tag ${u.side}">${ui(sideNames[u.side])}</span>
        <b>${marks}${esc(u.name)}${seq ? ` <span class="seq">#${seq}</span>` : ''}</b>
        <span class="dim">${ui('{scale}等级{level}', { scale: ui(scaleLabel(u)), level: u.level })}·${ui('{label}{current}/{max}', {label: ui(u.scale === 'hero' ? '生命' : '人数'), current: displayNumber(u.hp), max: displayNumber(u.base.hpMax)})}</span>
        ${u.scale === 'company' ? `<label>${ui("战区")}<select data-role="deploy-zone" data-unit="${esc(u.id)}" ${currentBattle() ? 'disabled' : ''}><option value="">${ui("自动")}</option>${(['左翼', '中军', '右翼'] as const).map((z) => `<option value="${esc(z)}" ${formationZone(u) === z ? 'selected' : ''}>${ui(z)}</option>`).join('')}</select></label><label>${ui("阵列")}<select data-role="deploy-rank" data-unit="${esc(u.id)}" ${currentBattle() ? 'disabled' : ''}>${([['front', '前排'], ['rear', '后排'], ['reserve', '预备队']] as const).map(([v, n]) => `<option value="${esc(v)}" ${(formationRank(u) ?? defaultRank(u)) === v ? 'selected' : ''}>${ui(n)}</option>`).join('')}</select></label>` : ''}
        <button data-action="roster-del" data-i="${i}" class="danger">${ui("删除")}</button>
      </div>`;
  };
  const rosterBlock = state.roster.length
    ? `<div class="manage-list">${state.roster.filter(visibleUnitRecord).map(rosterRow).join('')}</div>`
    : `<span class="sub">${ui("添加单位，或从下方档案加入参战队伍。")}</span>`;

  return `<section>
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">${ui("全部单位档案")} <small class="sub">${ui("选择参战单位，或查看与编辑历史档案")}</small></h2>
    <button data-action="manage-toggle">${ui(state.manageOpen ? '收起' : '展开')}</button></div>
    ${state.manageOpen ? `<div>
      <div style="margin-top:6px"><b style="color:var(--dim)">${ui('当前参战（{count}）', { count: state.roster.filter(visibleUnitRecord).length })}</b></div>
      <details><summary>${ui("调整当前参战名单")}</summary>${rosterBlock}</details>
      <div style="margin-top:12px"><b style="color:var(--dim)">${ui('全部档案（{count}）', { count: storedRecords.length })}</b><div class="row"><button data-action="prompt-select-units" data-selected="true">${ui("全选参考")}</button><button data-action="prompt-select-units" data-selected="false">${ui("取消全选")}</button><span class="sub">${ui("勾选的档案用于剧情参考。")}</span></div>
        <details data-detail-id="archive-help"><summary>${ui("档案说明")}</summary><p>${ui("阵亡和解散的单位保留历史档案；召唤单位不自动建档。")}</p></details></div>
      ${renderClassMigration()}${storageBlock}
    </div>` : ''}
  </section>`;
}

/** 角色子界面展示主控绑定档案；离场也保留近况，主控只赋予满士气锁定。 */
function renderRole(): string {
  const hero = protagonistUnit();
  if (!hero) {
    return `<section>
      <h2>${ui("👤 角色")}</h2>
      <span class="sub">${ui("在队伍的单位操作中设定主控，锁定该单位满士气，并可查看近况。")}</span>
    </section>`;
  }
  if (hero.rulesVersion === 'v2') {
    const current = currentBattle()?.combatants.find((u) => u.id === hero.id) ?? hero;
    const progress = xpProgress(hero), opened = state.expandedUnits.has('role:' + hero.id);
    const status = [
      ui(current.scale === 'hero' ? '生命' : '人数') + ' ' + displayNumber(current.hp) + '/' + displayNumber(current.base.hpMax),
      ui('训练{value}', { value: hero.level }),
      progress ? ui('本级经验{current}/{next}', { current: xpText(progress.current, 'down'), next: progress.next }) : '',
      ui('累计经验') + ' ' + xpText(hero.xp ?? 0, 'down'),
    ].filter(Boolean).join(' · ');
    return `<section class="role-overview"><h2>${ui("主角近况")} <small>${esc(hero.name)}</small></h2><p>${esc(status)}</p><div class="row"><button data-action="role-detail" data-id="${esc(hero.id)}">${ui(opened ? '收起详情' : '装备与状态')}</button><button data-action="role-inject">${ui("发送当前近况")}</button></div>${opened ? '<div class="role-details">' + unitDetailHtml(current, battleFieldTags()) + '</div>' : ''}</section>`;
  }
  const prog = xpProgress(hero);
  const xpLine = prog
    ? `${ui("本级经验")} <b>${xpText(prog.current, 'down')}</b>/${prog.next}` + (hero.level < 10 ? `（距 ${xpText(prog.next - prog.current, 'up')} 升级）` : '')
    : `${ui("经验")} <b>${displayNumber(hero.xp ?? 0)}</b>${ui("（满级）")}`;
  const tierNames = ['无甲', '轻甲', '中甲', '重甲', '超重甲'];
  const equip = hero.weapon
    ? `<div class="eq"><b>${ui("武器")}</b> ${esc(hero.weapon.name)}：${esc(hero.weapon.baseDice)}${hero.weapon.apDice ? ` +破甲${esc(hero.weapon.apDice)}` : ''}｜射程${hero.weapon.range ?? 0}${hero.weapon.attacks && hero.weapon.attacks > 1 ? ` ×${hero.weapon.attacks}` : ''}${hero.weapon.reload ? ` 装填${hero.weapon.reload}` : ''}</div>`
    : '';
  const armor = hero.armor
    ? `<div class="eq"><b>${ui("护甲")}</b> ${esc(hero.armor.name)}（${tierNames[hero.armor.tier] ?? hero.armor.tier}档${hero.armor.drScale && hero.armor.drScale !== 1 ? ` 效率×${displayNumber(hero.armor.drScale)}` : ''}）</div>`
    : '';
  const trinket = hero.gear?.length ? `<div class="eq"><b>${ui("佩戴")}</b> ${hero.gear.map((g) => esc(g.name)).join('、')}</div>` : '';
  const conds = hero.conditions.length ? `<div class="eq"><b>${ui("状态")}</b> ${hero.conditions.map((c) => esc(c.id) + '(' + c.dur + ')').join('、')}</div>` : '';
  const traits = hero.traits.length ? `<div class="eq"><b>${ui("特质")}</b> ${esc(hero.traits.map((id) => reg.get(id)?.name ?? id).join('·'))}</div>` : '';
  const opened = state.expandedUnits.has(`role:${hero.id}`);
  return `<section>
    <h2>${ui("👤 角色")} <small class="sub">主控 · ${esc(hero.name)}</small></h2>
    <div class="role-card">
      <div class="row" style="gap:12px">
        <div><span class="dim">${ui("等级")}</span> <b>${ui("等级")}${hero.level}</b></div>
        <div><span class="dim">${xpLine}</span></div>
      </div>
      <div class="stat-grid">
        <span>${ui("攻")} <b>${hero.base.atk >= 0 ? '+' + displayNumber(hero.base.atk) : hero.base.atk}</b></span>
        <span>${ui("防")} <b>${displayNumber(hero.base.def)}</b></span>
        <span>${ui("速")} <b>${displayNumber(hero.base.spd)}</b></span>
        <span>${ui("生命")} <b>${displayNumber(hero.hp)}/${displayNumber(hero.base.hpMax)}</b></span>
        ${hero.base.moraleMax !== undefined ? `<span>${ui("士气")} <b>${displayNumber(hero.base.moraleMax)}</b></span>` : ''}
      </div>
      ${opened ? equip + armor + trinket + conds + traits : ''}
      <div class="row" style="margin-top:4px"><button data-action="role-detail" data-id="${esc(hero.id)}">${opened ? '收起装备状态' : '展开装备/状态'}</button>
      <button data-action="role-inject">${ui("发送角色状态 → 给AI")}</button></div>
    </div>
  </section>`;
}

/** 详细战报：把日志条目展开为完整数值管线（命中/伤害/护甲/倍率明细）。 */
function logDetailHtml(e: BattleLogEntry): string {
  const r = e.resolution;
  if (!r) return '';
  if(r.packetCount)return `<b>${esc(r.text)}</b><br><span class="dim">${ui("有效参战")}${approx(r.participants ?? 0)}人 · 各组损失：${r.packetRolls?.map(p=>displayNumber(p.damage)).join(' / ')}；实际扣除以目标余量为上限</span>`;
  const lines: string[] = [];
  const head = `<b>${esc(r.attackerName)} → ${esc(r.defenderName)}</b>`;
  if (!r.hit) {
    const roll = r.attackRoll ? `d20[${r.attackRoll.kept.join(',')}]` : '';
    lines.push(`${head}：${roll}${r.netAtk >= 0 ? '+' : ''}${displayNumber(r.netAtk)} vs 防御${displayNumber(r.targetDef)} —— <b class="miss">${ui("未命中")}</b>`);
    if (r.atkDetail) lines.push(`<span class="dim">${ui("加值栈：")}${esc(r.atkDetail)}</span>`);
    return lines.join('<br>');
  }
  const rollPart = r.attackRoll
    ? `d20[${r.attackRoll.kept.join(',')}]${r.crit ? ' 暴击!' : ''}${r.netAtk >= 0 ? '+' : ''}${displayNumber(r.netAtk)}=${displayNumber(r.attackRoll.total + r.netAtk)} vs 防御${displayNumber(r.targetDef)}`
    : `命中率${Math.round((r.hitChance ?? 0) * 100)}%`;
  lines.push(`${head}：${rollPart} —— <b class="hit">${ui("命中")}</b>`);
  lines.push(`<span class="dim">${ui("净攻")}${displayNumber(r.netAtk)}｜目标防${displayNumber(r.targetDef)}${r.drPercent ? `｜护甲减伤${Number(r.drPercent.toFixed(1))}%` : ''}${r.dmgMult !== 1 ? `｜攻倍×${Number(r.dmgMult.toFixed(2))}` : ''}${r.wardMult !== 1 ? `｜守护×${Number(r.wardMult.toFixed(2))}` : ''}</span>`);
  if(r.overmatchMultiplier!==undefined)lines.push(`<span class="dim">${({kinetic:'动能',thermal:'热能',arcane:'奥术'})[r.channel??'kinetic']} · 穿透${Number((r.penetration??0).toFixed(2))}／防护${Number((r.resistance??0).toFixed(2))} · ${r.penetrationFactor===0?'未穿透':r.overmatchMultiplier>1?'跨代压倒':'正常结算'}${r.overmatchMultiplier>1?' · 毁伤×'+Number(r.overmatchMultiplier.toFixed(2))+'（已计入攻倍）':''}</span>`);
  if (r.baseRoll) lines.push(`<span class="dim">${ui("普通段")} ${r.baseRoll.rolls.join('+')}${r.baseRoll.flat ? '+' + displayNumber(r.baseRoll.flat) : ''} → 减伤后 ${displayNumber(r.baseAfterDR)}</span>`);
  if (r.apRoll || r.apTotal > 0) lines.push(`<span class="dim">${ui("破甲段")} ${displayNumber(r.apTotal)}</span>`);
  lines.push(`<b>${ui("最终伤害")} ${displayNumber(r.finalDamage)}</b> → ${esc(r.defenderName)} 生命 ${displayNumber(r.hpBefore)}→${displayNumber(r.hpAfter)}`);
  if(r.damageModel==='member-health'&&r.defenderScale!=='hero'&&r.membersBefore!==undefined&&r.membersAfter!==undefined&&r.membersBefore!==r.membersAfter)lines.push(`<span class="dim">${ui("减员")} ${r.membersBefore-r.membersAfter}</span>`);
  if(r.overflowDamage)lines.push(`<span class="dim">${ui("其中余伤传递")} ${displayNumber(r.overflowDamage)}</span>`);
  if(r.splashDamage)lines.push(`<span class="dim">${ui("其中溅射")} ${displayNumber(r.splashDamage)}</span>`);
  if(r.barrierAbsorbed)lines.push(`<span class="dim">${ui("屏障吸收")} ${displayNumber(r.barrierAbsorbed)}</span>`);
  return lines.join('<br>');
}

function renderSmall(): string {
  const b = state.small;
  if (!b) {
    return `<section><h2>${ui("② 小规模战斗")}</h2>
      <button class="primary" data-action="small-start" ${!rosterHasBothSides() ? 'disabled' : ''}>${ui("开始战斗（需双方编制）")}</button>
      <span class="sub">先攻 = d20+速度｜阵位 0~5：0=接战 1=近距 2~3=中距 4+=远距｜后撤被贴身会吃借机攻击｜距离≥2 可撤离</span>
    </section>`;
  }
  const over = b.isOver();
  const banner = over ? `<div class="banner ${b.winner() === 'ally' ? 'win' : 'lose'}">${ui(b.winner() === 'ally' ? '⚔ 战斗胜利' : b.winner() === 'neutral' ? '第三方获胜，我方失败' : b.winner() === 'draw' ? '僵局' : '⚔ 战斗失败')}${ui('｜我方原始击杀经验')} ${displayNumber(b.xpGained)}${ui("（成长另行折算）")}</div>` : '';
  const act = b.active;
  const proto = act?.id === state.protagonistId;
  const foes = b.visibleCombatants('ally').filter((c) => c.side !== act?.side && c.status !== 'dead' && c.status !== 'fled');
  const actionOptions = act ? b.getActionOptions(act.id) : [];
  const optionById = (id: string) => actionOptions.find((option) => option.id === id);
  const preferred = act && b.lastWeaponOption(act);
  const weapons = actionOptions.filter(o => o.kind === 'weapon').sort((a,b) => Number(b.id === preferred) - Number(a.id === preferred));
  const chargeOption = optionById('charge');
  const advanceOption = optionById('advance');
  const withdrawOption = optionById('withdraw');
  const retreatOption = optionById('retreat');
  const economy = act ? b.getTurnEconomy(act.id) : null;
  const selectedTargetId = foes.some((f) => f.id === state.smallTarget) ? state.smallTarget : foes[0]?.id ?? '';
  const targetOpts = foes.map((f) => {
    const shots = weapons.map(option=>option.targets?.find(t=>t.targetId===f.id));
    const usable = shots.find(t=>t?.enabled);
    const preview = usable?.preview;
    const availability = usable ? preview ? `｜至少命中一次${hitChanceText(preview)}·命中后伤害${hitDamageText(preview)}` : ''
      : '｜不可攻击：'+(shots.find(t=>t?.reason)?.reason ?? '没有合法武器');
    return `<option value="${esc(f.id)}" ${selectedTargetId === f.id ? 'selected' : ''}>${esc([unitLabel(f), b.platforms.role(f), `（等级${f.level}·生命${displayNumber(f.hp)}/${displayNumber(f.base.hpMax)}）`].filter(Boolean).join(' '))}（距${b.dist(act!, f)}${esc(availability)}）</option>`;
  }).join('');
  const abilityBtns = (act ? battleAbilities(act) : [])
    .map((a) => {
      const option = optionById(a.id);
      const title = [abilityDescription(a), battleReason(option?.reason)].filter(Boolean).join('｜');
      return `<button data-action="small-ability" data-id="${esc(a.id)}" ${option?.enabled ? '' : 'disabled'} title="${esc(title)}">${esc(a.name)}</button>`;
    })
    .join(' ');
  const units = b.combatants.map((u, i) => unitHtml(u, i, true)).join('');
  const alive = knownBattleUnits(b).filter((c) => c.status !== 'dead' && c.status !== 'fled');
  const allyCount = alive.filter((c) => c.side === 'ally').length;
  const enemyCount = alive.filter((c) => c.side === 'enemy').length;
  const envTag = b.fieldTags.length ? `｜🌐 ${esc(fieldLabel(b.fieldTags))}` : '';
  return `<section>
    <h2>${ui("② 小规模战斗")} ${over ? '（已结束）' : `· 第${b.round}回合`}${envTag}</h2>
    ${banner}
    ${renderSmallMap(b)}
    ${renderUnitsBlock(units, allyCount, enemyCount, alive.filter(u => u.side === 'neutral').length)}
    ${roundSnapshotHtml(b)}
    ${distanceLegendHtml(false)}
    ${over
      ? `<div class="row"><button class="primary" data-action="battle-close">${ui("收兵并清理战场")}</button>
          <span class="sub">${ui("战果先保存，阵亡保留历史档案；收兵后仍可发送归档战报。")}</span></div>`
      : `<div class="row">
           <span>${ui("行动：")}<b style="color:var(--gold)">${esc(act ? unitLabel(act) : '-')}${proto ? '（主控）' : ''}</b></span>
           <span class="tag">${ui("移动")} ${economy?.moveAvailable ? '可用' : '已用'}｜主行动 ${economy?.actionAvailable ? '可用' : '已用'}</span>
           <select data-role="small-target">${targetOpts || `<option value="">${ui("（无目标）")}</option>`}</select>
           ${weapons.map(option=>{
             const target=option.targets?.find(t=>t.targetId===selectedTargetId);
             const action=option.id==='weapon'?'small-attack':option.id==='weapon:sidearm'?'small-sidearm':'small-batch-attack';
             return `<button data-action="${action}" data-id="${esc(option.id)}" ${target?.enabled?'':'disabled'} title="${esc(target?.reason ?? target?.preview?.effects?.join('、') ?? '')}">${esc(option.label)}</button>`;
           }).join(' ')}
           <button data-action="small-charge" ${chargeOption?.enabled ? '' : 'disabled'} title="${esc(chargeOption?.reason ?? '消耗移动与主行动：贴至目标并造成攻击伤害')}">${ui("冲锋")}</button>
          ${abilityBtns}
          ${rideControls(b,act)}
        </div>
        <div class="row">
           <button data-action="small-move" data-dir="advance" ${advanceOption?.enabled ? '' : 'disabled'} title="${esc(advanceOption?.reason ?? '消耗移动额度，不消耗主行动')}">${ui("◀ 前进")}</button>
           <button data-action="small-move" data-dir="withdraw" ${withdrawOption?.enabled ? '' : 'disabled'} title="${esc(withdrawOption?.reason ?? '消耗移动额度，不消耗主行动')}">${ui("后撤 ▶")}</button>
           <button data-action="small-retreat" ${retreatOption?.enabled ? '' : 'disabled'} title="${esc(retreatOption?.reason ?? '与所有敌人距离≥2；消耗主行动')}">${ui("撤离战场")}</button>
          <button data-action="small-endturn">${ui("结束回合")}</button>
          <button data-action="small-auto-act" title="${ui("只让AI完成当前行动单位的这一次行动，不改变托管设置")}">${ui("AI代打本次")}</button>
          <span class="ai-takeover" role="group" aria-label="${ui("AI托管")}"><span>${ui("AI托管")}</span><label title="${act?.side === 'ally' ? esc(act.name) + '之后每次轮到都由AI行动，取消勾选即收回手动' : '当前不是我方单位'}"><input type="checkbox" data-role="ally-ai" data-id="${esc(act?.id ?? '')}" ${act?.side === 'ally' && aiActsFor(b, act, allyControlDefaults()) ? 'checked' : ''} ${act?.side === 'ally' ? '' : 'disabled'}>${ui("此单位")}</label><label title="${ui("主控保持手动，其余我方单位由AI行动，之后的战斗沿用；勾选或取消会清除单位的单独设置")}"><input type="checkbox" data-role="auto-turn" ${state.autoTurn ? 'checked' : ''}>${ui("除主控")}</label></span>
        </div>
        <div class="sub">${ui("先攻顺序：")}${b.turnOrder.map((id) => esc(unitLabel(b.byId(id)))).join(' → ')}｜移动后射击 −2（骑射免疫）</div>`}
  </section>`;
}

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

function abilityTargetLabel(a: Ability): string {
  return { enemy: '敌方单位', ally: '友方单位', self: '自己', zone: '战区' }[a.target] ?? a.target;
}

function abilityEffectLabel(a: Ability, target: Combatant, actor: Combatant = target): string[] {
  return a.effects.map((e) => {
    switch (e.op) {
      case 'damage': if (a.damageBasis) return `${a.damageBasis === 'shield' ? '以盾牌' : '以所持武器'}出手${e.shape === 'burst' ? '（范围）' : ''}`; return `伤害约${Math.round((diceAvg(e.baseDice) + (e.apDice ? diceAvg(e.apDice) : 0)) * (a.damageScale ?? 1) * independentSkillDamageScale(actor, a, currentBattle()?.rules ?? V32_OVERFLOW_D20))}${e.shape === 'burst' ? '（范围）' : ''}`;
      case 'trait': return `获得${reg.get(e.traitId)?.name ?? e.traitId}，持续${displayNumber(e.dur)}轮`;
      case 'zone': return zoneEffectDescription(target.recoveryModel && !a.itemEffectModel && e.kind === 'healing' ? {...e,amount:(e.amount ?? 4 + e.power * 3) * 1.5} : e);
      case 'move': return moveEffectDescription(e, a);
      case 'barrier': return `屏障吸收${displayNumber(e.amount)}点伤害，持续${displayNumber(e.dur)}轮`;
      case 'heal': return `恢复${e.amount !== undefined ? displayNumber(e.amount * (target.recoveryModel && e.power !== undefined && !a.itemEffectModel ? 1.5 : 1)) : e.dice}生命`;
      case 'condition': return `${e.onDamage ? '造成损伤后' : e.onHit ? '命中后' : ''}${standardConditionMap().get(e.conditionId)?.name ?? e.conditionId}：${skillConditionDescription(e, target)}，${displayNumber(e.dur)}轮${e.saveDC ? '，抵抗难度' + displayNumber(e.saveDC) : ''}`;
      case 'push': return `${e.onHit ? '命中后' : ''}${e.direction === 'towards' ? '拉近' : '推开'}目标1格`;
      case 'dispel': return `解除${displayNumber(e.count)}项${e.polarity === 'negative' ? '负面' : '有益'}效果`;
      case 'resource': return ui('{resource}变化： {value}', { resource: ui(resourceLabel(e.resource)), value: (e.amount >= 0 ? '+' : '') + displayNumber(e.amount) });
      case 'morale': return ui('士气 {value}', { value: (e.amount >= 0 ? '+' : '') + displayNumber(e.amount) });
      case 'summon': return /^conjured:(10|[1-9])$/.test(e.templateId) ? `召唤临时造物 L${e.templateId.split(':')[1]} ×${displayNumber(e.count)}，下一轮行动` : `召唤：${e.templateId} ×${displayNumber(e.count)}`;
    }
  });
}

function abilityTargets(actor: Combatant, ability: Ability, b: SmallBattle | MassBattle): Combatant[] {
  if (!isMassBattle(b)) {
    const option = b.getActionOptions(actor.id).find((item) => item.id === ability.id);
    const validIds = new Set(option?.targets?.filter((target) => target.enabled).map((target) => target.targetId) ?? []);
    if (ability.target === 'zone') return [];
    return b.combatants.filter((unit) => validIds.has(unit.id));
  }
  if (b.rules.resolutionVersion === 'v2') return b.combatants.filter((u) => !b.abilityOrderReason(actor.id, ability.id, u.id));
  if (ability.target === 'self') return [actor];
  if (ability.target === 'ally') {
    return b.combatants.filter((u) => u.side === actor.side && u.status !== 'dead' && u.status !== 'fled');
  }
  if (ability.target === 'enemy' || ability.target === 'zone') {
    return b.combatants.filter((u) => u.side !== actor.side && u.status !== 'dead' && u.status !== 'fled');
  }
  return [];
}

function renderAbilityDialog(): string {
  const d = state.abilityDialog;
  if (!d) return '';
  const b = d.battle === 'small' ? state.small : state.mass;
  if (!b) return '';
  const actor = b.visibleCombatants('ally').find((u) => u.id === d.actorId);
  const ability = actor?.abilities.find((a) => a.id === d.abilityId);
  if (!actor || !ability) return '';
  const runtime = actor.abilityState.find((s) => s.abilityId === (ability.cooldownGroup ?? ability.id));
  const targets = abilityTargets(actor, ability, b);
  const smallOption = d.battle === 'small'
    ? (b as SmallBattle).getActionOptions(actor.id).find((item) => item.id === ability.id)
    : undefined;
  const selected = targets.some((u) => u.id === d.suggestedTargetId)
    ? d.suggestedTargetId
    : ability.target === 'self' ? actor.id : targets[0]?.id;
  const targetSelect = ability.target === 'self'
    ? `<span class="tag">${esc(unitLabel(actor))}</span>`
    : targets.length
      ? `<select data-role="ability-confirm-target">${targets.map((u) => {
          const distance = d.battle === 'small' ? `·距${(b as SmallBattle).dist(actor, u)}` : `·${(b as MassBattle).zoneOf(u)}/${(b as MassBattle).rankOf(u) === 'front' ? '前排' : (b as MassBattle).rankOf(u) === 'rear' ? '后排' : '预备队'}`;
          return `<option value="${esc(u.id)}" ${u.id === selected ? 'selected' : ''}>${esc([unitLabel(u), isMassBattle(b) ? '' : b.platforms.role(u), `（生命${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}${distance}）`].filter(Boolean).join(' '))}</option>`;
        }).join('')}</select>`
      : `<span class="tag">${ui("无需选择")}</span>`;
  // V15 编队齐用按件数：显示对所选目标本次实际消耗的件数。
  const itemUse = ability.itemSourceId ? b.itemUse(actor, ability, ability.target === 'self' ? actor : targets.find((u) => u.id === selected)) : undefined;
  const resource = ability.cost ? itemUse ? `道具剩余 ${approx(actor.resources[ability.cost.resource] ?? 0, 1, 'down')} 件，本次消耗 ${displayNumber(itemUse.ability.cost?.amount ?? ability.cost.amount)} 件`
    : `${resourceLabel(ability.cost.resource)} ${approx(actor.resources[ability.cost.resource] ?? 0, 1, 'down')}/${displayNumber(abilityCost(actor, ability)!.amount)}` : '无消耗';
  const massV2 = isMassBattle(b) && b.rules.resolutionVersion === 'v2';
  const unavailable = massV2 ? b.abilityOrderReason(actor.id, ability.id, selected) : smallOption?.reason;
  const recoveryTarget = targets.find((u) => u.id === selected);
  const effectPreview = massV2 ? b.orderPreview({ unitId: [...b.attached].find(([, id]) => id === actor.id)?.[0] ?? actor.id, type: 'ability', abilityActorId: actor.id, abilityId: ability.id, targetId: selected }) : smallOption?.targets?.find((t) => t.targetId === selected)?.preview;
  const strikePreview = effectPreview && 'preview' in effectPreview ? effectPreview.preview : effectPreview;
  const damagePreview = strikePreview && 'expectedDamage' in strikePreview && strikePreview.expectedDamage !== undefined ? `<div class="damage-preview">${ui("至少命中一次")} ${hitChanceText(strikePreview)} · 命中后伤害 ${hitDamageText(strikePreview)}${strikePreview.damageModel === 'member-health' || recoveryTarget?.scale === 'hero' ? '生命' : '人'}${effectPreview?.areaTargets?.length ? ' · 波及' + effectPreview.areaTargets.map(esc).join('、') : ''}</div>` : '';
  const healingPreview = effectPreview?.healing;
  const moralePreview = effectPreview?.moraleAfter === undefined ? '' : `<div class="morale-preview">${ui("预计有效士气")} ${displayNumber(effectPreview.moraleBefore)} → ${displayNumber(effectPreview.moraleAfter)}${effectPreview.rallyChance !== undefined ? '，基础重整成功率' + Math.round(effectPreview.rallyChance * 100) + '%，仍需合法空位' : '，惊退风险' + Math.round((effectPreview.breakChance ?? 0) * 100) + '%'}</div>`;
  const recoveryPreview = healingPreview === undefined ? '' : `<div class="recovery-preview">${ui("预计恢复")}${recoveryTarget?.scale === 'hero' ? '生命' : '可救伤兵'} ${displayNumber(healingPreview)}${recoveryTarget?.scale !== 'hero' ? '，不会补回其余缺员' : ''}</div>`;
  const confirmation = massV2 ? '编入本轮主任务' : '确认释放';
  const uses = ability.itemSourceId ? '次数受携行余量限制' : ability.usesPerBattle === undefined ? '不限次数' : `剩余 ${Math.max(0, abilityUseLimit(actor,ability) - abilityUsed(actor,ability))}/${abilityUseLimit(actor,ability)}`;
  const rangeSpec = smallOption?.range ?? ability.range;
  const range = rangeSpec
    ? rangeSpec.metric === 'global' ? '全战场' : rangeSpec.metric === 'self' ? '自身' : `${rangeSpec.min}~${rangeSpec.max} ${massV2 ? '阵距' : '格'}`
    : '兼容射程';
  return `<div class="modal-backdrop" data-action="ability-cancel">
    <div class="modal-card" data-action="modal-stop">
      <h2>${confirmation}：${esc(ability.name)}</h2>
      ${ability.desc && (actor.rulesVersion !== 'v2' || ability.effectVersion) ? `<div class="sub">${esc(abilityDescription(ability))}</div>` : ''}
      <div class="row"><span class="tag">${ui("使用者：")}${esc(unitLabel(actor))}</span><span class="tag">${ui("目标：")}${abilityTargetLabel(ability)}</span><span class="tag">${ui("射程：")}${range}</span>${ability.itemSourceId ? '' : `<span class="tag">${ui("冷却：")}${runtime?.cdLeft ?? 0}/${ability.cooldown ?? 0}</span>`}</div>
      <div class="effect-list">${abilityEffectLabel(ability, recoveryTarget ?? actor, actor).map((x) => `<div>▸ ${esc(x)}</div>`).join('')}</div>
      <div class="row"><b>${ui("选择目标")}</b>${targetSelect}</div>
      ${damagePreview}${damagePreview && strikePreview && 'expectedDamage' in strikePreview ? `<details><summary>${ui("伤害详情")}</summary><p>` + hitDamageDetails(strikePreview, strikePreview.damageModel === 'member-health' || recoveryTarget?.scale === 'hero' ? '生命' : '人') + '</p></details>' : ''}${recoveryPreview}${moralePreview}${effectPreview?.effects?.length ? '<div class="effect-preview">' + effectPreview.effects.map(esc).join('<br>') + '</div>' : ''}
      <div class="sub">${ui("资源：")}${esc(resource)}｜${uses}${unavailable ? `｜不可用：${esc(unavailable)}` : ''}${massV2 ? '｜支援阶段执行时扣费，占用所属编队唯一主任务' : ''}</div>
      <div class="row"><button class="primary" data-action="ability-confirm" ${unavailable || smallOption && !smallOption.enabled ? 'disabled' : ''}>${confirmation}</button><button data-action="ability-cancel">${ui("取消")}</button></div>
    </div>
  </div>`;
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

function renderMass(): string {
  const b = state.mass;
  if (b?.rules.resolutionVersion === 'v2') return renderFormationBattle(b, formationView, state.orderDraft, massAutoCommand(), (u) => unitDetailHtml(u, battleFieldTags()), massOrderPreviewText, formationQueries);
  if (!b) {
    return `<section><h2>${ui("② 军团会战")}</h2>
      <button class="primary" data-action="mass-start" ${!rosterHasBothSides() ? 'disabled' : ''}>${ui("开战（需双方编制）")}</button>
      <span class="sub">连队 hp=兵员数｜指挥点限制冲锋/撤退｜实际指挥者无法下令时军令自动下达</span>
    </section>`;
  }
  const over = b.isOver();
  const v2 = b.rules.resolutionVersion === 'v2';
  const banner = over ? `<div class="banner ${b.winner() === 'ally' ? 'win' : 'lose'}">${b.winner() === 'ally' ? '⚔ 会战大捷' : b.winner() === 'draw' ? '两败俱伤' : '⚔ 会战失利'}｜我方原始击杀经验 ${displayNumber(b.xpGained)}${ui("（成长另行折算）")}</div>` : '';
  const units = b.combatants.map((u, i) => unitHtml(u, i, true)).join('');
  const alive = b.visibleCombatants('ally').filter((c) => c.status !== 'dead' && c.status !== 'fled');
  const allyCount = alive.filter((c) => c.side === 'ally').length;
  const enemyCount = alive.filter((c) => c.side === 'enemy').length;
  const auto = massAutoCommand();
  const autoReason = v2 ? '指挥者或随队编队当前无法下令' : '主帅倒下，指挥点减半';
  const orderLines = b.combatants
    .filter((u) => u.side === 'ally' && u.status === 'ready' && !(b.rules.resolutionVersion === 'v2' && b.isAttached(u.id)))
    .map((u) => {
      const zone = b.zones ? b.zoneOf(u) : '';
      // 翼门禁：近战/冲锋目标限同翼或相邻翼（远程/齐射单位可看全部）。这里过滤选项，避免玩家选中被 issue 拒。
      const foes = b.visibleCombatants('ally').filter((f) => f.side === 'enemy' && f.status === 'ready').filter((f) => !v2 || !b.isAttached(f.id));
      const targetable = !v2 && b.zones && !isRangedCapable(u)
        ? foes.filter((f) => b.canMeleeReach(u, f))
        : foes;
      const existing = b.orders.get(u.id);
      // 预选优先级：本回合已下现令 → 未提交草稿 → 上次命令记忆
      const draft = state.orderDraft[u.id];
      const mem = v2 ? b.previousOrders.get(u.id) ?? state.orderMemory[u.id] : state.orderMemory[u.id];
      const selType = draft?.type ?? existing?.type ?? mem?.type;
      const selTarget = draft?.targetId ?? existing?.targetId ?? mem?.targetId;
      const foeOpts = targetable
        .map((f) => `<option value="${esc(f.id)}" ${selTarget === f.id ? 'selected' : ''}>${esc(unitLabel(f, `（等级${f.level}·兵${displayNumber(f.hp)}/${displayNumber(f.base.hpMax)}）`))}</option>`)
        .join('');
      // 军团技能按钮（支援阶段手动释放）：目标取本行的军令目标下拉；冷却/次数尽灰禁
      const skillSources = [u, ...(v2 ? b.combatants.filter((h) => h.id === b.attached.get(u.id)) : [])];
      const skillBtns = `<span>${skillSources.flatMap((source) => battleAbilities(source).map((a) => {
            const st = source.abilityState.find((s) => s.abilityId === (a.cooldownGroup ?? a.id));
            const cd = st?.cdLeft ?? 0;
            const usedOut = a.usesPerBattle !== undefined && abilityUsed(source,a) >= abilityUseLimit(source,a);
            const reason = v2 ? abilityUsabilityReason(source, a) ?? (existing ? '所属编队已有主任务，请先撤回' : undefined) : cd > 0 || usedOut ? '冷却或次数耗尽' : undefined;
            return `<button data-action="mass-ability" data-unit="${esc(source.id)}" data-id="${esc(a.id)}" ${reason ? 'disabled' : ''} title="${esc(reason ? battleReason(reason) : abilityDescription(a))}">${source.id !== u.id ? esc(source.name) + ' · ' : ''}${esc(a.name)}${cd > 0 ? `⏱${cd}` : ''}</button>`;
          })).join('')}</span>`;
      return `<div class="orderline">
        <b>${u.id === state.protagonistId ? '★' : ''}${esc(unitLabel(u))}</b>
        <select data-role="order-type" data-unit="${esc(u.id)}">
          ${['attack', 'charge', 'volley', 'hold', 'brace', 'retreat', 'rank-forward', 'rank-back', 'shift-left', 'shift-right', ...(v2 && (hasFlightAbility(u, b) || isAirborne(u)) ? [isAirborne(u) ? 'land' : 'takeoff'] : [])].map((t) => `<option value="${esc(t)}" ${selType === t ? 'selected' : ''}>${orderName(t)}</option>`).join('')}
        </select>
        <select data-role="order-target" data-unit="${esc(u.id)}"><option value="">${ui("目标…")}</option>${foeOpts}</select>
        <button data-action="order-issue" data-unit="${esc(u.id)}">${ui("下达")}</button>
        ${skillBtns}
        ${existing ? `<span class="tag">${ui("已令：")}${orderName(existing.type)}${existing.targetId ? '→' + esc(unitLabel(b.byId(existing.targetId))) : ''}</span> <button data-action="order-revoke" data-unit="${esc(u.id)}">${ui("撤回")}</button>` : ''}
        ${v2 ? `<span class="sub order-preview">${esc(massOrderPreviewText(b, draft ? { unitId: u.id, ...draft } : existing ?? { unitId: u.id, type: selType ?? 'attack', targetId: selTarget }))}</span>` : ''}
      </div>`;
    })
    .join('');
  const attachable = b.combatants.filter(c => c.side === 'ally' && c.scale === 'hero' && c.status === 'ready' && ![...b.attached.values()].includes(c.id));
  const companies = b.combatants.filter((c) => c.side === 'ally' && c.scale === 'company' && c.status === 'ready' && !b.attached.get(c.id));
  const attachCtl = attachable.length && companies.length
    ? `<div class="row"><span class="sub">${ui("人物嵌入连队（攻击+1，随队征战）：")}</span>
        <select data-role="attach-hero">${attachable.map(c => `<option value="${esc(c.id)}">${esc(unitLabel(c))}</option>`).join('')}</select>
        <select data-role="attach-target">${companies.map((c) => `<option value="${esc(c.id)}">${esc(unitLabel(c))}</option>`).join('')}</select>
        <button data-action="mass-attach">${ui("嵌入")}</button></div>`
    : '';
  const envTag = b.fieldTags.length ? `｜🌐 ${esc(fieldLabel(b.fieldTags))}` : '';
  return `<section>
    <h2>${ui("② 军团会战")} ${over ? '（已结束）' : v2 ? `· 第${b.round}轮｜每编队一个主任务` : `· 第${b.round}回合｜我方指挥点 <span class="cp">${b.cp.ally}</span>｜敌方 <span class="cp">${b.cp.enemy}</span>`}${envTag}</h2>
    ${banner}
    ${b.rules.resolutionVersion === 'v2' ? `<div class="mass-controls"><button data-action="mass-orders-auto">${ui("自动军令（只补空缺）")}</button><button class="primary" data-action="mass-resolve" data-round="${b.round}" ${over ? 'disabled' : ''}>锁定并执行第${b.round}轮</button><span class="sub">${b.lastPhases.join(' → ') || '计划 → 支援 → 机动 → 交战 → 重整'}</span></div>` : ''}
    ${renderMassMap(b)}
    ${renderUnitsBlock(units, allyCount, enemyCount)}
    ${roundSnapshotHtml(b)}
    ${v2 ? `<div class="sub">${ui("阵位所有权固定；距离按图中相邻阵位计算。随队人物的技能占用所在编队的主要行动；区域伤害最多覆盖相邻2支编队。")}</div>` : distanceLegendHtml(true)}
    ${over
      ? `<div class="row"><button class="primary" data-action="battle-close">${ui("收兵并清理战场")}</button>
          <span class="sub">${ui("战果先保存，阵亡保留历史档案；收兵后仍可发送归档战报。")}</span></div>`
      : auto
        ? `<div class="flexgrid">
          <div><h2 style="font-size:12px;color:var(--dim)">${ui("我方军令（自动）")}</h2>
            <div class="sub">⚠ ${autoReason}。${v2 ? '可行动编队执行系统生成的合法军令；恢复指挥资格后可手动下令。' : '军令由上级自动下达，玩家以士兵视角参战，无法手动布阵'}</div>
            ${attachCtl}
          </div>
          <div><h2 style="font-size:12px;color:var(--dim)">${ui("快捷")}</h2>
            ${v2 ? '' : `<div class="row"><button class="primary" data-action="mass-resolve">${ui("执行回合（自动列阵）")}</button></div>`}
            <div class="sub">${ui("自动列阵：远程齐射 / 机动冲锋 / 近战攻击；骑射连队被冲锋时先手反击齐射")}</div>
          </div>
        </div>`
        : `<div class="flexgrid">
        <div><h2 style="font-size:12px;color:var(--dim)">${ui("我方指令")}</h2>
          <div class="row">
            <button class="primary" data-action="mass-orders-all" title="${ui("把下方所有单位的下拉选择一次性全部下达（未选的自动跳过）")}">${ui("一键下达所有安排")}</button>
            <button data-action="mass-orders-memory" title="${ui("按每支单位上次的指令一键重发（目标阵亡自动换目标）")}">${ui("一键下令（按记忆）")}</button>
            <button data-action="mass-orders-auto" title="${ui("引擎启发式：远程齐射/机动冲锋/近战攻击，火力分散")}">${ui("自动军令（引擎）")}</button>
            <label><input type="checkbox" data-role="auto-orders" ${state.autoAllyOrders ? 'checked' : ''}> ${ui("每回合自动下令（记忆优先）")}</label>
          </div>
          ${orderLines || `<span class="sub">${ui("无可用单位")}</span>`}</div>
        <div><h2 style="font-size:12px;color:var(--dim)">${ui("敌方快捷")}</h2>
          ${v2 ? '' : `<div class="row"><button class="primary" data-action="mass-resolve">${ui("执行回合")}</button></div>`}
          <div class="sub">${ui("执行回合时敌我未下令单位都会自动补齐军令（敌方：齐射/冲锋/攻击最近目标，受翼位限制）")}</div>
        </div>
      </div>`}
  </section>`;
}

function orderName(t: string): string {
  const label = {
    ability: '技能任务', takeoff: '起飞', land: '降落',
    attack: '攻击', charge: '冲锋(1CP)', volley: '齐射', hold: '待命', brace: '固守', retreat: '撤退(1CP)',
    'rank-forward': '前移一列', 'rank-back': '后撤一列', 'shift-left': '向左翼转移(1CP)', 'shift-right': '向右翼转移(1CP)',
  }[t] ?? t;
  return state.mass?.rules.resolutionVersion === 'v2' ? label.replace('(1CP)', '') : label;
}

/** 翼相邻判定（面板层）：同翼或相邻翼才可被近战/冲锋攻击；远程/齐射不受限。 */
function zoneOfNear(b: MassBattle, a: Combatant, v: Combatant): boolean {
  const zones = b.zones;
  if (!zones) return true;
  const za = b.zoneOf(a);
  const zb = b.zoneOf(v);
  if (za === zb) return true;
  const ai = zones.indexOf(za);
  const bi = zones.indexOf(zb);
  if (ai < 0 || bi < 0) return true;
  // 相邻：索引差 ≤1（首尾不相邻，除非 zones 只有2个且跨接也算相邻）
  if (Math.abs(ai - bi) <= 1) return true;
  // 两翼循环（只有左/右两翼时互为相邻）
  return zones.length === 2;
}

/** 战后经验结算区（战斗结束时显示） */
function renderXp(): string {
  const b = currentBattle();
  if (!b || !b.isOver()) return '';
  const awards = battleXpAwardsForBothSides(b.combatants, b.xpByUnit, {
    winner: b.winner(), initialStrength: b.xpInitialStrength, sides: b instanceof SmallBattle ? ['ally', 'enemy', 'neutral'] : ['ally', 'enemy'],
    commanderId: state.mass ? state.mass.commanderId : state.commanderId,
  });
  if (!awards.length) return '';
  const rows = awards.map(a => `<div class="orderline"><b>${a.side === 'enemy' ? '敌方' : a.side === 'neutral' ? '第三方' : '我方'} · ${esc(a.name)}</b><span class="cp">+${xpText(a.total)} ${ui("经验")}</span></div>`).join('');
  const calculation = awards
    .map((a) => `<div class="orderline"><b>${a.side === 'enemy' ? '敌方' : a.side === 'neutral' ? '第三方' : '我方'} · ${esc(a.name)}</b> ${ui("原始击杀")}${xpText(a.kills)} + 参战${xpText(a.participation)}${a.command ? ` + 指挥${xpText(a.command)}` : ''}${a.startMembers !== undefined ? `<br>${ui("合计")}${xpText(a.rawTotal ?? 0)} ÷ ${a.populationBasis === 'capacity' ? '编制基数' : '开战实到'}${a.startMembers} × 存活比例${approx((a.survivalRatio ?? 0) * 100, 0)}%（${a.survivingMembers}/${a.startMembers}）` : ''} = <span class="cp">${xpText(a.total)} ${ui("成长经验")}</span></div>`)
    .join('');
  return `<section>
    <h2>${ui("经验结算")}</h2>
    ${rows}
    <div class="row">${state.xpSettled ? `<span class="sub">${ui("经验已入账")}</span>` : `<button class="primary" data-action="xp-settle">${ui("经验入账")}</button>`}
    <label><input type="checkbox" data-role="auto-settle" ${state.autoSettleXp ? 'checked' : ''}> ${ui("战后自动入账（自动升级）")}</label>
    </div><details data-detail-id="xp-calculation"><summary>${ui("计算明细")}</summary>${calculation}<p class="sub">${ui("敌我分别计奖；参战份额按开战人数分配（胜15%/败5%），主指挥胜利+25%。编队总额÷开战实到人数×存活比例，个体直接入账；保留小数经验。")}</p></details>
  </section>`;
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

/** AI 建议待审队列 + 物品清单 */
function renderPending(): string {
  const items = state.pending
    .map((s, i) => `<div class="orderline"><span class="tag">${suggestionLabel(s)}</span> ${esc(suggestionDesc(s, state.pending))}
      <button data-action="pending-approve" data-i="${i}">${ui("批准")}</button>
      <button data-action="pending-reject" data-i="${i}">${ui("拒绝")}</button></div>`)
    .join('');
  const invalid = state.lastInvalid.length
    ? `<div class="sub" style="color:var(--danger)">${ui("无法解析的标签（已忽略）：")}${state.lastInvalid.map((t) => esc(t)).join(' ')}</div>`
    : '';
  return `<section>
    <h2>${ui("待审记录")}</h2>
    <div class="row">
      <button data-action="pending-scan">${ui("扫描最新回复")}</button>
      <span class="sub">${ui("待审内容仅供人工核查。")}</span>
    </div>
    ${items || `<span class="sub">${ui("没有待审记录")}</span>`}
    ${invalid}
  </section>`;
}

function narrativeEditor(p: NarrativeProposal): string {
  if (p.status === 'committed' || state.proposals.some((other) => other.sourceKey === p.sourceKey && other.status === 'committed')) return '';
  return '<details data-detail-id="narrative-edit-' + esc(p.id) + `"><summary>${ui("修正事件草稿")}</summary>`
    + `<p class="sub">${ui("修改事件后重新解析，也可只识别有效部分。")}</p>`
    + '<textarea data-role="narrative-draft" data-id="' + esc(p.id) + '" aria-label="事件草稿" rows="6" style="box-sizing:border-box;width:100%;resize:vertical">' + esc(narrativeDrafts.get(p.id) ?? p.source.text) + '</textarea>'
    + '<div class="row"><button data-action="narrative-correct" data-id="' + esc(p.id) + `">${ui("重新解析草稿")}</button>`
    + '<button data-action="narrative-recognized" data-id="' + esc(p.id) + `">${ui("识别可解析部分")}</button>`
    + '<button data-action="narrative-error" data-id="' + esc(p.id) + `">${ui("查看错误位置")}</button></div><p data-role="narrative-error-position" class="sub" aria-live="polite"></p></details>`;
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
function renderNarrativeProposals(): string {
  const labels: Record<NarrativeProposal['status'], string> = { pending: '待确认', committed: '已同步', stale: '已过期', legacy: '需核对来源', failed: '未保存', rejected: '已忽略', unresolved: '待补全' };
  const unresolved = state.proposals.filter((p) => !['committed', 'rejected'].includes(p.status)).slice().reverse();
  const history = state.proposals.filter((p) => ['committed', 'rejected'].includes(p.status)).slice(-12).reverse();
  const proposal = (p: NarrativeProposal) => `<div class="narrative-proposal" data-proposal="${esc(p.id)}"><span class="tag">${ui(labels[p.status])}</span>
    <p>${p.events.map((e) => esc(suggestionDesc(e, p.events))).join(ui('；'))}</p>${p.corrected ? `<p class="sub">${ui("仅修改本地草稿。")}</p>` : ''}${p.reason ? '<p class="grid-reason">' + esc(battleReason(p.reason)) + '</p>' : ''}
    ${p.notices?.length ? `<details><summary>${ui("识别与格式整理说明")}</summary><p class="sub">` + p.notices.map(notice => {
      const removal = /^库存不足：(.+) 已移除 (\d+)\/(\d+) 件$/.exec(notice);
      if (!removal) return esc(notice);
      const [, id = '', taken = '', requested = ''] = removal;
      return esc(ui('库存不足：{id} 已移除 {taken}/{requested} 件', { id, taken, requested }));
    }).join('；') + '</p></details>' : ''}
    <div class="row">${['pending', 'failed'].includes(p.status) ? '<button class="primary" data-action="narrative-approve" data-id="' + esc(p.id) + '">' + ui(p.events.some((e) => e.kind === 'spawn' || e.kind === 'deploy') ? '确认入库并上场' : '确认本批变更') + '</button>' : ''}
    ${needsNarrativeDeploymentRestore({ proposals: state.proposals, storage: state.storage, rosterIds: state.roster.map((u) => u.id) }, p.id) ? '<button class="primary" data-action="narrative-restore-roster" data-id="' + esc(p.id) + `">${ui("恢复本批参战单位")}</button>` : ''}
    ${['legacy', 'stale'].includes(p.status) ? '<button data-action="narrative-rebind" data-id="' + esc(p.id) + `">${ui("重新预览")}</button>` : ''}
    ${!['committed', 'rejected'].includes(p.status) ? '<button data-action="narrative-reject" data-id="' + esc(p.id) + `">${ui("忽略本次")}</button>` : ''}
    <button data-action="narrative-delete" data-id="${esc(p.id)}" title="${ui("删除此记录；已同步的档案保持，重复扫描不会再次入账")}">${ui("删除记录")}</button></div>
    <details><summary>${ui("查看事件块")}</summary><pre>${esc(p.source.text)}</pre></details>${narrativeEditor(p)}</div>`;
  return `<section class="narrative-sync">${unresolved.length ? `<h2>${ui("剧情带来的变化")} <small>${ui('{count}项待处理', { count: unresolved.length })}</small></h2>` : `<details data-detail-id="narrative-settings"><summary>${ui('剧情同步')} · ${ui(state.autoApprove ? '自动确认已启用' : '手动确认')} · ${ui('没有待处理变更')}</summary>`}
    <label><input type="checkbox" data-role="story-sync" ${state.autoApprove ? 'checked' : ''}>${ui("自动确认剧情变更")}</label>
    <div class="sub">${ui(controller.capabilities.beforeGeneration && controller.capabilities.generationEnded ? '关闭面板后仍保持联动。' : '当前酒馆未连接完整生成事件，请手动扫描。')} ${ui(state.autoApprove ? '支持的完整事件会自动入账。' : '新单位、物品与能力先在这里确认。')} ${controller.capabilities.injection ? '' : ui('当前酒馆暂不支持自动提供战斗记录。')}</div>
    ${unresolved.map(proposal).join('')}
    <details class="narrative-history" data-detail-id="narrative-history"><summary>${ui("同步记录与手动扫描")}</summary><div class="row"><button data-action="narrative-scan">${ui("扫描最新完整回复")}</button><button data-action="narrative-delete">${ui("清理已处理记录")}</button></div><p class="sub">${ui("已处理记录保留最近12条，旧记录只保留去重凭据。删除记录不撤销已同步档案。事件修正后可重新扫描。")}</p>${history.map(proposal).join('')}</details>${unresolved.length ? '' : '</details>'}
  </section>`;
}

function suggestionLabel(s: Suggestion): string {
  return { take: '减少物品', add: '新增或补充物品', learn: '学习技能', give: '转移物品', reforge: '物品改造', effect: '效果变更', bless: '明确祝福', unbless: '撤销祝福', affect: '增减益', unaffect: '解除效果', status: '状态', xp: '经验', field: '环境', spawn: '遭遇', deploy: '选择编制', recover: '战外伤员处置', 'unit-update': '编制更新', 'unit-set': '完整单位修改' }[s.kind];
}

function suggestionDesc(s: Suggestion, batch: Suggestion[] = []): string {
  // unit_set 用不存在的编号新建时，同批其他事件的同一编号按入账规则显示为那个新单位。
  const fresh = (id?: string) => {
    if (!id || storageRecordByRef(id)) return undefined;
    const created = batch.find((e): e is Extract<Suggestion, { kind: 'unit-set' }> => e.kind === 'unit-set' && normalizeHandle(e.id) === normalizeHandle(id) && typeof e.data.name === 'string' && !!e.data.side && !!e.data.scale);
    return created ? `「${created.data.name as string}」（本批新建）` : undefined;
  };
  const unitName = (id?: string, name?: string) => { const record = storageRecordByRef(id, name); return record && visibleUnitRecord(record) ? record.name : fresh(id) ?? name ?? ui('指定单位'); };
  const ids = viewIds();
  const itemName = (id: string) => state.inventory.find(item => item.id === ids.realId(id))?.name ?? ids.publicId(id);
  switch (s.kind) {
    case 'take': return ui('减少物品「{item}」×{qty}', { item: itemName(s.id), qty: s.qty }) + (s.note ? '——' + s.note : '');
    case 'give': return ui('转移物品「{item}」{each}×{qty} → {recipients}', {
      item: itemName(s.id), each: s.to && s.to.length > 1 ? ui('每个单位各') : '', qty: s.qty, recipients: s.to?.map(id => unitName(id)).join(ui('、')) || ui('公共库存'),
    }) + (s.note ? ' · ' + s.note : '');
    case 'learn': return ui('{unit} 学习或更新：{skills}；其余记录保留', {
      unit: unitName(s.id), skills: s.skills.map(skill => (skill.name ?? ui(ABILITY_BLUEPRINTS[skill.blueprintId]?.name ?? skill.blueprintId)) + (skill.level === undefined ? '' : ' L' + skill.level)).join(ui('、')),
    });
    case 'add': return (s.item !== undefined
      ? ui('获得物品「{item}」×{qty}', { item: s.item, qty: s.qty }) + (s.to ? ' → ' + unitName(s.to) : '') + ' · ' + (s.spec ? itemSpecificationLabel(s.spec, ui) : ui('叙事记录'))
      : ui('增加「{item}」×{qty}', { item: itemName(s.id), qty: s.qty })) + (s.note ? ' · ' + s.note : '');
    case 'reforge': return ui('改造「{item}」为 {spec}', { item: s.name ?? state.inventory.find(i => i.id === ids.realId(s.id))?.name ?? ui('指定物品'), spec: itemSpecificationLabel(s.spec, ui) });
    case 'effect': return `${unitName(s.id)}${s.clear?.length ? ' 解除：' + s.clear.map(id => standardConditionMap().get(id)?.name ?? reg.get(id)?.name ?? id).join('、') : ''}${s.effects?.length ? ' 获得：' + s.effects.map(effect => effect.name ?? effect.blueprintId).join('、') + ' · ' + (s.duration?.kind === 'permanent' ? '永久' : s.duration?.count + (s.duration?.kind === 'rounds' ? '个战斗整轮' : '场战斗')) : ''}`;
    case 'bless': return `${unitName(s.id)} 获得「${s.name}」：${s.traitIds.map((id) => reg.get(id)?.name ?? id).join('、')} · ${s.duration.kind === 'permanent' ? '永久' : s.duration.count + (s.duration.kind === 'rounds' ? '个战斗整轮' : '场战斗')}`;
    case 'unbless': return `${unitName(s.id)} 撤销指定祝福来源（保留永久特质）`;
    case 'affect': return `${unitName(s.id)} 获得「${s.name}」：${s.conditionIds.map((id) => standardConditionMap().get(id)?.name ?? id).join('、')} · ${s.duration.kind === 'permanent' ? '永久' : s.duration.count + (s.duration.kind === 'rounds' ? '个战斗整轮' : '场战斗')}`;
    case 'unaffect': return `${unitName(s.id)} 解除指定效果来源（保留其他来源与永久特质）`;
    case 'status': return `${unitName(s.target)} 获得状态【${standardConditionMap().get(s.conditionId)?.name ?? s.conditionId}】${s.dur} 回合`;
    case 'xp': return `剧情经验 +${displayNumber(s.amount)} 经验${s.reason ? ui('（{text}）', { text: s.reason }) : ''}`;
    case 'field': return `战场环境设为「${FIELD_LABELS[s.env] ?? s.env}${s.light === 'night' && s.env !== 'night' ? ' / 夜间' : ''}」（开战时生效）${s.note ? `——${s.note}` : ''}`;
    case 'deploy': return ui('让{unit}参战', { unit: unitName(s.id, s.name) });
    case 'recover': return s.kill === 'all' ? ui('将{unit}的全部可救伤兵记为死亡', { unit: unitName(s.id) })
      : s.kill !== undefined ? ui('将{unit}的{count}名可救伤兵记为死亡', { unit: unitName(s.id), count: s.kill })
      : s.life === 'all' ? ui('治疗{unit}的全部可恢复伤势', { unit: unitName(s.id) })
      : ui('为{unit}提供{amount}点治疗', { unit: unitName(s.id), amount: displayNumber(s.life) });
    case 'unit-set': {
      // 编号不在档案里时按入账规则说明：同名档案优先，否则写全新单位字段的会新建入档。
      const name = typeof s.data.name === 'string' ? s.data.name : undefined, known = storageRecordByRef(s.id) ?? storageRecordByRef(undefined, name);
      const label = known ? unitName(known.id) : name && s.data.side && s.data.scale ? `新建档案「${name}」（不改出场名单）` : unitName(s.id);
      // 交给单位的道具单列：只增不减，佩戴、充能道具会装上。
      const items = s.items?.length ? '交给道具 ' + s.items.map((i) => i.name + (i.qty > 1 ? '×' + i.qty : '') + (i.spec ? '（' + itemSpecificationLabel(i.spec) + '）' : '')).join('、') : '';
      return `${label}：${[Object.keys(s.data).length ? JSON.stringify(s.data) : '', items].filter(Boolean).join('；')}${s.reason ? ui('（{text}）', { text: s.reason }) : ''}`;
    }
    case 'unit-update': return `${unitName(s.id, s.name)}：${[
      s.hp !== undefined ? `当前兵力=${displayNumber(s.hp)}` : '', s.hpMax !== undefined ? `上限=${displayNumber(s.hpMax)}` : '',
      s.morale !== undefined ? `士气=${displayNumber(s.morale)}` : '', s.state ? `状态=${s.state}` : '',
      s.clear?.length ? `解除=${s.clear.join('、')}` : '',
    ].filter(Boolean).join('，')}${s.reason ? ui('（{text}）', { text: s.reason }) : ''}`;
    case 'spawn': {
      const wep = 'weaponName' in s ? (s.weaponName ?? s.weapon) : undefined;
      const arm = 'armorName' in s ? (s.armorName ?? s.armor) : undefined;
      // 个体上限按训练推导，正文 hp/hpMax 只表示建档时的伤势比例。
      const wound = (s.scale ?? 'hero') === 'hero' && s.hp !== undefined && s.hpMax && s.hp < s.hpMax ? `·当前生命约${displayNumber(Math.max(1, Math.round(s.hp / s.hpMax * 100)))}%` : '';
      // 随身道具每张卡各一套：列名称与件数，佩戴、充能道具会自动装上。
      const items = s.items?.length ? '·随身' + s.items.map((i) => i.name + (i.qty > 1 ? '×' + i.qty : '')).join('、') : '';
      return `${s.archiveOnly ? '新建档案' : '新增'} ${s.name}×${s.count}（训练${s.level}${s.scale ? '·' + scaleLabel({ scale: s.scale, rulesVersion: 'v2' }) : ''}${wep ? `·${wep}` : ''}${arm ? `·${arm}` : ''}${s.skills?.length ? `·技能×${s.skills.length}` : ''}${s.effects?.length ? '·效果：' + s.effects.map(effect => effect.name ?? effect.blueprintId).join('、') : ''}${items}${wound}）`;
    }
  }
}

function storageRecordByRef(id?: string, name?: string): RosterUnit | undefined {
  if (id) {
    const realId = viewIds().realId(id);
    return state.storage.find((r) => r.id === realId);
  }
  if (!name) return undefined;
  const hits = state.storage.filter((r) => r.name === name);
  return hits.length === 1 ? hits[0] : undefined;
}

function clearConditions(conditions: { id: string; dur: number }[], clear: string[]): { id: string; dur: number }[] {
  if (clear.some((x) => x === 'all' || x === '全部')) return [];
  const ids = new Set(clear.map((x) => STANDARD_CONDITIONS.find((c) => c.id === x || c.name === x)?.id ?? x));
  return conditions.filter((c) => !ids.has(c.id));
}

function deployStorageRecord(r: RosterUnit): boolean {
  requireArchiveWritable();
  const added = !state.roster.some((u) => u.id === r.id);
  state.roster = deployUnitRecord(state.storage, state.roster, r.id, reg);
  state.mode = autoScaleMode();
  return added;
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
  return renderReportWorkspace(currentBattle(), state.reports, state.selectedReportId, state.reportDeliveries, renderLogEntries, {
    promptSettings:viewSave().promptSettings,
    start:state.activeBattleStart,
    restartReason:report?reportRestartReason(viewSave(),report):undefined,
    restartPreview:reportRestartPreview?.id===report?.id?reportRestartPreview:undefined,
    canUndo:!!state.deletedReport,
    native: runtime.native,
    deletedCurrent:!!currentBattle()&&!!state.deletedReportIds?.includes(battleIdOf(currentBattle()!)),
  });
}

/** 渲染日志：每条一行 + 可展开的完整数值管线明细（有 resolution 的才给详情按钮） */
function renderLogEntries(b: SmallBattle | MassBattle): string {
  const visibleLog = b.isOver() ? b.log : b.visibleLog('ally');
  const entries = visibleLog.slice(-40);
  if (!entries.length) return ui('（暂无记录）');
  const startIdx = visibleLog.length - entries.length;
  return entries
    .map((l, i) => {
      const idx = startIdx + i;
      const hasDetail = !!l.resolution;
      const expanded = state.expandedLog.has(idx);
      const text = battleLogText(l, b);
      const roundTag = l.kind === 'round' ? ` <span class="tag round">${esc(text)}</span>` : '';
      // 非战斗日志行（回合分隔、布阵、先攻）只展示原文
      if (!hasDetail) {
        return `<div class="logline${l.kind === 'round' ? ' roundline' : ''}">${esc(text)}${roundTag}</div>`;
      }
      return `<div class="logline">
        <span class="logline-main">${esc(text.split('\n')[0] ?? '')}</span>
        <button data-action="log-detail" data-i="${idx}">${ui(expanded ? '收起' : '明细')}</button>
        ${expanded ? `<div class="log-detail">${logDetailHtml(l)}</div>` : ''}
      </div>`;
    })
    .join('\n');
}

// ---------- 事件 ----------

/** 点选格子、单位或切换行动类型只改查看状态：同步渲染，不进入保存队列，也不切换整页忙碌样式。 */
const MAP_INSPECTION = ['grid-cell', 'grid-inspect-unit', 'grid-mode'];
function inspectBattleMap(el: HTMLElement): void {
  const battle = state.small;
  if (!battle?.battlefield) return;
  battle.withReadOnlyQueries(() => {
    const act = el.dataset.action;
    const query = selectTacticalElement(battle, tacticalView, act === 'grid-cell' ? { cell: Number(el.dataset.cell), inspectOnly: !el.classList.contains('grid-cell') }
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
      state.abilityDialog = null; tacticalView.mode = 'weapon'; tacticalView.confirmCell = undefined;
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
    if (!b || b.rules.resolutionVersion !== 'v2') return;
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
          reportRestartPreview=undefined;state.abilityDialog=null;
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
          Object.assign(tacticalView,{selectedId:state.small?.active?.id,targetId:undefined,cell:undefined,inspectedCell:undefined,confirmCell:undefined,mode:'weapon'});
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
  if (['formation-unit', 'formation-select-actor', 'formation-cell'].includes(act)) {
    const b = state.mass;
    if (!b || b.rules.resolutionVersion !== 'v2') return;
    const before = JSON.stringify(state.orderDraft), editable = !massAutoCommand() && !b.isOver() && !b.planningLocked;
    try {
      if (act !== 'formation-cell') selectFormationUnit(b, formationView, state.orderDraft, el.dataset.id!, editable, act === 'formation-select-actor', formationQueries);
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
  if (['unit-detail', 'role-detail', 'log-detail', 'units-toggle', 'manage-toggle', 'section-toggle', 'ability-cancel', 'unit-conversion-preview', 'unit-conversion-cancel'].includes(act)) {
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
    try { if (act === 'builder-confirm') (await commitBuilder()); else (await actions[act]?.(el)); } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
    render(); return;
  }
  if (MAP_INSPECTION.includes(act)) { inspectBattleMap(el); return; }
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
  const platformProgress = act === 'small-platform' && actionBattle instanceof SmallBattle ? battleProgress(actionBattle) : undefined;
  const identity = adapter.identity(), namespace = adapter.namespace(), context = controller.inventoryContext(), workerEpoch = battleWorkerEpoch;
  const valid = () => identity === adapter.identity() && namespace === adapter.namespace() && context === controller.inventoryContext()
    && workerEpoch === battleWorkerEpoch && (!actionBattle || currentBattle() === actionBattle);
  return executeAndSave(async () => {
    if (controller.migrationReview() && !act.startsWith('migration-') && !['log-detail', 'unit-detail', 'units-toggle', 'sec-toggle', 'modal-stop'].includes(act)) throw new Error('先核对迁移预览；预览期间不会改写原档或推进战斗');
    await task();
    if (!valid()) return;
    if (state.small) prefetchCommandIntents(state.small);
    if (battleSaveFailed) { const receipt = state.saveReceipt; restore(); state.saveReceipt = receipt; render(); return; }
    const platformEndedTurn = platformProgress !== undefined && state.small && platformProgress !== battleProgress(state.small);
    if (state.small?.battlefield && (platformEndedTurn || ['grid-endturn', 'grid-mobile-endturn', 'grid-auto', 'small-start', 'mass-start'].includes(act)
      || smallActorBlocked(state.small))) {
      // 先保存动作及反应结果，再跳过失能行动者并执行后续自动回合。
      const active = state.small.active;
      if (active && !state.small.isOver() && (smallActorBlocked(state.small) || aiActsFor(state.small, active, allyControlDefaults()))) {
        if (!(await persistBattleResult())) return;
        await runAuto();
      }
      tacticalView.selectedId = state.small.active?.id; tacticalView.targetId = undefined; tacticalView.cell = undefined; tacticalView.confirmCell = undefined;
    }
    if (!state.small?.battlefield && (platformEndedTurn || ['small-start', 'mass-start', 'small-attack', 'small-sidearm', 'small-batch-attack', 'small-charge', 'small-move', 'small-retreat', 'small-auto-act', 'small-endturn', 'ability-confirm'].includes(act))) {
      if (!(await persist())) return;
      (await runAuto());
    }
    if (state.small?.battlefield && state.small.isOver()) (await onBattleEnded());
  }, async () => battleSaveFailed || !valid() ? false : EARLY_BATTLE_RESULT.includes(act) && currentBattle() ? await persistBattleResult() : await persist(), () => { if (actionBattle) restore(); });
}

function val(sel: string): string {
  const el = document.querySelector(`[data-role="${sel}"]`) as HTMLInputElement | HTMLSelectElement | null;
  return el?.value ?? '';
}

async function commitBuilder(): Promise<void> {
  if (controller.migrationReview()) throw Error('请先核对迁移预览，当前不能保存新档案');
  requireArchiveWritable(); captureForm();
  const preview = builderPreview, draft = preview?.record ? builderEditDraft : state.form;
  if (!preview || preview.namespace !== adapter.namespace() || preview.context !== controller.inventoryContext() || preview.factRevision !== state.factRevision || !draft || preview.signature !== JSON.stringify(draft)) throw Error('配置已变，请重新预览');
  if (preview.record) {
    const current = state.storage.find((r) => r.id === preview.record!.id);
    if (!current || current.revision !== preview.previousRevision) throw Error('档案已更新，请重新预览');
    state.storage = state.storage.map((r) => r.id === current.id ? structuredClone(preview.record!) : r);
    state.roster = state.roster.map((u) => u.id === current.id ? materializeStorageUnit(preview.record!) : u);
  } else {
    if (state.storage.some((r) => r.id === preview.unit.id)) throw Error('此单位已加入，不重复创建');
    const unit = structuredClone(preview.unit);
    state.storage = [...state.storage, unitRecordFromCombatant(unit)]; state.roster = [...state.roster, unit];
    if (unit.side === 'ally') state.commanderId ??= unit.id;
    state.mode = autoScaleMode();
  }
  if (!(await persist())) { throw Error('尚未保存，编辑草稿保留，请重新预览后重试'); }
  const edited = !!preview.record; builderPreview = undefined;
  if (edited) { builderEditDraft = undefined; state.editingUnit = null; state.editingDraft = undefined; }
  if (!edited) { state.genOpen = false; state.form = newUnitDraft(); builderSeed = randomId(); }
  toast(edited ? '档案修改已保存' : '已加入队伍');
}

/** 扫描互斥标记：事件+轮询可能同时触发，防止并发双扫导致重复录入 */
let scanning = false;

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
      const added = deployStorageRecord(r);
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
        // 敌方首领：统率光环（己方士气+10）+ 精锐，数值上是个头目
        if (!traits.includes('commander')) traits.push('commander');
        if (!traits.includes('elite')) traits.push('elite');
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
  const awards = b.isOver() ? battleXpAwardsForBothSides(b.combatants, b.xpByUnit, {
    winner: b.winner(), initialStrength: b.xpInitialStrength, sides: b instanceof SmallBattle ? ['ally', 'enemy', 'neutral'] : ['ally', 'enemy'],
    commanderId: state.mass ? state.mass.commanderId : state.commanderId,
  }) : [];
  const id = battleOutcomeId(state.mass ? 'mass' : 'small', b.seed);
  const result = commitBattleOutcome({
    battleId: id,
    committedIds: state.committedOutcomeIds,
    records: state.storage,
    roster: state.roster,
    combatants: b.combatants,
    inventory: state.inventory,
    awards,
    registry: reg,
  });
  if (result.applied) for (const text of result.brokenShieldNotes ?? []) b.log.push({round:b.round,kind:'condition',text});
  if (result.inventory) state.inventory = result.inventory;
  if (!state.reports.some((r) => r.id === id) && !state.deletedReportIds?.includes(id)) {
    state.reports = [...state.reports, {
      id, roundCount: completedBattleRounds(b), epilogue: battleEpilogue(b,state.activeBattleStart), narrativeEvents: archivedNarrativeEvents(b, state.reportDeliveries), eventCount: b.log.length, card: settlementCard(b.log, b.round, !!state.mass, { wholeBattle: true }),
      digest: roundDigest(b, state.era, reg, { wholeBattle: true, protagonistId: state.protagonistId }),
      summary: state.small ? smallStateSummary(state.small, state.era, reg) : massStateSummary(state.mass!, state.era, reg),
      deliveries: {}, ...(state.activeBattleStart?.battleId===id?{start:structuredClone(state.activeBattleStart)}:{}),
    }];
  }
  state.selectedReportId = id;
  state.committedOutcomeIds = result.committedIds;
  state.storage = result.records;
  state.roster = result.roster;
  if (result.applied) state.lastBattleUnitIds = result.survivingIds;
  state.xpSettled = true;
  // XP 与战损已经由同一提交入口写回，杜绝旧 roster 覆盖新 XP。
  if (!(await persist())) {
    throw new Error('战果未保存，档案提交已撤回；战斗存档记录仍在，可重试');
  }
  // 入账回执确认后立即同步按钮和战果状态；外层操作仍可能等待后续保存。
  render('battle');
  const levelUps = result.levelUps.map((u) => `${u.name} 等级${u.from}→等级${u.to}`);
  const sideXp = (side: Combatant['side']) => { const total = awards.filter(a => a.side === side).reduce((sum, a) => sum + a.total, 0); return total ? approxDelta(total, total < 0.1 ? 2 : 1) : '+0'; };
  toast(result.applied
    ? `${b instanceof SmallBattle && b.combatants.some(u => u.side === 'neutral') ? '各方' : '双方'}成长经验已入账：我方${sideXp('ally')}／敌方${sideXp('enemy')}${b instanceof SmallBattle && b.combatants.some(u => u.side === 'neutral') ? '／第三方' + sideXp('neutral') : ''} 经验${levelUps.length ? `｜🎉 升级：${levelUps.join('、')}` : ''}`
    : '本场经验已入账，没有重复结算');
}

async function resolveMassRound(expectedRound: number, expectedSeed?: string): Promise<void> {
    clearBattleQueries();
    const b = state.mass!;
    if (expectedRound !== b.round || expectedSeed && expectedSeed !== b.seed) throw new Error('旧回合按钮已失效');
    if (playerDiplomacy(b)) return;
    if (b.rules.resolutionVersion === 'v2') {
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
      return;
    }
    if (massAutoCommand() || fullAuto.running) {
      b.autoOrders('enemy');
      b.autoOrders('ally');
    } else {
      // 敌方军令始终自动补齐；我方按设置（命令记忆优先 + 引擎启发补全）
      b.autoOrders('enemy');
      if (state.autoAllyOrders) {
        issueMemoryOrders();
        b.autoOrders('ally');
      }
    }
    b.resolveRound(expectedRound);
    if (b.isOver()) {
      if (!b.log.some((l) => l.kind === 'battle-end')) {
        const w = b.winner();
        b.log.push({ round: b.round, kind: 'battle-end', text: w === 'ally' ? '⚔ 会战大捷' : w === 'draw' ? '两败俱伤' : '⚔ 会战失利' });
      }
      (await onBattleEnded());
    }
}


/** Experience keeps fractions; one decimal is enough to read, two for awards below 0.1 so they do not show as nothing. */
function xpText(value: number, direction?: 'down' | 'up'): string { return approx(value, value > 0 && value < 0.1 ? 2 : 1, direction); }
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
  if (state.roster.some(u=>u.rulesVersion==='v2'&&u.damageModel!=='wounds-v2')) {
    controller.reviewBalanceUpgrade(); restore(); render(); return;
  }
  let context:LlmEncounterContext|undefined = playerPreparation.resolve(playerPreparationScope());
  prepareRosterForBattle();
  if (!rosterHasBothSides()) throw Error('开战前必须有可参战的我方与任务所需对手');
  const v2=state.roster.every(u=>u.rulesVersion==='v2'), settings=llmSettingsView().settings;
  const seed = randomSeed();
  let preparedField: ReturnType<typeof generatedLayeredField> | undefined;
  const setup = preparationSetup(requestedMode);
  if(settings.enabled && v2 && !context) {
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
  if(mode==='mass')await startMassBattle(context);else await startSmallBattle(context, preparedField, seed);
  playerPreparation.clear();
}

async function startSmallBattle(context?:LlmEncounterContext, preparedField?: ReturnType<typeof generatedLayeredField>, seed = randomSeed()):Promise<void> {
    const before=captureBattleArchive({...controller.snapshot(),storage:state.storage,inventory:state.inventory,rosterIds:state.roster.map(u=>u.id),protagonistId:state.protagonistId,commanderId:state.commanderId,encounterIds:[...state.encounterIds],lastBattleUnitIds:state.lastBattleUnitIds});
    const small = buildEncounter({ roster: state.roster, setup: preparationSetup('small'), context, seed,
      protagonistId: state.protagonistId, commanderId: state.commanderId, nonLethal: state.nonLethal, registry: reg, summonUnit, preparedField }) as SmallBattle;
    context = await prepareLlmCommanders(small, context);
    state.activeBattleStart=captureBattleStart(small,before,context);state.selectedReportId=undefined;
    state.small = small;
    state.mass = null;
    state.encounterContext = context;
    state.xpSettled = false;
    state.smallTarget = '';
    tacticalView.selectedId = state.small.active?.id; tacticalView.cell = undefined;
    (await persist());
}

async function startMassBattle(context?:LlmEncounterContext):Promise<void> {
    const before=captureBattleArchive({...controller.snapshot(),storage:state.storage,inventory:state.inventory,rosterIds:state.roster.map(u=>u.id),protagonistId:state.protagonistId,commanderId:state.commanderId,encounterIds:[...state.encounterIds],lastBattleUnitIds:state.lastBattleUnitIds});
    const mass = buildEncounter({ roster: state.roster, setup: preparationSetup('mass'), context, seed: randomSeed(),
      protagonistId: state.protagonistId, commanderId: state.commanderId, nonLethal: state.nonLethal, registry: reg, summonUnit }) as MassBattle;
    context = await prepareLlmCommanders(mass, context);
    state.activeBattleStart=captureBattleStart(mass,before,context);state.selectedReportId=undefined;
    state.mass = mass;
    state.small = null;
    state.encounterContext = context;
    state.xpSettled = false;
    (await persist());
}

async function ensureBattleCommander(battle: SmallBattle | MassBattle, side: 'enemy' | 'neutral'): Promise<void> {
  const context = await prepareLlmCommanders(battle, state.encounterContext, undefined, battle, side);
  if (currentBattle() === battle && context) state.encounterContext = context;
}

async function prepareLlmCommanders(battle: SmallBattle | MassBattle, context?: LlmEncounterContext,
  preparation?: { setup: EncounterSetup; roster: Combatant[] }, expectedBattle: SmallBattle | MassBattle | null = null, onlySide?: 'enemy' | 'neutral'): Promise<LlmEncounterContext | undefined> {
  const settings = llmSettingsView().settings;
  if (!settings.enabled || !settings.commandEnemy || battle.rules.resolutionVersion !== 'v2') return context;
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
  'grid-structure': (el) => {
    const b = state.small, id = el.dataset.actor;
    if (!b || !id || id !== b.active?.id || b.active.side !== 'ally') throw Error('行动者已变化，请重新预览');
    b.attackStructure(id, Number(el.dataset.cell), el.dataset.mode ?? 'primary');
  },
  'grid-gate': (el) => {
    const b = state.small, id = el.dataset.actor;
    if (!b || !id || id !== b.active?.id || b.active.side !== 'ally') throw Error('行动者已变化，请重新预览');
    b.toggleGate(id, Number(el.dataset.cell));
  },
  'grid-climb': (el) => {
    const b = state.small, id = el.dataset.actor;
    if (!b || !id || id !== b.active?.id || b.active.side !== 'ally') throw Error('行动者已变化，请重新预览');
    b.climb(id, Number(el.dataset.cell));
    tacticalView.cell = undefined; tacticalView.confirmCell = undefined;
  },
  'small-platform': (el) => {
    const b = state.small, actor = b?.active, kind = el.dataset.kind;
    if (!b || !actor || actor.side !== 'ally' || actor.id !== el.dataset.actor || !['leave','select','board','merge'].includes(kind ?? '')) throw Error('骑乘行动者已变化');
    const count = el.parentElement?.querySelector<HTMLInputElement>('input[data-ride-count]');
    b.platforms.act(actor,kind as 'leave'|'select'|'board'|'merge',el.dataset.id!, count ? count.valueAsNumber : undefined);
    tacticalView.selectedId = b.active?.id; tacticalView.targetId = undefined;
    tacticalView.cell = undefined; tacticalView.confirmCell = undefined; tacticalView.mode = 'move';
  },
  'grid-flight': (el) => {
    const b = state.small; const actorId = el.dataset.actor;
    if (!b || !actorId || actorId !== b.active?.id) throw new Error('行动者已变化，请重新预览');
    b.changeFlight(actorId, el.dataset.airborne === 'true');
  },
  'grid-move': (el) => {
    const b = state.small; const actorId = el.dataset.actor;
    if (!b || !actorId || actorId !== b.active?.id) throw new Error('行动者已变化，请重新预览');
    b.moveTo(actorId, tacticalView.cell!); tacticalView.cell = undefined; tacticalView.confirmCell = undefined;
  },
  'grid-execute': (el) => {
    const b = state.small!;
    const actorId = el.dataset.actor;
    if (!actorId || actorId !== b.active?.id) throw new Error('行动者已变化，请重新预览');
    const mode = el.dataset.mode!; const target = el.dataset.target!;
    if (mode === 'flight:takeoff' || mode === 'flight:land') { b.changeFlight(actorId,mode === 'flight:takeoff'); tacticalView.mode='move'; }
    else if (mode === 'retreat') { b.retreat(actorId); tacticalView.mode='move'; }
    else if (mode === 'suppress') { b.suppress(actorId, target); tacticalView.mode = 'weapon'; }
    else if (mode === 'weapon' || mode === 'weapon:sidearm' || mode.startsWith('batch:') || isVolleyMode(mode)) b.playerWeaponAttack(actorId,target,optionWeaponMode(mode));
    else if (mode === 'charge') b.attack(actorId, target, { charge: true });
    else {
      const abilityId = mode.startsWith('ability:') ? mode.slice(8) : mode;
      const result = b.useAbility(actorId, abilityId, target);
      if (!result.ok) throw new Error(result.reason ?? '技能不可用');
    }
    tacticalView.cell = undefined; tacticalView.confirmCell = undefined;
  },
  'grid-watch': () => { state.small!.setOverwatch(state.small!.active!.id); },
  'grid-haste': () => { const b = state.small!, id = b.active!.id; b.selectHaste(id, !b.hasteSelected.has(id)); },
  'grid-reload': (el) => { state.small!.reloadWeapon(state.small!.active!.id, el.dataset.weaponMode as WeaponMode); },
  'trait-formation-choice': (el) => {
    const battle = currentBattle(); if (!battle || !el.dataset.unit || !['loose','closed'].includes(el.dataset.choice ?? '')) return;
    const result = battle.chooseLooseFormation(el.dataset.unit, el.dataset.choice as 'loose' | 'closed');
    if (!result.ok) throw Error(result.reason);
  },
  'grid-brace': () => { state.small!.brace(state.small!.active!.id); },
  'grid-suppress': (el) => { state.small!.suppress(state.small!.active!.id, el.dataset.target!); },
  'grid-retreat': () => { state.small!.retreat(state.small!.active!.id); },
  'grid-endturn': () => { state.small!.endTurn(); },
  'grid-mobile-endturn': () => { state.small!.endTurn(); },
  'grid-auto': async () => { await autoSmall(state.small!); },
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
  'ability-cancel': () => {
    state.abilityDialog = null;
  },
  'ability-confirm': async () => {
    const d = state.abilityDialog;
    if (!d) return;
    const targetId = val('ability-confirm-target') || undefined;
    if (d.battle === 'small') {
      const b = state.small;
      if (!b?.active || b.active.id !== d.actorId) throw new Error('行动者已经变化，请重新选择技能');
      const r = b.useAbility(d.actorId, d.abilityId, targetId);
      if (!r.ok) throw new Error(r.reason ?? '技能无法施放');
      state.abilityDialog = null;
      (await afterSmallAction());
    } else {
      const b = state.mass;
      if (!b) throw new Error('会战已经结束');
      const r = b.useAbility(d.actorId, d.abilityId, targetId);
      if (!r.ok) throw new Error(r.reason ?? '技能无法施放');
      const actorName = b.byId(d.actorId).name;
      if (b.rules.resolutionVersion === 'v2') {
        const host = [...b.attached].find(([, hero]) => hero === d.actorId)?.[0] ?? d.actorId;
        delete state.orderDraft[host];
      }
      state.abilityDialog = null;
      toast(b.rules.resolutionVersion === 'v2' ? `${actorName} 的技能已排入支援阶段，执行时扣费` : `${actorName} 已施放技能（结算见战报）`);
    }
  },
  'gen-toggle': () => {
    state.genOpen = !state.genOpen;
  },
  'units-toggle': () => {
    state.unitsOpen = !state.unitsOpen;
  },
  'unit-detail': (el) => {
    const id = el.dataset.id!;
    if (state.expandedUnits.has(id)) state.expandedUnits.delete(id);
    else state.expandedUnits.add(id);
  },
  'role-detail': (el) => {
    const key = `role:${el.dataset.id!}`;
    if (state.expandedUnits.has(key)) state.expandedUnits.delete(key);
    else state.expandedUnits.add(key);
  },
  'role-inject': async () => {
    void (await sendToAi(buildContextInject(), '角色状态'));
  },
  'log-detail': (el) => {
    const i = parseInt(el.dataset.i!, 10);
    if (state.expandedLog.has(i)) state.expandedLog.delete(i);
    else state.expandedLog.add(i);
  },
  'manage-toggle': () => {
    state.manageOpen = !state.manageOpen;
    if (!state.manageOpen && !builderEditDraft) state.editingUnit = null;
  },
  'section-toggle': (el) => {
    const sec = el.dataset.sec!;
    state.collapsed[sec] = !isSecCollapsed(sec);
  },
  'snapshot-toggle': async () => {
    state.snapOpen = !state.snapOpen;
    (await persist());
  },
  'manage-edit': async (el) => {
    // 兼容：旧「编辑」也落 storage（若 id 属于 storage 则直接选中；否则忽略）
    (await actions['storage-edit']!(el));
  },
  'manage-cancel-edit': () => {
    builderEditDraft = undefined; builderPreview = undefined;
    state.editingUnit = null;
    state.editingDraft = undefined;
  },
  'storage-edit': (el) => {
    requireArchiveWritable();
    const record = state.storage.find((r) => r.id === el.dataset.id);
    if (!record) throw new Error('档案不存在');
    state.editingUnit = el.dataset.id!;
    state.editingDraft = structuredClone(record);
    builderEditDraft = record.snapshot?.rulesVersion === 'v2' ? unitDraftFromRecord(record) : undefined; builderPreview = undefined;
  },
  'storage-save': async (el) => {
    requireArchiveWritable();
    const id = el.dataset.id!;
    const storageIndex = state.storage.findIndex((x) => x.id === id);
    const previous = state.storage[storageIndex];
    if (!previous) throw new Error('档案库条目不存在');
    const r = structuredClone(state.editingDraft ?? previous);
    if (r.revision !== previous.revision) throw new Error('编辑期间档案已更新，请重新打开编辑');
    r.name = val('s-name0')?.trim() || r.name;
    const arch = val('s-arch');
    if (arch === 'infantry' || arch === 'ranged' || arch === 'mobile') r.archetype = arch;
    const lv = parseInt(val('s-level'), 10);
    if (Number.isFinite(lv)) r.level = Math.max(1, Math.min(10, lv));
    const sc = val('s-scale');
    if (sc === 'hero' || sc === 'mook' || sc === 'company') r.scale = sc;
    const atk = parseInt(val('s-atk'), 10);
    if (Number.isFinite(atk)) r.base.atk = atk;
    const def = parseInt(val('s-def'), 10);
    if (Number.isFinite(def)) r.base.def = def;
    const spd = parseInt(val('s-spd'), 10);
    if (Number.isFinite(spd)) r.base.spd = spd;
    const hp = parseInt(val('s-hp'), 10);
    if (Number.isFinite(hp) && hp > 0) r.base.hpMax = hp;
    const currentHp = parseInt(val('s-hp-current'), 10);
    if (Number.isFinite(currentHp)) r.hp = Math.max(0, Math.min(r.base.hpMax, currentHp));
    else r.hp = Math.min(r.hp, r.base.hpMax);
    const moraleMax = parseInt(val('s-morale'), 10);
    const moraleCurrent = parseInt(val('s-morale-current'), 10);
    if (Number.isFinite(moraleMax) && moraleMax > 0) {
      r.base.moraleMax = moraleMax;
      r.morale = Number.isFinite(moraleCurrent)
        ? Math.max(0, Math.min(moraleMax, moraleCurrent))
        : Math.min(r.morale ?? moraleMax, moraleMax);
    } else {
      delete r.base.moraleMax;
      delete r.morale;
    }
    const side = val('s-side');
    if (side === 'ally' || side === 'enemy' || side === 'neutral') r.side = side;
    const status = val('s-status');
    if (status === 'ready' || status === 'fled' || status === 'routing' || status === 'dying') r.status = status;
    r.weaponName = val('s-weapon')?.trim() || undefined;
    r.weaponClass = val('s-wclass') || undefined;
    if (r.weaponClass !== previous.weaponClass) delete r.weaponId;
    const wlv = parseInt(val('s-wlv'), 10);
    if (Number.isFinite(wlv)) r.weaponLevel = Math.max(1, Math.min(10, wlv)); else delete r.weaponLevel;
    const at = val('s-armor');
    r.armorTier = at !== '' ? (Number(at) as 0 | 1 | 2 | 3 | 4) : undefined;
    const alv = parseInt(val('s-alv'), 10);
    if (Number.isFinite(alv)) r.armorLevel = Math.max(1, Math.min(10, alv)); else delete r.armorLevel;
    // 技能：从行内 data-role 收集
    const skills: { blueprintId?: string; category: Category; level?: number; name?: string }[] = [];
    document.querySelectorAll<HTMLSelectElement>('[data-role="s-cat"]').forEach((sel) => {
      const j = parseInt(sel.dataset.j!, 10);
      const nameEl = document.querySelector<HTMLInputElement>(`[data-role="s-name"][data-j="${j}"]`);
      const lvEl = document.querySelector<HTMLInputElement>(`[data-role="s-lv"][data-j="${j}"]`);
      const name = nameEl?.value.trim();
      const lv = parseInt(lvEl?.value ?? '', 10);
      const previousSkill = r.skills?.[j];
      skills.push({
        category: sel.value as Category,
        ...(previousSkill?.category === sel.value && previousSkill.blueprintId
          ? { blueprintId: previousSkill.blueprintId }
          : { blueprintId: blueprintIdForCategory(sel.value as Category) }),
        ...(name ? { name } : {}),
        ...(Number.isFinite(lv) ? { level: Math.max(1, Math.min(10, lv)) } : {}),
      });
    });
    r.skills = skills;
    if (r.snapshot?.rulesVersion === 'v2') {
      const reserve = Number(val('s-reserve'));
      if (!Number.isInteger(reserve) || reserve < 0 || reserve > 2) throw new Error('随队预备份额必须为0–2');
      r.snapshot.resources.reserve = reserve;
    }
    if (r.snapshot?.rulesVersion === 'v2') {
      r.preparedAbilityIds = [...document.querySelectorAll<HTMLInputElement>('[data-role="s-prepared"]:checked')]
        .map((el) => skills[Number(el.dataset.j)]?.blueprintId)
        .filter((id): id is string => !!id);
    }
    r.traits = [...document.querySelectorAll<HTMLSelectElement>('[data-role="s-traits"] option:checked')].map((o) => o.value);
    r.note = val('s-note')?.trim() || undefined;
    if (previous.retired || previous.status === 'dead') throw new Error('历史墓碑只读；普通编辑不能复活');
    if (r.hp === 0) r.status = 'dead';
    const next = editUnitRecord(previous, r, reg, state.era);
    const rebuilt = materializeStorageUnit(next);
    state.storage[storageIndex] = next;
    const rosterIndex = state.roster.findIndex((u) => u.id === id);
    if (rosterIndex >= 0) state.roster[rosterIndex] = rebuilt;
    if (!(await persist())) throw new Error('档案变更留在内存，尚未保存；请重试保存');
    state.editingUnit = null;
    state.editingDraft = undefined;
    toast(`已保存档案 ${r.name}`);
  },
  'storage-skill-add': async (el) => {
    const r = state.editingDraft;
    if (!r) return;
    r.skills = r.skills ?? [];
    r.skills.push({ category: 'phys-single', level: 1 });
    (await persist());
  },
  'storage-skill-del': async (el) => {
    const r = state.editingDraft;
    if (!r) return;
    const j = parseInt(el.dataset.j!, 10);
    r.skills = (r.skills ?? []).filter((_, k) => k !== j);
    (await persist());
  },
  'storage-del': async (el) => {
    requireArchiveWritable(); const id = el.dataset.id!;
    const receipt = (await controller.deleteUnit(id));
    if (receipt.status === 'failed') throw Error(receipt.error ?? '删除未保存，原档保留');
    if (state.editingUnit === id) { state.editingUnit = null; builderEditDraft = undefined; builderPreview = undefined; }
    state.mode = autoScaleMode();
  },
  'storage-into': async (el) => {
    const r = state.storage.find((x) => x.id === el.dataset.id);
    if (!r) throw new Error('档案不存在');
    deployStorageRecord(r);
    (await persist());
    toast(`已将 ${r.name} 以 ${displayNumber(r.hp)}/${displayNumber(r.base.hpMax)} 兵力编入编制`);
  },
  'gen-add': () => {
    requireArchiveWritable(); captureForm();
    const signature = JSON.stringify(state.form);
    if (builderPreview?.signature === signature && !builderPreview.record) return;
    builderPreview = { namespace: adapter.namespace(), context: controller.inventoryContext(), factRevision: state.factRevision, signature, unit: buildUnit(state.form, reg, builderSeed) };
  },
  'storage-preview': (el) => {
    requireArchiveWritable(); captureForm();
    const previous = state.storage.find((r) => r.id === el.dataset.id);
    if (!previous || !builderEditDraft || previous.revision !== state.editingDraft?.revision) throw Error('档案已更新，请重新打开编辑');
    const record = editUnitBuild(previous, builderEditDraft, reg);
    builderPreview = { namespace: adapter.namespace(), context: controller.inventoryContext(), factRevision: state.factRevision, signature: JSON.stringify(builderEditDraft), record, previousRevision: previous.revision, unit: record.snapshot! };
  },
  'builder-skill-add': (el) => {
    captureForm(); const d = el.dataset.builder === 'gen' ? state.form : builderEditDraft; if (!d) return;
    const baseName = el.dataset.name ?? '技能'; const name = !d.skills.some(s=>s.name===baseName) ? baseName : Array.from({length:100},(_,i)=>baseName+(i+1)).find(name=>!d.skills.some(s=>s.name===name))!;
    d.skills.push({ id: el.dataset.mechanism ?? 'generic:physical-single', name, power: '1', prepared: false }); builderPreview = undefined;
  },
  'builder-skill-remove': (el) => {
    captureForm(); const d = el.dataset.builder === 'gen' ? state.form : builderEditDraft; if (d) d.skills.splice(Number(el.dataset.index), 1); builderPreview = undefined;
  },
  'builder-cancel-preview': () => { builderPreview = undefined; },
  'gen-clear': async () => {
    if (currentBattle()) throw new Error('请先收兵归档，再清空编制');
    state.roster = [];
    state.storage = state.storage.filter((r) => !r.transient && visibleUnitRecord(r));
    state.small = null;
    state.mass = null;
    state.commanderId = undefined;
    state.mode = autoScaleMode();
    state.encounterIds.clear();
    (await persist());
  },
  'enc-clear': async () => {
    requireArchiveWritable();
    const ids = state.encounterIds;
    const removed = state.roster.filter((u) => ids.has(u.id)).length;
    state.roster = state.roster.filter((u) => !ids.has(u.id));
    state.storage = state.storage.filter((r) => !ids.has(r.id) && !r.transient);
    state.lastBattleUnitIds = state.lastBattleUnitIds.filter((id) => !ids.has(id));
    state.encounterIds = new Set();
    if (state.protagonistId && ids.has(state.protagonistId)) state.protagonistId = undefined;
    if (state.commanderId && ids.has(state.commanderId)) state.commanderId = undefined;
    state.mode = autoScaleMode();
    (await persist());
    toast(`已清空 ${removed} 个战场遭遇单位（手动编制保留）`);
  },
  'roster-del': async (el) => {
    requireArchiveWritable();
    const i = parseInt(el.dataset.i!, 10);
    const id = state.roster[i]?.id;
    state.roster.splice(i, 1);
    if (id) {
      state.encounterIds.delete(id);
      state.storage = state.storage.filter((r) => r.id !== id || !r.transient);
    }
    if (id && state.commanderId === id) state.commanderId = undefined;
    state.mode = autoScaleMode();
    (await persist());
  },
  'roster-proto': async (el) => {
    const id = el.dataset.id!;
    state.protagonistId = state.protagonistId === id ? undefined : id;
    (await persist());
  },
  'roster-commander': async (el) => {
    const id = el.dataset.id!;
    state.commanderId = state.commanderId === id ? undefined : id;
    (await persist());
  },
  'small-start': async () => startContextualBattle('small'),
  'small-attack': async () => {
    const b = state.small!;
    if (!b.active) throw new Error('没有行动者');
    const id = b.active.id;
    b.playerWeaponAttack(id,val('small-target'),'primary');
    (await afterSmallAction());
  },
  'small-sidearm': async () => {
    const b = state.small!;
    if (!b.active) throw new Error('没有行动者');
    const id = b.active.id;
    b.playerWeaponAttack(id,val('small-target'),'sidearm');
    (await afterSmallAction());
  },
  'small-charge': async () => {
    const b = state.small!;
    if (!b.active) throw new Error('没有行动者');
    const id = b.active.id;
    b.attack(id, val('small-target'), { charge: true });
    (await afterSmallAction());
  },
  'small-batch-attack': async el => {
    const battle = state.small!;
    battle.playerWeaponAttack(battle.active!.id,val('small-target'),optionWeaponMode(el.dataset.id!));
    await afterSmallAction();
  },
  'small-ability': (el) => {
    const b = state.small!;
    if (!b.active) throw new Error('没有行动者');
    const id = b.active.id;
    const ability = b.active.abilities.find((a) => a.id === el.dataset.id);
    if (!ability) throw new Error('技能不存在');
    state.abilityDialog = {
      battle: 'small', actorId: id, abilityId: ability.id,
      suggestedTargetId: ability.target === 'enemy' ? val('small-target') || undefined : ability.target === 'self' ? id : undefined,
    };
  },
  'small-move': async (el) => {
    const b = state.small!;
    if (!b.active) throw new Error('没有行动者');
    const id = b.active.id;
    b.move(id, el.dataset.dir === 'withdraw' ? 'withdraw' : 'advance');
    (await afterSmallAction(false));
  },
  'small-retreat': () => {
    const b = state.small!;
    if (!b.active) throw new Error('没有行动者');
    const id = b.active.id;
    b.retreat(id);
    b.endTurn();
  },
  'small-auto-act': async () => {
    // 自动执行当前行动者的回合：引擎自动选目标（伤害技能>武器攻击>走位）
    const b = state.small!;
    const a = b.active;
    if (!a) throw new Error('没有行动者');
    if (a.status !== 'ready') throw new Error(`${a.name} 无法行动（${a.status}）`);
    await autoSmall(b);
    (await persist());
  },
  'small-endturn': async () => {
    state.small!.endTurn();
    (await persist());
  },
  'mass-start': async () => startContextualBattle('mass'),
  'mass-attach': async () => {
    const b = state.mass!;
    const heroId = val('attach-hero');
    if (!heroId) throw new Error('选择要随队的人物');
    const target = val('attach-target');
    if (!target) throw new Error('选择要嵌入的连队');
    b.attachHero(heroId, target);
    (await persist());
  },
  'battle-finish': async (el) => {
    const b = currentBattle(); if (!b) return;
    stopAutomation();
    b.finishBattle(el.dataset.reason === 'surrender' ? 'surrender' : 'ceasefire');
    state.abilityDialog = null; state.orderDraft = {};
    (await onBattleEnded()); (await persist());
  },
  'diplomacy-reply': async (el) => {
    const b = currentBattle(), offer = playerDiplomacy(b);
    if (!b || !offer || b.seed !== el.dataset.seed || offer.id !== Number(el.dataset.id)) throw Error('此提议已失效');
    const text = document.querySelector<HTMLTextAreaElement>('[data-role="diplomacy-text"]')?.value ?? '';
    stopAutomation();
    applyDiplomacy(b, 'ally', { mode: el.dataset.mode === 'accept' ? 'accept' : 'reject', id: offer.id, text });
    diplomacyReplyDraft = undefined;
    if (el.dataset.mode === 'accept') for (const command of Object.values(stateCommanders())) if (command) { delete command.memory.intents; delete command.decision; }
    await onBattleEnded(); if (!(await persist())) return;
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
    (await settleXp(true));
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
    (await persist());
    toast(`收兵完成：失去战斗力 ${lost.length}（留档），撤离 ${withdrawn.length}，在阵 ${survivors.length}；战报已归档`);
    render();
  },
  'order-issue': async (el) => {
    const b = state.mass!;
    if (massAutoCommand()) throw new Error('实际指挥者当前无法手动下令');
    const uid = el.dataset.unit!;
    const type = (document.querySelector(`[data-role="order-type"][data-unit="${CSS.escape(uid)}"]`) as HTMLSelectElement)?.value as Order['type'];
    const target = (document.querySelector(`[data-role="order-target"][data-unit="${CSS.escape(uid)}"]`) as HTMLSelectElement)?.value;
    const r = b.issue({ unitId: uid, type, targetId: target || undefined });
    if (!r.ok) throw new Error(r.reason ?? '指令无效');
    // 命令记忆：记住这支单位这次的指令，下回合/下场战斗一键重发
    state.orderMemory[uid] = { type, targetId: target || undefined };
    // 下单后清掉该单位草稿，避免下一回合重复残留
    delete state.orderDraft[uid];
    (await persist());
  },
  'formation-issue': (el) => {
    const b = state.mass!;
    if (massAutoCommand()) throw Error('当前由系统指挥，不能手动改令');
    const selected = formationSelection(b, formationView, state.orderDraft, formationQueries);
    if (!selected.order || !selected.actor || selected.actor.id !== el.dataset.unit) throw Error('所选编队已经变化');
    const result = b.replaceOrders([{ ...selected.order, automatic: false }], Number(el.dataset.round));
    if (!result.ok) throw Error(result.reason);
    if (!['ability', 'takeoff', 'land'].includes(selected.order.type)) state.orderMemory[selected.actor.id] = { type: selected.order.type, targetId: selected.order.targetId };
    delete state.orderDraft[selected.actor.id];
  },
  'formation-cancel': (el) => { delete state.orderDraft[el.dataset.unit!]; },
  'formation-revoke': (el) => {
    const b = state.mass!;
    if (massAutoCommand() || b.planningLocked || b.byId(el.dataset.unit!).side !== 'ally') throw Error('当前不能撤回军令');
    b.revoke(el.dataset.unit!); delete state.orderDraft[el.dataset.unit!];
  },
  'formation-fill': () => {
    const b = state.mass!;
    if (massAutoCommand()) throw Error('当前由系统指挥');
    const count = b.autoOrders('ally', Object.keys(state.orderDraft));
    toast(count ? '已补齐' + count + '支编队，玩家草案保持原样' : '没有需要补齐的编队');
  },
  'mass-orders-all': async () => {
    const b = state.mass!;
    if (massAutoCommand()) throw new Error('实际指挥者当前无法手动下令');
    // 遍历所有 ally ready 单位，把各自的草稿（下拉当前选择）一次性全部下达
    let issued = 0;
    for (const u of b.combatants) {
      if (u.side !== 'ally' || u.status !== 'ready') continue;
      if (b.orders.has(u.id) && !state.orderDraft[u.id]) continue;
      const typeEl = document.querySelector<HTMLSelectElement>(`[data-role="order-type"][data-unit="${CSS.escape(u.id)}"]`);
      const tgtEl = document.querySelector<HTMLSelectElement>(`[data-role="order-target"][data-unit="${CSS.escape(u.id)}"]`);
      const type = (state.orderDraft[u.id]?.type ?? typeEl?.value) as Order['type'] | undefined;
      const target = state.orderDraft[u.id]?.targetId ?? tgtEl?.value;
      if (!type) continue;
      // 该单位已有指令且无草稿 → 跳过（不重复下）
      if (b.orders.has(u.id) && !state.orderDraft[u.id]) continue;
      const r = b.issue({ unitId: u.id, type, targetId: target || undefined });
      if (r.ok) {
        state.orderMemory[u.id] = { type, targetId: target || undefined };
        delete state.orderDraft[u.id];
        issued += 1;
      }
    }
    toast(issued ? `已下达 ${issued} 条安排` : '没有可下达的安排（先在下拉里选好）');
    (await persist());
  },
  'order-revoke': async (el) => {
    state.mass!.revoke(el.dataset.unit!);
    (await persist());
  },
  'mass-ability': (el) => {
    const b = state.mass!;
    if (massAutoCommand()) throw new Error('实际指挥者当前无法手动下令');
    // 目标取同一军令行的目标下拉（召唤/自军增益类可不选）
    const targetSel = el.closest('.orderline')?.querySelector<HTMLSelectElement>('[data-role="order-target"]');
    const actor = b.byId(el.dataset.unit!);
    const ability = actor.abilities.find((a) => a.id === el.dataset.id);
    if (!ability) throw new Error('技能不存在');
    state.abilityDialog = {
      battle: 'mass', actorId: actor.id, abilityId: ability.id,
      suggestedTargetId: ability.target === 'enemy' ? targetSel?.value || undefined : ability.target === 'self' ? actor.id : undefined,
    };
  },
  'mass-orders-memory': async () => {
    if (massAutoCommand()) throw new Error('实际指挥者当前无法手动下令');
    const n = issueMemoryOrders();
    toast(n ? `已按记忆重发 ${n} 条军令` : '没有可重发的记忆指令（先手动下达过一次）');
    (await persist());
  },
  'mass-orders-auto': async () => {
    const b = state.mass!;
    if (massAutoCommand()) throw new Error('实际指挥者当前无法手动下令');
    const n = issueMemoryOrders() + b.autoOrders('ally');
    toast(`我方自动军令 ${n} 条已下达（记忆优先，无记忆的按引擎启发）`);
    (await persist());
  },
  'mass-resolve': async (el) => { const b = state.mass!; (await resolveMassRound(Number(el.dataset.round ?? b.round), el.dataset.seed)); },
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
  const id = b ? battleOutcomeId(state.mass ? 'mass' : 'small', b.seed) : state.selectedReportId;
  return state.reports.find((r) => r.id === id) ?? (!b ? state.reports.at(-1) : undefined);
}

/** 主行动后自动推进；移动只消耗移动额度，保留本回合主行动。 */
async function afterSmallAction(endTurn = true): Promise<void> {
  const b = state.small;
  if (!b) return;
  // 结算战斗结束
  if (b.isOver() && !b.log.some((l) => l.kind === 'battle-end')) {
    const w = b.winner();
    b.log.push({ round: b.round, kind: 'battle-end', text: w === 'ally' ? '⚔ 战斗胜利' : w === 'neutral' ? '第三方获胜，我方失败' : w === 'draw' ? '僵局' : '⚔ 战斗失败' });
    (await onBattleEnded());
    return;
  }
  if (endTurn && (!b.active || !b.getTurnEconomy(b.active.id).actionAvailable)) b.endTurn();
  (await persist());
}

// ---------- 绑定 ----------

document.addEventListener('click', e => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
  const action = target?.dataset.action;
  if (!action || !target) return;
  if (action === 'inventory-loot-open' || action === 'inventory-loot-close') {
    void inventoryPanel.handleAction(target);
    return;
  }
  if (['workspace-tab', 'plugin-toggle', 'language-toggle', 'theme-toggle', 'grid-pan', 'grid-focus', 'grid-zoom', 'grid-overview', 'modal-stop', 'llm-stop', 'llm-command-stop', 'llm-notes', 'llm-notes-close', 'letter-open', 'letter-close', 'llm-models', 'ai-scan', 'ai-scan-confirm', 'ai-scan-cancel', 'narrative-error', 'narrative-recognized'].includes(action) || action.startsWith('worldbook-')) { void handleAction(e); return; }
  if (action === 'grid-flight' || action === 'grid-retreat' || action === 'grid-suppress') {
    if (target instanceof HTMLButtonElement && target.disabled) return;
    if (uiBusy) { toast('正在保存上一项操作，请稍候…'); return; }
    if (action === 'grid-suppress' && target.dataset.target) tacticalView.targetId ??= target.dataset.target;
    tacticalView.mode = action === 'grid-retreat' ? 'retreat' : action === 'grid-suppress' ? 'suppress' : target.dataset.airborne === 'true' ? 'flight:takeoff' : 'flight:land';
    tacticalView.cell = undefined; tacticalView.confirmCell = undefined; render('view');
    return;
  }
  if (MAP_INSPECTION.includes(action)) {
    if (uiBusy) { toast('正在保存上一项操作，请稍候…'); return; }
    if (action === 'grid-cell' && target.classList.contains('grid-cell') && state.small?.battlefield) {
      const cell = Number(target.dataset.cell);
      const confirmed = state.small.withReadOnlyQueries(() => tacticalCellConfirmation(state.small!, tacticalView, cell, tacticalQueries));
      if (confirmed) {
        const proxy = document.createElement('button');
        proxy.dataset.action = confirmed.action;
        proxy.dataset.actor = confirmed.actorId;
        if (confirmed.action === 'grid-execute') {
          proxy.dataset.mode = confirmed.mode;
          proxy.dataset.target = confirmed.targetId;
        } else {
          proxy.dataset.cell = String(confirmed.cell);
        }
        void panelTask(async () => {
          battleSaveFailed = false;
          let completed = false;
          try {
            completed = await executePanelAction(confirmed.action, async () => { await actions[confirmed.action]?.(proxy); });
          } catch (err) {
            toast(`⚠ ${err instanceof Error ? err.message : String(err)}`);
          }
          render(EARLY_BATTLE_RESULT.includes(confirmed.action) && completed ? 'none' : 'all');
        }, false, target);
        return;
      }
    }
    try { inspectBattleMap(target); }
    catch (error) { restore(); toast(error instanceof Error ? error.message : String(error)); render(); }
    return;
  }
  // Scan/reload validate the refreshed service themselves; they must remain
  // reachable when a host metadata refresh invalidates the old panel session.
  const viewOnly = ['class-migration-later','save-retry', 'archive-reload', 'narrative-scan', 'pending-scan', 'workspace-tab', 'theme-toggle', 'grid-pan', 'grid-focus', 'grid-zoom', 'grid-inspect-unit', 'grid-cell', 'grid-mode', 'narrative-review', 'log-detail', 'unit-detail', 'role-detail', 'modal-stop', 'migration-export', 'loadout-skills', 'loadout-skills-close', 'loadout-skill-delete'].includes(action);
  const feedback = !viewOnly && /^(grid-|small-|mass-|formation-)/.test(action) ? target : undefined;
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
  if (e.target.closest('[data-builder-form]') && !(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) { captureForm(); builderPreview = undefined; document.querySelectorAll('[data-role="builder-preview"]').forEach((el) => el.remove()); }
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
  if (e.target instanceof HTMLSelectElement && e.target.dataset.role === 'battle-tactic') { const b = currentBattle(); if (b && !b.isOver() && b.rules.resolutionVersion === 'v2') { b.allyTactic = normalizeTactic(e.target.value); (await persist()); render('battle'); } return; }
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
    const oldBody = state.form.body; captureForm(); builderPreview = undefined;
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
  if ((role === 'formation-order' || role === 'formation-target') && state.mass?.rules.resolutionVersion === 'v2') {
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
  } else if (role === 'ability-confirm-target' && state.abilityDialog) {
    state.abilityDialog.suggestedTargetId = (el as HTMLSelectElement).value; render();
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
  } else if (role === 'auto-orders') {
    state.autoAllyOrders = (el as HTMLInputElement).checked;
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
  } else if (role === 'small-target') {
    // 只记选择不重渲染：目标选择不引起界面重建（否则下拉会跳回第一项）
    state.smallTarget = (el as HTMLSelectElement).value;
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
  } else if (role === 'order-type' || role === 'order-target') {
    // 军令草稿：只记选择不重渲染（否则「下完一个单位后其他单位下拉重置」——草稿保证 render 后仍回填）
    const unit = (el as HTMLElement).dataset.unit!;
    const row = el.closest('.orderline');
    const draft = state.orderDraft[unit] ?? {
      type: (row?.querySelector<HTMLSelectElement>('[data-role="order-type"]')?.value ?? 'attack') as Order['type'],
      targetId: row?.querySelector<HTMLSelectElement>('[data-role="order-target"]')?.value || undefined,
    };
    if (role === 'order-type') draft.type = (el as HTMLSelectElement).value as Order['type'];
    else draft.targetId = (el as HTMLSelectElement).value || undefined;
    state.orderDraft[unit] = draft;
    if (state.mass?.rules.resolutionVersion === 'v2') {
      const preview = el.closest('.orderline')?.querySelector('.order-preview');
      if (preview) preview.textContent = massOrderPreviewText(state.mass, { unitId: unit, ...draft });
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
  const event = b.battlefield ? action.type === 'end_turn' ? 'grid-endturn' : action.type === 'auto' ? 'grid-auto' : 'grid-execute'
    : action.type === 'end_turn' ? 'small-endturn' : action.type === 'auto' ? 'small-auto-act' : 'small-attack';
  const saved = await executePanelAction(event, async () => {
    executeSmallGameAction(b, actorId, action);
    if (!b.battlefield && ['attack','charge','ability'].includes(action.type)) await afterSmallAction();
  });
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
  state.encounterContext = context; state.xpSettled = false; state.smallTarget = ''; state.orderDraft = {};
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
  if (event.repeat && event.key === 'Enter' && event.target instanceof Element && event.target.closest('button.grid-cell')) {
    event.preventDefault();
    return;
  }
  const inventoryDialog = document.querySelector<HTMLElement>('.inventory-editor');
  const modalDialog = inventoryDialog ? null : document.querySelector<HTMLElement>('#workspace-dialog .modal-card');
  const dialog = inventoryDialog ?? modalDialog;
  if (!dialog) return;
  if (event.key === 'Escape') {
    if (inventoryDialog) {
      event.preventDefault();
      void inventoryPanel.handleAction(inventoryDialog.querySelector<HTMLElement>('[data-action="inventory-close-draft"]')!);
      return;
    }
    const dismiss = dialog.querySelector<HTMLElement>(
      '[data-action="letter-close"], [data-action="llm-notes-close"], [data-action="ai-scan-cancel"], [data-action="loadout-skills-close"], [data-action="ability-cancel"]',
    );
    if (dismiss) { event.preventDefault(); dismiss.click(); }
    return;
  }
  if (event.key !== 'Tab') return;
  const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex="0"]')].filter(el => el.getClientRects().length);
  if (!controls.length) return;
  const first = controls[0]!, last = controls.at(-1)!;
  if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
});
