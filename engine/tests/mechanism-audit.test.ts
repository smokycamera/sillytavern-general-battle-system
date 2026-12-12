import { describe, expect, it } from 'vitest';
import { generateUnit, traitRegistry, formationNode, type Combatant } from '../src/index.js';
import { prepareMassRoster } from '../../panel/src/battle-setup.js';
const registry = traitRegistry();
function make(id: string, side: 'ally' | 'enemy', skill = 'bp-arcane-bolt'): Combatant {
  const u = generateUnit({ rulesVersion: 'v2', name: id, side, scale: 'company', hpMax: 100, level: 5, weaponClass: 'rifle',
    weaponLevel: 5, armorTier: 0, traits: [], abilityBlueprints: [skill] }, { seed: id, noVariance: true, registry }).unit;
  u.id = id; return u;
}

describe('全机制审计发现的衔接问题', () => {
  it('会战按实物武器安排远程后排，明确的前线部署仍保留', () => {
    const gunner = make('a', 'ally'); expect(gunner.archetype).toBe('infantry');
    expect(formationNode(prepareMassRoster([gunner])[0]!).rank).toBe('rear');
    gunner.tags.push('zone:中军', 'rank:front');
    expect(formationNode(prepareMassRoster([gunner])[0]!).rank).toBe('front');
  });
});
