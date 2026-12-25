import { Review } from './reviews/reviews.module';
import { PortfolioPhoto } from './portfolio/portfolio.module';
import { CustomerChatConversation, CustomerChatMessage } from './assistant/customer/customer-chat.entities';
import { PasswordResetRequest, UserAccount } from './auth/user-account.entity';
import { Branch } from './branches/branch.entity';
import { Customer } from './customers/customer.entity';
import { HairFormulaRecord } from './customers/hair-formula.entity';
import { AttendancePin, AttendancePolicy, AttendanceRecord } from './payroll/attendance.entities';
import { Employee, LeaveRequest, PayrollAdjustment, WorkShift } from './employees/employee.entities';
import { EmployeeBranchRotation } from './employees/employee-branch-rotation.entity';
import { SalonService } from './catalog/service.entity';
import { BranchServiceOverride } from './catalog/branch-service-override.entity';
import { Appointment, AppointmentItem, ClosedDay, WalkInQueueEntry } from './appointments/appointment.entities';
import { ServiceAssignment, ServiceSession, ServiceSessionItem } from './sessions/session.entities';
import { CommissionLine, Invoice, InvoiceItem, Payment, Promotion } from './billing/billing.entities';
import { CashDrawerShift } from './billing/cash-drawer.entity';
import { DiscountApprovalRequest } from './billing/discount-approval.entity';
import { CustomerPackage, ServicePackage, Voucher } from './billing/prepaid.entities';
import { InventoryTransaction, Product, ServiceMaterial } from './inventory/inventory.entities';
import { Supplier } from './inventory/inventory.entities';
import {
  AuditLog, CodeSequence, Complaint, ComplaintHistory, Consultation, Equipment, ExpenseRecord, MaintenanceRecord,
} from './operations/operations.entities';
import { RecallTask, WaitlistEntry } from './operations/retention.entities';

/** Toàn bộ lớp miền được ánh xạ xuống CSDL quan hệ. */
export const ENTITIES = [
  UserAccount, PasswordResetRequest, Customer, HairFormulaRecord, Employee, EmployeeBranchRotation, WorkShift, SalonService, BranchServiceOverride,
  Appointment, AppointmentItem, ServiceSession, ServiceSessionItem, ServiceAssignment,
  Invoice, InvoiceItem, Payment, Promotion, CommissionLine, CashDrawerShift, DiscountApprovalRequest,
  Product, InventoryTransaction, ServiceMaterial, LeaveRequest, PayrollAdjustment, ClosedDay, WalkInQueueEntry,
  Complaint, ComplaintHistory, Equipment, MaintenanceRecord, ExpenseRecord, Consultation, AuditLog, CodeSequence,
  Branch,
  AttendancePin, AttendancePolicy, AttendanceRecord,
  Supplier,
  Review,
  PortfolioPhoto,
  ServicePackage, CustomerPackage, Voucher,
  CustomerChatConversation, CustomerChatMessage,
  RecallTask, WaitlistEntry,
];

export function dbOptions(env: Record<string, string | undefined>) {
  return {
    type: 'postgres' as const,
    host: env.DB_HOST ?? 'localhost',
    port: Number(env.DB_PORT ?? 5432),
    username: env.DB_USER ?? 'salon',
    password: env.DB_PASSWORD ?? 'salon',
    database: env.DB_NAME ?? 'salon',
    entities: ENTITIES,
    synchronize: (env.DB_SYNC ?? 'true') === 'true',
    migrations: [__dirname + '/migrations/*{.ts,.js}'],
  };
}
