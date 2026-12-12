// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { nativeFixture } from '../../runtime/tests/native-fixture.js';
import defaults from './skill-examples.json';

vi.mock('./panel-runtime.js', async () => import('../../extension/src/panel-runtime.js'));
afterEach(() => { window.dispatchEvent(new Event('pagehide')); });

it('previews imports, saves only valid suggestions in extension settings and resets the list', async () => {
  const f = nativeFixture();
  f.context.extensionSettings = {};
  f.context.saveSettingsDebounced = vi.fn();
  try {
    await f.service.start();
    Object.assign(window, { __tavernBattleNative: { service: f.service, messages: {} }, SillyTavern: { getContext: () => f.context } });
    document.body.innerHTML = '<div id="app"></div><div id="toast"></div>';
    await import('./main.js');
    const before = structuredClone(f.service.snapshot());
    const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();
    const tab = (name: string) => click(`[data-action="workspace-tab"][data-tab="${name}"]`);
    const field = () => document.querySelector<HTMLTextAreaElement>('[data-detail-id="skill-examples"] textarea')!;
    const stored = () => (f.context.extensionSettings!.tavernBattle as { skillExamples?: string[] })?.skillExamples;
    tab('settings');
    expect(field().value.split('\n')).toEqual(defaults);
    const input = document.querySelector<HTMLInputElement>('[data-detail-id="skill-examples"] input')!;
    Object.defineProperty(input, 'files', { value: [new File(['["增益治疗+屏障"]'], 'examples.json')] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(field().value).toBe('增益治疗+屏障'));
    expect(stored()).toBeUndefined();
    click('[data-examples="save"]');
    expect(stored()).toEqual(['增益治疗+屏障']);
    field().value = '无法解析';
    field().dispatchEvent(new Event('input', { bubbles: true }));
    click('[data-examples="save"]');
    expect(stored()).toEqual(['增益治疗+屏障']);
    expect(f.context.saveSettingsDebounced).toHaveBeenCalledTimes(1);
    expect(f.service.snapshot()).toEqual(before);
    tab('units');
    click('[data-action="gen-toggle"]');
    await vi.waitFor(() => expect(document.querySelector('#gen-mechanisms option[value="增益治疗+屏障"]')).not.toBeNull());
    expect(document.querySelector('#gen-mechanisms option[value="眩晕"]')).toBeNull();
    tab('settings');
    click('[data-examples="defaults"]');
    expect(stored()).toEqual(['增益治疗+屏障']);
    click('[data-examples="save"]');
    expect(stored()).toBeUndefined();
    expect(field().value.split('\n')).toEqual(defaults);
  } finally { f.service.dispose(); }
});
