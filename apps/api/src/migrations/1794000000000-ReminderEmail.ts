import { MigrationInterface, QueryRunner } from "typeorm";

/** SL-12: email khách hàng để gửi nhắc lịch qua SMTP; để trống thì nhắc lịch chỉ ghi log/webhook như cũ. */
export class ReminderEmail1794000000000 implements MigrationInterface {
    name = 'ReminderEmail1794000000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "customers" ADD "email" character varying(120)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "customers" DROP COLUMN "email"`);
    }
}
