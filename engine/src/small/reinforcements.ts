import { weaponReloadKey } from '../loadout.js';
import type { Combatant } from '../types.js';
import type { SmallBattle } from './battle.js';
import { combinePersonnel } from './transport-groups.js';

export function combineGroups(battle: SmallBattle, actor: Combatant, target: Combatant): void {
  // Preserve the archive card and its equipment when it is one of the two groups.
  const keep = target.transportOrigin ? actor : target;
  const part = keep === actor ? target : actor;
  const before = keep.hp, incoming = part.hp, cell = target.pos;
  const minimum = (battle.xpMinimum.get(keep.id) ?? before) + (battle.xpMinimum.get(part.id) ?? incoming);
  combinePersonnel(keep,part);
  battle.notePersonnelTransfer(keep.id,incoming);
  keep.pos = cell;
  const credit = battle.xpByUnit.get(part.id);
  if (credit) {
    const owner = keep.transportOrigin ?? keep.id;
    battle.xpByUnit.set(owner,(battle.xpByUnit.get(owner) ?? 0)+credit);
    battle.xpByUnit.delete(part.id);
  }
  keep.fatigue = Math.max(keep.fatigue,part.fatigue);
  keep.suppression = Math.max(keep.suppression ?? 0,part.suppression ?? 0);
  if (keep.morale !== undefined && part.morale !== undefined) keep.morale = Math.round((keep.morale*before + part.morale*incoming) / keep.hp);
  for (const condition of part.conditions) {
    const current = keep.conditions.find(c => c.id === condition.id && c.sourceId === condition.sourceId && c.effectSourceId === condition.effectSourceId);
    if (!current) keep.conditions.push({...condition});
    else {
      current.dur = Math.max(current.dur,condition.dur);
      if (current.affectedMembers !== undefined && condition.affectedMembers !== undefined)
        current.affectedMembers = Math.min(keep.hp,current.affectedMembers + condition.affectedMembers);
    }
  }
  if (part.battleZones?.length) (keep.battleZones ??= []).push(...part.battleZones.map(z => ({...z,ownerId:keep.id})));
  for (const unit of battle.combatants) {
    for (const condition of unit.conditions) if (condition.sourceId === part.id) condition.sourceId = keep.id;
    for (const zone of unit.battleZones ?? []) if (zone.affected.includes(part.id))
      zone.affected = [...new Set(zone.affected.map(id => id === part.id ? keep.id : id))];
  }
  for (const slot of ['weapon','sidearm'] as const) {
    const key = weaponReloadKey(keep,keep[slot]), from = weaponReloadKey(part,part[slot]);
    const cooldown = Math.max(battle.reloadCd.get(key) ?? 0,battle.reloadCd.get(from) ?? 0);
    if (cooldown) battle.reloadCd.set(key,cooldown);
  }
  battle.xpMinimum.set(keep.id,minimum);
  // Retain the retired ID so future detachments cannot reuse it in the battle history.
  battle.xpMinimum.set(part.id,0);
  battle.logTransport(keep,'与'+part.name+'合并，'+before+'人＋'+incoming+'人，共'+keep.hp+'人',part);
  battle.combatants.splice(battle.combatants.indexOf(part),1);
  // Both slots are spent this round; the combined card occupies the current slot.
  const beforeSlot = battle.turnOrder.slice(0,battle.turnIndex).filter(id => id !== keep.id && id !== part.id);
  const afterSlot = battle.turnOrder.slice(battle.turnIndex+1).filter(id => id !== keep.id && id !== part.id);
  battle.turnIndex = beforeSlot.length;
  battle.turnOrder = [...beforeSlot,keep.id,...afterSlot];
  battle.actedThisTurn.add(keep.id);
  battle.reactionSpent.add(keep.id);
  battle.overwatch.delete(keep.id);
}
