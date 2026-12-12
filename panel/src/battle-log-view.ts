import { displayNumber } from '../../engine/src/display-number.js';
import { type BattleLogEntry, MassBattle, SmallBattle, approx } from '../../engine/src/index.js';
import { battleLogText } from './battle-presentation.js';
import { esc } from './panel-labels.js';
import type { AppState } from './panel-state.js';
import { ui } from './ui-language.js';

/** 详细战报：把日志条目展开为完整数值管线（命中/伤害/护甲/倍率明细）。 */
function logDetailHtml(e: BattleLogEntry): string {
  const r = e.resolution;
  if (!r) return '';
  if(r.packetCount)return `<b>${esc(r.text)}</b><br><span class="dim">${ui("有效参战")}${approx(r.participants ?? 0)}人 · 各组损失：${r.packetRolls?.map(p=>displayNumber(p.damage)).join(' / ')}；实际扣除以目标余量为上限</span>`;
  const lines: string[] = [];
  const head = `<b>${esc(r.attackerName)} → ${esc(r.defenderName)}</b>`;
  if (!r.hit) {
    const roll = r.attackRoll ? `d20[${r.attackRoll.kept.join(',')}]` : '';
    lines.push(`${head}：${roll}${r.netAtk >= 0 ? '+' : ''}${displayNumber(r.netAtk)} vs 防御${displayNumber(r.targetDef)} —— <b class="miss">${ui("未命中")}</b>`);
    if (r.atkDetail) lines.push(`<span class="dim">${ui("加值栈：")}${esc(r.atkDetail)}</span>`);
    return lines.join('<br>');
  }
  const rollPart = r.attackRoll
    ? `d20[${r.attackRoll.kept.join(',')}]${r.crit ? ' 暴击!' : ''}${r.netAtk >= 0 ? '+' : ''}${displayNumber(r.netAtk)}=${displayNumber(r.attackRoll.total + r.netAtk)} vs 防御${displayNumber(r.targetDef)}`
    : `命中率${Math.round((r.hitChance ?? 0) * 100)}%`;
  lines.push(`${head}：${rollPart} —— <b class="hit">${ui("命中")}</b>`);
  lines.push(`<span class="dim">${ui("净攻")}${displayNumber(r.netAtk)}｜目标防${displayNumber(r.targetDef)}${r.drPercent ? `｜护甲减伤${Number(r.drPercent.toFixed(1))}%` : ''}${r.dmgMult !== 1 ? `｜攻倍×${Number(r.dmgMult.toFixed(2))}` : ''}${r.wardMult !== 1 ? `｜守护×${Number(r.wardMult.toFixed(2))}` : ''}</span>`);
  if(r.overmatchMultiplier!==undefined)lines.push(`<span class="dim">${({kinetic:'动能',thermal:'热能',arcane:'奥术'})[r.channel??'kinetic']} · 穿透${Number((r.penetration??0).toFixed(2))}／防护${Number((r.resistance??0).toFixed(2))} · ${r.penetrationFactor===0?'未穿透':r.overmatchMultiplier>1?'跨代压倒':'正常结算'}${r.overmatchMultiplier>1?' · 毁伤×'+Number(r.overmatchMultiplier.toFixed(2))+'（已计入攻倍）':''}</span>`);
  if (r.baseRoll) lines.push(`<span class="dim">${ui("普通段")} ${r.baseRoll.rolls.join('+')}${r.baseRoll.flat ? '+' + displayNumber(r.baseRoll.flat) : ''} → 减伤后 ${displayNumber(r.baseAfterDR)}</span>`);
  if (r.apRoll || r.apTotal > 0) lines.push(`<span class="dim">${ui("破甲段")} ${displayNumber(r.apTotal)}</span>`);
  lines.push(`<b>${ui("最终伤害")} ${displayNumber(r.finalDamage)}</b> → ${esc(r.defenderName)} 生命 ${displayNumber(r.hpBefore)}→${displayNumber(r.hpAfter)}`);
  if(r.damageModel==='member-health'&&r.defenderScale!=='hero'&&r.membersBefore!==undefined&&r.membersAfter!==undefined&&r.membersBefore!==r.membersAfter)lines.push(`<span class="dim">${ui("减员")} ${r.membersBefore-r.membersAfter}</span>`);
  if(r.overflowDamage)lines.push(`<span class="dim">${ui("其中余伤传递")} ${displayNumber(r.overflowDamage)}</span>`);
  if(r.splashDamage)lines.push(`<span class="dim">${ui("其中溅射")} ${displayNumber(r.splashDamage)}</span>`);
  if(r.barrierAbsorbed)lines.push(`<span class="dim">${ui("屏障吸收")} ${displayNumber(r.barrierAbsorbed)}</span>`);
  return lines.join('<br>');
}

/** 渲染日志：每条一行 + 可展开的完整数值管线明细（有 resolution 的才给详情按钮） */
export function renderLogEntries(state: Pick<AppState, 'expandedLog'>, b: SmallBattle | MassBattle): string {
  const visibleLog = b.isOver() ? b.log : b.visibleLog('ally');
  const entries = visibleLog.slice(-40);
  if (!entries.length) return ui('（暂无记录）');
  const startIdx = visibleLog.length - entries.length;
  return entries
    .map((l, i) => {
      const idx = startIdx + i;
      const hasDetail = !!l.resolution;
      const expanded = state.expandedLog.has(idx);
      const text = battleLogText(l, b);
      const roundTag = l.kind === 'round' ? ` <span class="tag round">${esc(text)}</span>` : '';
      // 非战斗日志行（回合分隔、布阵、先攻）只展示原文
      if (!hasDetail) {
        return `<div class="logline${l.kind === 'round' ? ' roundline' : ''}">${esc(text)}${roundTag}</div>`;
      }
      return `<div class="logline">
        <span class="logline-main">${esc(text.split('\n')[0] ?? '')}</span>
        <button data-action="log-detail" data-i="${idx}">${ui(expanded ? '收起' : '明细')}</button>
        ${expanded ? `<div class="log-detail">${logDetailHtml(l)}</div>` : ''}
      </div>`;
    })
    .join('\n');
}
