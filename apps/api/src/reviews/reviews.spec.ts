import { BadRequestException, ConflictException } from '@nestjs/common';
import { InvoiceStatus } from '../common/enums';
import { ReviewsService } from './reviews.module';

describe('ReviewsService', () => {
  const employee = { id: 7, fullName: 'Thợ' };
  const invoice = { id: 1, status: InvoiceStatus.PAID, customer: { id: 2 }, items: [{ type: 'SERVICE', refId: 10 }], session: { items: [{ id: 10, assignments: [{ role: 'LEAD_STYLIST', employee }] }] } };
  let manager: any; let service: ReviewsService;
  beforeEach(() => {
    manager = { query: jest.fn(), findOne: jest.fn().mockResolvedValueOnce(invoice).mockResolvedValueOnce(null), create: jest.fn((_type, value) => value), save: jest.fn() };
    service = new ReviewsService({ transaction: (fn: any) => fn(manager) } as any);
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
});
