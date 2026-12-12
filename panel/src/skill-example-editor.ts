import { parseSkillMechanism, SKILL_CATEGORIES } from '../../engine/src/data/skill-mechanisms.js';
import { htmlText } from './equipment-form.js';
import { ui } from './ui-language.js';
import defaults from './skill-examples.json';

export interface SkillExamplePreferences {
  read(): string[] | undefined;
  write(value: string[] | undefined): void;
}

// Free-form unit names are valid, but a suggestion must describe an actual effect.
export function validateExamples(value: unknown): string[] {
  if (!Array.isArray(value)) throw Error(ui('请选择技能示例列表文件。'));
  const seen = new Set<string>(SKILL_CATEGORIES.map(c => c.name));
  return value.map((item, index) => {
    const line = index + 1;
    const label = typeof item === 'string' ? item.trim() : '';
    if (!label || /[\r\n]/.test(label) || !parseSkillMechanism(label)) {
      throw Error(ui('第 {line} 行无法识别，请检查技能效果。', { line }));
    }
    if (seen.has(label)) throw Error(ui('第 {line} 行重复了已有示例或基础类别。', { line }));
    seen.add(label);
    return label;
  });
}

/** Editing, importing and resetting only touch the draft. Save is the sole write. */
export class SkillExampleEditor {
  private draft?: string;
  constructor(private preferences: SkillExamplePreferences) {}

  get examples(): string[] { return this.preferences.read() ?? defaults; }

  render(): string {
    return `<section><details class="skill-examples" data-detail-id="skill-examples"><summary>${ui('技能示例')}</summary>
      <p>${ui('每行一个，例如“增益治疗+屏障”。只修改单位编辑器的候选项，所有聊天共用，不改变已有技能。')}</p>
      <textarea rows="8" aria-label="${ui('技能示例')}" spellcheck="false">${htmlText(this.draft ?? this.examples.join('\n'))}</textarea>
      <div class="row"><button type="button" class="primary" data-examples="save">${ui('保存示例')}</button>
      <button type="button" data-examples="defaults">${ui('填入默认列表')}</button>
      <button type="button" data-examples="import">${ui('从文件导入')}</button>
      <input type="file" hidden accept=".json,application/json"></div>
      <p role="status" aria-live="polite"></p></details></section>`;
  }

  bind(container: HTMLElement, onSave: () => void): void {
    const root = container.querySelector<HTMLElement>('[data-detail-id="skill-examples"]')!;
    const field = root.querySelector('textarea')!;
    const file = root.querySelector('input')!;
    const status = root.querySelector<HTMLElement>('[role="status"]')!;
    const preview = (labels: string[]) => {
      field.value = this.draft = labels.join('\n');
      status.textContent = ui('请检查列表，点“保存示例”后生效。');
    };
    field.oninput = () => { this.draft = field.value; status.textContent = ''; };
    // Keep these preferences outside the panel's chat-save event handler.
    root.onchange = event => event.stopPropagation();
    root.querySelector<HTMLButtonElement>('[data-examples="import"]')!.onclick = () => file.click();
    file.onchange = async () => {
      const source = file.files?.[0];
      if (!source) return;
      file.value = '';
      try {
        if (source.size > 64 * 1024) throw Error(ui('技能示例文件不能超过 64 KB。'));
        const labels = validateExamples(JSON.parse(await source.text()));
        if (root.isConnected) preview(labels);
      } catch (error) {
        status.textContent = error instanceof SyntaxError ? ui('文件格式有误，请选择导出的 JSON 列表。') : error instanceof Error ? error.message : String(error);
      }
    };
    root.querySelector<HTMLButtonElement>('[data-examples="defaults"]')!.onclick = () => preview(defaults);
    root.querySelector<HTMLButtonElement>('[data-examples="save"]')!.onclick = () => {
      try {
        const labels = validateExamples(field.value.trim() ? field.value.trimEnd().split(/\r?\n/) : []);
        const builtin = labels.length === defaults.length && labels.every((label, i) => label === defaults[i]);
        this.preferences.write(builtin ? undefined : labels);
        this.draft = undefined;
        field.value = labels.join('\n');
        status.textContent = ui('已保存 {count} 个技能示例。', { count: labels.length });
        onSave();
      } catch (error) {
        status.textContent = error instanceof Error ? ui(error.message) : String(error);
      }
    };
  }
}
