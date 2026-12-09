import { MigrationInterface, QueryRunner } from 'typeorm';

export class PackagesVouchers1794500000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`ALTER TYPE "public"."invoice_items_type_enum" ADD VALUE IF NOT EXISTS 'PACKAGE'`);
    await q.query(`ALTER TYPE "public"."invoice_items_type_enum" ADD VALUE IF NOT EXISTS 'PACKAGE_USE'`);
    await q.query(`ALTER TYPE "public"."invoice_items_type_enum" ADD VALUE IF NOT EXISTS 'VOUCHER'`);
    const base = `id serial PRIMARY KEY, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()`;
    await q.query(`CREATE TABLE service_packages (
      ${base}, name varchar(120) NOT NULL, "serviceId" integer NOT NULL REFERENCES services(id),
      sessions integer NOT NULL, price bigint NOT NULL DEFAULT 0, "validDays" integer NOT NULL, active boolean NOT NULL DEFAULT true
    )`);
    await q.query(`CREATE TABLE customer_packages (
      ${base}, "customerId" integer NOT NULL REFERENCES customers(id), name varchar(120) NOT NULL,
      "serviceId" integer NOT NULL REFERENCES services(id), total integer NOT NULL, remaining integer NOT NULL,
      "expiresOn" date NOT NULL, "saleInvoiceId" integer NOT NULL, active boolean NOT NULL DEFAULT true
    )`);
    await q.query(`CREATE INDEX "IDX_customer_packages_customer" ON customer_packages ("customerId")`);
    await q.query(`CREATE TABLE vouchers (
      ${base}, code varchar(20) NOT NULL UNIQUE, value bigint NOT NULL DEFAULT 0, "expiresOn" date NOT NULL,
      note varchar(200), active boolean NOT NULL DEFAULT true, "invoiceId" integer, "usedAt" timestamptz
    )`);
  }

  async down(q: QueryRunner) {
    await q.query('DROP TABLE vouchers');
    await q.query('DROP TABLE customer_packages');
    await q.query('DROP TABLE service_packages');
    // Giá trị enum đã thêm không gỡ được trong PostgreSQL; để nguyên vô hại.
  }
}
