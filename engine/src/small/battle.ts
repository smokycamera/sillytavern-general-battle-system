import { type ActionOption, type TurnEconomy, turnEconomy } from '../actions.js';
import { fallDamage, flightMaintenanceReason, isAirborne, sameLayer, validateFlightState } from '../aerial.js';
import { armsWeaponReason, denialReady } from '../arms.js';
import { breakCharmOnDamage, combatHostile, controlActionReason } from '../battle-control.js';
import { BattleFeedback, type RoundFeedback } from '../battle-feedback.js';
import { captureSavedHealth, prepareBattleModels, reportHealthAdjustments, validateBattleUnit } from '../battle-preparation.js';
import { initialXpStrength } from '../casualty-xp.js';
import { readCommandRounds } from '../command-v2.js';
import { type CommanderProfiles, normalizeCommanderProfiles } from '../commander-profile.js';
import { ConditionRegistry } from '../conditions.js';
import { type AttackOpts, type AttackResolution, beginPreviewScope, endPreviewScope, penetrationContext, previewScopeEpoch } from '../damage.js';
import { traitRegistry as defaultTraitRegistry } from '../data/traits.js';
import { baseMechanism } from '../data/weapons.js';
import { emptyDiplomacy, restoreDiplomacy } from '../diplomacy.js';
import { environmentTags } from '../environment.js';
import { type WeaponMode, advanceBatchReload, batchWeapons, isVolleyMode, weaponForMode, weaponModeFor } from '../equipment-batches.js';
import { calibrateAutocannon, calibrateWeaponHands } from '../gen/equipment.js';
import { hasteAttackScale, hasteMagnitude } from '../haste.js';
import { type IntelView, intelView, restoreIntel } from '../intel.js';
import { itemUseAbility } from '../items.js';
import { meleeWeapon, weaponReloadKey } from '../loadout.js';
import { MEMBER_HEALTH_MODEL, hasMemberHealth } from '../member-health.js';
import { type ObservationContext, canSpot, observedLog, observedUnits, revealUnit, validateConcealment } from '../observation.js';
import { unitCount } from '../platforms.js';
import { GEAR_G, progression } from '../progression.js';
import { applyCombatDamage, settleWoundedOnDeath } from '../recovery.js';
import { type Rng, SeededRng, randomSeed, restoreBattleRng } from '../rng.js';
import { SMALL_RULES, requireCurrentBattle } from '../rules.js';
import type { MoveEffect, MoveMode } from '../skill-movement.js';
import { type TacticalPreference, normalizeTactic } from '../tactical-preference.js';
import { addTacticalEffort, bracePose, movementPoints } from '../tactics.js';
import { activeTraitIds } from '../trait-sources.js';
import type { BattleLogEntry, Combatant, ConditionDef, RulePack, Side, Trait } from '../types.js';
import { isVehicleBody } from '../vehicle-size.js';
import { grantEntryWornBarrier } from '../worn-barrier.js';
import { nonSkillActionAvailable, spendAction, usingHaste } from './action-cost.js';
import { buildActionOptions } from './action-options.js';
import { sightReason, weaponContext } from './attack-context.js';
import { executeAttack } from './attack.js';
import { runAutoAction } from './auto-action.js';
import { checkDeath, hasRescuableSurvivors } from './battle-effects.js';
import { beginFeedbackActivation, feedbackUnits, notePersonnelTransfer, recordEvent } from './battle-events.js';
import { SmallBattleRuntime, conditionMap, exposedUnits, gridPaths, makeCombatant, runtime } from './battle-runtime.js';
import { moveTo, moveUnit, pathPreview, retreat } from './battlefield-movement.js';
import { CasualtyRolls } from './casualty-rolls.js';
import { changeFlight, flightReason, flightRisks } from './flight.js';
import { intactStructure, terrainExposure } from './layers.js';
import { restoreOutdoorWallPlatforms } from './outdoor-wall-platforms.js';
import { SmallPlatforms } from './platforms.js';
import { combineGroups } from './regroup.js';
import { itemUse, skillMovePlan, skillWithdrawPath } from './skill-targets.js';
import { executeAbility } from './skills.js';
import { type BattlefieldSpec, type GridPath, gridDistance, standardField, validateField } from './spatial.js';
import { attackStructure, climb, climbReason, gateReason, structurePreview, toggleGate } from './structures.js';
import type { UnitIntent } from './team-tactics.js';
import { finishTurn, startSmallBattle } from './turns.js';

export interface SmallBattleOpts {
  nonLethal?: boolean;
  battlefield?: BattlefieldSpec;
  combatants: Combatant[];
  rules?: RulePack;
  rng?: Rng;
  /** 提供则掷骰可复现（审计回放/测试） */
  seed?: string;
  extraConditions?: ConditionDef[];
  traitRegistry?: Map<string, Trait>;
  /** 战场环境标签（urban/siege/plains/night…），与 fieldMod 特质联动 */
  field?: { tags: string[] };
  /** 召唤落地回调：summon 效果由面板层生成单位并加入战斗（引擎保持纯数值，不引造怪器）。
   *  返回 null 表示无可用模板（召唤失败，仅记录意图）。 */
  summonUnit?: (templateId: string, side: Side, seed?: string) => Combatant | null;
}

export interface AbilityUseResult {
  ok: boolean;
  reason?: string;
  resolutions: AttackResolution[];
  heal?: number;
  log: string;
}

export interface SmallAttackOpts extends Partial<AttackOpts> {
  bypassTurn?: boolean;
  /** auto=贴身时优先副武器；primary/sidearm 供玩家在确认面板明确选择。 */
  weaponMode?: 'auto' | WeaponMode;
}

export { bandLabel } from './battlefield-movement.js';
export { makeCombatant } from './battle-runtime.js';

