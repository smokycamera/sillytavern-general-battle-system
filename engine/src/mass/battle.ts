import { flightMaintenanceReason, validateFlightState } from '../aerial.js';
import { shieldUsable } from '../arms.js';
import { controlPolicy, validateBattleControlState } from '../battle-control.js';
import { assertBattleCapacity } from '../battle-limits.js';
import { captureSavedHealth, prepareBattleModels, reportHealthAdjustments, validateBattleUnit } from '../battle-preparation.js';
import { initialXpStrength } from '../casualty-xp.js';
import { commandOpening, readCommandRounds } from '../command-v2.js';
import { type CommanderProfiles, normalizeCommanderProfiles } from '../commander-profile.js';
import { ConditionRegistry } from '../conditions.js';
import { beginPreviewScope, endPreviewScope, previewAttack, previewScopeEpoch } from '../damage.js';
import { traitRegistry as defaultTraitRegistry } from '../data/traits.js';
import { emptyDiplomacy, restoreDiplomacy } from '../diplomacy.js';
import { displayNumber } from '../display-number.js';
import { entrench } from '../entrenchment.js';
import { environmentTags } from '../environment.js';
import { calibrateAutocannon, calibrateWeaponHands } from '../gen/equipment.js';
import { type IntelView, intelView, restoreIntel } from '../intel.js';
import { itemUseAbility, quickItemAction } from '../items.js';
import { meleeWeapon } from '../loadout.js';
import { meleeReach } from '../melee.js';
import { moraleProfile, reconcileDamageMorale, recoverEntryMorale } from '../morale.js';
import { type ObservationContext, observedLog, observedUnits, positionedUnit, revealContacts, validateConcealment } from '../observation.js';
import { beginLifestealRound } from '../recovery.js';
import { prepareRevivalBattle } from '../revival.js';
import { type Rng, SeededRng, randomSeed, restoreBattleRng } from '../rng.js';
import { MASS_RULES, requireCurrentBattle } from '../rules.js';
import { chargedAction } from '../skill-attack.js';
import { type TacticalPreference, normalizeTactic } from '../tactical-preference.js';
import { activeTraitIds } from '../trait-sources.js';
import type { Ability, BattleLogEntry, Combatant, ConditionDef, RulePack, Side, Trait } from '../types.js';
import { grantEntryWornBarrier, resetWornBarrier } from '../worn-barrier.js';
import { moraleCheck } from './battle-effects.js';
import { recordEvent } from './battle-events.js';
import { MassBattleRuntime, conditionMap, runtime } from './battle-runtime.js';
import { type MassRoundReport, restoreMassReport } from './feedback.js';
import {
  FORMATION_NODES, formationDistance, formationNode, formationScreened, setFormation,
  validateFormationPosition, validateVanguardOrigin,
} from './formation.js';
import { prepareFormation, updateFrontControl } from './maneuvers.js';
import { orderPreview } from './order-preview.js';
import { orderReason, planningUnits } from './order-rules.js';
import { planOrders, recommendOrder } from './planning.js';
import { executeRound } from './round.js';
import { supportTargets } from './skill-targets.js';

export type OrderType =
  | 'reload'
  | 'takeoff'
  | 'land'
  | 'ability'
  | 'attack'
  | 'charge'
  | 'volley'
  | 'hold'
  | 'brace'
  | 'retreat'
  | 'shift-left'
  | 'shift-right'
  | 'rank-forward'
  | 'rank-back';

export interface Order {
  /** External enemy commands remain authoritative during local automatic coordination. */
  externalCommand?: true;
  haste?: boolean;
  /** 自动临时决策在下轮重评；玩家明确军令可以持续继承。 */
  automatic?: boolean;
  abilityId?: string;
  abilityActorId?: string;
  unitId: string;
  type: OrderType;
  targetId?: string;
}

export interface MassBattleOpts {
  /** 编队部署容量。 */
  formationSlots?: number;
  nonLethal?: boolean;
  combatants: Combatant[];
  /** 新会战的有限结束阈值；旧快照保留原20轮。普通界面不要求玩家配置。 */
  roundLimit?: 20 | 40;
  rules?: RulePack;
  rng?: Rng;
  seed?: string;
  extraConditions?: ConditionDef[];
  traitRegistry?: Map<string, Trait>;
  /** 战区（可选）：如 ['左翼','中军','右翼']；相邻关系用于溃逃连锁 */
  zones?: string[];
  /** 我方主指挥单位 id：阵亡/溃逃后指挥点刷新减半并失去手动指挥资格 */
  commanderId?: string;
  /** 战场环境标签（urban/siege/plains/night…），与 fieldMod 特质联动 */
  field?: { tags: string[] };
  /** 召唤落地回调：summon 效果由面板层生成单位并加入会战（引擎保持纯数值）。
   *  返回 null 表示无可用模板（召唤失败，仅记录意图）。 */
  summonUnit?: (templateId: string, side: Side, seed?: string) => Combatant | null;
}

