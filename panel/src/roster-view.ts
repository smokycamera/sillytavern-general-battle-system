import { displayNumber } from '../../engine/src/display-number.js';
import { CATEGORY_LABELS, type Category, type Combatant, WEAPON_CLASSES, scaleLabel, traitCatalog, woundedLabel } from '../../engine/src/index.js';
import { classMigrationCandidates } from './arms-v2.js';
import { knownBattleUnits } from './battle-reports.js';
import { FALLEN_GEAR_FLOORS } from './inventory-state.js';
import { narrativeIds } from './narrative-ids.js';
import type { NarrativeSave } from './narrative-state.js';
import { archName, defaultRank, esc, formationRank, formationZone, sideNames, unitSeq, unitStatusNames } from './panel-labels.js';
import type { PanelState, RosterUnit } from './panel-state.js';
import { platformUnits } from './platform-records.js';
import { promptSelected } from './prompt-settings.js';
import { rideEditor } from './ride-editor.js';
import type { SkillExampleEditor } from './skill-example-editor.js';
import { ui } from './ui-language.js';
import type { UnitDraft } from './unit-builder.js';
import { type UnitCardContext, renderRole, unitHtml } from './unit-card.js';
import { buildPreview, unitForm } from './unit-form.js';
import type { UnitRecord } from './unit-state.js';
import type { UnitTemplateEditor } from './unit-template-editor.js';

interface RosterViewOptions {
  native: boolean;
  scanBusy: boolean;
  templates?: UnitTemplateEditor;
  skillExamples?: SkillExampleEditor;
  builderEditDraft?: UnitDraft;
  builderPreview?: { unit: Combatant; record?: UnitRecord };
  classMigrationDismissed: boolean;
}

export function renderRoster(panel: UnitCardContext, saved: NarrativeSave, options: RosterViewOptions): string {
  return renderConfig(panel, options) + renderRole(panel) + renderManage(panel, saved, options);
}

function renderConfig(panel: UnitCardContext, options: RosterViewOptions): string {
  const { state, reg, currentBattle, visibleUnitRecord } = panel;
  const { templates, skillExamples, builderPreview, scanBusy } = options;
  const battle = currentBattle();
  const units = battle ? knownBattleUnits(battle) : state.roster;
  const rosterIndex = new Map(state.roster.map((u, i) => [u.id, i]));
  const rideUnits = battle ? [] : platformUnits(state.storage.filter(r => r.snapshot && visibleUnitRecord(r)));
  const present = new Set(units.map(u => u.id));
  const groups = new Map<string, Combatant[]>();
  for (const u of units) {
    const carrier = u.ride?.platformId;
    const key = carrier && present.has(carrier) ? carrier : u.id;
    const group = groups.get(key) ?? [];
    if (key === u.id) group.unshift(u); else group.push(u);
    groups.set(key,group);
  }
  const cards = [...groups.values()].map(group => {
    const carrier = group[0]!, riders = group.slice(1);
    const summary = battle && riders.length ? '<div class="sub">' + ui('乘员：') + riders.map(u => esc(u.name) + ' ×' + (u.scale === 'hero' ? 1 : u.hp)).join('、') + '</div>' : '';
    const html = unitHtml(panel, carrier,rosterIndex.get(carrier.id) ?? -1,!!battle,battle ? summary : rideEditor(carrier.id,rideUnits));
    return riders.length ? '<section class="team-transport-group" aria-label="'+esc(carrier.name)+'">'+html+'</section>' : html;
  }).join('');
  if (battle) return `<section class="team-workspace"><h2>${ui("参战队伍")}</h2><div class="units">${cards}</div></section>`;
  return `<section class="team-workspace"><div class="section-heading"><div><h2>${ui("参战队伍")}</h2><p class="sub">${ui("沿用当前生命、人数与装备。")}</p></div><div class="row"><button data-action="ai-scan" ${scanBusy ? 'disabled' : ''}>${ui("AI扫描")}</button><button data-action="gen-toggle">${ui(state.genOpen ? '收起新建' : '添加单位')}</button></div></div>
    <div class="gen-details">${state.genOpen ? `<div class="gen-body"><h3>${ui("新建单位")}</h3>${templates?.render() ?? ''}${unitForm('gen', state.form, reg, { examples: skillExamples?.examples })}<div class="row"><button class="primary" data-action="gen-add">${ui("预览单位")}</button></div>${builderPreview && !builderPreview.record ? buildPreview(builderPreview.unit) : ''}</div>` : ''}</div>
    <div class="units">${cards || `<div class="workspace-empty"><p>${ui("尚未集结队伍。添加新单位，或从下方档案中选择。")}</p></div>`}</div>
    ${units.length ? `<details class="team-tools"><summary>${ui("编制工具")}</summary><button data-action="gen-clear">${ui("清空参战名单")}</button></details>` : ''}</section>`;
}

