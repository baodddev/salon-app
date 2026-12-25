import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Gia cố ràng buộc CSDL từ kết quả kiểm chứng hình thức & audit 8 tầng:
 * - tokenVersion (thu hồi JWT khi đổi/cấp lại mật khẩu, khóa tài khoản)
 * - loyaltyDebt + invoices.pointsEarned (bảo toàn sổ cái điểm thưởng tuyệt đối)
 * - appointments.forfeitedAt (mốc doanh thu cọc bất biến)
 * - branchId cho complaints, consultations, walk_in_queue (cô lập đa chi nhánh SL-08)
 * - inventory_transactions.idempotencyKey (chống nhập/chuyển kho trùng khi retry)
 * - Unique partial indexes & CHECK constraints chống race/dữ liệu âm/sai biên.
 */
export class FormalVerificationHardening1794600000000 implements MigrationInterface {
  name = 'FormalVerificationHardening1794600000000';

  public async up(q: QueryRunner): Promise<void> {
    // 1. Columns + safe backfills
    await q.query(`ALTER TABLE "user_accounts" ADD COLUMN IF NOT EXISTS "tokenVersion" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "loyaltyDebt" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "pointsEarned" integer NOT NULL DEFAULT 0`);
    await q.query(`
      UPDATE "invoices" SET "pointsEarned" = GREATEST(0, FLOOR(total / 10000))::int
      WHERE status = 'PAID' AND "customerId" IS NOT NULL AND "pointsEarned" = 0
    `);
    await q.query(`ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "forfeitedAt" timestamptz NULL`);
    await q.query(`
      UPDATE "appointments" SET "forfeitedAt" = "updatedAt"
      WHERE "depositStatus" = 'FORFEITED' AND "forfeitedAt" IS NULL
    `);
    await q.query(`ALTER TABLE "inventory_transactions" ADD COLUMN IF NOT EXISTS "idempotencyKey" varchar(80) NULL`);

    // 2. Branch columns + backfills
    await q.query(`ALTER TABLE "complaints" ADD COLUMN IF NOT EXISTS "branchId" integer NULL REFERENCES "branches"(id)`);
    await q.query(`
      UPDATE "complaints" c SET "branchId" = COALESCE(
        (SELECT i."branchId" FROM "invoices" i WHERE i.id = c."invoiceId"),
        (SELECT e."branchId" FROM "employees" e WHERE e.id = c."receivedById"),
        (SELECT id FROM "branches" ORDER BY id ASC LIMIT 1)
      ) WHERE c."branchId" IS NULL
    `);
    await q.query(`ALTER TABLE "consultations" ADD COLUMN IF NOT EXISTS "branchId" integer NULL REFERENCES "branches"(id)`);
    await q.query(`
      UPDATE "consultations" c SET "branchId" = COALESCE(
        (SELECT e."branchId" FROM "employees" e WHERE e.id = c."consultantId"),
        (SELECT id FROM "branches" ORDER BY id ASC LIMIT 1)
      ) WHERE c."branchId" IS NULL
    `);
    await q.query(`ALTER TABLE "walk_in_queue" ADD COLUMN IF NOT EXISTS "branchId" integer NULL REFERENCES "branches"(id)`);
    await q.query(`
      UPDATE "walk_in_queue" w SET "branchId" = (SELECT id FROM "branches" ORDER BY id ASC LIMIT 1)
      WHERE w."branchId" IS NULL
    `);

    // 3. Unique & partial unique indexes
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_invoices_active_session" ON "invoices" ("sessionId") WHERE status <> 'CANCELLED' AND "sessionId" IS NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_service_sessions_active_chair" ON "service_sessions" ("branchId", "chair") WHERE "chair" IS NOT NULL AND status IN ('OPEN', 'IN_SERVICE')`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_user_accounts_lower_username" ON "user_accounts" (LOWER("username"))`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_password_reset_pending_phone" ON "password_reset_requests" ("phone") WHERE status = 'PENDING'`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_work_shifts_emp_date" ON "work_shifts" ("employeeId", "date")`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_leave_requests_pending" ON "leave_requests" ("employeeId", "date") WHERE status = 'PENDING'`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_inventory_tx_idempotency" ON "inventory_transactions" ("idempotencyKey") WHERE "idempotencyKey" IS NOT NULL`);

    // 4. CHECK constraints (idempotent via DO block)
    const checks: [string, string, string][] = [
      ['products', 'CHK_products_nonneg', 'price >= 0 AND "minStock" >= 0'],
      ['inventory_transactions', 'CHK_inv_tx_valid', 'quantity <> 0 AND "unitCost" >= 0'],
      ['service_materials', 'CHK_service_materials_qty', 'quantity > 0'],
      ['expenses', 'CHK_expenses_nonneg', 'amount >= 0'],
      ['maintenance_records', 'CHK_maintenance_nonneg', 'cost >= 0'],
      ['consultations', 'CHK_consultations_budget', 'budget IS NULL OR budget >= 0'],
      ['services', 'CHK_services_valid', '"basePrice" >= 0 AND "durationMinutes" > 0 AND "assistantMinutes" >= 0 AND "commissionRate" >= 0 AND "commissionRate" <= 1 AND "leadShare" >= 0 AND "leadShare" <= 1 AND "assistantFixedFee" >= 0'],
      ['employees', 'CHK_employees_valid', '"baseSalary" >= 0 AND ("commissionRate" IS NULL OR ("commissionRate" >= 0 AND "commissionRate" <= 1))'],
      ['invoices', 'CHK_invoices_nonneg', 'subtotal >= 0 AND "discountTotal" >= 0 AND total >= 0 AND "pointsRedeemed" >= 0 AND "pointsEarned" >= 0'],
      ['invoice_items', 'CHK_invoice_items_valid', 'quantity > 0 AND discount >= 0'],
      ['payments', 'CHK_payments_sign', "method = 'REFUND' OR amount > 0"],
      ['promotions', 'CHK_promotions_valid', "value >= 0 AND (type <> 'PERCENT' OR value <= 100)"],
      ['service_packages', 'CHK_service_packages_valid', 'sessions > 0 AND price >= 0 AND "validDays" > 0'],
      ['customer_packages', 'CHK_customer_packages_bounds', 'total > 0 AND remaining >= 0 AND remaining <= total'],
      ['vouchers', 'CHK_vouchers_pos', 'value > 0'],
      ['customers', 'CHK_customers_nonneg', '"noShowCount" >= 0 AND "visitCount" >= 0 AND "loyaltyPoints" >= 0 AND "loyaltyDebt" >= 0 AND "totalSpend" >= 0'],
      ['appointments', 'CHK_appointments_range', '"endAt" > "startAt"'],
      ['appointment_items', 'CHK_appointment_items_range', '"endAt" > "startAt"'],
    ];
    for (const [table, name, expr] of checks) {
      await q.query(`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${name}') THEN
            ALTER TABLE "${table}" ADD CONSTRAINT "${name}" CHECK (${expr});
          END IF;
        END $$;
      `);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    const constraints: [string, string][] = [
      ['products', 'CHK_products_nonneg'],
      ['inventory_transactions', 'CHK_inv_tx_valid'],
      ['service_materials', 'CHK_service_materials_qty'],
      ['expenses', 'CHK_expenses_nonneg'],
      ['maintenance_records', 'CHK_maintenance_nonneg'],
      ['consultations', 'CHK_consultations_budget'],
      ['services', 'CHK_services_valid'],
      ['employees', 'CHK_employees_valid'],
      ['invoices', 'CHK_invoices_nonneg'],
      ['invoice_items', 'CHK_invoice_items_valid'],
      ['payments', 'CHK_payments_sign'],
      ['promotions', 'CHK_promotions_valid'],
      ['service_packages', 'CHK_service_packages_valid'],
      ['customer_packages', 'CHK_customer_packages_bounds'],
      ['vouchers', 'CHK_vouchers_pos'],
      ['customers', 'CHK_customers_nonneg'],
      ['appointments', 'CHK_appointments_range'],
      ['appointment_items', 'CHK_appointment_items_range'],
    ];
    for (const [table, name] of constraints) {
      await q.query(`ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${name}"`);
    }
    await q.query(`DROP INDEX IF EXISTS "UQ_invoices_active_session"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_service_sessions_active_chair"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_user_accounts_lower_username"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_password_reset_pending_phone"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_work_shifts_emp_date"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_leave_requests_pending"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_inventory_tx_idempotency"`);
    await q.query(`ALTER TABLE "inventory_transactions" DROP COLUMN IF EXISTS "idempotencyKey"`);
    await q.query(`ALTER TABLE "walk_in_queue" DROP COLUMN IF EXISTS "branchId"`);
    await q.query(`ALTER TABLE "consultations" DROP COLUMN IF EXISTS "branchId"`);
    await q.query(`ALTER TABLE "complaints" DROP COLUMN IF EXISTS "branchId"`);
    await q.query(`ALTER TABLE "appointments" DROP COLUMN IF EXISTS "forfeitedAt"`);
    await q.query(`ALTER TABLE "invoices" DROP COLUMN IF EXISTS "pointsEarned"`);
    await q.query(`ALTER TABLE "customers" DROP COLUMN IF EXISTS "loyaltyDebt"`);
    await q.query(`ALTER TABLE "user_accounts" DROP COLUMN IF EXISTS "tokenVersion"`);
  }
}
