import type { ArmorProfile } from '../armors.js';
import { indexById } from './index-by-id.js';

export const ARMOR_LIBRARY = indexById<ArmorProfile>([
  // ---- 冷兵器时代（基准 1.0，兼容既有生成） ----
  { id: 'arm-gambeson', name: '软甲', drScale: 1, desc: '毡衬布甲，聊胜于无' },
  { id: 'arm-mail', name: '锁子甲', drScale: 1.05, desc: '环环相扣的灵活防护' },
  { id: 'arm-plate', name: '板甲', drScale: 1.1, desc: '淬火钢板的绝对信任' },

  // ---- 火药时代（甲胄让位于火力） ----
  { id: 'arm-uniform', name: '军装', drScale: 0.9, desc: '布料与勇气' },
  { id: 'arm-cuirass', name: '胸甲', drScale: 1.05, desc: '最后一代甲骑兵团的执念' },

  // ---- 现代战争（软质防弹材料对步枪弹乏力） ----
  { id: 'arm-vest', name: '防弹衣', drScale: 0.7, desc: '挡得住破片与手枪弹' },
  { id: 'arm-heavy-vest', name: '重装防弹衣', drScale: 0.9, desc: '插板加身的负重' },

  // ---- 星际战争 ----
  { id: 'arm-composite', name: '复合装甲', drScale: 1.05 },
  { id: 'arm-power', name: '动力甲', drScale: 1.15, desc: '伺服关节承载的堡垒' },

  // ---- 体系特化（armorId 显式引用） ----
  { id: 'arm-flak', name: '防爆服', drScale: 0.75, desc: '卫队标准配发' },
  { id: 'arm-subdermal', name: '皮下装甲', drScale: 0.5, desc: '植入肌肉间的合金网' },
  { id: 'arm-arament', name: '阿斯塔特动力甲', drScale: 1.2, desc: '圣血与钢铁的融合' },
  { id: 'arm-terminator', name: '终结者甲', drScale: 1.25, desc: '战术无畏动力甲：信仰浇铸的移动堡垒' },
]);
