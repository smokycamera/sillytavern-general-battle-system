import { isAirborne } from './aerial.js';
import { armsStatusLabels } from './arms.js';
import { ConditionRegistry } from './conditions.js';
import { traitSourceActive } from './trait-sources.js';
import type { Combatant } from './types.js';

export function feedbackResourceName(unit: Combatant, key: string): string {
  if (key === 'SP') return '战技点';
  if (key === 'reserve') return '预备兵力';
  if (key.startsWith('item:')) return unit.abilities.find(a => a.cost?.resource === key)?.name ?? '消耗品次数';
  return '资源';
}

export function feedbackEffects(unit: Combatant, conditions: ConditionRegistry, extra?: string): string[] {
  const labels = new Set<string>();
  for (const effect of unit.conditions) {
    if (effect.dur > 0) labels.add(conditions.get(effect.id)?.name ?? '持续效果');
  }
  for (const source of unit.traitSources ?? []) {
    if (traitSourceActive(unit, source)) labels.add(source.name);
  }
  if (unit.suppression) labels.add('受压制');
  if (unit.tacticalPose) labels.add('固守');
  for (const status of armsStatusLabels(unit)) labels.add(status);
  if (isAirborne(unit)) labels.add('空中');
  if (extra) labels.add(extra);
  return [...labels].sort();
}
