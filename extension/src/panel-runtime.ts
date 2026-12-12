import type { PanelController } from '../../panel/src/controller-port.js';
import type { PanelRuntime, WorldbookEditorState, WorldbookEditorUpdate } from '../../panel/src/panel-runtime.js';
import type { SaveReceipt, TavernAdapter } from '../../panel/src/tavern.js';
import type { PersistReceipt } from '../../host/src/contracts.js';
import { sameChat } from '../../host/src/contracts.js';
import { NativeMessages } from '../../host/src/messages.js';
import type { BattleService } from '../../runtime/src/battle-service.js';
import { preferences } from './preferences.js';
import { createWorldbookSource, type WorldbookSource } from '../../host/src/worldbooks.js';
import type { UiLanguage } from '../../panel/src/ui-language.js';

export interface NativeRuntime {
  service: BattleService;
  setEnabled?(active: boolean): Promise<void>;
  setLanguage?(language: UiLanguage): void;
  messages: NativeMessages;
  open(): void;
  close(): void;
  dispose(): void;
  worldbook?: { view(): WorldbookEditorState; update(update: WorldbookEditorUpdate): WorldbookEditorState };
  worldbooks?: WorldbookSource;
}
export function legacyReceipt(receipt: PersistReceipt): SaveReceipt {
  if (receipt.memoryOnly) return { status: 'saved', host: false, local: false, memoryOnly: true };
  const confirmed = receipt.status === 'confirmed';
  return { status: confirmed ? 'saved' : 'failed', host: confirmed, local: confirmed || receipt.status === 'pending', nativeStatus: receipt.status,
    ...(confirmed ? {} : { error: receipt.status === 'pending' ? '这次改动还没确认保存成功，已暂停其他操作；请先处理上方提示。' + (receipt.error ? '原因：' + receipt.error : '') : receipt.error ?? '当前操作未保存' }) };
}
export function createPanelRuntime(): PanelRuntime {
  const runtime = (window.parent as unknown as { __tavernBattleNative?: NativeRuntime }).__tavernBattleNative;
  if (!runtime) throw Error('原生战阵服务未启动，请从扩展入口打开面板');
  const { service, messages } = runtime; const host = service.host;
  const worldbooks = runtime.worldbooks ?? createWorldbookSource(() => host.context());
  if (!runtime.worldbooks) window.addEventListener('pagehide', event => { if (!event.persisted) worldbooks.dispose?.(); });
  const display = preferences(window.parent as unknown as import('../../host/src/sillytavern.js').HostWindow);
  let panelCommit = 0;
  const convert = async (action: Promise<PersistReceipt>) => {
    const receipt = await action;
    if (!sameChat(receipt.session, host.session())) throw Error('聊天已切换，旧面板操作已停止');
    return legacyReceipt(receipt);
  };
  const controller: PanelController = {
    capabilities: service.capabilities,
    snapshot: keys => service.snapshot(keys), migrationReview: () => service.migrationReview(),
    inventoryContext: () => service.inventoryContext(), previewInventory: (action, id) => service.previewInventory(action, id),
    listen: listener => service.listen(state => { if (!panelCommit) listener(state.save, state.receipt ? legacyReceipt(state.receipt) : undefined); }),
    async persistPanel(next, revision, options) {
      panelCommit++;
      try { const receipt = await convert(service.persistPanel(next, revision, options)); return { receipt, revision: service.snapshot(['factRevision']).factRevision ?? 0 }; }
      finally { panelCommit--; }
    },
    setPromptSettings: settings => convert(service.setPromptSettings(settings)), setStorySync: enabled => convert(service.setStorySync(enabled)),
    deleteBattleReport: id => convert(service.deleteBattleReport(id)), restoreBattleReport: () => convert(service.restoreBattleReport()),
    restartBattleReport: (id, revision, seed) => convert(service.restartBattleReport(id, revision, seed)),
    revokeBlessing: (id, source, revision, context) => convert(service.revokeBlessing(id, source, revision, context)),
    migrateWeaponClasses: (selected, revision) => convert(service.migrateWeaponClasses(selected, revision)),
    inventoryAction: intent => convert(service.inventoryAction(intent)), commitInventoryPreview: preview => convert(service.commitInventoryPreview(preview)),
    deleteUnit: id => convert(service.deleteUnit(id)), restoreDeployment: id => convert(service.restoreDeployment(id)), approve: id => convert(service.approve(id)),
    correctProposal: (id, text) => convert(service.correctProposal(id, text)), reject: id => convert(service.reject(id)), deleteRecords: ids => convert(service.deleteRecords(ids)),
    proposeAiScan: (text, revision, context) => convert(service.proposeAiScan(text, revision, context)),
    reviewBalanceUpgrade: () => service.reviewBalanceUpgrade(),
    acceptMigration: () => convert(service.acceptMigration()), restoreMigrationBackup: () => convert(service.restoreMigrationBackup()),
    beginGeneration: () => service.beginGeneration(), scan: (id, options) => service.scan(id, options), rebind: id => service.rebind(id), dispose() {},
  };
  const adapter: TavernAdapter = {
    inTavern: true, identity: () => host.session()?.scope.key ?? '', namespace: () => host.namespace(),
    load: <T>(key: string) => key === 'panel' ? service.snapshot() as T : undefined,
    save: () => ({ status: 'failed', local: false, host: false, error: '原生保存必须通过异步业务服务' }),
    getEnvelope: async id => host.message(id), getLastMessage: async () => host.message()?.text,
    subscribe: (kind, callback) => host.subscribe(kind, callback), isGenerating: () => host.isGenerating(),
    onMessageReceived: cb => host.subscribe('MESSAGE_RECEIVED', cb).stop,
    onChatChanged: cb => host.subscribe('CHAT_CHANGED', cb).stop, onUserMessage: cb => host.subscribe('MESSAGE_SENT', cb).stop,
    injectPrompts: prompts => prompts.every(prompt => host.inject(prompt.id, prompt.content)), uninjectPrompts: id => host.clearInjection(id),
    recentPromptText: () => host.recentPromptText(), sendAsUser: (text, options) => messages.send(text, options),
  };
  return { adapter, controller, resident: true, native: true,
    worldbooks,
    lootVault: {
      floor: () => host.context().chat?.length ?? 0,
      setRetention: floors => convert(service.setLootRetention(floors)),
      remove: ids => convert(service.deleteLoot(ids)),
      send: text => messages.send(text, { generate: false }),
    },
    isEnabled: service.enabled, setEnabled: runtime.setEnabled,
    recentNarrative: () => {
      const count = host.context().chat?.length ?? 0;
      return Array.from({length: Math.min(count, 100)}, (_, i) => host.message(count - Math.min(count, 100) + i)).flatMap(m => m ? [{ id: m.messageId + ':' + m.swipeId, role: m.role, text: m.text, completed: m.complete }] : []);
    },
    unitTemplates: {
      read: () => display.read().unitTemplates ?? [],
      write: unitTemplates => {
        if (!host.context().extensionSettings) throw Error('无法保存扩展设置。');
        display.write({ unitTemplates });
      },
    },
    skillExamples: {
      read: () => display.read().skillExamples,
      write: skillExamples => {
        if (!host.context().extensionSettings) throw Error('无法保存扩展设置。');
        display.write({ skillExamples });
      },
    },
    getTheme: () => display.read().theme ?? 'dark', setTheme: theme => display.write({ theme }),
    getLanguage: () => display.read().language ?? 'zh-CN', setLanguage: runtime.setLanguage,
    async persistBattleTurn(turn, revision) {
      panelCommit++;
      try {
        const result = await service.persistBattleTurn(turn, revision);
        if (!sameChat(result.receipt.session, host.session())) throw Error('聊天已切换，旧面板操作已停止');
        return { ...result, receipt: legacyReceipt(result.receipt) };
      } finally { panelCommit--; }
    },
    ...(runtime.worldbook ? {
      getWorldbookSettings: () => runtime.worldbook!.view(),
      setWorldbookSettings: (update: WorldbookEditorUpdate) => runtime.worldbook!.update(update),
    } : {}),
    retryGeneration: deliveryId => messages.retryGeneration(deliveryId),
    canWrite: () => service.canWrite(),
    writeBlockReason: () => service.writeBlockReason(),
    saving: () => service.saving(),
    reloadArchive: () => service.load(),
    retrySave: async () => service.store.hasPending() ? convert(service.retry()) : (await controller.persistPanel(service.snapshot(), service.snapshot(['factRevision']).factRevision ?? 0)).receipt,
  };
}
