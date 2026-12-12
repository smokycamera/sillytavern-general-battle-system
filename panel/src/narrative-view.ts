import { displayNumber } from '../../engine/src/display-number.js';
import { ABILITY_BLUEPRINTS, scaleLabel, standardConditionMap } from '../../engine/src/index.js';
import { battleReason } from './battle-display.js';
import { itemSpecificationLabel } from './item-spec.js';
import { narrativeIds, normalizeHandle } from './narrative-ids.js';
import { type NarrativeProposal, needsNarrativeDeploymentRestore } from './narrative-state.js';
import { esc } from './panel-labels.js';
import { FIELD_LABELS, type PanelState, type RosterUnit } from './panel-state.js';
import type { Suggestion } from './tags.js';
import { ui } from './ui-language.js';

/** 每帧共用编号索引。显示与确认事件都按相同规则查找档案。 */
export function createNarrativeView(panel: PanelState, viewIds: () => ReturnType<typeof narrativeIds>,
  narrativeDrafts: ReadonlyMap<string, string>, capabilities: { beforeGeneration: boolean; generationEnded: boolean; injection: boolean }) {
  const { state, reg, visibleUnitRecord } = panel;

  /** AI 建议待审队列 + 物品清单 */
  function renderPending(): string {
    const items = state.pending
      .map((s, i) => `<div class="orderline"><span class="tag">${suggestionLabel(s)}</span> ${esc(suggestionDesc(s, state.pending))}
        <button data-action="pending-approve" data-i="${i}">${ui("批准")}</button>
        <button data-action="pending-reject" data-i="${i}">${ui("拒绝")}</button></div>`)
      .join('');
    const invalid = state.lastInvalid.length
      ? `<div class="sub" style="color:var(--danger)">${ui("无法解析的标签（已忽略）：")}${state.lastInvalid.map((t) => esc(t)).join(' ')}</div>`
      : '';
    return `<section>
      <h2>${ui("待审记录")}</h2>
      <div class="row">
        <button data-action="pending-scan">${ui("扫描最新回复")}</button>
        <span class="sub">${ui("待审内容仅供人工核查。")}</span>
      </div>
      ${items || `<span class="sub">${ui("没有待审记录")}</span>`}
      ${invalid}
    </section>`;
  }

  function narrativeEditor(p: NarrativeProposal): string {
    if (p.status === 'committed' || state.proposals.some((other) => other.sourceKey === p.sourceKey && other.status === 'committed')) return '';
    return '<details data-detail-id="narrative-edit-' + esc(p.id) + `"><summary>${ui("修正事件草稿")}</summary>`
      + `<p class="sub">${ui("修改事件后重新解析，也可只识别有效部分。")}</p>`
      + '<textarea data-role="narrative-draft" data-id="' + esc(p.id) + '" aria-label="事件草稿" rows="6" style="box-sizing:border-box;width:100%;resize:vertical">' + esc(narrativeDrafts.get(p.id) ?? p.source.text) + '</textarea>'
      + '<div class="row"><button data-action="narrative-correct" data-id="' + esc(p.id) + `">${ui("重新解析草稿")}</button>`
      + '<button data-action="narrative-recognized" data-id="' + esc(p.id) + `">${ui("识别可解析部分")}</button>`
      + '<button data-action="narrative-error" data-id="' + esc(p.id) + `">${ui("查看错误位置")}</button></div><p data-role="narrative-error-position" class="sub" aria-live="polite"></p></details>`;
  }

  function renderNarrativeProposals(): string {
    const labels: Record<NarrativeProposal['status'], string> = { pending: '待确认', committed: '已同步', stale: '已过期', legacy: '需核对来源', failed: '未保存', rejected: '已忽略', unresolved: '待补全' };
    const unresolved = state.proposals.filter((p) => !['committed', 'rejected'].includes(p.status)).slice().reverse();
    const history = state.proposals.filter((p) => ['committed', 'rejected'].includes(p.status)).slice(-12).reverse();
    const proposal = (p: NarrativeProposal) => `<div class="narrative-proposal" data-proposal="${esc(p.id)}"><span class="tag">${ui(labels[p.status])}</span>
      <p>${p.events.map((e) => esc(suggestionDesc(e, p.events))).join(ui('；'))}</p>${p.corrected ? `<p class="sub">${ui("仅修改本地草稿。")}</p>` : ''}${p.reason ? '<p class="grid-reason">' + esc(battleReason(p.reason)) + '</p>' : ''}
      ${p.notices?.length ? `<details><summary>${ui("识别与格式整理说明")}</summary><p class="sub">` + p.notices.map(notice => {
        const removal = /^库存不足：(.+) 已移除 (\d+)\/(\d+) 件$/.exec(notice);
        if (!removal) return esc(notice);
        const [, id = '', taken = '', requested = ''] = removal;
        return esc(ui('库存不足：{id} 已移除 {taken}/{requested} 件', { id, taken, requested }));
      }).join('；') + '</p></details>' : ''}
      <div class="row">${['pending', 'failed'].includes(p.status) ? '<button class="primary" data-action="narrative-approve" data-id="' + esc(p.id) + '">' + ui(p.events.some((e) => e.kind === 'spawn' || e.kind === 'deploy') ? '确认入库并上场' : '确认本批变更') + '</button>' : ''}
      ${needsNarrativeDeploymentRestore({ proposals: state.proposals, storage: state.storage, rosterIds: state.roster.map((u) => u.id) }, p.id) ? '<button class="primary" data-action="narrative-restore-roster" data-id="' + esc(p.id) + `">${ui("恢复本批参战单位")}</button>` : ''}
      ${['legacy', 'stale'].includes(p.status) ? '<button data-action="narrative-rebind" data-id="' + esc(p.id) + `">${ui("重新预览")}</button>` : ''}
      ${!['committed', 'rejected'].includes(p.status) ? '<button data-action="narrative-reject" data-id="' + esc(p.id) + `">${ui("忽略本次")}</button>` : ''}
      <button data-action="narrative-delete" data-id="${esc(p.id)}" title="${ui("删除此记录；已同步的档案保持，重复扫描不会再次入账")}">${ui("删除记录")}</button></div>
      <details><summary>${ui("查看事件块")}</summary><pre>${esc(p.source.text)}</pre></details>${narrativeEditor(p)}</div>`;
    return `<section class="narrative-sync">${unresolved.length ? `<h2>${ui("剧情带来的变化")} <small>${ui('{count}项待处理', { count: unresolved.length })}</small></h2>` : `<details data-detail-id="narrative-settings"><summary>${ui('剧情同步')} · ${ui(state.autoApprove ? '自动确认已启用' : '手动确认')} · ${ui('没有待处理变更')}</summary>`}
      <label><input type="checkbox" data-role="story-sync" ${state.autoApprove ? 'checked' : ''}>${ui("自动确认剧情变更")}</label>
      <div class="sub">${ui(capabilities.beforeGeneration && capabilities.generationEnded ? '关闭面板后仍保持联动。' : '当前酒馆未连接完整生成事件，请手动扫描。')} ${ui(state.autoApprove ? '支持的完整事件会自动入账。' : '新单位、物品与能力先在这里确认。')} ${capabilities.injection ? '' : ui('当前酒馆暂不支持自动提供战斗记录。')}</div>
      ${unresolved.map(proposal).join('')}
      <details class="narrative-history" data-detail-id="narrative-history"><summary>${ui("同步记录与手动扫描")}</summary><div class="row"><button data-action="narrative-scan">${ui("扫描最新完整回复")}</button><button data-action="narrative-delete">${ui("清理已处理记录")}</button></div><p class="sub">${ui("已处理记录保留最近12条，旧记录只保留去重凭据。删除记录不撤销已同步档案。事件修正后可重新扫描。")}</p>${history.map(proposal).join('')}</details>${unresolved.length ? '' : '</details>'}
    </section>`;
  }

  function suggestionLabel(s: Suggestion): string {
    return { take: '减少物品', add: '新增或补充物品', learn: '学习技能', give: '转移物品', reforge: '物品改造', effect: '效果变更', bless: '明确祝福', unbless: '撤销祝福', affect: '增减益', unaffect: '解除效果', status: '状态', xp: '经验', field: '环境', spawn: '遭遇', deploy: '选择编制', recover: '战外伤员处置', 'unit-update': '编制更新', 'unit-set': '完整单位修改' }[s.kind];
  }

  function suggestionDesc(s: Suggestion, batch: Suggestion[] = []): string {
    // unit_set 用不存在的编号新建时，同批其他事件的同一编号按入账规则显示为那个新单位。
    const fresh = (id?: string) => {
      if (!id || storageRecordByRef(id)) return undefined;
      const created = batch.find((e): e is Extract<Suggestion, { kind: 'unit-set' }> => e.kind === 'unit-set' && normalizeHandle(e.id) === normalizeHandle(id) && typeof e.data.name === 'string' && !!e.data.side && !!e.data.scale);
      return created ? `「${created.data.name as string}」（本批新建）` : undefined;
    };
    const unitName = (id?: string, name?: string) => { const record = storageRecordByRef(id, name); return record && visibleUnitRecord(record) ? record.name : fresh(id) ?? name ?? ui('指定单位'); };
    const ids = viewIds();
    const itemName = (id: string) => state.inventory.find(item => item.id === ids.realId(id))?.name ?? ids.publicId(id);
    switch (s.kind) {
      case 'take': return ui('减少物品「{item}」×{qty}', { item: itemName(s.id), qty: s.qty }) + (s.note ? '——' + s.note : '');
      case 'give': return ui('转移物品「{item}」{each}×{qty} → {recipients}', {
        item: itemName(s.id), each: s.to && s.to.length > 1 ? ui('每个单位各') : '', qty: s.qty, recipients: s.to?.map(id => unitName(id)).join(ui('、')) || ui('公共库存'),
      }) + (s.note ? ' · ' + s.note : '');
      case 'learn': return ui('{unit} 学习或更新：{skills}；其余记录保留', {
        unit: unitName(s.id), skills: s.skills.map(skill => (skill.name ?? ui(ABILITY_BLUEPRINTS[skill.blueprintId]?.name ?? skill.blueprintId)) + (skill.level === undefined ? '' : ' L' + skill.level)).join(ui('、')),
      });
      case 'add': return (s.item !== undefined
        ? ui('获得物品「{item}」×{qty}', { item: s.item, qty: s.qty }) + (s.to ? ' → ' + unitName(s.to) : '') + ' · ' + (s.spec ? itemSpecificationLabel(s.spec, ui) : ui('叙事记录'))
        : ui('增加「{item}」×{qty}', { item: itemName(s.id), qty: s.qty })) + (s.note ? ' · ' + s.note : '');
      case 'reforge': return ui('改造「{item}」为 {spec}', { item: s.name ?? state.inventory.find(i => i.id === ids.realId(s.id))?.name ?? ui('指定物品'), spec: itemSpecificationLabel(s.spec, ui) });
      case 'effect': return `${unitName(s.id)}${s.clear?.length ? ' 解除：' + s.clear.map(id => standardConditionMap().get(id)?.name ?? reg.get(id)?.name ?? id).join('、') : ''}${s.effects?.length ? ' 获得：' + s.effects.map(effect => effect.name ?? effect.blueprintId).join('、') + ' · ' + (s.duration?.kind === 'permanent' ? '永久' : s.duration?.count + (s.duration?.kind === 'rounds' ? '个战斗整轮' : '场战斗')) : ''}`;
      case 'bless': return `${unitName(s.id)} 获得「${s.name}」：${s.traitIds.map((id) => reg.get(id)?.name ?? id).join('、')} · ${s.duration.kind === 'permanent' ? '永久' : s.duration.count + (s.duration.kind === 'rounds' ? '个战斗整轮' : '场战斗')}`;
      case 'unbless': return `${unitName(s.id)} 撤销指定祝福来源（保留永久特质）`;
      case 'affect': return `${unitName(s.id)} 获得「${s.name}」：${s.conditionIds.map((id) => standardConditionMap().get(id)?.name ?? id).join('、')} · ${s.duration.kind === 'permanent' ? '永久' : s.duration.count + (s.duration.kind === 'rounds' ? '个战斗整轮' : '场战斗')}`;
      case 'unaffect': return `${unitName(s.id)} 解除指定效果来源（保留其他来源与永久特质）`;
      case 'status': return `${unitName(s.target)} 获得状态【${standardConditionMap().get(s.conditionId)?.name ?? s.conditionId}】${s.dur} 回合`;
      case 'xp': return `剧情经验 +${displayNumber(s.amount)} 经验${s.reason ? ui('（{text}）', { text: s.reason }) : ''}`;
      case 'field': return `战场环境设为「${FIELD_LABELS[s.env] ?? s.env}${s.light === 'night' && s.env !== 'night' ? ' / 夜间' : ''}」（开战时生效）${s.note ? `——${s.note}` : ''}`;
      case 'deploy': return ui('让{unit}参战', { unit: unitName(s.id, s.name) });
      case 'recover': return s.kill === 'all' ? ui('将{unit}的全部可救伤兵记为死亡', { unit: unitName(s.id) })
        : s.kill !== undefined ? ui('将{unit}的{count}名可救伤兵记为死亡', { unit: unitName(s.id), count: s.kill })
        : s.life === 'all' ? ui('治疗{unit}的全部可恢复伤势', { unit: unitName(s.id) })
        : ui('为{unit}提供{amount}点治疗', { unit: unitName(s.id), amount: displayNumber(s.life) });
      case 'unit-set': {
        // 编号不在档案里时按入账规则说明：同名档案优先，否则写全新单位字段的会新建入档。
        const name = typeof s.data.name === 'string' ? s.data.name : undefined, known = storageRecordByRef(s.id) ?? storageRecordByRef(undefined, name);
        const label = known ? unitName(known.id) : name && s.data.side && s.data.scale ? `新建档案「${name}」（不改出场名单）` : unitName(s.id);
        // 交给单位的道具单列：只增不减，佩戴、充能道具会装上。
        const items = s.items?.length ? '交给道具 ' + s.items.map((i) => i.name + (i.qty > 1 ? '×' + i.qty : '') + (i.spec ? '（' + itemSpecificationLabel(i.spec) + '）' : '')).join('、') : '';
        return `${label}：${[Object.keys(s.data).length ? JSON.stringify(s.data) : '', items].filter(Boolean).join('；')}${s.reason ? ui('（{text}）', { text: s.reason }) : ''}`;
      }
      case 'unit-update': return `${unitName(s.id, s.name)}：${[
        s.hp !== undefined ? `当前兵力=${displayNumber(s.hp)}` : '', s.hpMax !== undefined ? `上限=${displayNumber(s.hpMax)}` : '',
        s.morale !== undefined ? `士气=${displayNumber(s.morale)}` : '', s.state ? `状态=${s.state}` : '',
        s.clear?.length ? `解除=${s.clear.join('、')}` : '',
      ].filter(Boolean).join('，')}${s.reason ? ui('（{text}）', { text: s.reason }) : ''}`;
      case 'spawn': {
        const wep = 'weaponName' in s ? (s.weaponName ?? s.weapon) : undefined;
        const arm = 'armorName' in s ? (s.armorName ?? s.armor) : undefined;
        // 个体上限按训练推导，正文 hp/hpMax 只表示建档时的伤势比例。
        const wound = (s.scale ?? 'hero') === 'hero' && s.hp !== undefined && s.hpMax && s.hp < s.hpMax ? `·当前生命约${displayNumber(Math.max(1, Math.round(s.hp / s.hpMax * 100)))}%` : '';
        // 随身道具每张卡各一套：列名称与件数，佩戴、充能道具会自动装上。
        const items = s.items?.length ? '·随身' + s.items.map((i) => i.name + (i.qty > 1 ? '×' + i.qty : '')).join('、') : '';
        return `${s.archiveOnly ? '新建档案' : '新增'} ${s.name}×${s.count}（训练${s.level}${s.scale ? '·' + scaleLabel({ scale: s.scale, rulesVersion: 'v2' }) : ''}${wep ? `·${wep}` : ''}${arm ? `·${arm}` : ''}${s.skills?.length ? `·技能×${s.skills.length}` : ''}${s.effects?.length ? '·效果：' + s.effects.map(effect => effect.name ?? effect.blueprintId).join('、') : ''}${items}${wound}）`;
      }
    }
  }

  function storageRecordByRef(id?: string, name?: string): RosterUnit | undefined {
    if (id) {
      const realId = viewIds().realId(id);
      return state.storage.find((r) => r.id === realId);
    }
    if (!name) return undefined;
    const hits = state.storage.filter((r) => r.name === name);
    return hits.length === 1 ? hits[0] : undefined;
  }
  return { renderNarrativeProposals, renderPending, storageRecordByRef };
}
