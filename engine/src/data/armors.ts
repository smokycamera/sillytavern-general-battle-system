import { ARMOR_LIBRARY } from './tables/armors.js';
export { ARMOR_LIBRARY };
/**
 * 护甲原型库：与武器生成机制同构——原型参数（drScale 减伤效率）× 规则包护甲表 → 公式生成，
 * 生成时 ±0.05 浮动并写入审计。术语与数值同源：板甲减伤扎实、防弹衣挡不住步枪弹。
 *
 * 实际减伤 = 规则包 armorDR[tier] × drScale（体系包的时代差异与单位护甲的个体差异两层叠加）。
 */

export interface ArmorProfile {
  id: string;
  name: string;
  /** 减伤效率乘数：1 = 规则包基准；防弹衣 0.6（挡破片不挡步枪）、动力甲 1.15 */
  drScale: number;
  /** 基准护甲档；缺省沿用原型基准+浮动 */
  tier?: 0 | 1 | 2 | 3 | 4;
  desc?: string;
}

export function getArmorProfile(id?: string): ArmorProfile | undefined {
  return id ? ARMOR_LIBRARY[id] : undefined;
}