export class MassBattle {
  readonly [runtime] = new MassBattleRuntime();
  readonly formationSlots?: number;
  /** 致命规则，战中经 setNonLethal 切换；单位上的 nonLethal 与之同步，供减员记账使用。 */
  get nonLethal(): boolean { return this.nonLethalRule; }
  private nonLethalRule: boolean;
  defeatedIds = new Set<string>();
  allyTactic: TacticalPreference = 'balanced';
  commanderProfiles: CommanderProfiles = {};
  /** Optional diagnostic observer. Detached values only; never persisted or used by decisions. */
  aiTrace?: (event: Record<string, unknown>) => void;
  previousOrders = new Map<string, Order>();
  resolvedRounds = new Set<number>();
  exposedHeroes = new Set<string>();
  lastPhases: string[] = [];
  frontControl: Record<string, 'ally' | 'enemy' | 'contested' | 'empty'> = {};
  readonly combatants: Combatant[];
  readonly rules: RulePack;
  readonly rng: Rng;
  readonly conditions: ConditionRegistry;
  readonly traitRegistry: Map<string, Trait>;
  readonly seed: string;
  readonly roundLimit: 20 | 40;
  readonly zones?: string[];
  round = 0;
  log: BattleLogEntry[] = [];
  orders = new Map<string, Order>();
  hasteOrders = new Map<string, Order>();
  setHasteOrder(order: Order | undefined, unitId: string): void {
    if (this[runtime].locked || this.isOver()) throw Error('当前不能调整加速任务');
    if (!order) { this.hasteOrders.delete(unitId); return; }
    const source = order.type === 'ability' ? this.combatants.find(u => u.id === (order.abilityActorId ?? unitId)) : undefined;
    const listed = source?.abilities.find(a => a.id === order.abilityId), item = !!source && !!listed && quickItemAction(source, listed);
    if (order.unitId !== unitId || !this.combatants.some(u => u.id === unitId) || !item && !['reload','takeoff','land','attack','charge','volley','hold','brace','retreat','shift-left','shift-right','rank-forward','rank-back'].includes(order.type)) throw Error('加速任务不能使用技能');
    this.hasteOrders.set(unitId, { unitId, type: order.type, targetId: order.targetId, abilityId: order.abilityId, abilityActorId: order.abilityActorId, haste: true });
  }
  cp: Record<'ally' | 'enemy', number> = { ally: 0, enemy: 0 };
  /** 本回合各单位的伤亡累计（士气检定用） */
  damageTaken = new Map<string, number>();
  /** 英雄嵌入：companyId → heroId */
  attached = new Map<string, string>();
  xpMinimum = new Map<string, number>();
  /** 本战固定的人均经验分母，不能用战后残员替代。 */
  xpInitialStrength = new Map<string, number>();
  xpGained = 0;
  /** 击杀记名经验：击破者 id → 累计值（战后按单位分配用） */
  xpByUnit = new Map<string, number>();
  /** 我方主指挥单位 id（指挥权门禁与阵亡惩罚用） */
  commanderId?: string;
  /** 主指挥是否已阵亡/溃逃 */
  commanderLost = false;
  /** 各单位累计溃逃次数（重整 DC 递增、三次溃散离场） */
  routCounts = new Map<string, number>();
  /** 战场环境标签 */
  readonly fieldTags: string[];
  /** 召唤落地回调 */
  readonly summonUnit?: (templateId: string, side: Side, seed?: string) => Combatant | null;
  /** 武器装填冷却：单位 id → 剩余装填回合 */
  reloadCd = new Map<string, number>();

