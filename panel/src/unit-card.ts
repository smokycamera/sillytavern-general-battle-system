import { armsStatusLabels, energyOverloadThreshold, isArmsV2, shieldDetail } from '../../engine/src/arms.js';
import { equipmentLoadLabel } from '../../engine/src/body.js';
import { memberDurability, strengthDescription } from '../../engine/src/combat-model.js';
import { classMismatchHint, diceAvg } from '../../engine/src/data/weapons.js';
import { displayNumber } from '../../engine/src/display-number.js';
import { enhancementLabel, trainingDamage, trainingEdge } from '../../engine/src/enhancements.js';
import { equipmentCapacity } from '../../engine/src/equipment-load.js';
import {
  type Ability, BODY, type Combatant, MassBattle, SMALL_RULES, type Trait, WEAPON_CLASSES,
  abilityUsabilityReason, activeTraitIds, approx, armorDR, autoTraitLabel, concealmentLabel,
  effectiveProtection, equipmentTraitIds, fatigueLimit, fatiguePenalty, fieldModsFor, gradedTraitEnabled,
  independentSkillDamageScale, isAirborne, looseFormation, moraleLabel, postureActive, postureLabel,
  regenerationAmount, scaleLabel, skillConditionDescription, standardConditionMap, traitDisplayName,
  traitLevel, traitPenetrationBonus, traitPrerequisiteReason, traitSourceActive, traitStatAdjustments,
  worksLabel, woundedLabel, xpProgress,
} from '../../engine/src/index.js';
import { instanceVarianceLabel } from '../../engine/src/instance-variance.js';
import { formationWeaponRange } from '../../engine/src/melee.js';
import { hasMemberHealth } from '../../engine/src/member-health.js';
import { anchoredProtection, anchoredWeapon, anchoredWeaponLabel, armorEffectLabel } from '../../engine/src/power-anchors.js';
import { abilityCost, spCapacity, spRecovery } from '../../engine/src/resources.js';
import { moveEffectDescription } from '../../engine/src/skill-movement.js';
import { gridWeaponRange } from '../../engine/src/small/weapon-range.js';
import { movementLabel } from '../../engine/src/tactics.js';
import { BODY_LABELS, isVehicleBody } from '../../engine/src/vehicle-size.js';
import { zoneEffectDescription } from '../../engine/src/zone-skills.js';
import { battleReason } from './battle-display.js';
import { battleAwards } from './battle-settlement.js';
import { memberHealthPanel } from './combat-model-view.js';
import { abilityDescription, itemValueSummary } from './item-description.js';
import { unitModifierSummary } from './numeric-description.js';
import { archName, esc, resourceLabel, unitSeq, unitStatusNames, xpText } from './panel-labels.js';
import { type PanelState, fieldLabel } from './panel-state.js';
import { playerTraitDescription, playerTraitLevelDescription } from './player-trait-description.js';
import { ui } from './ui-language.js';

export interface UnitCardContext extends PanelState {
  inventoryContext(): string;
}

