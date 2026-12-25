import { BusinessRuleError } from '../common/business.error';

/**
 * Chuyển tồn kho giữa hai dòng sản phẩm của hai chi nhánh (cùng SKU).
 * Tổng tồn toàn hệ thống không đổi; thiếu hàng thì từ chối (BR-09).
 */
export function applyTransfer(source: { stock: number }, dest: { stock: number }, quantity: number, allowNegative = false) {
  if (!Number.isInteger(quantity) || quantity <= 0) throw new BusinessRuleError('BR-09', 'Số lượng chuyển phải là số nguyên dương');
  if (!allowNegative && source.stock < quantity) {
    throw new BusinessRuleError('BR-09', `Chi nhánh gửi chỉ còn ${source.stock}, không đủ chuyển ${quantity}`);
  }
  source.stock -= quantity;
  dest.stock += quantity;
  return { from: source.stock, to: dest.stock };
}
