// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { nativeFixture } from '../../runtime/tests/native-fixture.js';
import { LegacyImporter, MemorySourceBackups } from '../../runtime/src/legacy-import.js';
import { BattleService } from '../../runtime/src/battle-service.js';

vi.mock('./panel-runtime.js', async () => import('../../extension/src/panel-runtime.js'));
afterEach(() => { window.dispatchEvent(new Event('pagehide')); });

it('uses fresh preferences on the first save in a blank chat and retains the original chat choices', async () => {
  const f = nativeFixture();
  const importer = new LegacyImporter(f.host, f.store, new MemorySourceBackups());
  const service = new BattleService(f.host, f.store, async () => {
    const preview = await importer.preview();
    return preview.kind === 'empty' && (await importer.adopt(preview, 'import')).status === 'confirmed';
  });
  await service.start();
  Object.assign(window, { __tavernBattleNative: { service, messages: {} }, SillyTavern: { getContext: () => f.context } });
  document.body.innerHTML = '<div id="app"></div><div id="toast"></div>';
  await import('./main.js');

  const firstSave = async () => {
    expect(service.snapshot()).toEqual({});
    document.querySelector<HTMLInputElement>('[data-role="non-lethal"]')!.click();
    await vi.waitFor(() => expect(service.snapshot().nonLethal).toBe(true));
    await vi.waitFor(() => expect(document.body.getAttribute('aria-busy')).not.toBe('true'));
    const { autoTurn, autoSettleXp, manageOpen } = service.snapshot();
    return { autoTurn, autoSettleXp, manageOpen };
  };
  const defaults = await firstSave();
  expect(defaults).toEqual({ autoTurn: false, autoSettleXp: true, manageOpen: false });
  const personal = { autoTurn: true, autoSettleXp: false, manageOpen: true };
  await service.transact(save => ({ ...save, ...personal }));
  expect(service.snapshot()).toMatchObject(personal);

  f.switchTo('another-chat');
  await service.load();
  expect(await firstSave()).toEqual(defaults);
  f.switchTo('a');
  await service.load();
  expect(service.snapshot()).toMatchObject(personal);
  service.dispose();
}, 15000);