  constructor(opts: MassBattleOpts) {
    if (opts.rules && opts.rules.id !== MASS_RULES.id) throw Error('不支持的战斗规则');
    this.nonLethalRule = opts.nonLethal === true;
    if (opts.formationSlots !== undefined && (!Number.isInteger(opts.formationSlots) || opts.formationSlots < 3 || opts.formationSlots > 7)) throw Error('会战阵位容量损坏');
    this.formationSlots = opts.formationSlots;
    if (opts.roundLimit !== undefined && ![20, 40].includes(opts.roundLimit)) throw new Error('会战轮次期限损坏');
    this.roundLimit = opts.roundLimit ?? 40;
    this.combatants = opts.combatants;
    this.xpMinimum = initialXpStrength(this.combatants);
    this.xpInitialStrength = new Map(this.xpMinimum);
    for (const unit of this.combatants) if (unit.transportOrigin) {
      const original = this.xpInitialStrength.get(unit.transportOrigin) ?? 0;
      this.xpInitialStrength.set(unit.transportOrigin, original + (this.xpMinimum.get(unit.id) ?? 0));
    }
    for (const unit of this.combatants) unit.nonLethal = this.nonLethal;
    for (const unit of this.combatants) { calibrateAutocannon(unit.weapon); calibrateAutocannon(unit.sidearm); calibrateWeaponHands(unit.weapon); calibrateWeaponHands(unit.sidearm); }
    for (const unit of this.combatants) { validateConcealment(unit.tacticalRevealed); validateVanguardOrigin(unit.vanguardOrigin, unit.side); }
    this.rules = MASS_RULES;
    prepareBattleModels(this.combatants, this.rules, 'mass');
    for (const unit of this.combatants) {
      validateFlightState(unit.airborne);
      validateFormationPosition(unit.formationPosition);
      validateBattleControlState(unit);
      validateBattleUnit(unit);
    }
    for (const unit of this.combatants) reconcileDamageMorale(unit);

    this.seed = opts.seed ?? randomSeed();
    this.rng = opts.rng ?? (new SeededRng(this.seed));
    this.conditions = new ConditionRegistry([
      ...FATIGUE_TIER_DEFS,
      ...(opts.extraConditions ?? []),
    ]);
    this.fieldTags = environmentTags(opts.field?.tags);
    for (const u of this.combatants) if (u.airborne && flightMaintenanceReason(u, this.conditions, this)) throw new Error('空中存档记录缺少可维持的飞行能力');
    this.traitRegistry = opts.traitRegistry ?? (defaultTraitRegistry());
    this.zones = opts.zones;
    this.commanderId = opts.commanderId;
    this.summonUnit = opts.summonUnit;
  }
  isAttached(id: string): boolean { return [...this.attached.values()].includes(id); }
  effectiveUnit(unit: Combatant, units = this.combatants): Combatant { return positionedUnit(this.observationContext(units), unit); }
  abilityOrderReason(unitId: string, abilityId: string, targetId?: string): string | undefined {
    const host = [...this.attached].find(([, hero]) => hero === unitId)?.[0] ?? unitId;
    const order: Order = { unitId: host, type: 'ability', abilityActorId: unitId, abilityId, targetId };
    return this.orders.has(host) ? '所属编队已有主任务，请先撤回' : orderReason(this, order, planningUnits(this, order));
  }
  roundReport(): MassRoundReport | undefined { return this[runtime].lastReport ? structuredClone(this[runtime].lastReport) : undefined; }
  visibleLog(side: Side): BattleLogEntry[] { return observedLog(this.log, side); }
  observationContext(units = this.combatants): ObservationContext { return { units, mode: 'mass', fieldTags: this.fieldTags, conditions: this.conditions, attached: this.attached, formationSlots: this.formationSlots, rules: this.rules, traitRegistry: this.traitRegistry, reload: this.reloadCd }; }
  visibleCombatants(side: Side, units = this.combatants): Combatant[] {
    return observedUnits(this.observationContext(units), side);
  }
  /** 与会战预览、确认框及执行共享实际目标集合，避免范围治疗按单一目标过少或过量扣费。 */
  itemUse(actor: Combatant, ability: Ability, target?: Combatant, units = this.combatants): ReturnType<typeof itemUseAbility> {
    const healingTargets = target && ability.itemSourceId && (ability.area || ability.shape === 'burst') && ability.effects.every(e => e.op === 'heal')
      ? supportTargets(this, actor, ability, target, units) : undefined;
    return itemUseAbility(actor, chargedAction(this.observationContext(units),actor,target,ability), target, healingTargets);
  }
  orderPreview(order: Order): { distance?: number; rangeDistance?: number; effects?: string[]; fallChance?: number; areaTargets?: string[]; areaTargetIds?: string[]; areaPreviews?: import('../actions.js').ActionPreview['areaPreviews']; vehicleMove?: typeof FORMATION_NODES[number]; withdrawal?: typeof FORMATION_NODES[number]; weaponName?: string; approach?: typeof FORMATION_NODES[number]; moraleBefore?: number; moraleAfter?: number; breakChance?: number; rallyChance?: number; healing?: number; reason?: string; preview?: ReturnType<typeof previewAttack>; landing?: typeof FORMATION_NODES[number]; extraFatigue?: number; forcedLanding?: typeof FORMATION_NODES[number]; fallDamage?: number; forcedExit?: boolean; reactions?: string[]; layer?: 'air' | 'ground'; destination?: typeof FORMATION_NODES[number] } {
    return orderPreview(this, order);
  }
  recommendedOrder(unitId: string): Order | undefined {
    return recommendOrder(this, unitId);
  }
  /** Only synchronous, read-only evaluation may share condition tables and damage samples. */
  withReadOnlyQueries<T>(query: () => T): T {
    const ownConditions = !this[runtime].queryConditions, ownPreviews = previewScopeEpoch() === undefined;
    if (ownConditions) this[runtime].queryConditions = conditionMap(this);
    if (ownPreviews) beginPreviewScope();
    try { return query(); }
    finally {
      if (ownConditions) this[runtime].queryConditions = undefined;
      if (ownPreviews) endPreviewScope();
    }
  }
  /** 面板用：本阵营记得、此刻看不见的敌军最后阵位，以及近几轮的未定位来袭。 */
  enemyIntel(side: Side, known: readonly Combatant[] = this.visibleCombatants(side)): IntelView {
    if (this.isOver()) return { traces: [], clues: [] };
    return intelView(this[runtime].intel, side, this.round, new Set(known.map((u) => u.id)), (id) => this.combatants.find((u) => u.id === id)?.name);
  }
  get planningLocked(): boolean { return this[runtime].locked; }
  /** 整批验证后替换，失败时不撤销旧军令；用于明确确认的改令和草案提交。 */
  replaceOrders(orders: Order[], expectedRound = this.round): { ok: boolean; reason?: string } {
    if (!this[runtime].started || this.isOver() || this[runtime].locked || expectedRound !== this.round)
      return { ok: false, reason: '计划已锁定、会战结束或轮次已变化' };
    if (new Set(orders.map((o) => o.unitId)).size !== orders.length) return { ok: false, reason: '同一编队不能提交多个主任务' };
    for (const order of orders) {
      if (order.haste) return { ok: false, reason: '加速任务须单独指定' };
      const reason = orderReason(this, order, planningUnits(this, order));
      if (reason) return { ok: false, reason: (this.combatants.find((u) => u.id === order.unitId)?.name ?? '指定编队') + '：' + reason };
    }
    for (const order of orders) this.orders.set(order.unitId, { ...order });
    return { ok: true };
  }

