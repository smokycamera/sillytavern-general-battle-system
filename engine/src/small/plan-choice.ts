import type { ActiveCondition, Combatant } from '../types.js';
import type { CommandChoice } from '../commander-profile.js';
import type { TacticalPreference } from '../tactical-preference.js';
import { weaponForMode, type WeaponMode } from '../equipment-batches.js';
import { isAirborne } from '../aerial.js';
import { isRangedWeapon } from '../loadout.js';
import { hasSkillMovement, movementOnlySkill } from '../skill-movement.js';
import type { BattlefieldSpec, GridPath } from './spatial.js';

/** A possible action, including the route to take before doing it. */
export interface GridPlan {
  kind: 'structure' | 'gate' | 'climb' | 'weapon' | 'charge' | 'ability' | 'brace' | 'overwatch' |
    'hold' | 'land' | 'reload' | 'haste-move' | 'haste-flight';
  score: number;
  path: GridPath;
  offensive?: boolean;
  selfDefenseScore?: number;
  targetId?: string;
  abilityId?: string;
  weaponMode?: 'auto' | WeaponMode;
  cell?: number;
  structureMode?: string;
  landing?: number;
  preview?: { expectedDamage: number; variance?: number };
  control?: { p: number; conditions: ActiveCondition[]; cell?: number };
}

/** Preserve the original decision key, including the shorter key used on older maps. */
export function describePlan(plan: GridPlan, unit: Combatant, layered: boolean): CommandChoice {
  const { kind, path, targetId, abilityId, weaponMode, structureMode } = plan;
  const key = [kind, path.cells, targetId, abilityId, weaponMode];
  const ability = kind === 'ability' ? unit.abilities.find(a => a.id === abilityId) : undefined;
  let ranged = false;
  if (kind === 'structure') {
    ranged = structureMode?.startsWith('ability:')
      ? unit.abilities.find(a => a.id === structureMode.slice(8))?.delivery !== 'melee'
      : isRangedWeapon(weaponForMode(unit, structureMode as WeaponMode));
  } else if (kind === 'weapon') {
    ranged = weaponMode === 'volley:ranged' || weaponMode === 'volley:all'
      || isRangedWeapon(weaponForMode(unit, weaponMode as WeaponMode));
  } else if (ability) {
    ranged = !movementOnlySkill(ability) && (ability.range?.max ?? 0) > 1;
  }
  return {
    key: JSON.stringify(layered ? [...key, plan.cell, structureMode] : key),
    score: plan.score, attack: !!plan.offensive, breach: kind === 'structure', ranged,
    move: path.cost > 0 || !!ability && hasSkillMovement(ability),
    defend: kind === 'brace' || kind === 'hold' || kind === 'overwatch' ||
      !!ability?.effects.some(e => e.op === 'barrier' || e.op === 'heal' ||
        e.op === 'dispel' && e.polarity === 'negative' ||
        e.op === 'condition' && ['blessed', 'encouraged'].includes(e.conditionId)),
  };
}

interface PlanSelection {
  unit: Combatant;
  objective: BattlefieldSpec['objective'];
  tactic: TacticalPreference;
  acted: boolean;
  defendsEscape: boolean;
  focusId?: string;
  score: (candidates: GridPlan[]) => number[];
}

/** 先按命令筛选，再由指挥官评分。完成护送优先，同分保留原来的代价、目标、生成顺序。 */
export function chooseGridPlan(plans: GridPlan[], options: PlanSelection) {
  const { unit, objective, tactic, acted, defendsEscape, focusId, score } = options;
  const escort = objective.kind === 'escape' && objective.unitId === unit.id;
  const preferOffense = !acted && tactic !== 'defensive' && plans.some(plan => plan.offensive);
  for (const plan of plans) {
    if (preferOffense) plan.score -= plan.selfDefenseScore ?? 0;
    if (tactic === 'aggressive') {
      if (plan.kind === 'charge') plan.score += 3;
      if (plan.kind === 'weapon') plan.score += 1.5;
    }
  }

  const eligible = tactic === 'defensive' && !escort ? plans.filter(plan => plan.path.cost === 0) : plans;
  const atExit = (plan: GridPlan) => plan.path.cells.at(-1) === objective.cell;
  const anchored = defendsEscape && unit.pos === objective.cell ? eligible.filter(atExit) : [];
  const focused = focusId ? eligible.filter(plan => plan.offensive && plan.targetId === focusId) : [];
  const candidates = focused.length ? focused : anchored.length ? anchored : eligible.length ? eligible : plans;
  const scores = score(candidates);
  const ranked = new Map(candidates.map((plan, i) => [plan, scores[i]!]));
  const completesEscort = (plan: GridPlan) => escort && atExit(plan) && (!isAirborne(unit) || plan.kind === 'land');
  const best = candidates.sort((a, b) => Number(completesEscort(b)) - Number(completesEscort(a))
    || ranked.get(b)! - ranked.get(a)! || a.path.cost - b.path.cost || (a.targetId ?? '').localeCompare(b.targetId ?? ''))[0];
  return { best, eligible, ranked };
}