export class SmallBattle {
  readonly [runtime] = new SmallBattleRuntime();
  /** 致命规则，战中经 setNonLethal 切换；单位上的 nonLethal 与之同步，供减员记账使用。 */
  get nonLethal(): boolean { return this.nonLethalRule; }
  private nonLethalRule: boolean;
  /** 改回致命时已经濒死的单位：倒在非致命阶段，战斗结束时不按旧战场补记阵亡。 */
  private sparedIds = new Set<string>();
  allyTactic: TacticalPreference = 'balanced';
  /** 玩家逐个单位设置的AI托管（单位 id → true 托管 / false 手动）；未列出的单位按面板默认。引擎只负责随战斗保存。 */
  allyAiControl = new Map<string, boolean>();
  commanderProfiles: CommanderProfiles = {};
  /** Optional diagnostic observer. Detached values only; never persisted or used by decisions. */
  aiTrace?: (event: Record<string, unknown>) => void;
  readonly battlefield: BattlefieldSpec;
  movementSpent = new Map<string, number>();
  reactionSpent = new Set<string>();
  overwatch = new Set<string>();
  controlRounds = { ally: 0, enemy: 0, neutral: 0 };
  controlHold?: { side: Side; sinceRound: number; lastCountedRound?: number };
  objectiveWinner?: Side | 'draw';
  diplomacy = emptyDiplomacy();
  defeatedIds = new Set<string>();
  readonly combatants: Combatant[];
  readonly platforms = new SmallPlatforms(this);
  readonly rules: RulePack;
  readonly rng: Rng;
  readonly conditions: ConditionRegistry;
  readonly traitRegistry: Map<string, Trait>;
  readonly seed: string;
  /** 召唤落地回调（模板 id + 阵营 → 新单位；null=无模板） */
  readonly summonUnit?: (templateId: string, side: Side, seed?: string) => Combatant | null;
  round = 0;
  turnOrder: string[] = [];
  turnIndex = 0;
  log: BattleLogEntry[] = [];
  /** 本战累计获得经验（击杀入账） */
  xpMinimum = new Map<string, number>();
  /** 开战实到人数，独立于随伤亡下降的防重复奖励最低值。 */
  xpInitialStrength = new Map<string, number>();
  xpGained = 0;
  /** 击杀记名经验：击杀者 id → 累计值（战后按单位分配用） */
  xpByUnit = new Map<string, number>();
  /** 本回合已移动的单位（移动后射击惩罚判定用），回合开始清空 */
  movedThisTurn = new Set<string>();
  /** 本回合已消耗主行动的单位；移动额度与主行动独立。 */
  actedThisTurn = new Set<string>();
  hasteSpent = new Map<string, number>();
  hasteMovement = new Map<string, number>();
  hasteSelected = new Set<string>();
  hasteOverwatch = new Map<string, number>();
  hasteAvailable(actorId: string): boolean {
    const actor = this.byId(actorId);
    return actor.status === 'ready' && this.isTurnOf(actorId) && hasteMagnitude(actor) > 0 && this.hasteSpent.get(actorId) !== this.round
      && !actor.conditions.some(c => c.dur > 0 && this.conditions.get(c.id)?.skipTurn);
  }
  selectHaste(actorId: string, selected: boolean): void {
    if (selected && !this.hasteAvailable(actorId)) throw Error('本轮没有可用加速动作');
    if (selected) this.hasteSelected.add(actorId); else this.hasteSelected.delete(actorId);
  }
  reloadReason(actorId: string, sidearm: boolean | WeaponMode = false): string | undefined {
    const actor = this.byId(actorId), weapon = weaponForMode(actor,typeof sidearm==='boolean' ? sidearm?'sidearm':'primary' : sidearm);
    if (!this.isTurnOf(actorId) || actor.status !== 'ready' || !nonSkillActionAvailable(this, actorId) || actor.conditions.some(c => c.dur > 0 && (this.conditions.get(c.id)?.skipTurn || this.conditions.get(c.id)?.preventAttack))) return '当前不能装填';
    if (actor.equipmentBatches?.some(b=>b.id===weapon?.id && b.reloading?.some(r=>r.count && r.turns))) return;
    return !weapon || !(this.reloadCd.get(weaponReloadKey(actor, weapon)) ?? 0) ? '武器不需要装填' : undefined;
  }
  reloadWeapon(actorId: string, sidearm: boolean | WeaponMode = false): void {
    const reason = this.reloadReason(actorId, sidearm); if (reason) throw Error(reason);
    const actor = this.byId(actorId), weapon = weaponForMode(actor,typeof sidearm==='boolean' ? sidearm?'sidearm':'primary' : sidearm), key = weaponReloadKey(actor,weapon);
    const batch = actor.equipmentBatches?.find(b=>b.id === weapon?.id);
    if (batch?.reloading?.length) advanceBatchReload(batch);
    else this.reloadCd.set(key, Math.max(0,(this.reloadCd.get(key) ?? 0)-1));
    spendAction(this, actorId);
    recordEvent(this, { round: this.round, kind: 'condition', participants: [actorId], text: actor.name + ' 主动装填，剩余装填时间减少1轮' });
  }
  /** 战场环境标签 */
  readonly fieldTags: string[];
  /** 武器装填冷却：单位 id → 剩余装填回合 */
  reloadCd = new Map<string, number>();

  constructor(opts: SmallBattleOpts) {
    if (opts.rules && opts.rules.id !== SMALL_RULES.id) throw Error('不支持的战斗规则');
    this.nonLethalRule = opts.nonLethal === true;
    this.battlefield = opts.battlefield ? structuredClone(opts.battlefield) : standardField();
    validateField(this.battlefield);
    restoreOutdoorWallPlatforms(this.battlefield);
    this.combatants = opts.combatants;
    this[runtime].hasPlatforms = this.combatants.some(u => !!u.platform || !!u.ride);
    this.xpMinimum = initialXpStrength(this.combatants, true);
    this.xpInitialStrength = new Map(this.xpMinimum);
    for (const unit of this.combatants) unit.nonLethal = this.nonLethal;
    for (const unit of this.combatants) for (const weapon of batchWeapons(unit)) {
      calibrateAutocannon(weapon); calibrateWeaponHands(weapon);
    }
    for (const unit of this.combatants) {
      validateConcealment(unit.tacticalRevealed);
      validateFlightState(unit.airborne);
      validateBattleUnit(unit);
      if (unit.escapeStepRound !== undefined && (!Number.isSafeInteger(unit.escapeStepRound) || unit.escapeStepRound < 1)) throw Error('脱险回合记录不合法');
      if (unit.elevation !== undefined && (unit.elevation !== 1 || !this.battlefield.layerVersion || unit.airborne || unit.pos !== undefined && !intactStructure(this.battlefield, unit.pos)?.top)) throw Error('平台站位数据不合法');
      if (unit.formationPosition !== undefined) throw new Error('实际会战阵位不能放入小战存档记录');
      if (unit.vanguardOrigin !== undefined) throw new Error('会战先锋来源不能放入小战存档记录');
    }
    this.rules = SMALL_RULES;
    prepareBattleModels(this.combatants, this.rules, 'small');

    this.seed = opts.seed ?? (this.rules.initiativeModel && opts.rng && opts.rng.seed !== 'crypto' ? opts.rng.seed : randomSeed());
    if (this.rules.casualtyModel) this[runtime].casualtyRolls = new CasualtyRolls(this.seed, this.rules.rescueAtZero);
    this.rng = opts.rng ?? (new SeededRng(this.seed));
    this.conditions = new ConditionRegistry(opts.extraConditions ?? []);
    const tags = opts.field?.tags ?? this.battlefield.environment ?? [];
    this.fieldTags = environmentTags(tags);
    for (const unit of this.combatants) if (unit.airborne && !unit.ride && flightMaintenanceReason(unit, this.conditions, this)) throw new Error('空中存档记录缺少可维持的飞行能力');
    this.traitRegistry = opts.traitRegistry ?? (defaultTraitRegistry());
    this.battlefield.environment = [...this.fieldTags];
    this.summonUnit = opts.summonUnit;
  }

