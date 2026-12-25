import { ComplaintStatus, EquipmentStatus, InvoiceStatus, SessionStatus } from './enums';
import { Invoice } from '../billing/billing.entities';
import { Complaint, Equipment } from '../operations/operations.entities';
import { ServiceSession } from '../sessions/session.entities';

describe('Domain Entity State Transitions', () => {
  it('enforces Complaint lifecycle and resolution invariants (BR-13)', () => {
    const c = Object.assign(new Complaint(), { status: ComplaintStatus.RECEIVED, resolution: null });
    expect(() => c.transitionTo(ComplaintStatus.CLOSED)).toThrow(/Không thể chuyển/);
    expect(() => c.transitionTo(ComplaintStatus.RESOLVED)).toThrow(/kết quả giải quyết/);
    c.transitionTo(ComplaintStatus.IN_PROGRESS);
    c.transitionTo(ComplaintStatus.RESOLVED, 'Hoàn tiền 50.000 ₫');
    expect(c.status).toBe(ComplaintStatus.RESOLVED);
    c.transitionTo(ComplaintStatus.CLOSED);
    expect(() => c.transitionTo(ComplaintStatus.IN_PROGRESS)).toThrow(/đã đóng/);
  });

  it('prevents retired Equipment from returning to IN_USE', () => {
    const eq = Object.assign(new Equipment(), { status: EquipmentStatus.RETIRED });
    expect(() => eq.transitionTo(EquipmentStatus.IN_USE)).toThrow(/đã thanh lý/);
    eq.transitionTo(EquipmentStatus.MAINTENANCE);
    expect(eq.status).toBe(EquipmentStatus.MAINTENANCE);
  });

  it('enforces Invoice lifecycle transitions', () => {
    const inv = Object.assign(new Invoice(), { status: InvoiceStatus.DRAFT });
    expect(inv.canTransitionTo(InvoiceStatus.PENDING)).toBe(true);
    expect(inv.canTransitionTo(InvoiceStatus.PAID)).toBe(false);
    inv.transitionTo(InvoiceStatus.PENDING);
    inv.transitionTo(InvoiceStatus.PAID);
    inv.transitionTo(InvoiceStatus.CANCELLED, 'Khách yêu cầu hủy');
    expect(inv.cancelReason).toBe('Khách yêu cầu hủy');
    expect(inv.canTransitionTo(InvoiceStatus.PENDING)).toBe(false);
  });

  it('enforces ServiceSession lifecycle transitions', () => {
    const s = Object.assign(new ServiceSession(), { status: SessionStatus.OPEN });
    expect(() => s.transitionTo(SessionStatus.COMPLETED)).toThrow(/Không thể chuyển/);
    s.transitionTo(SessionStatus.IN_SERVICE);
    s.transitionTo(SessionStatus.AWAITING_PAYMENT);
    s.transitionTo(SessionStatus.COMPLETED);
    expect(s.canTransitionTo(SessionStatus.AWAITING_PAYMENT)).toBe(true);
    expect(s.canTransitionTo(SessionStatus.OPEN)).toBe(false);
  });
});
