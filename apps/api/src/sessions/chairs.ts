import { EntityManager } from 'typeorm';

/** Ghế cắt đang dùng được (không hỏng/bảo trì, BR-14) và chưa có khách ngồi (FR-24), trong một chi nhánh. */
export async function freeChairs(m: EntityManager, branchId?: number | null): Promise<string[]> {
  const rows: { code: string }[] = await m.query(
    `SELECT e.code FROM equipment e
      WHERE e.kind = 'GHE' AND e.status = 'IN_USE' AND ($1::int IS NULL OR e."branchId" = $1)
        AND NOT EXISTS (SELECT 1 FROM service_sessions s WHERE s.chair = e.code AND s.status IN ('OPEN', 'IN_SERVICE'))
      ORDER BY e.code`,
    [branchId ?? null],
  );
  return rows.map((r) => r.code);
}