/** 编制管理子界面：编制单位与战场遭遇（AI spawn 投放）分栏管理，可展开查看/编辑详细属性与装备。
 *  仅在非战斗时可用（战斗态单位是快照，不应就地改）。 */

function renderClassMigration(saved: NarrativeSave, classMigrationDismissed: boolean): string {
  const candidates = classMigrationDismissed ? [] : classMigrationCandidates(saved);
  return candidates.length ? `<section><h3>${ui("武器类别更新（2.2）")}</h3>` + candidates.map(c => '<label class="check-field" style="display:flex;gap:.5em;margin:.5em 0"><input type="checkbox" data-role="class-migration-item" value="' + esc(c.item.id) + '" checked>' + esc(c.owner + '·' + c.item.name + '：' + c.from + ' → ' + c.to) + '</label>').join('') + `<div class="row"><button data-action="class-migration-apply">${ui("应用所选")}</button><button data-action="class-migration-none">${ui("全部不改")}</button><button data-action="class-migration-later">${ui("以后再说")}</button></div></section>` : '';
}
function renderManage(panel: PanelState, saved: NarrativeSave, options: RosterViewOptions): string {
  const { state, reg, currentBattle, visibleUnitRecord } = panel;
  const { skillExamples, builderEditDraft, builderPreview } = options;
  const promptSettings = saved.promptSettings;
  const { publicId } = narrativeIds({ ...saved, storage: state.storage, inventory: state.inventory });
  const tierNames = ['无甲', '轻甲', '中甲', '重甲', '超重甲'];
  const catKeys = Object.keys(CATEGORY_LABELS) as Category[];
  const storedRecords = state.storage.filter((r) => !r.transient && visibleUnitRecord(r));

  // ---------- 储存器条目编辑器（RosterUnit 全字段可改） ----------
  const storageRow = (r: RosterUnit): string => {
    const editing = state.editingUnit === r.id;
    if (editing && state.editingDraft) r = state.editingDraft;
    const isEditingSome = !!state.editingUnit;
    const deployed = state.roster.some((u) => u.id === r.id);
    const summary = [
      ui('{scale}等级{level}', { scale: ui(scaleLabel({ scale: r.scale, rulesVersion: r.snapshot?.rulesVersion })), level: r.level }),
      r.scale !== 'mook' || r.snapshot?.rulesVersion === 'v2' ? ui('经验{value}', { value: displayNumber(r.xp ?? 0) }) : '',
      archName(r.archetype ?? 'infantry'),
      ui('攻{attack}防{defense}速{speed}', { attack: displayNumber(r.base.atk), defense: displayNumber(r.base.def), speed: displayNumber(r.base.spd) }),
      ui('{label}{current}/{max}', { label: ui(r.scale === 'hero' ? '生命' : '人数'), current: displayNumber(r.hp), max: displayNumber(r.base.hpMax) }),
      r.morale !== undefined ? ui('士气{current}/{max}', { current: displayNumber(r.morale), max: displayNumber(r.base.moraleMax) }) : '',
      r.status && r.status !== 'ready' ? ui(unitStatusNames[r.status]) : '',
      r.zone ? ui(r.zone) + '/' + ui(r.rank === 'rear' ? '后排' : r.rank === 'reserve' ? '预备队' : '前排') : '',
    ].filter(Boolean).join('·');
    const line = `<div class="manage-row">
        <span class="tag ${r.side}">${ui(sideNames[r.side])}</span>
        <b>${esc(r.name)}</b><span class="sub">${esc(publicId(r.id))}</span><label><input type="checkbox" data-role="prompt-unit" data-id="${esc(r.id)}" ${promptSelected(promptSettings, 'unit', r.id) ? 'checked' : ''}>${ui("发送给AI")}</label>
        <span class="dim">${esc(summary)}</span>
        <button data-action="storage-edit" data-id="${esc(r.id)}" ${isEditingSome && !editing ? 'disabled' : ''}>${ui(editing ? '编辑中' : '编辑')}</button>
        ${r.snapshot?.rulesVersion !== 'v2' ? `<button data-action="unit-conversion-preview" data-id="${esc(r.id)}">${ui("预览规则更新")}</button>` : r.legacyRecord && r.revision === (r.legacyRecord.revision ?? 1) + 1 ? `<button data-action="unit-conversion-undo" data-id="${esc(r.id)}">${ui("撤销刚才更新规则")}</button>` : ''}
        ${woundedLabel(r) || r.retired ? `<span class="sub">${esc(woundedLabel(r, false, ui))}${r.retired ? ' · ' + ui('已解散') : ''}</span>` : ''}
        <button data-action="storage-into" data-id="${esc(r.id)}" ${deployed || r.retired || r.hp <= 0 || r.status === 'dying' ? 'disabled' : ''} title="${ui("加入本场参战队伍")}">${ui(deployed ? '已参战' : '→参战队伍')}</button>
        <button data-action="storage-recover" data-id="${esc(r.id)}" ${currentBattle() || r.retired || r.status === 'dead' ? 'disabled' : ''} title="${ui("收兵后治疗可恢复的生命或伤兵、恢复士气并解除濒死；不补回永久阵亡人数")}">${ui("战后恢复")}</button>
        <button data-action="storage-del" data-id="${esc(r.id)}" class="danger" title="${options.native
          ? ui('删除档案。可回收装备在后台暂留{count}层消息，供剧情配发。', { count: saved.fallenGearFloors ?? FALLEN_GEAR_FLOORS })
          : ui('删除档案及参战引用，同时删除已装备的主武器、副武器、护甲和盾牌')}">${ui(options.native
          ? '删除档案（装备暂留）' : '直接删除（含已装备）')}</button>
      </div>`;
    if (!editing) return line;
    if (r.snapshot?.rulesVersion === 'v2' && builderEditDraft) return `${line}<div class="manage-edit">${unitForm('edit', builderEditDraft, reg, { examples: skillExamples?.examples, editing: true, managed: r.equipmentManaged })}<div class="row"><button class="primary" data-action="storage-preview" data-id="${esc(r.id)}">${ui("预览修改")}</button><button data-action="manage-cancel-edit">${ui("取消编辑")}</button></div>${builderPreview?.record?.id === r.id ? buildPreview(builderPreview.unit, r.snapshot) : ''}</div>`;
    const skillRows = (r.skills ?? []).map((sk, j) => `<div class="row">
        ${r.snapshot?.rulesVersion === 'v2' ? `<label><input type="checkbox" data-role="s-prepared" data-j="${j}" ${r.preparedAbilityIds?.includes(sk.blueprintId ?? '') ? 'checked' : ''}>${ui("准备")}</label>` : ''}
        <select data-role="s-cat" data-j="${j}">${catKeys.map((c) => `<option value="${esc(c)}" ${sk.category === c ? 'selected' : ''}>${ui(CATEGORY_LABELS[c])}</option>`).join('')}</select>
        <input type="text" data-role="s-name" data-j="${j}" value="${esc(sk.name ?? '')}" placeholder="${ui("技能名（可省略）")}" style="width:90px">
        <input type="number" data-role="s-lv" data-j="${j}" min="1" max="10" value="${sk.level ?? ''}" placeholder="L" style="width:44px">
        <span class="del" data-action="storage-skill-del" data-id="${esc(r.id)}" data-j="${j}" style="cursor:pointer">✕</span>
      </div>`).join('');
    const skillAdd = `<button data-action="storage-skill-add" data-id="${esc(r.id)}">${ui("＋技能")}</button>`;
    const traitOpts = traitCatalog(reg)
      .flatMap((g) => g.traits.map((t) => t))
      .map((t) => `<option value="${esc(t.id)}" ${(r.traits ?? []).includes(t.id) ? 'selected' : ''}>${t.name}</option>`)
      .join('') || `<option value="">${ui("（无特质）")}</option>`;
    return `${line}<div class="manage-edit">
        <div class="row">
          <label>${ui("名称")}</label><input type="text" data-role="s-name0" value="${esc(r.name)}">
          <label>${ui("原型")}</label>
          <select data-role="s-arch">${(['infantry', 'ranged', 'mobile'] as const).map((a) => `<option value="${esc(a)}" ${r.archetype === a ? 'selected' : ''}>${archName(a)}</option>`).join('')}</select>
          <label>${ui("等级")}</label><input type="number" data-role="s-level" min="1" max="10" value="${esc(r.level)}" style="width:52px">
          <label>${ui("刻度")}</label>
          <select data-role="s-scale"><option value="hero" ${r.scale === 'hero' ? 'selected' : ''}>${ui("个体")}</option>${r.scale === 'mook' ? `<option value="mook" selected>${ui("编队")}</option>` : ''}<option value="company" ${r.scale === 'company' ? 'selected' : ''}>${ui("编队")}</option></select>
        </div>
        <div class="row">
          <label>${ui("攻")}</label><input type="number" data-role="s-atk" value="${esc(r.base.atk)}" style="width:52px">
          <label>${ui("防")}</label><input type="number" data-role="s-def" value="${esc(r.base.def)}" style="width:52px">
          <label>${ui("速")}</label><input type="number" data-role="s-spd" value="${esc(r.base.spd)}" style="width:52px">
          <label>${ui(r.scale === 'hero' ? '当前生命' : '当前人数')}</label><input type="number" data-role="s-hp-current" min="0" value="${esc(r.hp)}" style="width:68px">
          <label>${ui("上限")}</label><input type="number" data-role="s-hp" min="1" value="${esc(r.base.hpMax)}" style="width:68px">
          <label>${ui("当前士气")}</label><input type="number" data-role="s-morale-current" min="0" value="${r.morale ?? ''}" placeholder="—" style="width:52px">
          <label>${ui("士气上限")}</label><input type="number" data-role="s-morale" min="1" value="${r.base.moraleMax ?? ''}" placeholder="—" style="width:52px">
          <label>${ui("状态")}</label><select data-role="s-status">${([['ready', '可战'], ['fled', '已撤离'], ['routing', '溃逃'], ['dying', '濒死']] as const).map(([v, n]) => `<option value="${esc(v)}" ${r.status === v ? 'selected' : ''}>${ui(n)}</option>`).join('')}</select>
        </div>
        <div class="row">
          <label>${ui("侧别")}</label><select data-role="s-side"><option value="ally" ${r.side === 'ally' ? 'selected' : ''}>${ui("我方")}</option><option value="enemy" ${r.side === 'enemy' ? 'selected' : ''}>${ui("敌方")}</option><option value="neutral" ${r.side === 'neutral' ? 'selected' : ''}>${ui("第三方")}</option></select>
          <label>${ui("武器名")}</label><input type="text" data-role="s-weapon" value="${esc(r.weaponName ?? '')}" ${r.equipmentManaged ? 'readonly' : ''} placeholder="${ui("任意名字")}" style="width:90px">
          <label>${ui("武器类")}</label>
          <select data-role="s-wclass" ${r.equipmentManaged ? 'disabled' : ''}><option value="">${ui("（自动）")}</option>${(Object.keys(WEAPON_CLASSES) as string[]).map((k) => `<option value="${esc(k)}" ${r.weaponClass === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <label>${ui("武等级")}</label><input type="number" data-role="s-wlv" min="1" max="10" value="${r.weaponLevel ?? ''}" ${r.equipmentManaged ? 'readonly' : ''} placeholder="${ui("按等级")}" style="width:48px">
        </div>
        <div class="row">
          <label>${ui("护甲")}</label>
          <select data-role="s-armor" ${r.equipmentManaged ? 'disabled' : ''}>${tierNames.map((t, i) => `<option value="${esc(i)}" ${r.armorTier === i ? 'selected' : ''}>${ui(t)}</option>`).join('')}<option value="" ${r.armorTier === undefined ? 'selected' : ''}>${ui("（自动）")}</option></select>
          <label>${ui("甲等级")}</label><input type="number" data-role="s-alv" min="1" max="10" value="${r.armorLevel ?? ''}" ${r.equipmentManaged ? 'readonly' : ''} placeholder="${ui("按等级")}" style="width:48px">
        </div>
        ${r.equipmentManaged ? `<p class="sub">${ui("在「配装」页更换或编辑装备。")}</p>` : ''}
        <div class="eq dim">${ui("技能（类别·名·等级）：")}</div>
        ${r.snapshot?.rulesVersion === 'v2' ? `<label>${ui("随队预备份额（最多2）")}<input type="number" data-role="s-reserve" min="0" max="2" value="${r.snapshot.resources.reserve ?? 0}"></label>` : ''}
        ${skillRows || `<span class="sub">${ui("无技能")}</span>`}
        ${skillAdd}
        <div class="eq dim">${ui("特质：")}</div>
        <select data-role="s-traits" multiple size="3">${traitOpts}</select>
        <div class="row"><input type="text" data-role="s-note" value="${esc(r.note ?? '')}" placeholder="${ui("备注（可选）")}" style="flex:1;min-width:120px"></div>
        <div class="row">
          <button class="primary" data-action="storage-save" data-id="${esc(r.id)}">${ui("保存")}</button>
          <button data-action="manage-cancel-edit">${ui("取消")}</button>
          <span class="sub">${ui("改的是档案库档案；点「→编制」才作为上场单位。")}</span>
        </div>
      </div>`;
  };

  const storageBlock = storedRecords.length
    ? `<div class="manage-list">${storedRecords.map((r) => storageRow(r)).join('') || `<span class="sub">${ui("档案库为空——战斗中出现且未死的单位会自动存入")}</span>`}</div>`
    : `<span class="sub">${ui("档案库为空——战斗中出现且未死的单位会自动存入")}</span>`;

  // ---------- 上场编制（roster）----------
  const rosterRow = (u: Combatant, i: number): string => {
    const marks = `${u.id === state.protagonistId ? '★' : ''}${u.side === 'ally' && u.id === state.commanderId ? '⚑' : ''}`;
    const seq = unitSeq(u);
    return `<div class="manage-row">
        <span class="tag ${u.side}">${ui(sideNames[u.side])}</span>
        <b>${marks}${esc(u.name)}${seq ? ` <span class="seq">#${seq}</span>` : ''}</b>
        <span class="dim">${ui('{scale}等级{level}', { scale: ui(scaleLabel(u)), level: u.level })}·${ui('{label}{current}/{max}', {label: ui(u.scale === 'hero' ? '生命' : '人数'), current: displayNumber(u.hp), max: displayNumber(u.base.hpMax)})}</span>
        ${u.scale === 'company' ? `<label>${ui("战区")}<select data-role="deploy-zone" data-unit="${esc(u.id)}" ${currentBattle() ? 'disabled' : ''}><option value="">${ui("自动")}</option>${(['左翼', '中军', '右翼'] as const).map((z) => `<option value="${esc(z)}" ${formationZone(u) === z ? 'selected' : ''}>${ui(z)}</option>`).join('')}</select></label><label>${ui("阵列")}<select data-role="deploy-rank" data-unit="${esc(u.id)}" ${currentBattle() ? 'disabled' : ''}>${([['front', '前排'], ['rear', '后排'], ['reserve', '预备队']] as const).map(([v, n]) => `<option value="${esc(v)}" ${(formationRank(u) ?? defaultRank(u)) === v ? 'selected' : ''}>${ui(n)}</option>`).join('')}</select></label>` : ''}
        <button data-action="roster-del" data-i="${i}" class="danger">${ui("删除")}</button>
      </div>`;
  };
  const rosterBlock = state.roster.length
    ? `<div class="manage-list">${state.roster.filter(visibleUnitRecord).map(rosterRow).join('')}</div>`
    : `<span class="sub">${ui("添加单位，或从下方档案加入参战队伍。")}</span>`;

  return `<section>
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">${ui("全部单位档案")} <small class="sub">${ui("选择参战单位，或查看与编辑历史档案")}</small></h2>
    <button data-action="manage-toggle">${ui(state.manageOpen ? '收起' : '展开')}</button></div>
    ${state.manageOpen ? `<div>
      <div style="margin-top:6px"><b style="color:var(--dim)">${ui('当前参战（{count}）', { count: state.roster.filter(visibleUnitRecord).length })}</b></div>
      <details><summary>${ui("调整当前参战名单")}</summary>${rosterBlock}</details>
      <div style="margin-top:12px"><b style="color:var(--dim)">${ui('全部档案（{count}）', { count: storedRecords.length })}</b><div class="row"><button data-action="prompt-select-units" data-selected="true">${ui("全选参考")}</button><button data-action="prompt-select-units" data-selected="false">${ui("取消全选")}</button><span class="sub">${ui("勾选的档案用于剧情参考。")}</span></div>
        <details data-detail-id="archive-help"><summary>${ui("档案说明")}</summary><p>${ui("阵亡和解散的单位保留历史档案；召唤单位不自动建档。")}</p></details></div>
      ${renderClassMigration(saved, options.classMigrationDismissed)}${storageBlock}
    </div>` : ''}
  </section>`;
}
