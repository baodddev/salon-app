import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { InvoiceStatus, Role } from '../common/enums';
import { ReviewsService } from './reviews.module';

describe('ReviewsService', () => {
  const employee = { id: 7, fullName: 'Thợ' };
  const invoice = { id: 1, status: InvoiceStatus.PAID, customer: { id: 2 }, items: [{ type: 'SERVICE', refId: 10 }], session: { items: [{ id: 10, assignments: [{ role: 'LEAD_STYLIST', employee }] }] } };
  const owner = { accountId: 1, role: Role.OWNER, employeeId: 1, customerId: null, branchId: null, name: 'Chủ salon' };
  let manager: any; let repo: any; let audit: any; let service: ReviewsService;
  beforeEach(() => {
    manager = { query: jest.fn(), findOne: jest.fn().mockResolvedValueOnce(invoice).mockResolvedValueOnce(null), create: jest.fn((_type, value) => value), save: jest.fn() };
    repo = { update: jest.fn().mockResolvedValue({ affected: 1 }) };
    audit = { log: jest.fn() };
    service = new ReviewsService({ transaction: (fn: any) => fn(manager), getRepository: jest.fn(() => repo) } as any, audit);
  });
  it('accepts a paid invoice and its assigned stylist', async () => {
    await service.create(2, { invoiceId: 1, stylistId: 7, rating: 5, comment: ' Tốt ' });
    expect(manager.save).toHaveBeenCalledWith(expect.objectContaining({ rating: 5, comment: 'Tốt', stylist: employee }));
  });
  it.each([{ ...invoice, status: InvoiceStatus.PENDING }, { ...invoice, customer: { id: 3 } }, null])('rejects unpaid, foreign or missing invoices', async inv => {
    manager.findOne.mockReset().mockResolvedValue(inv);
    await expect(service.create(2, { invoiceId: 1, stylistId: 7, rating: 5 })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects an unrelated stylist', async () => {
    await expect(service.create(2, { invoiceId: 1, stylistId: 99, rating: 5 })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects a second review for the same invoice', async () => {
    manager.findOne.mockReset().mockResolvedValueOnce(invoice).mockResolvedValueOnce({ id: 9 });
    await expect(service.create(2, { invoiceId: 1, stylistId: 7, rating: 5 })).rejects.toBeInstanceOf(ConflictException);
  });
  it('hides and unhides reviews with audit logs', async () => {
    await expect(service.hide(5, owner)).resolves.toEqual({ ok: true });
    expect(repo.update).toHaveBeenCalledWith(5, { hidden: true });
    expect(audit.log).toHaveBeenCalledWith(owner, 'REVIEW_HIDE', 'Review', 5, expect.any(String), null, { hidden: true });
    await expect(service.unhide(5, owner)).resolves.toEqual({ ok: true });
    expect(repo.update).toHaveBeenCalledWith(5, { hidden: false });
    expect(audit.log).toHaveBeenCalledWith(owner, 'REVIEW_UNHIDE', 'Review', 5, expect.any(String), null, { hidden: false });
  });
  it('throws NotFoundException when unhiding a missing review', async () => {
    repo.update.mockResolvedValueOnce({ affected: 0 });
    await expect(service.unhide(404, owner)).rejects.toBeInstanceOf(NotFoundException);
  });
});