  get unitMap(): Map<string, Combatant> {
    return new Map(this.combatants.map((c) => [c.id, c]));
  }

  byId(id: string): Combatant {
    const u = this.combatants.find((c) => c.id === id);
    if (!u) throw new Error(`单位不存在: ${id}`);
    return u;
  }

  /** 开始战斗：布阵、掷先攻并排序 */
  start(): void {
    return startSmallBattle(this);
  }

  get active(): Combatant | undefined {
    const id = this[runtime].platformActor ?? this.turnOrder[this.turnIndex];
    return id ? this.byId(id) : undefined;
  }

  /** 当前回合是否轮到该单位 */
  isTurnOf(id: string): boolean {
    return (this[runtime].platformActor ?? this.turnOrder[this.turnIndex]) === id;
  }
  transportMovementAvailable(actorId: string, passenger = this.byId(actorId)): boolean {
    if (passenger.status !== 'ready' || passenger.conditions.some(c => c.dur > 0 && (this.conditions.get(c.id)?.skipTurn || this.conditions.get(c.id)?.preventMove))) return false;

    if (passenger.escapeStepRound === this.round) return false;
    const foot = passenger.ride ? { ...passenger, ride: undefined, mount: false } : passenger;
    if (!passenger.ride && terrainExposure(this.battlefield,foot.pos,foot)) return this.movementLeft(actorId) >= 1;
    const movement = movementPoints(foot, this.fieldTags);
    return movement > 0 && movement + (foot.movementRemainder ?? 0) + (this.hasteMovement.get(actorId) ?? 0) - (this.movementSpent.get(actorId) ?? 0) >= 1;
  }
  spendTransportMovement(id: string): void {
    this.movementSpent.set(id,(this.movementSpent.get(id) ?? 0) + 1); this.movedThisTurn.add(id);
  }
  selectPlatformActor(from: string, to: string): void {
    if (!this[runtime].activationPair.includes(to) || !this.isTurnOf(from)) throw Error('该单位不在当前挂载组合');
    this[runtime].platformActor = to === this.turnOrder[this.turnIndex] ? undefined : to;
    this.movementSpent.set(to,Math.max(this.movementSpent.get(to) ?? 0,this.movementSpent.get(from) ?? 0));
    if (this.movedThisTurn.has(from)) this.movedThisTurn.add(to);
    if (this.actedThisTurn.has(from)) this.actedThisTurn.add(to);
    if (this.hasteSpent.get(from) === this.round) this.hasteSpent.set(to,this.round);
  }
  regroup(actor: Combatant, target: Combatant): void {
    if (!this.platforms.options(actor).some(option => option.kind === 'merge' && option.id === target.id)) throw Error('这两队当前无法合并');
    this.actedThisTurn.add(actor.id);
    // Only the acting group settles regeneration, cooldowns and resources this turn.
    finishTurn(this, () => combineGroups(this, actor,target));
  }
  canSwitchPlatform(owner: string, carrier: string): boolean {
    return this[runtime].activationPair.includes(owner) && this[runtime].activationPair.includes(carrier);
  }
  attachDuringTurn(carrier: string): void {
    const index = this.turnOrder.indexOf(carrier);
    if (index > this.turnIndex) this.turnOrder.splice(index,1);
  }
  logTransport(actor: Combatant, text: string, platform: Combatant): void {
    recordEvent(this, {round:this.round,kind:'move',transport:true,participants:[actor.id,platform.id],text:actor.name+'：'+text});
  }
  transportInjury(passenger: Combatant, carrier: Combatant, cause: '摔落' | '载具爆毁', source?: Combatant): void {
    const count = unitCount(passenger);
    // One randomized rounding per wrecked group, irrespective of formation size.
    const fall = cause === '摔落';
    const affected = fall ? count : Math.floor((count + this.rng.d(6) - 1) / 6);
    const perMember = hasMemberHealth(passenger) ? passenger.formation!.memberHp : passenger.scale === 'hero' ? passenger.base.hpMax : 1;
    const damage = fall && !hasMemberHealth(passenger) ? fallDamage(passenger)
      : affected * Math.max(1,Math.ceil(perMember / (fall ? 10 : 2)));
    const loss = applyCombatDamage(passenger,damage,affected,undefined,this[runtime].casualtyRolls);
    const casualties = count - unitCount(passenger);
    recordEvent(this, {round:this.round,kind:'condition',transport:true,participants:[passenger.id,carrier.id],text:(fall ? passenger.name+'从'+carrier.name+'摔落，'+count+'人' : carrier.name+'爆毁，'+passenger.name+'受波及'+affected+'人')+'，损失'+loss+'生命，减员'+casualties+'人',
      damage:{sourceId:source?.id,targetId:passenger.id,amount:loss,cause,...((hasMemberHealth(passenger) || passenger.scale === 'hero') && {unit:'life' as const}),members:casualties}});
    if (loss) {
      breakCharmOnDamage(this.combatants,passenger,source,loss);
      checkDeath(this, passenger,source);
    }
  }

  /** 两单位距离 = 坐标差绝对值 */
  dist(a: Combatant, b: Combatant): number {
    return Math.max(sameLayer(a, b) ? 0 : 1, gridDistance(this.battlefield, a.pos!, b.pos!));
  }

