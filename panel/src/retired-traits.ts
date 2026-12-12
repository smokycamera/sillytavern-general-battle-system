import type { Combatant } from '../../engine/src/types.js';
import type { NarrativeSave } from './narrative-state.js';

// Retired stat bonuses already included in a saved base stay there. Never grant
// experience, heal a unit, or regenerate its gear when importing the archive.
const retired = new Set(['elite', 'veteran', 'fast', 'anti-mobile', 'armor-piercing-shot']);
export function currentTraits(ids: string[]): string[] {
  if (!Array.isArray(ids) || !ids.some(id => retired.has(id))) return ids;
  return [...new Set(ids.flatMap(id => id === 'anti-mobile' ? ['pike-wall']
    : id === 'armor-piercing-shot' ? ['ap-weapon'] : retired.has(id) ? [] : [id]))];
}

/** Only mutate the migration preview. Reports and their frozen openings are historical records. */
export function migrateRetiredTraits(save: NarrativeSave): number {
  const changed = new Set<string>();
  function migrate(unit: Combatant | undefined) {
    if (!unit || typeof unit !== 'object') return;
    const traits = currentTraits(unit.traits);
    if (traits !== unit.traits) {
      changed.add(unit.id);
      const baked = unit.bakedTraitStats;
      if (baked) {
        const bonus = (unit.traits.includes('elite') ? 2 : 0) + (unit.traits.includes('veteran') ? 1 : 0);
        if (baked.atk !== undefined) baked.atk -= bonus;
        if (baked.def !== undefined) baked.def -= bonus;
        if (baked.spd !== undefined && unit.traits.includes('fast')) baked.spd -= 3;
        if (baked.morale !== undefined && unit.scale !== 'hero' && unit.traits.includes('veteran')) baked.morale -= 10;
      }
      unit.traits = traits;
      if (unit.genAudit?.input) unit.genAudit.input.traits = currentTraits(unit.genAudit.input.traits);
    }
    if (Array.isArray(unit.traitSources)) unit.traitSources = unit.traitSources.filter(source => {
      if (!source || !Array.isArray(source.traitIds)) return true;
      const ids = currentTraits(source.traitIds);
      if (ids === source.traitIds) return true;
      changed.add(unit.id);
      source.traitIds = ids;
      return ids.length || source.conditionIds?.length || source.barrier || source.roundEndEffects?.length;
    });
  }
  if (Array.isArray(save.storage)) for (const record of save.storage) {
    if (!record || typeof record !== 'object') continue;
    const ids = currentTraits(record.traits);
    if (ids !== record.traits) { record.traits = ids; changed.add(record.id); }
    migrate(record.snapshot);
  }
  if (Array.isArray(save.roster)) save.roster.forEach(migrate);
  const combatants = save.battle?.snap?.combatants;
  if (Array.isArray(combatants)) combatants.forEach(migrate);
  return changed.size;
}
