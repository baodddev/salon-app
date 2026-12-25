import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * SL-16: điểm tích lũy và hạng thành viên dùng chung mọi chi nhánh.
 * Dữ liệu cũ: tính lại tổng chi tiêu từ các hóa đơn đã thu và cộng điểm theo tỷ lệ 1 điểm / 10.000 ₫.
 */
export class Loyalty1794100000000 implements MigrationInterface {
    name = 'Loyalty1794100000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "customers" ADD "loyaltyPoints" integer NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "customers" ADD "totalSpend" bigint NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "invoices" ADD "pointsRedeemed" integer NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "invoices" ADD "pointsAdjustmentItemId" integer`);
        await queryRunner.query(`UPDATE "customers" c SET "totalSpend" = t.total, "loyaltyPoints" = floor(t.total / 10000) FROM (SELECT "customerId", SUM("total") AS total FROM "invoices" WHERE "status" = 'PAID' AND "customerId" IS NOT NULL GROUP BY "customerId") t WHERE t."customerId" = c.id`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "invoices" DROP COLUMN "pointsAdjustmentItemId"`);
        await queryRunner.query(`ALTER TABLE "invoices" DROP COLUMN "pointsRedeemed"`);
        await queryRunner.query(`ALTER TABLE "customers" DROP COLUMN "totalSpend"`);
        await queryRunner.query(`ALTER TABLE "customers" DROP COLUMN "loyaltyPoints"`);
    }
}