  /** 与最近存活敌人的距离（无敌人返回 Infinity） */
  distToNearestFoe(u: Combatant): number {
    const foes = this.visibleCombatants(u.side).filter((c) => combatHostile(c, u, this.combatants) && c.status === 'ready');
    return foes.length ? Math.min(...foes.map((f) => this.dist(u, f))) : Infinity;
  }

  /** 当前单位的移动/主行动额度；UI 与自动行动均读取这里。 */
  getTurnEconomy(actorId: string): TurnEconomy {
    const actor = this.byId(actorId);
    return turnEconomy({
      isTurn: !this[runtime].started || this.isTurnOf(actorId),
      ready: actor.status === 'ready',
      moved: (this.movementLeft(actorId) <= 0),
      acted: !nonSkillActionAvailable(this, actorId),
    });
  }

  movementBudget(actorId: string): number {
    const actor = this.byId(actorId);
    if (!this.platforms.canMoveIndependently(actor)) return 0;
    const mover = this.platforms.mover(actor), movement = movementPoints(mover, this.fieldTags);
    return movement + (mover.numericModel && movement > 0 ? mover.movementRemainder ?? 0 : 0);
  }
  flightRisks(actorId: string, airborne: boolean): string[] {
    return flightRisks(this, actorId, airborne);
  }
  flightReason(actorId: string, airborne: boolean): string | undefined {
    return flightReason(this, actorId, airborne);
  }
  changeFlight(actorId: string, airborne: boolean, attackMovement = false): void {
    return changeFlight(this, actorId, airborne, attackMovement);
  }
  notePersonnelTransfer(id: string, count: number): void {
    return notePersonnelTransfer(this, id, count);
  }
  activationFeedback() { return this[runtime].feedback?.activation(); }
  roundFeedback(): RoundFeedback[] { return this[runtime].feedback?.rounds() ?? []; }
  visibleLog(side: Side): BattleLogEntry[] { return observedLog(this.log, side); }
  observationContext(units = exposedUnits(this)): ObservationContext { return { units, mode: 'small', fieldTags: this.fieldTags, conditions: this.conditions, battlefield: this.battlefield, rules: this.rules, traitRegistry: this.traitRegistry, reload: this.reloadCd }; }
  visibleCombatants(side: Combatant['side']): Combatant[] {

    const memo = this[runtime].observationMemo, known = memo?.get(side) ?? observedUnits(this.observationContext(), side);
    if (!memo) return known;
    memo.set(side, known); return [...known];
  }
  /** 一名不潜伏的地面敌兵站在该格时本阵营能否看见；地图未观察遮罩与AI搜索用同一判定。 */
  cellVisible(side: Side, cell: number): boolean {

    const context = this.observationContext(), probe = this.sightProbe(side, cell);
    return context.units.some((u) => u.side === side && u.status === 'ready' && canSpot(context, u, probe));
  }
  /** 整张地图一次算完的 cellVisible。 */
  visibleCells(side: Side): boolean[] {
    const field = this.battlefield;

    const context = this.observationContext(), observers = context.units.filter((u) => u.side === side && u.status === 'ready');
    return field.tiles.map((_, cell) => { const probe = this.sightProbe(side, cell); return observers.some((u) => canSpot(context, u, probe)); });
  }
  private sightProbe(side: Side, cell: number): Combatant {
    return makeCombatant({ id: '', name: '', side: side === 'enemy' ? 'ally' : 'enemy', pos: cell, airborne: false,
      elevation: intactStructure(this.battlefield, cell)?.top ? 1 : undefined });
  }
  movementLeft(actorId: string, includeHaste = true): number {
    const unit = this.byId(actorId), mover = this.platforms.mover(unit);
    const blocked = (u: Combatant) => u.conditions.some(c => c.dur > 0 && (this.conditions.get(c.id)?.skipTurn || this.conditions.get(c.id)?.preventMove));
    if (unit.escapeStepRound === this.round || mover.escapeStepRound === this.round) return 0;
    if (blocked(unit) || mover !== unit && (mover.status !== 'ready' || blocked(mover) || !this.platforms.canDrive(unit,mover))) return 0;
    if (terrainExposure(this.battlefield, mover.pos, mover)) return this.movedThisTurn.has(actorId) ? 0 : 1;
    return Math.max(0, this.movementBudget(unit.id) + (this.hasteMovement.get(actorId) ?? 0) + (includeHaste && this.hasteSelected.has(actorId) && this.hasteAvailable(actorId) ? this.movementBudget(actorId) : 0) - (this.movementSpent.get(actorId) ?? 0));
  }
  reachableCells(actorId: string): GridPath[] {
    const actor = this.byId(actorId);
    if (actor.ride?.mode === 'aboard' || actor.status !== 'ready' || (this[runtime].started && !this.isTurnOf(actorId))) return [];
    return gridPaths(this, actor, this.movementLeft(actorId)).paths;
  }
  rosterInView(side: Side): Combatant[] {
    const observed = this.visibleCombatants(side);
    return this[runtime].hasPlatforms ? [...observed,...this.combatants.filter(u => u.side === side && u.ride && !observed.includes(u))] : observed;
  }
  pathPreview(actorId: string, cell: number): { path?: GridPath; reason?: string; risks: string[] } {
    return pathPreview(this, actorId, cell);
  }
  moveTo(actorId: string, cell: number, attackMovement = false): void {
    return moveTo(this, actorId, cell, attackMovement);
  }
  braceReason(actorId: string): string | undefined {
    const actor = this.byId(actorId);
    if ((actor.rulesVersion !== 'v2') || !this.isTurnOf(actorId) || actor.status !== 'ready' || this.isOver()) return '当前单位不能固守';
    if (!nonSkillActionAvailable(this, actorId)) return '本回合主行动已使用';
    if (isAirborne(actor)) return '空中不能固守，先降落';
    if (actor.suppression || actor.conditions.some((c) => c.dur > 0 && (this.conditions.get(c.id)?.skipTurn || this.conditions.get(c.id)?.preventAttack && baseMechanism(meleeWeapon(actor)) !== 'natural'))) return '受压制或失能时不能维持稳固姿态';
    return undefined;
  }
  braceDescription(actorId: string): string {
    const unit = this.byId(actorId);
    return '正面防御+2，移动或下次行动时解除' + (unit.combatModel === MEMBER_HEALTH_MODEL && unit.shield ? '；持盾时掩护同格队友' : '') + '。';
  }
  brace(actorId: string): void {
    const reason = this.braceReason(actorId); if (reason) throw new Error(reason);
    const actor = this.byId(actorId);
    const threat = this.combatants.filter((u) => combatHostile(u, actor, this.combatants) && u.status === 'ready' && !sightReason(this, actor, u))
      .sort((a, b) => this.dist(actor, a) - this.dist(actor, b) || a.id.localeCompare(b.id))[0];
    actor.tacticalPose = bracePose(actor, threat, 'small', this.battlefield.width,this.battlefield.height);
    spendAction(this, actorId); this.overwatch.delete(actorId);
    recordEvent(this, { round: this.round, kind: 'condition', participants: [actor.id, ...(threat ? [threat.id] : [])], text: `${actor.name} 固守${threat ? '，面向' + threat.name : ''}` });
  }
  setOverwatch(actorId: string): void {
    const actor = this.byId(actorId);
    const reason = this.overwatchReason(actorId); if (reason) throw new Error(reason);
    if (usingHaste(this, actorId)) this.hasteOverwatch.set(actorId, hasteAttackScale(actor)); else this.hasteOverwatch.delete(actorId);
    spendAction(this, actorId); this.overwatch.add(actorId);
    recordEvent(this, { round: this.round, kind: 'condition', participants: [actor.id], text: `${actor.name} 警戒：共用一次反应额度` });
  }
  overwatchDescription(actorId: string): string {
    return denialReady(this.byId(actorId), conditionMap(this))
      ? '敌人进入2格触及范围时，拒止命中+2；范围内移动也可触发警戒攻击。与自动拒止、借机共用一次反应。'
      : '敌人在武器攻击范围内移动时反应攻击，占用本轮反应。';
  }
  overwatchReason(actorId: string): string | undefined {
    const actor = this.byId(actorId);
    if (!this.isTurnOf(actorId) || actor.status !== 'ready' || !nonSkillActionAvailable(this, actorId) || this.reactionSpent.has(actorId) || actor.suppression) return '当前没有警戒行动/反应额度';
    const weapons = batchWeapons(actor);
    if (!weapons.length) return '没有可用于警戒的武器';
    if (weapons.every(w=>armsWeaponReason(actor,w))) return armsWeaponReason(actor,weapons[0]);
    if (actor.conditions.some((c) => this.conditions.get(c.id)?.skipTurn || this.conditions.get(c.id)?.preventAttack && baseMechanism(meleeWeapon(actor)) !== 'natural')) return '当前状态禁止武器反应';
    return undefined;
  }
  suppress(actorId: string, targetId: string): void {
    const reason = this.suppressReason(actorId, targetId); if (reason) throw new Error(reason);
    const actor = this.byId(actorId); const target = this.byId(targetId);
    actor.resources.SP = (actor.resources.SP ?? 0) - 1; target.suppression = 2;
    addTacticalEffort(actor, 1);
    revealUnit(this.observationContext(), actor); revealUnit(this.observationContext(), target);
    spendAction(this, actorId); this.overwatch.delete(targetId);
    recordEvent(this, { round: this.round, kind: 'condition', participants: [actor.id, target.id], text: `${actor.name} 压制 ${target.name}，未造成伤亡` });
  }
  suppressReason(actorId: string, targetId?: string): string | undefined {
    const actor = this.byId(actorId), target = this.combatants.find((u) => u.id === targetId);
    if (!target || !combatHostile(target, actor, this.combatants) || target.status !== 'ready') return '选择可压制的敌方目标';
    const controlled = controlActionReason(actor,target,this.combatants,'skill'); if (controlled) return controlled;
    const context = weaponContext(this, actor, target);
    if (!this.isTurnOf(actorId) || actor.status !== 'ready' || !nonSkillActionAvailable(this, actorId) || !context.ranged || context.reason) return context.reason ?? '压制需要合法射击与主行动';
    if (actor.conditions.some((c) => this.conditions.get(c.id)?.skipTurn || this.conditions.get(c.id)?.preventAttack)) return '当前状态禁止射击';
    if ((actor.resources.SP ?? 0) < 1) return '压制需要1点战术资源';
    if (isVehicleBody(target.body) && penetrationContext({ attacker: actor, defender: target,rules:this.rules }).factor === 0) return '火力对封闭车体不构成压制威胁';
    return undefined;
  }
  /** Shared pure validation used by the inspector, AI and execution. */
  structurePreview(actorId: string, cell: number, mode = 'primary', from?: number | Pick<Combatant, 'pos' | 'elevation' | 'airborne'>): { reason?: string; damage: number; coefficient?: number; actions?: number } {
    return structurePreview(this, actorId, cell, mode, from);
  }
  attackStructure(actorId: string, cell: number, mode = 'primary'): void {
    return attackStructure(this, actorId, cell, mode);
  }
  gateReason(actorId: string, cell: number): string | undefined {
    return gateReason(this, actorId, cell);
  }
  toggleGate(actorId: string, cell: number): void {
    return toggleGate(this, actorId, cell);
  }
  climbMovementCost(actorId: string): number { return Math.min(2, this.movementBudget(actorId)); }
  climbReason(actorId: string, cell: number, from?: number): string | undefined {
    return climbReason(this, actorId, cell, from);
  }
  climb(actorId: string, cell: number): void {
    return climb(this, actorId, cell);
  }

