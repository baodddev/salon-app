import { MigrationInterface, QueryRunner } from 'typeorm';
export class GoogleLogin1794300000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user_accounts" ADD "googleSub" varchar(64)`);
    await q.query(`ALTER TABLE "user_accounts" ADD CONSTRAINT "UQ_d77e6c084327b5b9c427cd4666e" UNIQUE ("googleSub")`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user_accounts" DROP CONSTRAINT "UQ_d77e6c084327b5b9c427cd4666e"`);
    await q.query(`ALTER TABLE "user_accounts" DROP COLUMN "googleSub"`);
  }
}
