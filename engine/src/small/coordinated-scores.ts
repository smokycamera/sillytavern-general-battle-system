import type { Combatant } from '../types.js';
import type { CommanderProfile } from '../commander-profile.js';
import { commandQuality, commandScores, commandScale, COMMAND_KNOBS, COMMAND_STYLES, styleActive } from '../command-v2.js';
import { killProbability } from '../fire-budget.js';
import { memberHealth } from '../member-health.js';
import { applySkillCondition } from '../skill-effects.js';
import { smallCommandFeatures, type SmallCommandContext } from './command-features.js';
import { describePlan, type GridPlan } from './plan-choice.js';

interface FollowUp { value: number; damage: number; condition: number }
type Preview = (ally: Combatant, target: Combatant) => FollowUp | undefined;
interface Coordination {
  unit: Combatant;
  foes: Combatant[];
  pending: Combatant[];
  profile: CommanderProfile;
  quality: ReturnType<typeof commandQuality>;
  turnKey: string;
  layered: boolean;
  preview: Preview;
  context: () => SmallCommandContext;
  trace?: (event: object) => void;
}

/** 只在同一次决策内复用后续攻击预览。预算耗尽的结果也要缓存，不能重新掷算。 */
function followUps(preview: Preview) {
  const cache = new Map<string, FollowUp | undefined>();
  return (ally: Combatant, target: Combatant, control?: GridPlan['control']) => {
    const suffix = control ? ':' + JSON.stringify([control.conditions.map(c => [c.id, c.dur, c.potency, c.magnitude]), control.cell]) : '';
    const key = ally.id + '>' + target.id + suffix;
    if (cache.has(key)) return cache.get(key);
    if (control) {
      target = { ...target, conditions: target.conditions.map(c => ({ ...c })), pos: control.cell ?? target.pos };
      for (const condition of control.conditions) applySkillCondition(target, condition);
    }
    const result = preview(ally, target);
    cache.set(key, result);
    return result;
  };
}

function compareNextTurn(plans: GridPlan[], scores: number[], ally: Combatant, foes: Combatant[], follow: Preview) {
  const scale = commandScale(plans.map(plan => plan.score));
  const order = plans.map((_, i) => i).sort((a, b) => scores[b]! - scores[a]!);
  const top = order.filter(i => scores[i]! >= scores[order[0]!]! - COMMAND_KNOBS.masterCompare * scale).slice(0, 3);
  const options = new Map(foes.map(target => [target.id, follow(ally, target)]));
  if (top.length < 2 || ![...options.values()].every(Boolean)) return;
  const best = (except?: string) => Math.max(0, ...foes.filter(t => t.id !== except).map(t => options.get(t.id)!.value));
  for (const index of top) {
    const plan = plans[index]!;
    const target = plan.offensive && plan.preview ? foes.find(f => f.id === plan.targetId) : undefined;
    if (!target) { scores[index] = scores[index]! + best(); continue; }
    const kill = killProbability([plan.preview!], memberHealth(target));
    const next = options.get(target.id)!;
    const remaining = Math.max(0, memberHealth(target) - plan.preview!.expectedDamage);
    scores[index] = scores[index]! + Math.max(best(target.id), (1 - kill) * (Math.min(remaining, next.damage) + next.condition));
  }
}

/** 各方案用同一份可见战况评分，不能在预览时推进回合或修改目标。 */
export function coordinatedScores(plans: GridPlan[], input: Coordination): number[] {
  const { unit, foes, pending, profile, quality, layered } = input;
  const follow = followUps(input.preview);
  if (quality.cooperation) for (const plan of plans) {
    if (!plan.control) continue;
    const target = foes.find(f => f.id === plan.targetId);
    if (!target) continue;
    const ally = pending.find(a => (follow(a, target)?.value ?? 0) > 0);
    if (!ally) continue;
    const after = follow(ally, target, plan.control);
    if (after) plan.score += quality.cooperation * plan.control.p * (after.value - follow(ally, target)!.value);
  }

  const features = styleActive(profile.style) ? styleFeatures(input.context(), profile) : undefined;
  const scores = commandScores(plans.map(plan => {
    const option = describePlan(plan, unit, layered);
    if (!features) return option;
    const target = plan.targetId ? foes.find(f => f.id === plan.targetId) : undefined;
    return { ...option, features: features({
      cells: plan.landing === undefined ? plan.path.cells : [...plan.path.cells, plan.landing],
      landing: plan.landing ?? plan.path.cells.at(-1)!,
      attack: option.attack, ranged: option.ranged, breach: !!option.breach,
      stay: plan.kind === 'hold' || plan.kind === 'brace' || plan.kind === 'overwatch',
      target, killChance: target && plan.preview ? killProbability([plan.preview], memberHealth(target)) : 0,
    }) };
  }), profile, input.turnKey, input.trace);
  if (quality.compare && pending.length) compareNextTurn(plans, scores, pending[0]!, foes, follow);
  return scores;
}

function styleFeatures(context: SmallCommandContext, profile: CommanderProfile) {
  const exposure = COMMAND_STYLES[profile.style].exposure;
  const incoming = new Map<number, number>();
  return smallCommandFeatures({ ...context, incomingAt: cell => {
    if (exposure !== 'mid' && exposure !== 'low') return 0;
    if (!incoming.has(cell)) incoming.set(cell, context.incomingAt(cell));
    return incoming.get(cell)!;
  } });
}
