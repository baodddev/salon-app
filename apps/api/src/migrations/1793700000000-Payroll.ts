import { MigrationInterface, QueryRunner } from "typeorm";

export class Payroll1793700000000 implements MigrationInterface {
    name = 'Payroll1793700000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "employees" ADD "baseSalary" bigint NOT NULL DEFAULT '0'`);
        await queryRunner.query(`CREATE TABLE "payroll_adjustments" ("id" SERIAL NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "month" character varying(7) NOT NULL, "amount" bigint NOT NULL DEFAULT '0', "description" character varying(200) NOT NULL, "createdBy" character varying(120), "employeeId" integer, CONSTRAINT "PK_payroll_adjustments" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_0a8a6c7b2ea52a2566f48f2095" ON "payroll_adjustments" ("month") `);
        await queryRunner.query(`ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "FK_6319c9d2cddfd4a8f2899df5332" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "payroll_adjustments" DROP CONSTRAINT "FK_6319c9d2cddfd4a8f2899df5332"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0a8a6c7b2ea52a2566f48f2095"`);
        await queryRunner.query(`DROP TABLE "payroll_adjustments"`);
        await queryRunner.query(`ALTER TABLE "employees" DROP COLUMN "baseSalary"`);
    }

}
