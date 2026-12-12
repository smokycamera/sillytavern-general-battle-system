import { type WeaponMode, isVolleyMode, optionWeaponMode } from '../../engine/src/equipment-batches.js';
import type { SmallBattle } from '../../engine/src/index.js';
import { type FormationQueryCache, type FormationView, formationSelection } from './formation-orders.js';
import type { PanelState } from './panel-state.js';
import type { TacticalView } from './tactical-view.js';

interface BattleControls {
  tacticalView: TacticalView;
  formationView: FormationView;
  formationQueries: FormationQueryCache;
  autoSmall(battle: SmallBattle): Promise<void>;
  massAutoCommand(): boolean;
  resolveMassRound(round: number, seed?: string): Promise<void>;
  toast(message: string): void;
}

/** 按钮只提交动作。保存、自动推进和重绘仍由面板统一处理。 */
export function battleActions(panel: PanelState, controls: BattleControls): Record<string, (el: HTMLElement) => void | Promise<void>> {
  const { state, currentBattle } = panel;
  const { tacticalView, formationView, formationQueries, autoSmall, massAutoCommand, resolveMassRound, toast } = controls;

  function previewActor(el: HTMLElement, allyOnly = false) {
    const battle = state.small, id = el.dataset.actor;
    if (!battle || !id || id !== battle.active?.id || allyOnly && battle.active.side !== 'ally') {
      throw Error('行动者已变化，请重新预览');
    }
    return { battle, id };
  }

  const endTurn = () => state.small!.endTurn();
  return {
    'grid-structure': (el) => {
      const { battle: b, id } = previewActor(el, true);
      b.attackStructure(id, Number(el.dataset.cell), el.dataset.mode ?? 'primary');
    },
    'grid-gate': (el) => {
      const { battle: b, id } = previewActor(el, true);
      b.toggleGate(id, Number(el.dataset.cell));
    },
    'grid-climb': (el) => {
      const { battle: b, id } = previewActor(el, true);
      b.climb(id, Number(el.dataset.cell));
      tacticalView.cell = undefined;
    },
    'small-platform': (el) => {
      const b = state.small, actor = b?.active, kind = el.dataset.kind;
      if (!b || !actor || actor.side !== 'ally' || actor.id !== el.dataset.actor || !['leave','select','board','merge'].includes(kind ?? '')) throw Error('骑乘行动者已变化');
      const count = el.parentElement?.querySelector<HTMLInputElement>('input[data-ride-count]');
      b.platforms.act(actor,kind as 'leave'|'select'|'board'|'merge',el.dataset.id!, count ? count.valueAsNumber : undefined);
      tacticalView.selectedId = b.active?.id; tacticalView.targetId = undefined;
      tacticalView.cell = undefined; tacticalView.mode = 'move';
    },
    'grid-flight': (el) => {
      const { battle: b, id: actorId } = previewActor(el);
      b.changeFlight(actorId, el.dataset.airborne === 'true');
    },
    'grid-move': (el) => {
      const { battle: b, id: actorId } = previewActor(el);
      b.moveTo(actorId, tacticalView.cell!); tacticalView.cell = undefined;
    },
    'grid-execute': (el) => {
      const { battle: b, id: actorId } = previewActor(el);
      const mode = el.dataset.mode!; const target = el.dataset.target!;
      if (mode === 'flight:takeoff' || mode === 'flight:land') { b.changeFlight(actorId,mode === 'flight:takeoff'); tacticalView.mode='move'; }
      else if (mode === 'retreat') { b.retreat(actorId); tacticalView.mode='move'; }
      else if (mode === 'weapon' || mode === 'weapon:sidearm' || mode.startsWith('batch:') || isVolleyMode(mode)) b.playerWeaponAttack(actorId,target,optionWeaponMode(mode));
      else if (mode === 'charge') b.attack(actorId, target, { charge: true });
      else {
        const abilityId = mode.startsWith('ability:') ? mode.slice(8) : mode;
        const result = b.useAbility(actorId, abilityId, target);
        if (!result.ok) throw new Error(result.reason ?? '技能不可用');
      }
      tacticalView.cell = undefined;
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
    'grid-endturn': endTurn,
    'grid-mobile-endturn': endTurn,
    'grid-auto': () => autoSmall(state.small!),
    'formation-issue': (el) => {
      const b = state.mass!;
      if (massAutoCommand()) throw Error('当前由系统指挥，不能手动改令');
      const selected = formationSelection(b, formationView, state.orderDraft, formationQueries);
      if (!selected.order || !selected.actor || selected.actor.id !== el.dataset.unit) throw Error('所选编队已经变化');
      const result = b.replaceOrders([{ ...selected.order, automatic: false }], Number(el.dataset.round));
      if (!result.ok) throw Error(result.reason);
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
    'mass-resolve': async (el) => { const b = state.mass!; (await resolveMassRound(Number(el.dataset.round ?? b.round), el.dataset.seed)); },
  };
}
