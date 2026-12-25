import { MigrationInterface, QueryRunner } from 'typeorm';

/** Vai trò và chức danh Dev / Quản trị hệ thống. */
export class DevRole1794500000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TYPE "public"."user_accounts_role_enum" ADD VALUE IF NOT EXISTS 'DEV' AFTER 'OWNER'`);
    await q.query(`ALTER TYPE "public"."employees_position_enum" ADD VALUE IF NOT EXISTS 'DEV' AFTER 'OWNER'`);
  }

  async down(): Promise<void> {
    // Postgres không xóa được giá trị enum; giá trị thừa không ảnh hưởng dữ liệu cũ.
  }
}
