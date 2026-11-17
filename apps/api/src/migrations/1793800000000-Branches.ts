import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * SL-02: thực thể Chi nhánh và gắn chi nhánh cho dữ liệu vận hành.
 * Dữ liệu cũ được gán vào chi nhánh mặc định (CN-01) để không mất lịch sử.
 * Đổi thông tin chi nhánh mặc định sau khi chạy: PATCH /branches/1.
 */
export class Branches1793800000000 implements MigrationInterface {
    name = 'Branches1793800000000'

    private readonly tables: [string, string][] = [
        ['employees', 'employees'],
        ['work_shifts', 'work_shifts'],
        ['equipment', 'equipment'],
        ['appointments', 'appointments'],
        ['service_sessions', 'service_sessions'],
        ['invoices', 'invoices'],
        ['expenses', 'expenses'],
        ['closed_days', 'closed_days'],
    ];

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "public"."branches_status_enum" AS ENUM('ACTIVE', 'INACTIVE')`);
        await queryRunner.query(`CREATE TABLE "branches" ("id" SERIAL NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "code" character varying(20) NOT NULL, "name" character varying(120) NOT NULL, "address" character varying(200) NOT NULL, "phone" character varying(20), "openTime" character varying(5) NOT NULL DEFAULT '08:00', "closeTime" character varying(5) NOT NULL DEFAULT '20:00', "status" "public"."branches_status_enum" NOT NULL DEFAULT 'ACTIVE', CONSTRAINT "UQ_branches_code" UNIQUE ("code"), CONSTRAINT "PK_branches" PRIMARY KEY ("id"))`);
        await queryRunner.query(`INSERT INTO "branches" ("code", "name", "address", "openTime", "closeTime") VALUES ('CN-01', 'Chi nhánh chính', 'Cập nhật địa chỉ tại màn hình chi nhánh', '08:00', '20:00')`);
        // Bộ đếm mã chi nhánh phải khớp dòng vừa tạo, nếu không lần tạo chi nhánh sau sẽ sinh lại CN-01.
        await queryRunner.query(`INSERT INTO "code_sequences" ("prefix", "value") VALUES ('CN', 1) ON CONFLICT ("prefix") DO UPDATE SET "value" = GREATEST("code_sequences"."value", 1)`);
        // Ngày nghỉ chuyển sang unique theo (chi nhánh, ngày).
        await queryRunner.query(`DROP INDEX "public"."IDX_5769a3ac6863ecd3f8942ca489"`);
        for (const [table, fk] of this.tables) {
            await queryRunner.query(`ALTER TABLE "${table}" ADD "branchId" integer`);
            await queryRunner.query(`UPDATE "${table}" SET "branchId" = (SELECT id FROM "branches" ORDER BY id LIMIT 1) WHERE "branchId" IS NULL`);
            await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "branchId" SET NOT NULL`);
            await queryRunner.query(`ALTER TABLE "${table}" ADD CONSTRAINT "FK_branch_${fk}" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
            await queryRunner.query(`CREATE INDEX "IDX_branch_${fk}" ON "${table}" ("branchId")`);
        }
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_closed_days_branch_date" ON "closed_days" ("branchId", "date")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_closed_days_branch_date"`);
        for (const [table, fk] of [...this.tables].reverse()) {
            await queryRunner.query(`ALTER TABLE "${table}" DROP CONSTRAINT "FK_branch_${fk}"`);
            await queryRunner.query(`DROP INDEX "public"."IDX_branch_${fk}"`);
            await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN "branchId"`);
        }
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_5769a3ac6863ecd3f8942ca489" ON "closed_days" ("date")`);
        await queryRunner.query(`DROP TABLE "branches"`);
        await queryRunner.query(`DROP TYPE "public"."branches_status_enum"`);
    }
}