  private playerWeapons = new Map<string,string>();

  playerWeaponAttack(actorId: string, targetId: string, mode: WeaponMode) {
    const actor = this.byId(actorId);
    const weapon = weaponForMode(actor,mode);
    const result = this.attack(actorId,targetId,{weaponMode:mode});
    if (weapon || isVolleyMode(mode)) this.playerWeapons.set(actorId,weapon ? 'batch:'+weapon.id : mode);
    return result;
  }

  lastWeaponOption(actor: Combatant): string | undefined {
    const last = this.playerWeapons.get(actor.id);
    if (!last || isVolleyMode(last)) return last;
    const weapon = batchWeapons(actor).find(w => 'batch:'+w.id === last);
    if (!weapon) return;
    const mode = weaponModeFor(actor,weapon);
    return mode === 'primary' ? 'weapon' : mode === 'sidearm' ? 'weapon:sidearm' : mode;
  }

  /** 同步只读查询共用观测、路线和抽样参数；回调内不得执行动作、修改战场或等待异步操作。 */
  withReadOnlyQueries<T>(query: () => T): T {
    // Menu queries also evaluate every charge target. Share one bounded route search
    // and table serialization across those previews, just as AI evaluation does.
    // Keep an enclosing evaluation's caches; only dispose scopes created here.
    const ownObservation = !this[runtime].observationMemo, ownRoutes = !this[runtime].gridPathsMemo;
    const ownPreviews = previewScopeEpoch() === undefined;
    if (ownObservation) this[runtime].observationMemo = new Map();
    if (ownRoutes) this[runtime].gridPathsMemo = new WeakMap();
    if (ownPreviews) beginPreviewScope();
    try { return query(); }
    finally {
      if (ownObservation) this[runtime].observationMemo = undefined;
      if (ownRoutes) this[runtime].gridPathsMemo = undefined;
      if (ownPreviews) endPreviewScope();
    }
  }
  /** 面板/AI 的结构化动作菜单；不可用项保留并附原因。 */
  getActionOptions(actorId: string, { previews = true } = {}): ActionOption[] {
    return this.withReadOnlyQueries(() => buildActionOptions(this, actorId,previews));
  }

