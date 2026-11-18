import { MigrationInterface, QueryRunner } from 'typeorm';
export class Portfolio1794200000001 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "portfolio_photos" ("id" SERIAL PRIMARY KEY, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "stylistId" integer NOT NULL REFERENCES "employees"("id") ON DELETE CASCADE, "beforeData" bytea NOT NULL, "beforeType" varchar(20) NOT NULL, "afterData" bytea NOT NULL, "afterType" varchar(20) NOT NULL)`);
  }
  async down(q: QueryRunner): Promise<void> { await q.query('DROP TABLE "portfolio_photos"'); }
}
