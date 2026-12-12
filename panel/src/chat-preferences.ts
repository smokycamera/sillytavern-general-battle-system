import type { SaveScope } from './tavern.js';

/** Per-chat choices saved by the panel. Never reuse a previous chat's values. */
export interface ChatPreferences {
  /** 我方单位默认交给 AI，单位的单独设置随战斗保存。 */
  autoTurn: boolean;
  /** 战后经验自动入账并升级。 */
  autoSettleXp: boolean;
  saveScope: SaveScope;
  manageOpen: boolean;
}

/** Cold starts, empty chats and older saves share the same defaults. */
export function chatPreferences(saved: Partial<ChatPreferences> = {}): ChatPreferences {
  return {
    autoTurn: !!saved.autoTurn,
    autoSettleXp: saved.autoSettleXp ?? true,
    saveScope: saved.saveScope === 'character' ? 'character' : 'chat',
    manageOpen: !!saved.manageOpen,
  };
}
