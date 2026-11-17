import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * SL-07: tồn kho theo cặp (sản phẩm, chi nhánh). Mỗi chi nhánh giữ một dòng cùng mã SKU;
 * tồn kho cũ được chuyển về chi nhánh mặc định.
 */
export class BranchStock1793900000000 implements MigrationInterface {
    name = 'BranchStock1793900000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "products" ADD "branchId" integer`);
        await queryRunner.query(`UPDATE "products" SET "branchId" = (SELECT id FROM "branches" ORDER BY id LIMIT 1) WHERE "branchId" IS NULL`);
        await queryRunner.query(`ALTER TABLE "products" ALTER COLUMN "branchId" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "products" DROP CONSTRAINT "UQ_c44ac33a05b144dd0d9ddcf9327"`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_products_branch_sku" ON "products" ("branchId", "sku")`);
        await queryRunner.query(`ALTER TABLE "products" ADD CONSTRAINT "FK_branch_products" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "products" DROP CONSTRAINT "FK_branch_products"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_products_branch_sku"`);
        await queryRunner.query(`ALTER TABLE "products" ADD CONSTRAINT "UQ_c44ac33a05b144dd0d9ddcf9327" UNIQUE ("sku")`);
        await queryRunner.query(`ALTER TABLE "products" DROP COLUMN "branchId"`);
    }
}
