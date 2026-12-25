import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration cho đợt nâng cấp chiều sâu nghiệp vụ A–E:
 * - A: processingStartMin/DurationMin, processingStartAt/EndAt, hair_formula_records, scalesWithHair, hairLength/Thickness, warranty rework 0đ
 * - B: avgUnitCost (COGS), tipAmount/tipRecipientId, cash_drawer_shifts, discount_approval_requests
 * - C: branch_service_overrides, promotions.branchId, employee_branch_rotations
 * - D: recallDays, annualSpend/tierEvaluatedAt/pointsExpireAt, recall_tasks, waitlist_entries
 */
export class DomainDepthAE1795000000000 implements MigrationInterface {
  name = 'DomainDepthAE1795000000000';

  public async up(q: QueryRunner): Promise<void> {
    // --- A: Nghề làm tóc ---
    await q.query(`ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "processingStartMin" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "processingDurationMin" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "recallDays" integer NULL`);
    await q.query(`ALTER TABLE "appointment_items" ADD COLUMN IF NOT EXISTS "processingStartAt" timestamptz NULL`);
    await q.query(`ALTER TABLE "appointment_items" ADD COLUMN IF NOT EXISTS "processingEndAt" timestamptz NULL`);
    await q.query(`ALTER TABLE "service_materials" ADD COLUMN IF NOT EXISTS "scalesWithHair" boolean NOT NULL DEFAULT false`);

    await q.query(`DO $$ BEGIN CREATE TYPE "hair_length_enum" AS ENUM ('SHORT','MEDIUM','LONG','EXTRA_LONG'); EXCEPTION WHEN duplicate_object THEN null; END $$;`);
    await q.query(`DO $$ BEGIN CREATE TYPE "hair_thickness_enum" AS ENUM ('THIN','NORMAL','THICK'); EXCEPTION WHEN duplicate_object THEN null; END $$;`);
    await q.query(`ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "hairLength" varchar(20) NOT NULL DEFAULT 'MEDIUM'`);
    await q.query(`ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "hairThickness" varchar(20) NOT NULL DEFAULT 'NORMAL'`);
    await q.query(`ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "isWarrantyRework" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "warrantyOriginalSessionId" integer NULL`);
    await q.query(`ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "warrantyReason" text NULL`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "hair_formula_records" (
        "id" SERIAL PRIMARY KEY,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "customerId" integer NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE,
        "sessionId" integer NULL REFERENCES "service_sessions"("id") ON DELETE SET NULL,
        "stylistId" integer NULL REFERENCES "employees"("id"),
        "branchId" integer NULL REFERENCES "branches"("id"),
        "recordedAt" timestamptz NOT NULL DEFAULT now(),
        "hairLength" varchar(20) NOT NULL DEFAULT 'MEDIUM',
        "hairThickness" varchar(20) NOT NULL DEFAULT 'NORMAL',
        "baseLevel" varchar(30) NULL,
        "bleachCount" integer NOT NULL DEFAULT 0 CHECK ("bleachCount" >= 0),
        "targetShade" varchar(120) NULL,
        "formulaMix" text NULL,
        "allergyNote" text NULL,
        "patchTestPassed" boolean NULL,
        "resultNote" text NULL,
        "nextTouchUpWeeks" integer NULL
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hair_formula_customer_recorded" ON "hair_formula_records" ("customerId", "recordedAt")`);

    // --- B: Kế toán & kiểm soát ---
    await q.query(`ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "avgUnitCost" bigint NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "tipAmount" bigint NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "tipRecipientId" integer NULL`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "cash_drawer_shifts" (
        "id" SERIAL PRIMARY KEY,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "branchId" integer NOT NULL REFERENCES "branches"("id"),
        "openedById" integer NULL REFERENCES "employees"("id"),
        "openedAt" timestamptz NOT NULL DEFAULT now(),
        "openingFloat" bigint NOT NULL DEFAULT 0 CHECK ("openingFloat" >= 0),
        "status" varchar(20) NOT NULL DEFAULT 'OPEN',
        "closedById" integer NULL REFERENCES "employees"("id"),
        "closedAt" timestamptz NULL,
        "expectedCash" bigint NULL,
        "actualCash" bigint NULL,
        "discrepancy" bigint NULL,
        "note" text NULL,
        "reviewedById" integer NULL REFERENCES "employees"("id"),
        "reviewedAt" timestamptz NULL,
        "reviewNote" text NULL
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_cash_drawer_branch_opened" ON "cash_drawer_shifts" ("branchId", "openedAt")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "discount_approval_requests" (
        "id" SERIAL PRIMARY KEY,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "invoiceId" integer NOT NULL REFERENCES "invoices"("id") ON DELETE CASCADE,
        "branchId" integer NOT NULL REFERENCES "branches"("id"),
        "requestedById" integer NULL REFERENCES "employees"("id"),
        "amount" bigint NOT NULL CHECK ("amount" > 0),
        "description" varchar(200) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "decidedById" integer NULL REFERENCES "employees"("id"),
        "decidedAt" timestamptz NULL,
        "decisionNote" text NULL
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_discount_approval_status_branch" ON "discount_approval_requests" ("status", "branchId")`);

    // --- C: Đa chi nhánh linh hoạt ---
    await q.query(`ALTER TABLE "promotions" ADD COLUMN IF NOT EXISTS "branchId" integer NULL REFERENCES "branches"("id")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "branch_service_overrides" (
        "id" SERIAL PRIMARY KEY,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "branchId" integer NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
        "serviceId" integer NOT NULL REFERENCES "services"("id") ON DELETE CASCADE,
        "price" bigint NULL CHECK ("price" IS NULL OR "price" >= 0),
        "active" boolean NOT NULL DEFAULT true,
        UNIQUE ("branchId", "serviceId")
      )
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "employee_branch_rotations" (
        "id" SERIAL PRIMARY KEY,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "employeeId" integer NOT NULL REFERENCES "employees"("id") ON DELETE CASCADE,
        "weekday" integer NOT NULL CHECK ("weekday" >= 0 AND "weekday" <= 6),
        "branchId" integer NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
        UNIQUE ("employeeId", "weekday")
      )
    `);

    // --- D: Giữ chân & Waitlist ---
    await q.query(`ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "annualSpend" bigint NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "tierEvaluatedAt" timestamptz NULL`);
    await q.query(`ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "pointsExpireAt" timestamptz NULL`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "recall_tasks" (
        "id" SERIAL PRIMARY KEY,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "customerId" integer NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE,
        "branchId" integer NULL REFERENCES "branches"("id"),
        "serviceId" integer NULL REFERENCES "services"("id"),
        "dueDate" date NOT NULL,
        "reason" varchar(240) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "handledById" integer NULL REFERENCES "employees"("id"),
        "handledAt" timestamptz NULL,
        "note" text NULL
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_recall_tasks_status_due" ON "recall_tasks" ("status", "dueDate")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "waitlist_entries" (
        "id" SERIAL PRIMARY KEY,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "branchId" integer NOT NULL REFERENCES "branches"("id"),
        "customerId" integer NULL REFERENCES "customers"("id"),
        "name" varchar(120) NOT NULL,
        "phone" varchar(20) NOT NULL,
        "desiredDate" date NOT NULL,
        "preferredTime" varchar(5) NULL,
        "serviceIds" text NOT NULL,
        "stylistId" integer NULL,
        "status" varchar(20) NOT NULL DEFAULT 'WAITING',
        "notifiedAt" timestamptz NULL,
        "note" text NULL
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_waitlist_branch_date_status" ON "waitlist_entries" ("branchId", "desiredDate", "status")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "waitlist_entries"`);
    await q.query(`DROP TABLE IF EXISTS "recall_tasks"`);
    await q.query(`DROP TABLE IF EXISTS "employee_branch_rotations"`);
    await q.query(`DROP TABLE IF EXISTS "branch_service_overrides"`);
    await q.query(`DROP TABLE IF EXISTS "discount_approval_requests"`);
    await q.query(`DROP TABLE IF EXISTS "cash_drawer_shifts"`);
    await q.query(`DROP TABLE IF EXISTS "hair_formula_records"`);
    await q.query(`ALTER TABLE "customers" DROP COLUMN IF EXISTS "pointsExpireAt", DROP COLUMN IF EXISTS "tierEvaluatedAt", DROP COLUMN IF EXISTS "annualSpend"`);
    await q.query(`ALTER TABLE "promotions" DROP COLUMN IF EXISTS "branchId"`);
    await q.query(`ALTER TABLE "invoices" DROP COLUMN IF EXISTS "tipRecipientId", DROP COLUMN IF EXISTS "tipAmount"`);
    await q.query(`ALTER TABLE "products" DROP COLUMN IF EXISTS "avgUnitCost"`);
    await q.query(`ALTER TABLE "service_sessions" DROP COLUMN IF EXISTS "warrantyReason", DROP COLUMN IF EXISTS "warrantyOriginalSessionId", DROP COLUMN IF EXISTS "isWarrantyRework", DROP COLUMN IF EXISTS "hairThickness", DROP COLUMN IF EXISTS "hairLength"`);
    await q.query(`ALTER TABLE "service_materials" DROP COLUMN IF EXISTS "scalesWithHair"`);
    await q.query(`ALTER TABLE "appointment_items" DROP COLUMN IF EXISTS "processingEndAt", DROP COLUMN IF EXISTS "processingStartAt"`);
    await q.query(`ALTER TABLE "services" DROP COLUMN IF EXISTS "recallDays", DROP COLUMN IF EXISTS "processingDurationMin", DROP COLUMN IF EXISTS "processingStartMin"`);
  }
}
