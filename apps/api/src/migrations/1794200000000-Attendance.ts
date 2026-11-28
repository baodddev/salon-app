import { MigrationInterface, QueryRunner } from 'typeorm';

export class Attendance1794200000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE attendance_policy (id integer PRIMARY KEY, "effectiveDate" date NOT NULL)`);
    await q.query(`INSERT INTO attendance_policy VALUES (1, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 1)`);
    await q.query(`CREATE TABLE attendance_pins (
      "employeeId" integer PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE, "pinHash" varchar NOT NULL
    )`);
    await q.query(`CREATE TABLE attendance_records (
      id serial PRIMARY KEY, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
      "workShiftId" integer NOT NULL UNIQUE REFERENCES work_shifts(id), "employeeId" integer NOT NULL REFERENCES employees(id),
      "branchId" integer NOT NULL REFERENCES branches(id), "workDate" date NOT NULL, ranges jsonb NOT NULL,
      "checkedInAt" timestamptz NOT NULL, "checkedOutAt" timestamptz,
      CHECK ("checkedOutAt" IS NULL OR "checkedOutAt" >= "checkedInAt")
    )`);
    await q.query(`CREATE INDEX "IDX_attendance_employee_date" ON attendance_records ("employeeId","workDate")`);
  }

  async down(q: QueryRunner) {
    await q.query('DROP TABLE attendance_records');
    await q.query('DROP TABLE attendance_pins');
    await q.query('DROP TABLE attendance_policy');
  }
}
