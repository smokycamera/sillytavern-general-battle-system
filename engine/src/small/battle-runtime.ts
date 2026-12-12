import type { BattleFeedback } from '../battle-feedback.js';
import type { CommandRound } from '../command-v2.js';
import type { IntelBook } from '../intel.js';
import type { BattleLogEntry, Combatant, ConditionDef, Side } from '../types.js';
import type { SmallBattle } from './battle.js';
import type { CasualtyRolls } from './casualty-rolls.js';
import { type GridPath, movementQuery, reachableGridPaths } from './spatial.js';
import type { UnitIntent } from './team-tactics.js';

/** 同一场战斗的内部状态。只通过 toSnapshot 保存需要续战的字段。 */
export const runtime = Symbol('SmallBattle');

export class SmallBattleRuntime {
  /** 阵营共享的近距离搜查记录；只由实际可见的己方位置更新。 */
  searchCoverage: Partial<Record<Side, number[]>> = {};
  /** 阵营共享敌情记忆：最后目击与未定位来袭线索，只由各阵营当时的实际观测写入。 */
  intel: IntelBook = {};
  /** 每个单位本次与上一次激活开始时所在格；AI 据此识别“走回上次出发的格子”。 */
  activationStarts = new Map<string, { at: number; before?: number }>();
  /** V19 §1 本轮与上一轮的指挥记录：攻击过的目标、来袭者、回合开始时的位置。 */
  commandRounds: CommandRound[] = [];
  /** 仅在同步只读菜单查询或自动行动选择期间存在；执行前释放。 */
  observationMemo?: Map<Combatant['side'], Combatant[]>;
  /** Routes belong to one read-only query/decision, keyed by actor and movement budget. */
  gridPathsMemo?: WeakMap<Combatant, Map<number, { paths: GridPath[]; byCell: Map<number, GridPath> }>>;
  controlReport?: BattleLogEntry['objective'];
  hasPlatforms = false;
  explosiveLoss = new WeakSet<Combatant>();
  platformActor?: string;
  activationPair: string[] = [];
  casualtyRolls?: CasualtyRolls;
  started = false;
  feedback?: BattleFeedback;
  flightCauses = new Map<string, string>();
  controlledExecution = new Set<string>();
  actionIntent?: UnitIntent;
  intentActive = false;
  intentUseDone = false;
}

export function exposedUnits(battle: SmallBattle): Combatant[] { return battle[runtime].hasPlatforms ? battle.combatants.filter(u => !battle.platforms.sheltered(u) && !u.ride?.stranded) : battle.combatants; }

export function gridPaths(battle: SmallBattle, actor: Combatant, budget: number): { paths: GridPath[]; byCell: Map<number, GridPath> } {
  let budgets = battle[runtime].gridPathsMemo?.get(actor), entry = budgets?.get(budget);
  if (!entry) {
    const field = battle.battlefield, known = battle.visibleCombatants(actor.side);
    const mover = battle.platforms.mover(actor);
    const query = movementQuery(field,known,mover,battle.fieldTags);
    const paths = reachableGridPaths(field, mover.pos!, budget, query.allowed, query.cost, mover);
    entry = { paths, byCell: new Map(paths.map(p => [p.cells.at(-1)!, p])) };
    if (battle[runtime].gridPathsMemo) {
      if (!budgets) { budgets = new Map(); battle[runtime].gridPathsMemo.set(actor, budgets); }
      budgets.set(budget, entry);
    }
  }
  return entry;
}

export function conditionMap(battle: SmallBattle): Map<string, ConditionDef> {
  return battle.conditions.copyDefinitions();
}

/** 便捷工厂：从模板批量造 Combatant（面板/测试用） */
export function makeCombatant(partial: Partial<Combatant> & Pick<Combatant, 'id' | 'name' | 'side'>): Combatant {
  const base: Combatant['base'] = { atk: 3, def: 12, spd: 2, hpMax: 20, ...(partial.base ?? {}) };
  const { base: _b, hp: _h, ...rest } = partial;
  return {
    scale: 'hero',
    level: 1,
    tags: [],
    base,
    hp: partial.hp ?? base.hpMax,
    conditions: [],
    abilities: [],
    abilityState: [],
    resources: {},
    traits: [],
    engagedWith: [],
    status: 'ready',
    fatigue: 0,
    ...rest,
  };
}
