import { displayNumber } from '../../engine/src/display-number.js';
import type { Category, Combatant } from '../../engine/src/index.js';
import { randomId } from '../../host/src/browser-compat.js';
import type { PanelRuntime } from './panel-runtime.js';
import type { PanelState, RosterUnit } from './panel-state.js';
import { type UnitDraft, buildUnit, editUnitBuild, newUnitDraft, unitDraftFromRecord } from './unit-builder.js';
import { captureUnitDraft } from './unit-form.js';
import { type UnitRecord, blueprintIdForCategory, deployUnitRecord, editUnitRecord, unitRecordFromCombatant } from './unit-state.js';
import type { UnitTemplateEditor } from './unit-template-editor.js';

export function createRosterEditor(panel: PanelState, runtime: Pick<PanelRuntime, 'adapter' | 'controller'>,
  templates: UnitTemplateEditor | undefined, persist: () => Promise<boolean>, toast: (text: string) => void) {
  const { state, reg, currentBattle, visibleUnitRecord, requireArchiveWritable, materializeStorageUnit, autoScaleMode } = panel;
  const { adapter, controller } = runtime;
  let builderEditDraft: UnitDraft | undefined;
  let builderSeed = randomId();
  let builderPreview: { namespace?: string; context: string; factRevision: number; signature: string; unit: Combatant; record?: UnitRecord; previousRevision?: number } | undefined;

  function replaceDraft(draft: UnitDraft): void {
    state.form = draft;
    builderPreview = undefined;
    builderSeed = randomId();
  }

  function reset(): void {
    state.editingUnit = null;
    state.editingDraft = undefined;
    builderEditDraft = undefined;
    replaceDraft(newUnitDraft());
    templates?.reset();
  }

  function toggleDetail(key: string): void {
    if (state.expandedUnits.has(key)) state.expandedUnits.delete(key);
    else state.expandedUnits.add(key);
  }

  function captureForm(): void {
    state.form = captureUnitDraft('gen', state.form);
    if (builderEditDraft) builderEditDraft = captureUnitDraft('edit', builderEditDraft, { managed: state.editingDraft?.equipmentManaged });
  }

  function deployStorageRecord(r: RosterUnit): boolean {
    requireArchiveWritable();
    const added = !state.roster.some((u) => u.id === r.id);
    state.roster = deployUnitRecord(state.storage, state.roster, r.id, reg);
    state.mode = autoScaleMode();
    return added;
  }

  function val(sel: string): string {
    const el = document.querySelector(`[data-role="${sel}"]`) as HTMLInputElement | HTMLSelectElement | null;
    return el?.value ?? '';
  }

  async function commitBuilder(): Promise<void> {
    if (controller.migrationReview()) throw Error('请先核对迁移预览，当前不能保存新档案');
    requireArchiveWritable(); captureForm();
    const preview = builderPreview, draft = preview?.record ? builderEditDraft : state.form;
    if (!preview || preview.namespace !== adapter.namespace() || preview.context !== controller.inventoryContext() || preview.factRevision !== state.factRevision || !draft || preview.signature !== JSON.stringify(draft)) throw Error('配置已变，请重新预览');
    if (preview.record) {
      const current = state.storage.find((r) => r.id === preview.record!.id);
      if (!current || current.revision !== preview.previousRevision) throw Error('档案已更新，请重新预览');
      state.storage = state.storage.map((r) => r.id === current.id ? structuredClone(preview.record!) : r);
      state.roster = state.roster.map((u) => u.id === current.id ? materializeStorageUnit(preview.record!) : u);
    } else {
      if (state.storage.some((r) => r.id === preview.unit.id)) throw Error('此单位已加入，不重复创建');
      const unit = structuredClone(preview.unit);
      state.storage = [...state.storage, unitRecordFromCombatant(unit)]; state.roster = [...state.roster, unit];
      if (unit.side === 'ally') state.commanderId ??= unit.id;
      state.mode = autoScaleMode();
    }
    if (!(await persist())) { throw Error('尚未保存，编辑草稿保留，请重新预览后重试'); }
    const edited = !!preview.record; builderPreview = undefined;
    if (edited) { builderEditDraft = undefined; state.editingUnit = null; state.editingDraft = undefined; }
    if (!edited) { state.genOpen = false; replaceDraft(newUnitDraft()); templates?.reset(); }
    toast(edited ? '档案修改已保存' : '已加入队伍');
  }

  const actions: Record<string, (el: HTMLElement) => void | Promise<void>> = {
    'gen-toggle': () => {
      state.genOpen = !state.genOpen;
    },
    'unit-detail': el => toggleDetail(el.dataset.id!),
    'role-detail': el => toggleDetail(`role:${el.dataset.id!}`),
    'builder-confirm': commitBuilder,
    'manage-toggle': () => {
      state.manageOpen = !state.manageOpen;
      if (!state.manageOpen && !builderEditDraft) state.editingUnit = null;
    },
    'manage-cancel-edit': () => {
      builderEditDraft = undefined; builderPreview = undefined;
      state.editingUnit = null;
      state.editingDraft = undefined;
    },
    'storage-edit': (el) => {
      requireArchiveWritable();
      const record = state.storage.find((r) => r.id === el.dataset.id);
      if (!record) throw new Error('档案不存在');
      state.editingUnit = el.dataset.id!;
      state.editingDraft = structuredClone(record);
      builderEditDraft = record.snapshot?.rulesVersion === 'v2' ? unitDraftFromRecord(record) : undefined; builderPreview = undefined;
    },
    'storage-save': async (el) => {
      requireArchiveWritable();
      const id = el.dataset.id!;
      const storageIndex = state.storage.findIndex((x) => x.id === id);
      const previous = state.storage[storageIndex];
      if (!previous) throw new Error('档案库条目不存在');
      const r = structuredClone(state.editingDraft ?? previous);
      if (r.revision !== previous.revision) throw new Error('编辑期间档案已更新，请重新打开编辑');
      r.name = val('s-name0')?.trim() || r.name;
      const arch = val('s-arch');
      if (arch === 'infantry' || arch === 'ranged' || arch === 'mobile') r.archetype = arch;
      const lv = parseInt(val('s-level'), 10);
      if (Number.isFinite(lv)) r.level = Math.max(1, Math.min(10, lv));
      const sc = val('s-scale');
      if (sc === 'hero' || sc === 'mook' || sc === 'company') r.scale = sc;
      const atk = parseInt(val('s-atk'), 10);
      if (Number.isFinite(atk)) r.base.atk = atk;
      const def = parseInt(val('s-def'), 10);
      if (Number.isFinite(def)) r.base.def = def;
      const spd = parseInt(val('s-spd'), 10);
      if (Number.isFinite(spd)) r.base.spd = spd;
      const hp = parseInt(val('s-hp'), 10);
      if (Number.isFinite(hp) && hp > 0) r.base.hpMax = hp;
      const currentHp = parseInt(val('s-hp-current'), 10);
      if (Number.isFinite(currentHp)) r.hp = Math.max(0, Math.min(r.base.hpMax, currentHp));
      else r.hp = Math.min(r.hp, r.base.hpMax);
      const moraleMax = parseInt(val('s-morale'), 10);
      const moraleCurrent = parseInt(val('s-morale-current'), 10);
      if (Number.isFinite(moraleMax) && moraleMax > 0) {
        r.base.moraleMax = moraleMax;
        r.morale = Number.isFinite(moraleCurrent)
          ? Math.max(0, Math.min(moraleMax, moraleCurrent))
          : Math.min(r.morale ?? moraleMax, moraleMax);
      } else {
        delete r.base.moraleMax;
        delete r.morale;
      }
      const side = val('s-side');
      if (side === 'ally' || side === 'enemy' || side === 'neutral') r.side = side;
      const status = val('s-status');
      if (status === 'ready' || status === 'fled' || status === 'routing' || status === 'dying') r.status = status;
      r.weaponName = val('s-weapon')?.trim() || undefined;
      r.weaponClass = val('s-wclass') || undefined;
      if (r.weaponClass !== previous.weaponClass) delete r.weaponId;
      const wlv = parseInt(val('s-wlv'), 10);
      if (Number.isFinite(wlv)) r.weaponLevel = Math.max(1, Math.min(10, wlv)); else delete r.weaponLevel;
      const at = val('s-armor');
      r.armorTier = at !== '' ? (Number(at) as 0 | 1 | 2 | 3 | 4) : undefined;
      const alv = parseInt(val('s-alv'), 10);
      if (Number.isFinite(alv)) r.armorLevel = Math.max(1, Math.min(10, alv)); else delete r.armorLevel;
      // 技能：从行内 data-role 收集
      const skills: { blueprintId?: string; category: Category; level?: number; name?: string }[] = [];
      document.querySelectorAll<HTMLSelectElement>('[data-role="s-cat"]').forEach((sel) => {
        const j = parseInt(sel.dataset.j!, 10);
        const nameEl = document.querySelector<HTMLInputElement>(`[data-role="s-name"][data-j="${j}"]`);
        const lvEl = document.querySelector<HTMLInputElement>(`[data-role="s-lv"][data-j="${j}"]`);
        const name = nameEl?.value.trim();
        const lv = parseInt(lvEl?.value ?? '', 10);
        const previousSkill = r.skills?.[j];
        skills.push({
          category: sel.value as Category,
          ...(previousSkill?.category === sel.value && previousSkill.blueprintId
            ? { blueprintId: previousSkill.blueprintId }
            : { blueprintId: blueprintIdForCategory(sel.value as Category) }),
          ...(name ? { name } : {}),
          ...(Number.isFinite(lv) ? { level: Math.max(1, Math.min(10, lv)) } : {}),
        });
      });
      r.skills = skills;
      if (r.snapshot?.rulesVersion === 'v2') {
        const reserve = Number(val('s-reserve'));
        if (!Number.isInteger(reserve) || reserve < 0 || reserve > 2) throw new Error('随队预备份额必须为0–2');
        r.snapshot.resources.reserve = reserve;
      }
      if (r.snapshot?.rulesVersion === 'v2') {
        r.preparedAbilityIds = [...document.querySelectorAll<HTMLInputElement>('[data-role="s-prepared"]:checked')]
          .map((el) => skills[Number(el.dataset.j)]?.blueprintId)
          .filter((id): id is string => !!id);
      }
      r.traits = [...document.querySelectorAll<HTMLSelectElement>('[data-role="s-traits"] option:checked')].map((o) => o.value);
      r.note = val('s-note')?.trim() || undefined;
      if (previous.retired || previous.status === 'dead') throw new Error('历史墓碑只读；普通编辑不能复活');
      if (r.hp === 0) r.status = 'dead';
      const next = editUnitRecord(previous, r, reg, state.era);
      const rebuilt = materializeStorageUnit(next);
      state.storage[storageIndex] = next;
      const rosterIndex = state.roster.findIndex((u) => u.id === id);
      if (rosterIndex >= 0) state.roster[rosterIndex] = rebuilt;
      if (!(await persist())) throw new Error('档案变更留在内存，尚未保存；请重试保存');
      state.editingUnit = null;
      state.editingDraft = undefined;
      toast(`已保存档案 ${r.name}`);
    },
    'storage-skill-add': async () => {
      const r = state.editingDraft;
      if (!r) return;
      r.skills = r.skills ?? [];
      r.skills.push({ category: 'phys-single', level: 1 });
      await persist();
    },
    'storage-skill-del': async (el) => {
      const r = state.editingDraft;
      if (!r) return;
      const j = parseInt(el.dataset.j!, 10);
      r.skills = (r.skills ?? []).filter((_, k) => k !== j);
      await persist();
    },
    'storage-del': async (el) => {
      requireArchiveWritable(); const id = el.dataset.id!;
      const receipt = (await controller.deleteUnit(id));
      if (receipt.status === 'failed') throw Error(receipt.error ?? '删除未保存，原档保留');
      if (state.editingUnit === id) { state.editingUnit = null; builderEditDraft = undefined; builderPreview = undefined; }
      state.mode = autoScaleMode();
    },
    'storage-into': async (el) => {
      const r = state.storage.find((x) => x.id === el.dataset.id);
      if (!r) throw new Error('档案不存在');
      deployStorageRecord(r);
      await persist();
      toast(`已将 ${r.name} 以 ${displayNumber(r.hp)}/${displayNumber(r.base.hpMax)} 兵力编入编制`);
    },
    'gen-add': () => {
      requireArchiveWritable(); captureForm();
      const signature = JSON.stringify(state.form);
      if (builderPreview?.signature === signature && !builderPreview.record) return;
      builderPreview = { namespace: adapter.namespace(), context: controller.inventoryContext(), factRevision: state.factRevision, signature, unit: buildUnit(state.form, reg, builderSeed) };
    },
    'storage-preview': (el) => {
      requireArchiveWritable(); captureForm();
      const previous = state.storage.find((r) => r.id === el.dataset.id);
      if (!previous || !builderEditDraft || previous.revision !== state.editingDraft?.revision) throw Error('档案已更新，请重新打开编辑');
      const record = editUnitBuild(previous, builderEditDraft, reg);
      builderPreview = { namespace: adapter.namespace(), context: controller.inventoryContext(), factRevision: state.factRevision, signature: JSON.stringify(builderEditDraft), record, previousRevision: previous.revision, unit: record.snapshot! };
    },
    'builder-skill-add': (el) => {
      captureForm(); const d = el.dataset.builder === 'gen' ? state.form : builderEditDraft; if (!d) return;
      const baseName = el.dataset.name ?? '技能'; const name = !d.skills.some(s=>s.name===baseName) ? baseName : Array.from({length:100},(_,i)=>baseName+(i+1)).find(name=>!d.skills.some(s=>s.name===name))!;
      d.skills.push({ id: el.dataset.mechanism ?? 'generic:physical-single', name, power: '1', prepared: false }); builderPreview = undefined;
    },
    'builder-skill-remove': (el) => {
      captureForm(); const d = el.dataset.builder === 'gen' ? state.form : builderEditDraft; if (d) d.skills.splice(Number(el.dataset.index), 1); builderPreview = undefined;
    },
    'builder-cancel-preview': () => { builderPreview = undefined; },
    'gen-clear': async () => {
      if (currentBattle()) throw new Error('请先收兵归档，再清空编制');
      state.roster = [];
      state.storage = state.storage.filter((r) => !r.transient && visibleUnitRecord(r));
      state.small = null;
      state.mass = null;
      state.commanderId = undefined;
      state.mode = autoScaleMode();
      state.encounterIds.clear();
      await persist();
    },
    'enc-clear': async () => {
      requireArchiveWritable();
      const ids = state.encounterIds;
      const removed = state.roster.filter((u) => ids.has(u.id)).length;
      state.roster = state.roster.filter((u) => !ids.has(u.id));
      state.storage = state.storage.filter((r) => !ids.has(r.id) && !r.transient);
      state.lastBattleUnitIds = state.lastBattleUnitIds.filter((id) => !ids.has(id));
      state.encounterIds = new Set();
      if (state.protagonistId && ids.has(state.protagonistId)) state.protagonistId = undefined;
      if (state.commanderId && ids.has(state.commanderId)) state.commanderId = undefined;
      state.mode = autoScaleMode();
      await persist();
      toast(`已清空 ${removed} 个战场遭遇单位（手动编制保留）`);
    },
    'roster-del': async (el) => {
      requireArchiveWritable();
      const i = parseInt(el.dataset.i!, 10);
      const id = state.roster[i]?.id;
      state.roster.splice(i, 1);
      if (id) {
        state.encounterIds.delete(id);
        state.storage = state.storage.filter((r) => r.id !== id || !r.transient);
      }
      if (id && state.commanderId === id) state.commanderId = undefined;
      state.mode = autoScaleMode();
      await persist();
    },
    'roster-proto': async (el) => {
      const id = el.dataset.id!;
      state.protagonistId = state.protagonistId === id ? undefined : id;
      await persist();
    },
    'roster-commander': async (el) => {
      const id = el.dataset.id!;
      state.commanderId = state.commanderId === id ? undefined : id;
      await persist();
    },
  };

  return {
    actions, deployStorageRecord, reset, replaceDraft,
    view: () => ({ builderEditDraft, builderPreview }),
    captureChanges() {
      captureForm();
      builderPreview = undefined;
    },
  };
}