  byId(id: string): Combatant {
    const u = this.combatants.find((c) => c.id === id);
    if (!u) throw new Error(`单位不存在: ${id}`);
    return u;
  }

  sideUnits(side: 'ally' | 'enemy'): Combatant[] {
    return this.combatants.filter((c) => c.side === side);
  }

  readyUnits(side: 'ally' | 'enemy'): Combatant[] {
    return this.combatants.filter((c) => c.side === side && c.status === 'ready');
  }

  start(deploymentEvents: readonly BattleLogEntry[] = []): void {
    if (this[runtime].started) return;
    for (const unit of this.combatants) {
      delete unit.regenerationRemainder;
      prepareRevivalBattle(unit, true);
      resetWornBarrier(unit);
    }
    assertBattleCapacity(this.combatants, 'mass');
    prepareFormation(this);
    this[runtime].started = true;
    for (const u of this.combatants) if (u.shield && !shieldUsable(u) && u.shieldDurability?.remaining !== 0) recordEvent(this, {round:1,kind:'condition',participants:[u.id],text:u.name+'的'+(u.shield.name??'盾牌')+'挂在背上'});
    this.round = 1;
    for (const event of deploymentEvents) recordEvent(this, event);
    for (const unit of this.combatants) { const text = grantEntryWornBarrier(unit, this.rules); if (text) recordEvent(this, {round:1,kind:'condition',participants:[unit.id],text}); }
    for (const unit of this.combatants) beginLifestealRound(unit, this.round, true);
    for (const unit of this.combatants) {
      const restored = recoverEntryMorale(unit);
      if (restored) recordEvent(this, { round: 1, kind: 'morale', participants: [unit.id], text: `${unit.name} 开战前整顿，士气 0→${displayNumber(restored)}` });
    }
    updateFrontControl(this);
    this.refreshCp();
    revealContacts(this.observationContext());
    // V13 工事：开战阵位即阵地。
    for (const unit of this.combatants) if (!this.isAttached(unit.id)) entrench(unit, 'mass');
    recordEvent(this, { round: 1, kind: 'round', text: `—— 会战开始（${this.zones ? this.zones.join('/') : '单一战线'}）——` });
    for (const text of commandOpening(this.commanderProfiles)) recordEvent(this, { round: 1, kind: 'rule', text });
  }