export function unitHtml(panel: UnitCardContext, u: Combatant, index: number, inBattle: boolean, ride = ''): string {
  const { state, reg, visibleUnitRecord, currentBattle, battleFieldTags } = panel;
  if (!visibleUnitRecord(u)) return '';
  const battle = currentBattle(); const physical = inBattle && battle instanceof MassBattle ? battle.effectiveUnit(u) : u; const concealment = battle && concealmentLabel(battle.observationContext(), u);
  const pressure = inBattle && battle ? moraleLabel({ ...battle.observationContext(), units: battle.visibleCombatants('ally') }, u, reg) : '';
  const isActive = inBattle && state.small?.active?.id === u.id;
  const cls = [`unit`, u.side, u.status === 'dead' ? 'dead' : '', u.status === 'routing' ? 'routing' : '', u.status === 'fled' ? 'fled' : '', isActive ? 'active' : ''].join(' ');
  const statusWord = u.status === 'dead' ? ' †' : u.status === 'ready' ? '' : ' ' + (u.status === 'dying' ? '‼' : '') + ui(unitStatusNames[u.status]);
  const morale = u.morale !== undefined ? ' ' + ui('士气{value}', { value: displayNumber(u.morale) }) : '';
  const fat = fatiguePenalty(u) > 0 ? ' ' + ui('疲劳{value}', { value: Math.floor(u.fatigue) }) : '';
  const engage = u.engagedWith.length ? ' ⚔' : '';
  const pos = inBattle && u.pos !== undefined ? '｜' + ui('阵位{value}', { value: u.pos }) : '';
  const marks = `${u.id === state.protagonistId ? '<span class="badge">★</span>' : ''}${u.side === 'ally' && u.id === state.commanderId ? '<span class="badge">⚑</span>' : ''}`;
  const seq = unitSeq(u);
  const encTag = !inBattle && state.encounterIds.has(u.id) ? `<span class="tag">${ui("遭遇")}</span>` : '';
  const prog = u.rulesVersion === 'v2' || u.scale !== 'mook' ? xpProgress(u) : null;
  let xpTxt = '';
  if ((u.rulesVersion === 'v2' || u.scale !== 'mook') && u.xp !== undefined && !inBattle) {
    xpTxt = prog ? `｜${ui("本级经验")} ${xpText(prog.current, 'down')}/${prog.next}` : `｜${ui("累计经验")} ${xpText(u.xp ?? 0, 'down')}${ui("（满级）")}`;
  }
  const rosterCtl = !inBattle
    ? `<details class="unit-tools"><summary>${ui("单位操作")}</summary><div class="row">
        ${u.side === 'ally' ? `<button data-action="roster-proto" data-id="${esc(u.id)}">${ui(u.id === state.protagonistId ? '主控·满士气锁定（点击取消）' : '设为主控（锁满士气）')}</button><button data-action="roster-commander" data-id="${esc(u.id)}">${ui(u.id === state.commanderId ? '当前指挥' : '设为指挥')}</button>` : ''}
        <button data-action="roster-del" data-i="${index}">${ui("移出参战名单")}</button>
      </div></details>`
    : '';
  const expanded = state.expandedUnits.has(u.id);
  const level = ui(isVehicleBody(u.body) ? '平台等级{value}' : '训练{value}', { value: u.level });
  const training = !inBattle && u.rulesVersion === 'v2'
    ? ui(scaleLabel(u)) + ' · ' + level + esc(enhancementLabel(u.bonuses, ui)) + ' · '
    : ui('等级{value}', { value: u.level }) + (u.archetype ? '·' + archName(u.archetype) : '') + '｜';
  return `<div class="${cls}" data-unit="${esc(u.id)}">
    <div class="nm">${marks}${esc(u.name)}${seq ? `<span class="seq">#${seq}</span>` : ''}${encTag}${statusWord}</div>
    <div class="st">${training}${ui(u.scale === 'hero' ? '生命' : '人数')} <b class="hp-value">${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}</b>${!inBattle && u.rulesVersion === 'v2' ? '' : morale + fat + engage + pos + (isAirborne(physical) ? ' · ' + ui('空中') : '') + xpTxt}</div>
    ${hasMemberHealth(u)?`<div class="sub">${esc(strengthDescription(u, ui))}</div>`:''}${woundedLabel(u) ? `<div class="sub">${esc(woundedLabel(u, false, ui))}</div>` : ''}
    ${prog ? `<div class="xpbar" title="${ui('本级经验 {current}/{next} · 累计{total}', { current: xpText(prog.current, 'down'), next: prog.next, total: xpText(u.xp ?? 0, 'down') })}"><i style="width:${Math.min(100, Math.round((prog.current / prog.next) * 100))}%"></i></div>` : ''}
    ${concealment ? `<div class="sub">${esc(concealment)}</div>` : ''}
    ${pressure ? `<div class="sub morale-pressure">${esc(pressure)}</div>` : ''}
    <div class="row" style="margin-top:2px"><button data-action="unit-detail" data-id="${esc(u.id)}">${ui(expanded ? '收起详情' : '详情')}</button></div>
    ${expanded ? `<div class="unit-detail">${unitDetailHtml(panel, u, battleFieldTags())}</div>` : ''}
    ${ride}
    ${rosterCtl}
  </div>`;
}

/** 单位详情：属性 + 装备（含实际减伤）+ 技能 + 特质 + 环境修正 + 生成审计 */
export function unitDetailHtml(panel: UnitCardContext, u: Combatant, fieldTags: string[]): string {
  const { state, reg, currentBattle, plannedFieldTags } = panel;
  const rows: string[] = [];
  const modern=u.combatModel==='cohort-v2',protection=(channel:'kinetic'|'thermal'|'arcane')=>modern?anchoredProtection(u,channel):effectiveProtection(u,channel);
  if (u.tacticalPose) rows.push(`<div class="eq"><b>${esc(postureLabel(u, standardConditionMap())!)}</b> · 正面防御提高2，盾墙/拒马按实际装备与受击方式启用；侧后方可绕过</div>`);
  const worksUnit = currentBattle()?.combatants.find((c) => c.id === u.id), works = worksUnit && worksLabel(worksUnit);
  if (works) rows.push(`<div class="eq" data-role="works"><b>${ui("工事")}</b> ${esc(works)}</div>`);
  rows.push(`<div class="stat-grid">`);
  const atkPlus = (u.base.atk >= 0 ? '+' : '') + displayNumber(u.base.atk);
  rows.push(`<span>${ui("攻")} <b>${atkPlus}</b></span>`);
  rows.push(`<span>${ui("防")} <b>${displayNumber(u.base.def)}</b></span>`);
  rows.push(`<span>${ui("速")} <b>${displayNumber(u.base.spd)}</b></span>`);
  if (modern) rows.push(`<div class="sub">${ui('{label}：命中／规避 +{edge} · 输出 ×{damage}', {
    label: ui(isVehicleBody(u.body) ? '平台加成' : '训练加成'), edge: trainingEdge(u.level),
    damage: approx(trainingDamage(u.level, currentBattle()?.rules ?? SMALL_RULES), 2),
  })}${u.bonuses ? ' · ' + ui('单位强化') + esc(enhancementLabel(u.bonuses, ui)) : ''}</div>`);
  rows.push(`<span>${ui(u.scale === 'hero' ? '生命' : isVehicleBody(u.body) ? '载具数' : '人数')} <b>${displayNumber(u.hp)}/${displayNumber(u.base.hpMax)}</b></span>`);
  if(u.combatModel&&u.scale!=='hero')rows.push(`<span>${ui(isVehicleBody(u.body) ? '单个载具最大生命' : '单个成员最大生命')} <b>${displayNumber(memberDurability(u))}</b></span>`);
  if (u.base.moraleMax !== undefined) rows.push(`<span>${ui("士气")} <b>${displayNumber(u.base.moraleMax)}</b></span>`);
  if (woundedLabel(u)) rows.push(`<span>${esc(woundedLabel(u, false, ui))}</span>`);
  if (u.rulesVersion === 'v2' && activeTraitIds(u).includes('regen')) rows.push(`<span>${ui("本次结算可再生")} <b>${displayNumber(regenerationAmount(u, reg))}</b></span>`);
  rows.push(`</div>`);
  rows.push(memberHealthPanel(u));
  if (u.combatModel && u.scale !== 'hero') rows.push(`<details><summary>${ui("编队规则")}</summary><p>${ui("人数与成员耐久分别结算。参战规模随现员增长，地形与阵位限制展开；减员后火力同步下降。")}</p></details>`);

  // 装备（武器/护甲，hero 刻度）
  for(const label of armsStatusLabels(u, false))rows.push('<div class="sub">'+esc(label)+'</div>');
  if (u.weapon) {
    const atkTimes = u.weapon.attacks && u.weapon.attacks > 1 ? ` ×${u.weapon.attacks}` : '';
    const reload = u.weapon.reload ? ' ' + ui('装填{value}', { value: u.weapon.reload }) : '';
    const projected = anchoredWeapon(u.weapon,u.cannonAmmo,u.damageModel)!, segment = (diceAvg(projected.baseDice)+(projected.apDice?diceAvg(projected.apDice):0))*(projected.damageScale??1);
    // R15 重击：基础单段命中均值不低于同级能量盾的过载阈值。
    const overload = isArmsV2(u.armsModel) && segment >= energyOverloadThreshold(u.weapon.recipe?.power ?? u.weapon.level ?? 5) ? ' · ' + ui('能让能量盾过载') : '';
    const range = ui('格子射程{grid}／会战{formation}阵距', {grid:gridWeaponRange(u.weapon,true,u.armsModel), formation:formationWeaponRange(u.weapon)});
    if(modern)rows.push(`<div class="eq"><b>${ui("武器")}</b> ${esc(u.weapon.name)} L${u.weapon.level??5}${esc(enhancementLabel(u.weapon.recipe?.bonuses, ui))}：${esc(anchoredWeaponLabel(projected,u.damageModel,u.artilleryModel,u.sprayerDamageMultiplier,u.sprayerGroupDamageMultiplier,ui))}${overload} · ${range}${reload}</div>`);
    else rows.push(`<div class="eq"><b>${ui("武器")}</b> ${esc(u.weapon.name)}：${esc(u.weapon.baseDice)}${u.weapon.apDice ? ` +破甲${esc(u.weapon.apDice)}` : ''}｜射程${u.rulesVersion === 'v2' ? gridWeaponRange(u.weapon, false) + '格／会战' + (u.weapon.range ?? 0) + '阵距' : u.weapon.range ?? 0}${atkTimes}${reload}${u.rulesVersion === 'v2' ? ' · 穿透' + displayNumber(u.weapon.penetration ?? 0) + ' · ' + ({ kinetic: '动能', thermal: '热能', arcane: '奥术' })[u.weapon.channel ?? 'kinetic'] : u.weapon.tags?.length ? '｜' + esc(u.weapon.tags.join(',')) : ''}</div>`);
  }
  if (u.armor) {
    if (u.armor.protection) {
      const protectionStats = (['kinetic', 'thermal', 'arcane'] as const).map(channel =>
        ui('{label}{value}', {label:ui(({ kinetic: '动能', thermal: '热能', arcane: '奥术' })[channel]), value:displayNumber(protection(channel))})).join(' / ');
      const effect = modern ? armorEffectLabel(u, ui) : '';
      rows.push(`<div class="eq"><b>${ui("通道防护")}</b> L${u.armor.level??5}${esc(enhancementLabel(u.armor.recipe?.bonuses, ui))} · ${protectionStats}${effect ? ' · ' + esc(effect) : ''} · ${ui('负重{value}', {value:displayNumber(u.armor.load ?? 0)})}</div>`);
    } else {
    const tierNames = ['无甲', '轻甲', '中甲', '重甲', '超重甲'];
    // 实际减伤 = (基础档+特质档修正，封顶4档) 表值 × 护甲效率，最终封顶 90%
    const rules = state.mass ? state.mass.rules : SMALL_RULES;
    const dr = Math.round(armorDR(u, rules, reg) * 100);
    let tierBonus = 0;
    for (const id of u.traits) {
      for (const e of reg.get(id)?.effects ?? []) if (e.kind === 'armorTier') tierBonus += e.value;
    }
    const overflow = (u.armor.tier ?? 0) + tierBonus > 4;
    const gapHint = (u.armor.tier ?? 0) > 0
      ? `<span class="dim">｜等级差压制：武器每低于护甲 1 级再 +4% 减伤（合计封顶 90%）</span>`
      : '';
    rows.push(`<div class="eq"><b>${ui("护甲")}</b> ${esc(u.armor.name)}：${tierNames[u.armor.tier] ?? u.armor.tier}档${u.armor.drScale && u.armor.drScale !== 1 ? `（效率×${displayNumber(u.armor.drScale)}）` : ''}｜实际减伤 <b>${dr}%</b>${gapHint}${overflow ? '<span class="dim">（特质护甲加成超出4档上限，溢出无效）</span>' : ''}</div>`);
    }
  }
  if (u.shield && u.rulesVersion === 'v2') rows.push(`<div class="eq"><b>${ui("盾")}</b> ${esc(u.shield.name ?? ui('盾牌'))}${esc(enhancementLabel(u.shield.recipe?.bonuses, ui))}：${esc(shieldDetail(u, ui))}</div>`);
  if (u.gear?.length) {
    rows.push(`<div class="eq"><b>${ui("佩戴")}</b> ${u.gear.map((g) => esc(g.name) + '（' + esc(itemValueSummary(g, g.name)) + '）').join('、')}</div>`);
  }

  // 技能
  if (u.abilities.length) {
    rows.push(`<b class="detail-label">${ui("技能")}</b>`);
    rows.push(`<div class="detail-list">${u.abilities.map((a) => `<div><b>${esc(a.name)}</b> L${a.power??5}${esc(enhancementLabel(a.bonuses))}${a.desc && (u.rulesVersion !== 'v2' || a.effectVersion) ? ` <span class="dim">${esc(abilityDescription(a))}</span>` : ''}<div class="sub">${abilityEffectLabel(panel, a, u).map(esc).join('；')}</div>${u.rulesVersion === 'v2' ? '<span class="dim"> · ' + ui('已学') + ' · ' + esc(battleReason(abilityUsabilityReason(u, a) ?? '已准备可用')) + (a.cost ? ' · ' + esc(ui(resourceLabel(a.cost.resource))) + ' ' + displayNumber(abilityCost(u, a)!.amount) : '') + '</span>' : ''}</div>`).join('')}</div>`);
  }
  if (u.barrier) {
    const layers = u.barrier.stacking === 'layers-v1' ? u.barrier.grants : undefined;
    const details = layers?.filter(g => !g.legacy).map(g => {
      const source = g.effectSourceId ? u.traitSources?.find(s => s.id === g.effectSourceId) : undefined;
      const duration = g.battleLong ? '本场' : source ? source.duration.kind === 'permanent' ? '永久' : source.remaining + (source.duration.kind === 'battles' ? '场' : '轮') : g.duration + '轮';
      return (g.defenses?.[0] ? 'L' + g.defenses[0].power + ' ' : '') + displayNumber(g.remaining) + '点 / ' + duration;
    });
    if (layers?.some(g => g.legacy)) details!.push('旧保护组 ' + displayNumber(Math.max(...layers.filter(g => g.legacy).map(g => g.remaining))) + '点，沿用各来源原期限');
    rows.push('<p class="sub">屏障 '+displayNumber(u.barrier.remaining)+' 点 · '+(details ? esc(details.join('；')) : '剩余 '+u.barrier.duration+' 轮')+'</p>');
  }
  if (u.weapon?.recipe?.stabilized) rows.push('<div class="sub">车载行进稳定 · 移动射击免罚 · 仍须装填且可能遭近战借机</div>');
  if (u.rulesVersion === 'v2') rows.push(`<div class="sub">${esc(equipmentLoadLabel(u, ui))}</div>`);
  if (u.numericModel && u.bonuses) rows.push('<div class="sub">本体修正：'+esc(unitModifierSummary(u))+'</div>');
  if (u.rulesVersion === 'v2' && u.body && u.body !== 'human') rows.push(`<div class="sub">${ui(BODY_LABELS[u.body])}${u.armor?.protection ? '' : ' · 有效防护 ' + displayNumber(protection('kinetic')) + '/' + displayNumber(protection('thermal')) + '/' + displayNumber(protection('arcane')) + '（动能/热能/奥术）'} · 负重容量${equipmentCapacity(u)}</div>`);
  if (looseFormation(u)) rows.push('<div class="sub">疏散队形 · 未接敌时范围暴露减半 · 近战展开减半、防御降低1；固守后收拢</div>');
  if (u.rulesVersion === 'v2') rows.push('<div class="sub">' + ui('移动 {movement} · 基础速度{tier}档 · 精力 {current}/{capacity}', {
    movement: movementLabel(u, plannedFieldTags(), ui), tier: u.speedTier ?? BODY[u.body ?? 'human'].movement,
    current: approx(u.resources.SP ?? 0, 1, 'down'), capacity: displayNumber(spCapacity(u)),
  }) + (u.resourceModel ? ui(' · 自然恢复 {recovery}/轮 · 空过休整恢复×3 · 疲劳 {fatigue}/{limit}', {
    recovery: approx(spRecovery({ ...u, status: 'ready', resources: { ...u.resources, SP: 0 } })),
    fatigue: approx(u.fatigue, 1, 'down'), limit: displayNumber(fatigueLimit(u)),
  }) : '') + '</div>');
  if(u.combatModel&&u.scale==='hero'&&u.moraleState?.damagePenalty)rows.push('<p class="sub">累计受创压力 '+displayNumber(u.moraleState.damagePenalty)+'，影响本场士气；不溃能力免疫惊退。</p>');
  if (u.mount) rows.push('<div class="sub">' + ui('骑乘 · 占格更大 · 机动提高') + '</div>');
  for (const gear of [u.weapon, u.sidearm, u.shield]) if (gear?.recipe && gear.name) { const hint = classMismatchHint(gear.name, gear.recipe.mechanism, ui); if (hint) rows.push('<div class="sub">' + esc(hint) + '</div>'); if (gear.recipe.variance) rows.push('<div class="sub">' + esc(gear.name + ' · ' + instanceVarianceLabel(gear.recipe.variance, ui)) + '</div>'); }
  if (u.weapon?.recipe) {
    const recipe = u.weapon.recipe;
    const facts = [
      ui('{label}{level}', { label: ui(isVehicleBody(u.body) ? '平台等级' : '训练'), level: u.level }),
      ui('装备等级{level}', { level: recipe.power }) + enhancementLabel(recipe.bonuses, ui),
      ui('体型{body}', { body: ui(BODY_LABELS[u.body ?? 'human']) }),
      ui('品质{value}', { value: recipe.quality ?? '—' }),
      ui(WEAPON_CLASSES[recipe.mechanism]?.name ?? recipe.mechanism),
      ui('穿透{value}', { value: displayNumber((modern ? anchoredWeapon(u.weapon, u.cannonAmmo, u.damageModel)?.penetration : u.weapon.penetration) ?? 0) }),
      ui('物品编号 {id}', { id: u.weapon.id }),
    ];
    rows.push(`<details><summary>${ui("装备属性")}</summary><div class="sub">${esc(facts.join(' · '))}</div></details>`);
  }
  if (u.generationWarnings?.length) rows.push(`<details><summary>${ui("生成说明")}</summary><div class="sub">${u.generationWarnings.map(esc).join('；')}</div></details>`);

  // 特质
  const equipmentTraits = equipmentTraitIds(u);
  if (equipmentTraits.length) rows.push(`<div class="eq" data-role="equipment-traits"><b>${ui("装备自动特质")}</b> ${equipmentTraits.map(id => esc(autoTraitLabel(id, u))).join('、')} · 来自${esc(equipmentTraits.includes('loose-formation') && !equipmentTraits.some(id => id !== 'loose-formation') ? u.weapon?.name ?? '主武器' : u.armor?.name ?? '护甲')}</div>`);
  const traitAdjustments = Object.entries(traitStatAdjustments(u, reg));
  if (traitAdjustments.length) rows.push(`<div class="eq"><b>${ui("当前特质修正")}</b> ${traitAdjustments.map(([key, value]) => `${({ atk: '攻击', def: '防御', spd: '先攻速度', morale: '士气' } as Record<string, string>)[key]}${value > 0 ? '+' : ''}${displayNumber(value)}`).join(' · ')}</div>`);
  if (activeTraitIds(u).length) {
    // 前提不满足的特质照常列出，但标明未生效及原因（如个体写了骑射却没有坐骑）。
    const currentWeapon = anchoredWeapon(u.weapon, u.cannonAmmo, u.damageModel) ?? u.weapon;
    const penetrationBonus = () => traitPenetrationBonus(u, currentWeapon, !!currentWeapon?.tags?.includes('ranged'), currentWeapon?.penetration ?? 0);
    const inactive = (id: string) => u.rulesVersion === 'v2' ? traitPrerequisiteReason(u, id)
      ?? (id === 'shield-wall' && !postureActive(u, standardConditionMap()) ? '尚未有效固守或当前不能行动；仅正面远程命中触发'
        : id === 'ap-weapon' && penetrationBonus() === 0 ? '当前武器无法增加穿透' : undefined) : undefined;
    const active = activeTraitIds(u), shown = (id: string) => traitDisplayName(u, id, ui(reg.get(id)?.name ?? id), active);
    const names = active.map((id) => shown(id) + (inactive(id) ? ui('（未生效）') : '')).join('、');
    rows.push(`<div class="eq"><b>${ui("特质")}</b> ${esc(names)}</div>`);
    // 已完成分级的特质按各自规则门控显示累计效果。
    const effect = (id: string, trait: Trait) => gradedTraitEnabled(u, id) ? playerTraitLevelDescription(id, traitLevel(u, id, active), u.traitLevelModel, u.commandRangeModel, u.recoveryModel, u.flightModel) + (id === 'ap-weapon' ? ui('；当前主武器实际穿透+{value}', { value: displayNumber(penetrationBonus()) }) : '') : ui(playerTraitDescription(trait));
    rows.push(`<details><summary>${ui("特质效果")}</summary>${active.map((id) => { const trait = reg.get(id), reason = inactive(id); return `<div>${esc(shown(id))}：${reason ? `<b>${ui("未生效：")}${esc(battleReason(reason))}</b>${ui('。')}` : ''}${esc(trait ? effect(id, trait) : '未知定义')}</div>`; }).join('')}</details>`);
  }
  const currentSources = u.traitSources?.filter(source => traitSourceActive(u, source)) ?? [];
  if (currentSources.length) {
    rows.push(`<div class="trait-sources" data-role="trait-sources">${currentSources.map((source) => {
      const duration = source.duration.kind === 'permanent' ? '永久' : `剩余${displayNumber(source.remaining)}${source.duration.kind === 'rounds' ? '个战斗整轮' : '场战斗'}`;
      const effects = (source.conditionIds ?? []).map((id) => {
        const def = standardConditionMap().get(id), condition = u.conditions.find(c => c.effectSourceId === source.id && c.id === id);
        if (source.conditions !== undefined && !condition) return '';
        const description = condition ? skillConditionDescription({ op: 'condition', conditionId: id, dur: condition.dur, magnitude: condition.magnitude, potency: condition.potency, defensePower: condition.defensePower }, u) : def?.desc ?? '';
        return `<div><b>${esc(def?.name ?? id)}</b>：${esc(description)}</div>`;
      }).join('');
      return `<div><b>${esc(source.name)}</b> · ${duration}<div>${source.traitIds.map((id) => esc(reg.get(id)?.name ?? id) + (source.traitLevels?.[id] === undefined ? '' : 'L' + source.traitLevels[id])).join('、')}</div>${effects}${source.kind !== 'equipment' && !currentBattle() ? `<button data-action="trait-source-revoke" data-unit="${esc(u.id)}" data-source="${esc(source.id)}" data-revision="${state.factRevision}" data-context="${esc(panel.inventoryContext())}">${ui("解除此效果")}</button>` : ''}</div>`;
    }).join('')}</div>`);
  }

  // 环境修正（fieldMod 特质 × 当前战场环境）
  if (fieldTags.length) {
    const mods = fieldModsFor(u, fieldTags, reg);
    if (mods.length) {
      const parts = mods.map((m) => `${m.kind === 'atk' ? '攻' : m.kind === 'def' ? '防' : '士气'}${m.value > 0 ? '+' : ''}${displayNumber(m.value)}`);
      rows.push(`<div class="eq"><b>${ui("环境")}</b> ${esc(fieldLabel(fieldTags))}：${parts.join('，')}</div>`);
    }
  }

  // 状态（战斗内）
  if (u.conditions.length) {
    rows.push(`<div class="eq"><b>${ui("状态")}</b> ${u.conditions.filter((c) => c.dur > 0).map((c) => esc(standardConditionMap().get(c.id)?.name ?? c.id) + ' ' + c.dur + '次').join('、')}</div>`);
  }

  // 生成审计
  if (u.genAudit) {
    rows.push(`<details><summary>${ui("生成计算依据")}</summary><div class="eq dim"><b>${ui("随机记录号")}</b> <code>${esc(u.genAudit.seed)}</code>${u.genAudit.variance ? '<br>' + esc(instanceVarianceLabel(u.genAudit.variance, ui)) : ''}${u.genAudit.deltas && Object.keys(u.genAudit.deltas).length ? `｜浮动：${esc(JSON.stringify(u.genAudit.deltas))}` : ''}</div></details>`);
  }
  return rows.join('');
}

function abilityEffectLabel(panel: PanelState, a: Ability, target: Combatant, actor: Combatant = target): string[] {
  const { reg, currentBattle } = panel;
  return a.effects.map((e) => {
    switch (e.op) {
      case 'damage': if (a.damageBasis) return `${a.damageBasis === 'shield' ? '以盾牌' : '以所持武器'}出手${e.shape === 'burst' ? '（范围）' : ''}`; return `伤害约${Math.round((diceAvg(e.baseDice) + (e.apDice ? diceAvg(e.apDice) : 0)) * (a.damageScale ?? 1) * independentSkillDamageScale(actor, a, currentBattle()?.rules ?? SMALL_RULES))}${e.shape === 'burst' ? '（范围）' : ''}`;
      case 'trait': return `获得${reg.get(e.traitId)?.name ?? e.traitId}，持续${displayNumber(e.dur)}轮`;
      case 'zone': return zoneEffectDescription(target.recoveryModel && !a.itemEffectModel && e.kind === 'healing' ? {...e,amount:(e.amount ?? 4 + e.power * 3) * 1.5} : e);
      case 'move': return moveEffectDescription(e, a);
      case 'barrier': return `屏障吸收${displayNumber(e.amount)}点伤害，持续${displayNumber(e.dur)}轮`;
      case 'heal': return `恢复${e.amount !== undefined ? displayNumber(e.amount * (target.recoveryModel && e.power !== undefined && !a.itemEffectModel ? 1.5 : 1)) : e.dice}生命`;
      case 'condition': return `${e.onDamage ? '造成损伤后' : e.onHit ? '命中后' : ''}${standardConditionMap().get(e.conditionId)?.name ?? e.conditionId}：${skillConditionDescription(e, target)}，${displayNumber(e.dur)}轮${e.saveDC ? '，抵抗难度' + displayNumber(e.saveDC) : ''}`;
      case 'push': return `${e.onHit ? '命中后' : ''}${e.direction === 'towards' ? '拉近' : '推开'}目标1格`;
      case 'dispel': return `解除${displayNumber(e.count)}项${e.polarity === 'negative' ? '负面' : '有益'}效果`;
      case 'resource': return ui('{resource}变化： {value}', { resource: ui(resourceLabel(e.resource)), value: (e.amount >= 0 ? '+' : '') + displayNumber(e.amount) });
      case 'morale': return ui('士气 {value}', { value: (e.amount >= 0 ? '+' : '') + displayNumber(e.amount) });
      case 'summon': return /^conjured:(10|[1-9])$/.test(e.templateId) ? `召唤临时造物 L${e.templateId.split(':')[1]} ×${displayNumber(e.count)}，下一轮行动` : `召唤：${e.templateId} ×${displayNumber(e.count)}`;
    }
  });
}

/** 角色子界面展示主控绑定档案；离场也保留近况，主控只赋予满士气锁定。 */
export function renderRole(panel: UnitCardContext): string {
  const { state, reg, currentBattle, protagonistUnit, battleFieldTags } = panel;
  const hero = protagonistUnit();
  if (!hero) {
    return `<section>
      <h2>${ui("👤 角色")}</h2>
      <span class="sub">${ui("在队伍的单位操作中设定主控，锁定该单位满士气，并可查看近况。")}</span>
    </section>`;
  }
  if (hero.rulesVersion === 'v2') {
    const current = currentBattle()?.combatants.find((u) => u.id === hero.id) ?? hero;
    const progress = xpProgress(hero), opened = state.expandedUnits.has('role:' + hero.id);
    const status = [
      ui(current.scale === 'hero' ? '生命' : '人数') + ' ' + displayNumber(current.hp) + '/' + displayNumber(current.base.hpMax),
      ui('训练{value}', { value: hero.level }),
      progress ? ui('本级经验{current}/{next}', { current: xpText(progress.current, 'down'), next: progress.next }) : '',
      ui('累计经验') + ' ' + xpText(hero.xp ?? 0, 'down'),
    ].filter(Boolean).join(' · ');
    return `<section class="role-overview"><h2>${ui("主角近况")} <small>${esc(hero.name)}</small></h2><p>${esc(status)}</p><div class="row"><button data-action="role-detail" data-id="${esc(hero.id)}">${ui(opened ? '收起详情' : '装备与状态')}</button><button data-action="role-inject">${ui("发送当前近况")}</button></div>${opened ? '<div class="role-details">' + unitDetailHtml(panel, current, battleFieldTags()) + '</div>' : ''}</section>`;
  }
  const prog = xpProgress(hero);
  const xpLine = prog
    ? `${ui("本级经验")} <b>${xpText(prog.current, 'down')}</b>/${prog.next}` + (hero.level < 10 ? `（距 ${xpText(prog.next - prog.current, 'up')} 升级）` : '')
    : `${ui("经验")} <b>${displayNumber(hero.xp ?? 0)}</b>${ui("（满级）")}`;
  const tierNames = ['无甲', '轻甲', '中甲', '重甲', '超重甲'];
  const equip = hero.weapon
    ? `<div class="eq"><b>${ui("武器")}</b> ${esc(hero.weapon.name)}：${esc(hero.weapon.baseDice)}${hero.weapon.apDice ? ` +破甲${esc(hero.weapon.apDice)}` : ''}｜射程${hero.weapon.range ?? 0}${hero.weapon.attacks && hero.weapon.attacks > 1 ? ` ×${hero.weapon.attacks}` : ''}${hero.weapon.reload ? ` 装填${hero.weapon.reload}` : ''}</div>`
    : '';
  const armor = hero.armor
    ? `<div class="eq"><b>${ui("护甲")}</b> ${esc(hero.armor.name)}（${tierNames[hero.armor.tier] ?? hero.armor.tier}档${hero.armor.drScale && hero.armor.drScale !== 1 ? ` 效率×${displayNumber(hero.armor.drScale)}` : ''}）</div>`
    : '';
  const trinket = hero.gear?.length ? `<div class="eq"><b>${ui("佩戴")}</b> ${hero.gear.map((g) => esc(g.name)).join('、')}</div>` : '';
  const conds = hero.conditions.length ? `<div class="eq"><b>${ui("状态")}</b> ${hero.conditions.map((c) => esc(c.id) + '(' + c.dur + ')').join('、')}</div>` : '';
  const traits = hero.traits.length ? `<div class="eq"><b>${ui("特质")}</b> ${esc(hero.traits.map((id) => reg.get(id)?.name ?? id).join('·'))}</div>` : '';
  const opened = state.expandedUnits.has(`role:${hero.id}`);
  return `<section>
    <h2>${ui("👤 角色")} <small class="sub">主控 · ${esc(hero.name)}</small></h2>
    <div class="role-card">
      <div class="row" style="gap:12px">
        <div><span class="dim">${ui("等级")}</span> <b>${ui("等级")}${hero.level}</b></div>
        <div><span class="dim">${xpLine}</span></div>
      </div>
      <div class="stat-grid">
        <span>${ui("攻")} <b>${hero.base.atk >= 0 ? '+' + displayNumber(hero.base.atk) : hero.base.atk}</b></span>
        <span>${ui("防")} <b>${displayNumber(hero.base.def)}</b></span>
        <span>${ui("速")} <b>${displayNumber(hero.base.spd)}</b></span>
        <span>${ui("生命")} <b>${displayNumber(hero.hp)}/${displayNumber(hero.base.hpMax)}</b></span>
        ${hero.base.moraleMax !== undefined ? `<span>${ui("士气")} <b>${displayNumber(hero.base.moraleMax)}</b></span>` : ''}
      </div>
      ${opened ? equip + armor + trinket + conds + traits : ''}
      <div class="row" style="margin-top:4px"><button data-action="role-detail" data-id="${esc(hero.id)}">${opened ? '收起装备状态' : '展开装备/状态'}</button>
      <button data-action="role-inject">${ui("发送角色状态 → 给AI")}</button></div>
    </div>
  </section>`;
}

/** 战后经验结算区（战斗结束时显示） */
export function renderXp(panel: PanelState): string {
  const { state, currentBattle } = panel;
  const b = currentBattle();
  if (!b || !b.isOver()) return '';
  const awards = battleAwards(b, state.commanderId);
  if (!awards.length) return '';
  const rows = awards.map(a => `<div class="orderline"><b>${a.side === 'enemy' ? '敌方' : a.side === 'neutral' ? '第三方' : '我方'} · ${esc(a.name)}</b><span class="cp">+${xpText(a.total)} ${ui("经验")}</span></div>`).join('');
  const calculation = awards
    .map((a) => `<div class="orderline"><b>${a.side === 'enemy' ? '敌方' : a.side === 'neutral' ? '第三方' : '我方'} · ${esc(a.name)}</b> ${ui("原始击杀")}${xpText(a.kills)} + 参战${xpText(a.participation)}${a.command ? ` + 指挥${xpText(a.command)}` : ''}${a.startMembers !== undefined ? `<br>${ui("合计")}${xpText(a.rawTotal ?? 0)} ÷ ${a.populationBasis === 'capacity' ? '编制基数' : '开战实到'}${a.startMembers} × 存活比例${approx((a.survivalRatio ?? 0) * 100, 0)}%（${a.survivingMembers}/${a.startMembers}）` : ''} = <span class="cp">${xpText(a.total)} ${ui("成长经验")}</span></div>`)
    .join('');
  return `<section>
    <h2>${ui("经验结算")}</h2>
    ${rows}
    <div class="row">${state.xpSettled ? `<span class="sub">${ui("经验已入账")}</span>` : `<button class="primary" data-action="xp-settle">${ui("经验入账")}</button>`}
    <label><input type="checkbox" data-role="auto-settle" ${state.autoSettleXp ? 'checked' : ''}> ${ui("战后自动入账（自动升级）")}</label>
    </div><details data-detail-id="xp-calculation"><summary>${ui("计算明细")}</summary>${calculation}<p class="sub">${ui("敌我分别计奖；参战份额按开战人数分配（胜15%/败5%），主指挥胜利+25%。编队总额÷开战实到人数×存活比例，个体直接入账；保留小数经验。")}</p></details>
  </section>`;
}
