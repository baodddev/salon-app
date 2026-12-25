import { HairLength, HairThickness } from '../common/enums';

export const HAIR_LENGTH_MULTIPLIER: Record<HairLength, number> = {
  [HairLength.SHORT]: 0.75,
  [HairLength.MEDIUM]: 1.0,
  [HairLength.LONG]: 1.5,
  [HairLength.EXTRA_LONG]: 2.0,
};

export const HAIR_THICKNESS_MULTIPLIER: Record<HairThickness, number> = {
  [HairThickness.THIN]: 0.85,
  [HairThickness.NORMAL]: 1.0,
  [HairThickness.THICK]: 1.35,
};

/**
 * Tính định mức tiêu hao vật tư theo độ dài & độ dày tóc.
 * Vật tư không co giãn theo tóc (găng tay, mũ chụp...) giữ nguyên `baseQuantity`.
 * Làm tròn lên số nguyên tối thiểu 1 vì kho đang lưu theo đơn vị nguyên.
 */
export function materialQuantityForHair(
  baseQuantity: number,
  scalesWithHair: boolean,
  length: HairLength = HairLength.MEDIUM,
  thickness: HairThickness = HairThickness.NORMAL,
): number {
  if (!scalesWithHair || baseQuantity <= 0) return baseQuantity;
  const factor = (HAIR_LENGTH_MULTIPLIER[length] ?? 1) * (HAIR_THICKNESS_MULTIPLIER[thickness] ?? 1);
  return Math.max(1, Math.ceil(baseQuantity * factor));
}