  /**
   * 武器攻击。containment: 默认仅当前行动者可用（bypass 供面板 GM 工具）。
   * 距离规则：近战需 dist ≤ 武器触及；射击读取武器的 minRange/maxRange/贴身策略。
   * 本回合移动过则射击 −2（骑射特质免疫）；冲锋需 dist≥2 且机动/冲锋特质，自动贴至目标。
   */
  attack(attackerId: string, targetId: string, opts: SmallAttackOpts = {}): AttackResolution {
    return executeAttack(this, attackerId, targetId, opts);
  }

  move(actorId: string, dir: 'advance' | 'withdraw'): void {
    return moveUnit(this, actorId, dir);
  }

  /**
   * 撤离战场：与所有存活敌人距离 ≥2 才能脱身；成功后状态 fled、移出轮转。
   * 撤离不等于溃败——小规模战斗中 fled 单位视为退出战斗（isOver 判失去战斗力）。
   */
  retreat(actorId: string, opts: { bypassTurn?: boolean } = {}): void {
    return retreat(this, actorId, opts);
  }
  /** 出手前位移（突进/闪现）：原位已能出手则不动；否则取最近的、能对目标出手的落点。 */
  skillMovePlan(actor: Combatant, ability: Combatant['abilities'][number], target: Combatant): { reason?: string; move?: { mode: MoveMode; to: number; path?: GridPath; charge: boolean } } {
    return skillMovePlan(this, actor, ability, target);
  }
  /** 出手后后撤：可走范围内离已知敌人最远（其次相邻敌人最少）的落点；拉不开距离就留在原地。指定落点时只校验可达。 */
  skillWithdrawPath(actor: Combatant, ability: Combatant['abilities'][number], effect: MoveEffect, cell?: number): { reason?: string; path?: GridPath } {
    return skillWithdrawPath(this, actor, ability, effect, cell);
  }
  /** 道具的派生行动供预览、确认框、AI 与执行共用；范围治疗按实际波及伤员计算件数。 */
  itemUse(actor: Combatant, ability: Combatant['abilities'][number], target?: Combatant): ReturnType<typeof itemUseAbility> {
    return itemUse(this, actor, ability, target);
  }
  /** 使用技能 */
  useAbility(actorId: string, abilityId: string, targetId?: string, opts: { bypassTurn?: boolean } = {}): AbilityUseResult {
    return executeAbility(this, actorId, abilityId, targetId, opts);
  }

  /**
   * 结束当前回合：结算行动者的回合末效果，推进到下一行动者；轮空即新回合。
   * 时序约定：DOT 与死亡判定在单位回合开始；状态时长/冷却/再生在其回合结束递减；
   * 被眩晕跳过的单位视作"回合已过"，同样结算开始与结束效果。
   */
  endTurn(): void { finishTurn(this); }
  chooseLooseFormation(unitId: string, choice: 'loose' | 'closed'): { ok: boolean; reason?: string } {
    const unit = this.byId(unitId);
    if (!activeTraitIds(unit).includes('loose-formation')) return { ok: false, reason: '没有可切换的散兵特质' };
    if (this[runtime].started && (!this.isTurnOf(unitId) || this.actedThisTurn.has(unitId) || this.movedThisTurn.has(unitId) || unit.looseChoiceLocked)) return { ok: false, reason: '只能在自身正常激活开始时选择一次疏散/收拢' };
    unit.looseFormationChoice = choice; if (this[runtime].started) unit.looseChoiceLocked = true; return { ok: true };
  }
  autoAction(unitId: string, intent?: UnitIntent): void {
    return runAutoAction(this, unitId, intent);
  }
  /** 面板用：本阵营记得、此刻看不见的敌军最后位置，以及近几轮的未定位来袭。 */
  enemyIntel(side: Side, known: readonly Combatant[] = this.visibleCombatants(side)): IntelView {
    if (this.isOver()) return { traces: [], clues: [] };
    return intelView(this[runtime].intel, side, this.round, new Set(known.map((u) => u.id)), (id) => this.combatants.find((u) => u.id === id)?.name);
  }
  searchedCells(side: Side): number[] { return (this[runtime].searchCoverage[side]??[]).flatMap((round,cell)=>round>0&&this.round-round<=3?[cell]:[]); }

  /** 战斗是否结束：一方无 ready 单位（濒死/死亡/溃逃/撤离均视为失去战斗力） */
  finishBattle(reason: 'ceasefire' | 'surrender'): void {
    if (this.isOver()) return;
    this.objectiveWinner = reason === 'surrender' ? 'enemy' : 'draw';
    this.finalizeCasualties();
    recordEvent(this, { round: this.round, kind: 'battle-end', text: reason === 'surrender' ? '我方投降，敌方获胜；保留实际伤亡，存活者不视为死亡或成功撤离' : '玩家停止交战，按当前伤亡结算为停战；倒地者未被补杀，未判定俘虏或敌方投降' });
  }

  finishDiplomacy(winner: Side | 'draw', text: string): void {
    this.objectiveWinner = winner; this.finalizeCasualties();
    recordEvent(this, { round: this.round, kind: 'battle-end', text });
  }