  /** 指挥点：基础 2 + 幸存单位数一半；我方主指挥阵亡后减半（至少1） */
  refreshCp(): void {
    for (const side of ['ally', 'enemy'] as const) {
      this.cp[side] = 2 + Math.floor(this.readyUnits(side).length / 2);
    }
    if (this.commanderLost) this.cp.ally = Math.max(1, Math.floor(this.cp.ally / 2));
  }

  /** 我方是否允许手动指挥：主指挥在位（未设主指挥时默认允许；阵亡/溃逃后失去资格） */
  get manualCommandAllowed(): boolean {
    if (!this.commanderId) return true;
    if (this.commanderLost) return false;
    const c = this.combatants.find((x) => x.id === this.commanderId);
    return !!c && c.status === 'ready';
  }

  zoneOf(u: Combatant): string {
    return formationNode(u).wing;
  }

  /** 阵列层级：前排承接近战，后排适合射击，预备队需先前移才能交战。 */
  rankOf(u: Combatant): 'front' | 'rear' | 'reserve' {
    return formationNode(u).rank;
  }

  /** 近战可达性：同翼/邻翼之外，后排和预备队在同翼仍有前排时受其掩护。 */
  canMeleeReach(a: Combatant, b: Combatant): boolean {
    return formationDistance(a, b) <= (meleeReach(meleeWeapon(a))) && !this.isAttached(b.id)
      && ((!!meleeWeapon(a) && !formationScreened(a, b, this.combatants)));
  }
  chooseLooseFormation(unitId: string, choice: 'loose' | 'closed'): { ok: boolean; reason?: string } {
    const unit = this.byId(unitId);
    if (!activeTraitIds(unit).includes('loose-formation')) return { ok: false, reason: '没有可切换的散兵特质' };
    if (this.round > 0 && (unit.looseChoiceLocked || this.orders.has(unitId) || this.hasteOrders.has(unitId))) return { ok: false, reason: '只能在本轮正常激活开始、下军令前选择一次疏散/收拢' };
    unit.looseFormationChoice = choice; if (this.round > 0) unit.looseChoiceLocked = true; return { ok: true };
  }
  issue(order: Order): { ok: boolean; reason?: string } {
    if (controlPolicy(this.byId(order.unitId)) === 'charmed' && !order.automatic) return { ok: false, reason: '魅惑期间由受约束AI行动' };
    if (order.haste) return { ok: false, reason: '加速任务须单独指定' };
    if (!this[runtime].started || this.isOver()) return { ok: false, reason: '会战未开始或已结束' };
    if (this[runtime].locked || this.orders.has(order.unitId)) return { ok: false, reason: '该编队已有主任务，先撤回再改令' };
    const reason = orderReason(this, order, planningUnits(this, order));
    if (reason) return { ok: false, reason };
    this.orders.set(order.unitId, { ...order }); return { ok: true };
  }

  /** 撤销指令（返还指挥点） */
  revoke(unitId: string): void {
    if (!this[runtime].locked) this.orders.delete(unitId); return;
  }

  /** 英雄嵌入连队：攻击 +1、士气检定 +2 */
  attachHero(heroId: string, companyId: string): void {
    const hero = this.byId(heroId), company = this.byId(companyId);
    if (this[runtime].locked || hero.side !== company.side || hero.scale !== 'hero' || company.scale === 'hero' || this.isAttached(heroId) || this.attached.has(companyId)) throw new Error('随队关系非法或已经占用');
    this.attached.set(companyId, heroId); setFormation(hero, formationNode(company)); return;
  }

