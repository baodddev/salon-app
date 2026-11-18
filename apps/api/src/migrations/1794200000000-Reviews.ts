import { MigrationInterface, QueryRunner } from 'typeorm';
export class Reviews1794200000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "reviews" ("id" SERIAL PRIMARY KEY, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "invoiceId" integer NOT NULL UNIQUE REFERENCES "invoices"("id") ON DELETE CASCADE, "stylistId" integer NOT NULL REFERENCES "employees"("id"), "rating" integer NOT NULL CHECK ("rating" BETWEEN 1 AND 5), "comment" varchar(1000) NOT NULL DEFAULT '', "hidden" boolean NOT NULL DEFAULT false)`);
  }
  async down(q: QueryRunner): Promise<void> { await q.query('DROP TABLE "reviews"'); }
}