  /**
   * 战中切换致命/非致命：只改之后的倒地与减员。已阵亡、已撤离的不变，已记的可救伤兵不变；
   * 改回致命时已经濒死的单位保持濒死，此后再受伤害才会阵亡。
   */
  setNonLethal(on: boolean): void {
    if (!this[runtime].started || this.isOver()) throw new Error('只能在进行中的战斗里修改致命规则');
    if (on === this.nonLethalRule) return;
    if (!on) for (const unit of this.combatants) if (unit.status === 'dying') this.sparedIds.add(unit.id);
    this.nonLethalRule = on;
    for (const unit of this.combatants) unit.nonLethal = on;
    recordEvent(this, { round: this.round, kind: 'rule', rule: { nonLethal: on },
      text: on ? '改为非致命：此后双方生命归零只会濒死失能，编队减员算可救伤兵' : '改为致命：此后生命归零按阵亡结算，已经濒死的单位保持濒死' });
  }

  /** 兼容旧战场中尚未结清的零生命濒死状态；不重复发放击败经验。非致命阶段倒下的单位不补记。 */
  finalizeCasualties(): void {
    if (this.nonLethal || !this.isOver()) return;
    for (const unit of this.combatants) if (unit.hp <= 0 && unit.status === 'dying' && !this.sparedIds.has(unit.id) && !hasRescuableSurvivors(this, unit)) {
      unit.status = 'dead';
      settleWoundedOnDeath(unit);
      recordEvent(this, {round:this.round,kind:'death',participants:[unit.id],text:`${unit.name} 阵亡（生命归零）`});
    }
  }

  isOver(): boolean {
    if (this.objectiveWinner) return true;
    const goal = this.battlefield.objective;
    if (!goal || goal.kind === 'annihilation' || goal.kind === 'control' && !goal.attackingSide) return this.remainingSides().length <= 1;
    const sides = this.remainingSides();
    return !sides.includes('ally') || !sides.includes('enemy');
  }

  /** 胜方（未结束时为 undefined） */
  winner(): Side | 'draw' | undefined {
    if (this.objectiveWinner) return this.objectiveWinner;
    if (!this.isOver()) return undefined;
    const goal = this.battlefield.objective;
    if (!goal || goal.kind === 'annihilation' || goal.kind === 'control' && !goal.attackingSide) return this.remainingSides()[0] ?? 'draw';
    const sides = this.remainingSides(), allyReady = sides.includes('ally'), enemyReady = sides.includes('enemy');
    if (allyReady && enemyReady) return 'draw';
    if (allyReady) return 'ally';
    if (enemyReady) return 'enemy';
    return 'draw';
  }

  private remainingSides(): Side[] {
    return (['ally', 'enemy', 'neutral'] as const).filter(side => this.combatants.some(c => c.side === side && !c.ride?.stranded
      && (c.status === 'ready' || (c.status === 'routing'))));
  }

  // ---------- 快照（面板持久化战斗记录用） ----------

  /** 导出可 JSON 序列化的完整战斗状态（关闭面板后恢复战场与战报）。
   *  含种子随机状态：种子源战斗恢复后掷骰序列与快照时刻一致（审计回放）。 */
  toSnapshot(): Record<string, unknown> {
    return {
      v: 1, aiRevision: 1, allyTactic: this.allyTactic, commanderProfiles: this.commanderProfiles, nonLethal: this.nonLethal,
      ...(this.playerWeapons.size ? {playerWeapons:[...this.playerWeapons]} : {}),
      ...(this.allyAiControl.size ? { allyAiControl: [...this.allyAiControl] } : {}),
      ...(this.sparedIds.size ? { sparedIds: [...this.sparedIds] } : {}),
      battlefield: this.battlefield,
      ...(this.diplomacy.offers.length || this.diplomacy.letters?.length ? { diplomacy: this.diplomacy } : {}),
      searchCoverage: this[runtime].searchCoverage,
      intel: this[runtime].intel,
      ...(this[runtime].activationStarts.size ? { activationStarts: [...this[runtime].activationStarts] } : {}),
      commandRounds: this[runtime].commandRounds,
      ...(this[runtime].feedback ? { feedback: this[runtime].feedback.snapshot() } : {}),
      movementSpent: [...this.movementSpent], reactionSpent: [...this.reactionSpent], overwatch: [...this.overwatch],
      controlRounds: this.controlRounds, controlHold: this.controlHold, objectiveWinner: this.objectiveWinner,
      defeatedIds: [...this.defeatedIds],
      combatants: this.combatants,
      ...(this[runtime].activationPair.length && { activationPair: this[runtime].activationPair, platformActor: this[runtime].platformActor }),
      rulesId: this.rules.id,
      seed: this.seed,
      ...(this[runtime].casualtyRolls && { casualtyCursors: this[runtime].casualtyRolls.snapshot() }),
      rngState: this.rng instanceof SeededRng ? this.rng.getState() : undefined,
      round: this.round,
      turnOrder: this.turnOrder,
      turnIndex: this.turnIndex,
      log: this.log,
      xpGained: this.xpGained, xpMinimum: [...this.xpMinimum], xpInitialStrength: [...this.xpInitialStrength],
      xpByUnit: [...this.xpByUnit],
      movedThisTurn: [...this.movedThisTurn],
      actedThisTurn: [...this.actedThisTurn],
      hasteOverwatch: [...this.hasteOverwatch], hasteSpent: [...this.hasteSpent], hasteMovement: [...this.hasteMovement], hasteSelected: [...this.hasteSelected],
      fieldTags: this.fieldTags,
      reloadCd: [...this.reloadCd],
      started: this[runtime].started,
    };
  }

