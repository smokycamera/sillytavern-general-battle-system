import type { Trait } from '../../engine/src/types.js';
import { htmlText } from './equipment-form.js';
import { ui } from './ui-language.js';
import { applyTemplate, builtInTemplates, captureTemplate, type TemplatePreferences } from './unit-templates.js';
import { newUnitDraft, type UnitDraft } from './unit-builder.js';

interface DraftEditor {
  read(): UnitDraft;
  replace(draft: UnitDraft): void;
  render(): void;
}

/** Controls live outside the unit form, so selecting a template never writes a chat save. */
export class UnitTemplateEditor {
  private selection = '';
  private newName = '';
  private confirmation?: 'delete' | 'update';
  private previous?: UnitDraft;
  private message = '';

  constructor(private preferences: TemplatePreferences, private registry: Map<string, Trait>) {}

  reset(): void {
    this.selection = this.newName = this.message = '';
    this.confirmation = this.previous = undefined;
  }

  render(): string {
    const custom = this.preferences.read();
    const selected = custom.find(item => 'user:' + item.name === this.selection);
    const option = (value: string, label: string) =>
      `<option value="${htmlText(value)}" ${this.selection === value ? 'selected' : ''}>${htmlText(label)}</option>`;
    const button = (action: string, label: string, cls = '') =>
      `<button type="button" class="${cls}" data-template-action="${action}">${ui(label)}</button>`;
    return `<details class="unit-templates builder-section" data-detail-id="unit-templates">
      <summary>${ui('单位模板')} <span>${ui('我的模板 {count}', { count: custom.length })}</span></summary>
      <p class="sub">${ui('套用后保留名称、归属和备注。模板在所有聊天中共用，确认创建前不会加入档案。')}</p>
      <div class="row"><select aria-label="${ui('选择模板')}">${option('', ui('选择模板'))}
        ${custom.map(t => option('user:' + t.name, t.name)).join('')}
        ${builtInTemplates.map(t => option('default:' + t.name, ui('内置 · {name}', { name: ui(t.name) }))).join('')}
      </select>${button('apply', '套用模板', 'primary')}${this.previous ? button('undo', '撤销套用') : ''}</div>
      ${selected ? this.confirmation ? `<div class="row"><b>${htmlText(selected.name)}</b>
        ${button('confirm', this.confirmation === 'delete' ? '确认删除模板' : '确认覆盖模板', 'danger')}${button('cancel', '取消')}</div>`
        : `<div class="row">${button('update', '用当前配置更新')}${button('delete', '删除模板', 'danger')}</div>` : ''}
      <div class="row"><input aria-label="${ui('模板名称')}" placeholder="${ui('模板名称')}" value="${htmlText(this.newName)}">
        ${button('save', '另存为模板')}</div>
      <p role="status" aria-live="polite">${htmlText(this.message)}</p></details>`;
  }

  bind(app: HTMLElement, editor: DraftEditor): void {
    const root = app.querySelector<HTMLElement>('.unit-templates');
    if (!root) return;
    const input = root.querySelector('input')!;
    input.oninput = () => { this.newName = input.value; };
    root.onchange = event => {
      event.stopPropagation();
      if (!(event.target instanceof HTMLSelectElement)) return;
      this.selection = event.target.value;
      this.confirmation = undefined;
      this.message = '';
      editor.render();
    };
    root.onclick = event => {
      const action = (event.target as Element).closest<HTMLElement>('[data-template-action]')?.dataset.templateAction;
      if (!action) return;
      this.message = '';
      try { this.execute(action, editor); }
      catch (error) { this.message = error instanceof Error ? ui(error.message) : String(error); }
      editor.render();
    };
  }

  private execute(action: string, editor: DraftEditor): void {
    const pending = this.confirmation;
    this.confirmation = undefined;
    if (action === 'cancel') return;
    if (action === 'undo' && this.previous) {
      editor.replace(this.previous);
      this.previous = undefined;
      return;
    }
    const custom = this.preferences.read();
    const selected = custom.find(item => 'user:' + item.name === this.selection);
    if (action === 'apply') {
      const source = selected ?? builtInTemplates.find(item => 'default:' + item.name === this.selection);
      if (!source) throw Error(ui('请先选择模板。'));
      const draft = editor.read();
      const next = applyTemplate(source, draft, this.registry);
      this.previous = draft;
      editor.replace(next);
      this.message = ui('已套用，可继续修改或预览。');
    } else if (action === 'save') {
      const name = this.newName.trim();
      if (!name) throw Error(ui('请填写模板名称。'));
      if (custom.some(t => t.name === name)) throw Error(ui('模板名称已存在，请改名或选择已有模板更新。'));
      const template = captureTemplate(name, editor.read());
      applyTemplate(template, newUnitDraft(), this.registry);
      this.preferences.write([...custom, template]);
      this.newName = '';
      this.selection = 'user:' + name;
      this.message = ui('已保存模板。');
    } else if (action === 'delete' || action === 'update') {
      this.confirmation = action;
    } else if (action === 'confirm' && selected && pending) {
      if (pending === 'delete') {
        this.preferences.write(custom.filter(item => item !== selected));
        this.selection = '';
        this.message = ui('模板已删除，已有单位不受影响。');
      } else {
        const updated = captureTemplate(selected.name, editor.read());
        applyTemplate(updated, newUnitDraft(), this.registry);
        this.preferences.write(custom.map(item => item === selected ? updated : item));
        this.message = ui('已更新模板。');
      }
    }
  }
}