  /** 执行一个完整回合：冲锋 → 近战 → 齐射 → 支援 → 士气 → 疲劳 */
  resolveRound(expectedRound = this.round): void {
    const before = structuredClone(this.toSnapshot());
    const previousDamage = new Map(this.damageTaken);
    try { executeRound(this, expectedRound); }
    catch (error) {
      const restored = MassBattle.fromSnapshot(before, { traitRegistry: this.traitRegistry, summonUnit: this.summonUnit });
      // 保留外部引用与自定义执行器；种子状态、账本和整轮事实一同撤回。
      const originalUnits = this.combatants;
      const oldRng = this.rng;
      const unitsById = new Map(originalUnits.map((u) => [u.id, u]));
      originalUnits.splice(0, originalUnits.length, ...restored.combatants.map((u) => {
        const original = unitsById.get(u.id);
        if (!original) return u;
        for (const key of Object.keys(original)) if (!(key in u)) delete (original as unknown as Record<string, unknown>)[key];
        return Object.assign(original, u);
      }));
      if (oldRng instanceof SeededRng && typeof before.rngState === 'number') oldRng.setState(before.rngState);
      Object.assign(this, restored, { combatants: originalUnits, rng: oldRng, damageTaken: previousDamage, conditions: this.conditions });
      throw error;
    }
    return;
  }

  /** 军团技能（支援阶段自动 / 面板手动）：伤害走统一管线，士气/治疗/状态直接结算 */
  useAbility(unitId: string, abilityId: string, targetId?: string): { ok: boolean; reason?: string } {
    const host = [...this.attached].find(([, hero]) => hero === unitId)?.[0] ?? unitId;
    return this.issue({ unitId: host, type: 'ability', abilityActorId: unitId, abilityId, targetId });
  }

  /**
   * 自动列阵（引擎侧启发式，面板「自动军令/敌方自动」共用）：
   * 具射击资格 → 齐射；机动 → 冲锋；其余攻击。
   * 目标选择：已接战单位优先打接战对象，未接战者按序轮转分散火力
   * （避免全军集火单个连队导致交换比失真）。指令已占或不可发的单位跳过。
   * 返回成功下达的指令数。
   */
  autoOrders(side: 'ally' | 'enemy', reserved: readonly string[] = []): number {
    return planOrders(this, side, reserved);
  }

  /** 临时增减益只改变当前有效士气，不烘焙到长期档案。 */
  effectiveMorale(u: Combatant): number {
    if (u.moraleLocked) return Math.min(100, u.base.moraleMax ?? 100);
    return moraleProfile(this.observationContext(), u, this.traitRegistry).effective;
  }

  /** 士气检定：d20 + 士气/10 + 修正 vs DC。返回是否溃逃。 */
  moraleCheck(u: Combatant, dc: number, cause: string): boolean {
    return moraleCheck(this, u, dc, cause);
  }

  forcedWinner?: 'ally' | 'enemy' | 'draw';
  diplomacy = emptyDiplomacy();
  finishDiplomacy(winner: Side | 'draw', text: string): void {
    if (winner === 'neutral') throw Error('会战不支持第三方');
    this.forcedWinner = winner;
    recordEvent(this, { round: this.round, kind: 'battle-end', text });
  }
  finishBattle(reason: 'ceasefire' | 'surrender'): void {
    if (this.isOver()) return;
    this.forcedWinner = reason === 'surrender' ? 'enemy' : 'draw';
    this.orders.clear();
    recordEvent(this, { round: this.round, kind: 'battle-end', text: reason === 'surrender' ? '我方投降，敌方获胜；保留实际伤亡，存活者不视为死亡或成功撤离' : '玩家停止交战，按当前伤亡结算为停战；倒地者未被补杀，未判定俘虏或敌方投降' });
  }
  /** 回合之间切换致命/非致命：只改之后的倒地与减员，已阵亡、已濒死、已撤离的保持原状。 */
  setNonLethal(on: boolean): void {
    if (!this[runtime].started || this.isOver() || this[runtime].locked) throw new Error('只能在进行中的会战回合之间修改致命规则');
    if (on === this.nonLethalRule) return;
    this.nonLethalRule = on;
    for (const unit of this.combatants) unit.nonLethal = on;
    recordEvent(this, { round: this.round, kind: 'rule', rule: { nonLethal: on },
      text: on ? '改为非致命：此后双方生命归零只会濒死失能，编队减员算可救伤兵' : '改为致命：此后生命归零按阵亡结算，已经濒死的单位保持濒死' });
  }
  private remainingUnits(side: 'ally' | 'enemy'): Combatant[] {
    return this.combatants.filter((u) => u.side === side && (u.status === 'ready' || (u.status === 'routing')));
  }
  isOver(): boolean {
    if (this.forcedWinner) return true;
    return this.round > this.roundLimit || (['ally', 'enemy'] as const).some((side) => !this.remainingUnits(side).some((u) => !this.isAttached(u.id)));
  }

