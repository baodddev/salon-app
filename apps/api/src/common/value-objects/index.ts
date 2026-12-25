import type { BaseEntity } from '../base.entity';

export { Money } from './money';
export { TimeRange } from './time-range';
export { PhoneNumber } from './phone-number';

/**
 * Tạo tham chiếu khóa ngoại có kiểu rõ ràng cho TypeORM (thay cho `{ id } as any`).
 * Chỉ dùng khi gán quan hệ ManyToOne/OneToOne đã xác thực id hợp lệ.
 */
export function entityRef<T extends BaseEntity>(id: number): T {
  return { id } as T;
}
