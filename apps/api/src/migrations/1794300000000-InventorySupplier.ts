import { MigrationInterface, QueryRunner } from 'typeorm';

export class InventorySupplier1794300000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE suppliers (
      id serial PRIMARY KEY, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
      name varchar(160) NOT NULL, "normalizedName" varchar(160) NOT NULL UNIQUE, active boolean NOT NULL DEFAULT true
    )`);
    await q.query(`ALTER TABLE inventory_transactions ADD "supplierId" integer REFERENCES suppliers(id)`);
    await q.query(`CREATE INDEX "IDX_inventory_product_created" ON inventory_transactions ("productId","createdAt")`);
  }

  async down(q: QueryRunner) {
    await q.query('DROP INDEX "IDX_inventory_product_created"');
    await q.query('ALTER TABLE inventory_transactions DROP COLUMN "supplierId"');
    await q.query('DROP TABLE suppliers');
  }
}