  winner(): 'ally' | 'enemy' | 'draw' | undefined {
    if (this.forcedWinner) return this.forcedWinner;
    if (!this.isOver()) return undefined;
    const a = this.remainingUnits('ally').filter((u) => !this.isAttached(u.id)).length;
    const e = this.remainingUnits('enemy').filter((u) => !this.isAttached(u.id)).length;
    if (a > 0 && e > 0) return 'draw';
    if (a > 0) return 'ally';
    if (e > 0) return 'enemy';
    return 'draw';
  }

  endingReason(): 'round-limit' | 'forces-broken' | undefined {
    if (!this.isOver()) return undefined;
    return (this.round > this.roundLimit)
      && (['ally', 'enemy'] as const).every((side) => this.readyUnits(side).some((u) => !this.isAttached(u.id)))
      ? 'round-limit' : 'forces-broken';
  }

  // ---------- 快照（面板持久化战斗记录用） ----------

  /** 导出可 JSON 序列化的完整会战状态（关闭面板后恢复战场与战报）。
   *  含种子随机状态：种子源战斗恢复后掷骰序列与快照时刻一致（审计回放）。 */
  toSnapshot(): Record<string, unknown> {
    return {
      v: 1, aiRevision: 1, allyTactic: this.allyTactic, commanderProfiles: this.commanderProfiles, nonLethal: this.nonLethal, defeatedIds: [...this.defeatedIds],
      previousOrders: [...this.previousOrders], resolvedRounds: [...this.resolvedRounds], exposedHeroes: [...this.exposedHeroes],
      lastPhases: this.lastPhases, frontControl: this.frontControl, ...(this[runtime].lastReport ? { roundReport: structuredClone(this[runtime].lastReport) } : {}),
      combatants: this.combatants,
      rulesId: this.rules.id,
      seed: this.seed,
      rngState: this.rng instanceof SeededRng ? this.rng.getState() : undefined,
      round: this.round,
      roundLimit: this.roundLimit,
      ...(this.formationSlots !== undefined ? { formationSlots: this.formationSlots } : {}),
      log: this.log,
      orders: [...this.orders.values()], hasteOrders: [...this.hasteOrders.values()], hasteBraced: [...this[runtime].hasteBraced],
      cp: this.cp,
      attached: [...this.attached],
      xpGained: this.xpGained, xpMinimum: [...this.xpMinimum], xpInitialStrength: [...this.xpInitialStrength],
      xpByUnit: [...this.xpByUnit],
      commanderId: this.commanderId,
      commanderLost: this.commanderLost,
      forcedWinner: this.forcedWinner,
      ...(this.diplomacy.offers.length || this.diplomacy.letters?.length ? { diplomacy: this.diplomacy } : {}),
      routCounts: [...this.routCounts],
      fieldTags: this.fieldTags,
      reloadCd: [...this.reloadCd],
      zones: this.zones,
      intel: this[runtime].intel,
      commandRounds: this[runtime].commandRounds,
      started: this[runtime].started,
    };
  }

