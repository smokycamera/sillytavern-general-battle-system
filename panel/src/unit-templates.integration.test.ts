// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { nativeFixture } from '../../runtime/tests/native-fixture.js';
import type { UnitTemplate } from './unit-templates.js';
vi.mock('./panel-runtime.js', async () => import('../../extension/src/panel-runtime.js'));
afterEach(() => { window.dispatchEvent(new Event('pagehide')); });

it('saves, applies, updates and removes reusable drafts without committing a unit', async () => {
  const f = nativeFixture();
  f.context.extensionSettings = {};
  f.context.saveSettingsDebounced = vi.fn();
  try {
    await f.service.start();
    Object.assign(window, { __tavernBattleNative: { service: f.service, messages: {} }, SillyTavern: { getContext: () => f.context } });
    document.body.innerHTML = '<div id="app"></div><div id="toast"></div>';
    await import('./main.js');
    const open = async (selector: string) => {
      document.querySelector<HTMLButtonElement>(selector)!.click();
      await vi.waitFor(() => expect(document.body.getAttribute('aria-busy')).not.toBe('true'));
    };
    const action = (name: string) => document.querySelector<HTMLButtonElement>(`[data-template-action="${name}"]`)!.click();
    const stored = () => (f.context.extensionSettings!.tavernBattle as { unitTemplates?: UnitTemplate[] })?.unitTemplates;
    const field = (role: string) => document.querySelector<HTMLInputElement>(`[data-role="gen-${role}"]`)!;
    const input = (el: HTMLInputElement, text: string) => {
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await open('[data-action="workspace-tab"][data-tab="units"]');
    await open('[data-action="gen-toggle"]');
    const persist = vi.spyOn(f.service, 'persistPanel');
    input(field('name'), '甲');
    input(field('note'), '私人记录');
    const select = document.querySelector<HTMLSelectElement>('.unit-templates select')!;
    select.value = 'default:治疗师';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    action('apply');
    expect(field('skill-name').value).toBe('治愈之光');
    expect(field('name').value).toBe('甲');
    expect(field('note').value).toBe('私人记录');
    input(document.querySelector<HTMLInputElement>('.unit-templates input')!, '我的治疗师');
    action('save');
    expect(stored()?.[0]?.fields.skills).toHaveLength(2);
    expect(JSON.stringify(stored())).not.toContain('私人记录');
    action('undo');
    expect(field('skill-name')).toBeNull();
    action('apply');
    input(field('skill-power'), '6');
    action('update');
    expect(stored()?.[0]?.fields.skills[0]?.power).toBe('3');
    action('confirm');
    expect(stored()?.[0]?.fields.skills[0]?.power).toBe('6');
    input(field('skill'), '不存在的机制');
    action('update'); action('confirm');
    expect(document.querySelector('.unit-templates [role=status]')?.textContent).toContain('无法识别');
    expect(stored()?.[0]?.fields.skills[0]?.power).toBe('6');
    action('delete'); action('cancel');
    expect(stored()).toHaveLength(1);
    action('delete'); action('confirm');
    expect(stored()).toEqual([]);
    expect(persist).not.toHaveBeenCalled();
    expect(f.service.snapshot().storage ?? []).toEqual([]);
  } finally { f.service.dispose(); }
});