  /** 从快照重建战斗（回调与注册表由调用方重新挂回） */
  static fromSnapshot(
    snap: Record<string, any>,
    opts: { traitRegistry?: Map<string, Trait>; summonUnit?: (templateId: string, side: Side) => Combatant | null } = {},
  ): SmallBattle {
    requireCurrentBattle('small', snap);
    const lifeBefore = captureSavedHealth(snap.combatants);
    const rng = restoreBattleRng(snap.seed, snap.rngState);
    // 旧版塌墙只处理仍在行动的单位，遗留的伤亡/撤离平台标记会阻止整场战斗恢复。
    const combatants = (snap.combatants as Combatant[]).map(unit => {
      const structure = unit.pos === undefined ? undefined : snap.battlefield?.structures?.[unit.pos];
      return unit.elevation === 1 && !unit.airborne && snap.battlefield?.layerVersion === 1
        && structure?.top === true && structure.hp === 0 && (unit.hp <= 0 || !['ready', 'routing'].includes(unit.status))
        ? { ...unit, elevation: undefined } : unit;
    });
    const b = new SmallBattle({
      nonLethal: snap.nonLethal === true,
      battlefield: snap.battlefield,
      combatants,
      seed: snap.seed,
      rng,
      traitRegistry: opts.traitRegistry,
      summonUnit: opts.summonUnit,
      field: { tags: snap.fieldTags ?? snap.battlefield?.environment ?? [] },
    });
    b[runtime].casualtyRolls?.restore(snap.casualtyCursors);
    if (Array.isArray(snap.playerWeapons)) {
      for (const row of snap.playerWeapons) {
        if (Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string') b.playerWeapons.set(row[0],row[1]);
      }
    }
    b.allyTactic = normalizeTactic(snap.allyTactic);
    b.allyAiControl = new Map(Array.isArray(snap.allyAiControl)
      ? snap.allyAiControl.filter((e: unknown): e is [string, boolean] => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'boolean') : []);
    b.sparedIds = new Set(Array.isArray(snap.sparedIds) ? snap.sparedIds.filter((id: unknown): id is string => typeof id === 'string') : []);
    b.commanderProfiles = normalizeCommanderProfiles(snap.commanderProfiles);
    b.diplomacy = restoreDiplomacy(snap.diplomacy);
    b.round = snap.round ?? 1;
    b[runtime].searchCoverage = structuredClone(snap.searchCoverage ?? {});
    b[runtime].intel = restoreIntel(snap.intel, b.battlefield.tiles.length);
    const cell = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) < b.battlefield.tiles.length;
    b[runtime].activationStarts = new Map((Array.isArray(snap.activationStarts) ? snap.activationStarts : []).filter((entry: unknown): entry is [string, { at: number; before?: number }] => Array.isArray(entry)
      && typeof entry[0] === 'string' && !!entry[1] && cell(entry[1].at) && (entry[1].before === undefined || cell(entry[1].before))).map(([id, start]: [string, { at: number; before?: number }]) => [id, { at: start.at, ...(start.before !== undefined ? { before: start.before } : {}) }]));
    b[runtime].commandRounds = readCommandRounds(snap.commandRounds);
    b.movementSpent = new Map(snap.movementSpent ?? []); b.reactionSpent = new Set(snap.reactionSpent ?? []);
    b.overwatch = new Set(snap.overwatch ?? []); b.controlRounds = { ally: 0, enemy: 0, neutral: 0, ...snap.controlRounds };
    b.objectiveWinner = snap.objectiveWinner; b.controlHold = snap.controlHold ? { ...snap.controlHold } : undefined;
    b[runtime].controlReport = (snap.log as BattleLogEntry[] | undefined)?.filter(e => e.objective).at(-1)?.objective
      ?? (b.battlefield.objective.kind === 'control' && b.controlHold ? { cell: b.battlefield.objective.cell, side: b.controlHold.side, contested: false, progress: b.controlRounds[b.controlHold.side], required: b.battlefield.objective.rounds } : undefined);
    b.defeatedIds = new Set(snap.defeatedIds ?? []);
    b.turnOrder = snap.turnOrder ?? b.turnOrder;
    b.turnIndex = snap.turnIndex ?? 0;
    if (b[runtime].hasPlatforms && snap.started) {
      b.platforms.restore();
      const pair = snap.activationPair;
      if (Array.isArray(pair) && pair.length === 2 && pair[0] === b.turnOrder[b.turnIndex] && pair[0] !== pair[1]
        && b.combatants.some(u => u.id === pair[0]) && b.combatants.some(u => u.id === pair[1] && u.platform)) {
        b[runtime].activationPair = [...pair];
        if (pair.includes(snap.platformActor) && b.byId(snap.platformActor).status === 'ready') b[runtime].platformActor = snap.platformActor;
      }
    }
    b.log = [...(snap.log ?? [])];
    if (snap.aiRevision === undefined) b.log.push({ round: b.round, kind: 'rule', text: 'AI 已更新（修订 1）：工事中失联会继续搜索，推定敌人只用看见时的情报，会战攻击会避开已被确定击倒的目标' });
    reportHealthAdjustments(b.combatants, b.round, lifeBefore, entry => recordEvent(b, entry));
    b.xpMinimum = new Map([...initialXpStrength(b.combatants, true), ...(snap.xpMinimum ?? [])]);
    b.xpInitialStrength = new Map(snap.xpInitialStrength ?? []);
    if(!snap.xpMinimum)for(const id of b.defeatedIds)b.xpMinimum.set(id,0);
    b.xpGained = snap.xpGained ?? 0;
    b.xpByUnit = new Map(snap.xpByUnit ?? []);
    b.movedThisTurn = new Set(snap.movedThisTurn ?? []);
    b.actedThisTurn = new Set(snap.actedThisTurn ?? []);
    b.hasteOverwatch = new Map(snap.hasteOverwatch ?? []);
    b.hasteSpent = new Map(snap.hasteSpent ?? []); b.hasteMovement = new Map(snap.hasteMovement ?? []); b.hasteSelected = new Set(snap.hasteSelected ?? []);
    if ([...b.hasteSpent].some(([id, round]) => !b.combatants.some(u => u.id === id) || !Number.isInteger(round) || round < 1 || round > b.round) || [...b.hasteMovement].some(([id, amount]) => !b.combatants.some(u => u.id === id) || !Number.isFinite(amount) || !progression(b.rules) && !Number.isInteger(amount) || amount < 0 || amount > (progression(b.rules) ? 5 + GEAR_G[9] : 5))) throw Error('加速动作记录损坏');
    if ([...b.hasteSelected].some(id => !b.combatants.some(u => u.id === id)) || [...b.hasteOverwatch].some(([id, scale]) => !b.combatants.some(u => u.id === id) || !Number.isFinite(scale) || scale < 0 || scale > 1)) throw Error('加速动作记录损坏');
    b.reloadCd = new Map(snap.reloadCd ?? []);
    b[runtime].started = !!snap.started;
    if (b[runtime].started) for (const unit of b.combatants) { const text = grantEntryWornBarrier(unit, b.rules); if(text)recordEvent(b, {round:b.round,kind:'condition',participants:[unit.id],text}); }
    b.finalizeCasualties();
    if (b[runtime].started) {
      b[runtime].feedback = new BattleFeedback(b.round, feedbackUnits(b), snap.feedback);
      if (!b[runtime].feedback.snapshot().activation) beginFeedbackActivation(b);
    }
    return b;
  }
}