  /** 从快照重建会战（回调与注册表由调用方重新挂回） */
  static fromSnapshot(
    snap: Record<string, any>,
    opts: { traitRegistry?: Map<string, Trait>; summonUnit?: (templateId: string, side: Side) => Combatant | null } = {},
  ): MassBattle {
    requireCurrentBattle('mass', snap);
    const lifeBefore = captureSavedHealth(snap.combatants);
    const rng = restoreBattleRng(snap.seed, snap.rngState);
    const b = new MassBattle({
      nonLethal: snap.nonLethal === true,
      combatants: snap.combatants,
      roundLimit: snap.roundLimit ?? 20,
      formationSlots: snap.formationSlots,
      seed: snap.seed,
      rng,
      traitRegistry: opts.traitRegistry,
      zones: snap.zones,
      commanderId: snap.commanderId,
      summonUnit: opts.summonUnit,
      field: { tags: snap.fieldTags ?? [] },
    });
    b.allyTactic = normalizeTactic(snap.allyTactic);
    b.commanderProfiles = normalizeCommanderProfiles(snap.commanderProfiles);
    b.diplomacy = restoreDiplomacy(snap.diplomacy);
    b.round = snap.round ?? 1;
    for (const order of snap.hasteOrders ?? []) b.setHasteOrder(order, order.unitId);
    b[runtime].hasteBraced = new Set(snap.hasteBraced ?? []);
    if ([...b[runtime].hasteBraced].some(id => !b.combatants.some(u => u.id === id))) throw Error('加速固守记录损坏');
    b.previousOrders = new Map(snap.previousOrders ?? []); b.resolvedRounds = new Set(snap.resolvedRounds ?? []); b.exposedHeroes = new Set(snap.exposedHeroes ?? []);
    b.lastPhases = snap.lastPhases ?? []; b.frontControl = snap.frontControl ?? {};
    b[runtime].lastReport = restoreMassReport(snap.roundReport, b.round, b.combatants);
    b.log = [...(snap.log ?? [])];
    if (snap.aiRevision === undefined) b.log.push({ round: b.round, kind: 'rule', text: 'AI 已更新（修订 1）：工事中失联会继续搜索，推定敌人只用看见时的情报，会战攻击会避开已被确定击倒的目标' });
    b[runtime].intel = restoreIntel(snap.intel, undefined, new Set(FORMATION_NODES.map((n) => n.id)));
    b[runtime].commandRounds = readCommandRounds(snap.commandRounds);
    reportHealthAdjustments(b.combatants, b.round, lifeBefore, entry => recordEvent(b, entry));
    b.orders = new Map((snap.orders ?? []).map((o: Order) => [o.unitId, o]));
    b.cp = snap.cp ?? b.cp;
    b.attached = new Map(snap.attached ?? []);
    b.xpMinimum = new Map([...initialXpStrength(b.combatants), ...(snap.xpMinimum ?? [])]);
    b.xpInitialStrength = new Map(snap.xpInitialStrength ?? []);
    b.xpGained = snap.xpGained ?? 0;
    b.xpByUnit = new Map(snap.xpByUnit ?? []);
    b.defeatedIds = new Set(snap.defeatedIds ?? b.combatants.filter(u=>u.status==='dead').map(u=>u.id));
    if(!snap.xpMinimum)for(const id of b.defeatedIds)b.xpMinimum.set(id,0);
    b.commanderLost = !!snap.commanderLost;
    if (['ally', 'enemy', 'draw'].includes(snap.forcedWinner)) b.forcedWinner = snap.forcedWinner;
    b.routCounts = new Map(snap.routCounts ?? []);
    b.reloadCd = new Map(snap.reloadCd ?? []);
    b[runtime].started = !!snap.started;
    if (b[runtime].started) for (const unit of b.combatants) { const text = grantEntryWornBarrier(unit, b.rules); if(text)recordEvent(b, {round:b.round,kind:'condition',participants:[unit.id],text}); }
    return b;
  }
}

/** 疲劳 tiers：全面战争式全属性衰减 */
const FATIGUE_TIER_DEFS: ConditionDef[] = [
  { id: 'fat-1', name: '轻度疲劳', desc: '战斗消耗开始显现', mods: [] },
  {
    id: 'fat-2', name: '中度疲劳', desc: '攻击/防御 -1',
    mods: [
      { source: 'condition', name: '中度疲劳', kind: 'atk', type: 'flat', value: -1 },
      { source: 'condition', name: '中度疲劳', kind: 'def', type: 'flat', value: -1 },
    ],
  },
  {
    id: 'fat-3', name: '重度疲劳', desc: '攻击/防御 -2',
    mods: [
      { source: 'condition', name: '重度疲劳', kind: 'atk', type: 'flat', value: -2 },
      { source: 'condition', name: '重度疲劳', kind: 'def', type: 'flat', value: -2 },
    ],
  },
  {
    id: 'fat-4', name: '力竭', desc: '攻击/防御 -3、速度 -2',
    mods: [
      { source: 'condition', name: '力竭', kind: 'atk', type: 'flat', value: -3 },
      { source: 'condition', name: '力竭', kind: 'def', type: 'flat', value: -3 },
      { source: 'condition', name: '力竭', kind: 'spd', type: 'flat', value: -2 },
    ],
  },
];
