import { DiscountApprovalRequest, DiscountApprovalStatus } from './discount-approval.entity';
import { FinanceControlsService } from './finance-controls.service';
import { PrepaidService } from './prepaid.service';
import { Invoice } from './billing.entities';
import { Voucher } from './prepaid.entities';
import { BusinessRuleError } from '../common/business.error';
import { InvoiceStatus, Role } from '../common/enums';

describe('FinanceControlsService', () => {
  const owner = { accountId: 1, role: Role.OWNER, employeeId: 1, customerId: null, branchId: null, name: 'Chủ salon' };

  it('calls billing.finalizeIfPaid when approving a discount settles the invoice', async () => {
    const req: Partial<DiscountApprovalRequest> = {
      id: 10,
      branch: { id: 1 } as any,
      invoice: { id: 99, code: 'HD-0099' } as any,
      amount: 100_000,
      description: 'Giảm VIP',
      status: DiscountApprovalStatus.PENDING,
    };
    const invoice = {
      id: 99,
      status: InvoiceStatus.PENDING,
      total: 100_000,
      isEditable: jest.fn(() => true),
      addAdjustment: jest.fn(),
      paidAmount: jest.fn(() => 100_000),
    };
    const finalized = { ...invoice, status: InvoiceStatus.PAID };
    const m = {
      findOneBy: jest.fn().mockResolvedValue(req),
      findOneByOrFail: jest.fn().mockResolvedValue(invoice),
      query: jest.fn(),
      save: jest.fn((x) => Promise.resolve(x)),
      update: jest.fn(),
    };
    const ds = { transaction: jest.fn((fn: any) => fn(m)) } as any;
    const branches = {} as any;
    const audit = { log: jest.fn() } as any;
    const billing = { finalizeIfPaid: jest.fn().mockResolvedValue(finalized) } as any;

    const svc = new FinanceControlsService(ds, branches, audit, billing);
    const result = await svc.decideDiscountApproval(10, true, 'OK', owner);

    expect(invoice.addAdjustment).toHaveBeenCalledWith('Giảm VIP', -100_000);
    expect(billing.finalizeIfPaid).toHaveBeenCalledWith(99, m);
    expect(m.update).not.toHaveBeenCalledWith(Invoice, 99, expect.anything());
    expect(result.invoice).toBe(finalized);
  });

  it('cancels an unused voucher and rejects cancelling a used voucher', async () => {
    const unused = { id: 1, code: 'VC-TEST1234', active: true, invoiceId: null };
    const audit = { log: jest.fn() };
    const m = {
      query: jest.fn(),
      findOneBy: jest.fn().mockResolvedValueOnce(unused).mockResolvedValueOnce({ ...unused, invoiceId: 5 }),
      save: jest.fn((x) => Promise.resolve(x)),
    };
    const ds = { transaction: jest.fn((fn: any) => fn(m)) } as any;
    const prepaid = new PrepaidService(ds, audit as any);

    await expect(prepaid.cancelVoucher(1, owner)).resolves.toMatchObject({ active: false });
    expect(audit.log).toHaveBeenCalledWith(owner, 'VOUCHER_CANCEL', 'Voucher', 1, expect.any(String), { active: true }, { active: false }, m);
    await expect(prepaid.cancelVoucher(1, owner)).rejects.toBeInstanceOf(BusinessRuleError);
    expect(m.save).toHaveBeenCalledTimes(1);
    void Voucher;
  });
});
