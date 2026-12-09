import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { SalonService } from '../catalog/service.entity';
import { AuthUser } from '../common/auth.decorators';
import { BusinessRuleError } from '../common/business.error';
import { InvoiceItemType } from '../common/enums';
import { AuditService } from '../common/shared.services';
import { vnDateString } from '../common/time';
import { Invoice, InvoiceItem } from './billing.entities';
import { CustomerPackage, ServicePackage, Voucher } from './prepaid.entities';
import { PrepaidRules } from './prepaid.rules';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const asLine = (item: InvoiceItem, type: InvoiceItemType, refId: number) => Object.assign(item, { type, refId });

/**
 * Gói dịch vụ trả trước và voucher quà tặng trên hóa đơn. Mọi thao tác chạy trong giao dịch của BillingService
 * (hóa đơn đã khóa); mỗi thao tác "giữ" gói/voucher đều có thao tác trả lại tương ứng khi bỏ dòng hoặc hủy hóa đơn.
 */
@Injectable()
export class PrepaidService {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly audit: AuditService) {}

  // ---------------------------------------------------------------- Danh mục (chủ salon)

  listPackages() {
    return this.ds.manager.find(ServicePackage, { order: { id: 'DESC' } });
  }

  async savePackage(data: { name?: string; serviceId?: number; sessions?: number; price?: number; validDays?: number; active?: boolean }, user: AuthUser, id?: number) {
    const repo = this.ds.getRepository(ServicePackage);
    const p = id ? await repo.findOneBy({ id }) : repo.create();
    if (!p) throw new NotFoundException('Không tìm thấy gói dịch vụ');
    const { serviceId, ...rest } = data;
    Object.assign(p, rest);
    if (serviceId) {
      const service = await this.ds.manager.findOneBy(SalonService, { id: serviceId });
      if (!service) throw new BusinessRuleError('PACKAGE', 'Dịch vụ không tồn tại');
      p.service = service;
    }
    if (!p.service) throw new BusinessRuleError('PACKAGE', 'Gói phải gắn một dịch vụ');
    const saved = await repo.save(p);
    await this.audit.log(user, id ? 'PACKAGE_UPDATE' : 'PACKAGE_CREATE', 'ServicePackage', saved.id, `${id ? 'Sửa' : 'Tạo'} gói "${saved.name}"`);
    return saved;
  }

  listVouchers() {
    return this.ds.manager.find(Voucher, { order: { id: 'DESC' }, take: 200 });
  }

  async issueVoucher(dto: { value: number; expiresOn: string; note?: string }, user: AuthUser) {
    if (dto.expiresOn < vnDateString(new Date())) throw new BusinessRuleError('VOUCHER', 'Hạn dùng voucher phải từ hôm nay trở đi');
    // Mã ngẫu nhiên khó đoán (không đánh số tuần tự); bỏ ký tự dễ nhầm 0/O/1/I.
    const code = 'VC-' + [...randomBytes(8)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    const v = await this.ds.manager.save(this.ds.manager.create(Voucher, { code, value: dto.value, expiresOn: dto.expiresOn, note: dto.note?.trim() || null }));
    await this.audit.log(user, 'VOUCHER_ISSUE', 'Voucher', v.id, `Phát hành voucher ${v.code} ${v.value} ₫, hạn ${v.expiresOn}`);
    return v;
  }

  // ---------------------------------------------------------------- Voucher trên hóa đơn

  /** Áp voucher vào hóa đơn chưa chốt: giảm tối đa bằng phần còn phải thu; phần mệnh giá dư không bảo lưu. */
  async applyVoucher(m: EntityManager, inv: Invoice, rawCode: string): Promise<{ voucher: Voucher; discount: number }> {
    const code = rawCode.trim().toUpperCase();
    // Khóa dòng voucher: hai hóa đơn cùng áp một mã chỉ một hóa đơn thành công.
    await m.query('SELECT id FROM vouchers WHERE code = $1 FOR UPDATE', [code]);
    const v = await m.findOneBy(Voucher, { code });
    if (!v) throw new BusinessRuleError('VOUCHER', 'Mã voucher không tồn tại');
    const problem = PrepaidRules.voucherProblem(v, vnDateString(new Date()));
    if (problem) throw new BusinessRuleError('VOUCHER', problem);
    const remaining = inv.total - inv.paidAmount();
    if (remaining <= 0) throw new BusinessRuleError('VOUCHER', 'Hóa đơn không còn khoản nào cần thu');
    const discount = Math.min(v.value, remaining);
    asLine(inv.addAdjustment(`Voucher ${v.code}`, -discount), InvoiceItemType.VOUCHER, v.id);
    await m.save(inv);
    await m.update(Voucher, v.id, { invoiceId: inv.id, usedAt: new Date() });
    return { voucher: v, discount };
  }

  // ---------------------------------------------------------------- Gói dịch vụ trên hóa đơn

  /** Thêm dòng bán gói; khách nhận gói khi hóa đơn thanh toán đủ (grantOnPaid). */
  async sellPackage(m: EntityManager, inv: Invoice, packageId: number): Promise<ServicePackage> {
    if (!inv.isEditable()) throw new BusinessRuleError('BR-10', 'Hóa đơn đã chốt hoặc đã hủy');
    if (!inv.customer) throw new BusinessRuleError('PACKAGE', 'Hóa đơn không gắn khách hàng nên không bán gói được');
    const p = await m.findOneBy(ServicePackage, { id: packageId });
    if (!p || !p.active) throw new BusinessRuleError('PACKAGE', 'Gói dịch vụ không tồn tại hoặc đã ngừng bán');
    inv.items = [...inv.items, m.create(InvoiceItem, { type: InvoiceItemType.PACKAGE, refId: p.id, description: `Gói ${p.name} (${p.sessions} lần)`, unitPrice: p.price, quantity: 1, discount: 0 })];
    inv.recalculate();
    await m.save(inv);
    return p;
  }

  /** Hóa đơn vừa thanh toán đủ: tạo gói cho khách theo từng dòng bán gói. */
  async grantOnPaid(m: EntityManager, inv: Invoice, now: Date): Promise<void> {
    for (const line of inv.items.filter((i) => i.type === InvoiceItemType.PACKAGE)) {
      const p = await m.findOneByOrFail(ServicePackage, { id: line.refId });
      await m.save(m.create(CustomerPackage, {
        customer: inv.customer!, name: p.name, service: p.service, total: p.sessions, remaining: p.sessions,
        expiresOn: vnDateString(new Date(now.getTime() + p.validDays * 86400000)), saleInvoiceId: inv.id,
      }));
    }
  }

  /** Hủy hóa đơn đã thanh toán: vô hiệu gói đã bán, nhưng không cho hủy nếu khách đã dùng. */
  async voidOnCancel(m: EntityManager, inv: Invoice): Promise<void> {
    for (const cp of await m.findBy(CustomerPackage, { saleInvoiceId: inv.id, active: true })) {
      if (cp.remaining < cp.total) {
        throw new BusinessRuleError('PACKAGE', `Gói "${cp.name}" khách đã dùng ${cp.total - cp.remaining}/${cp.total} lần — không hủy được hóa đơn bán gói`);
      }
      await m.update(CustomerPackage, cp.id, { active: false });
    }
  }

  /**
   * Khi lập hóa đơn từ phiên: mỗi dịch vụ khách có gói còn dùng được (hạn gần nhất trước) thì giảm đúng giá dịch vụ
   * và trừ một lần. Trả về map "dòng dịch vụ -> gói" để lập hóa đơn loại các dòng này khỏi khuyến mãi.
   */
  async planUse(m: EntityManager, customerId: number | null, serviceIds: number[]): Promise<Map<number, CustomerPackage>> {
    const plan = new Map<number, CustomerPackage>();
    if (!customerId) return plan;
    const today = vnDateString(new Date());
    const mine = await m.find(CustomerPackage, { where: { customer: { id: customerId }, active: true } });
    const left = new Map(mine.map((p) => [p.id, p.remaining]));
    serviceIds.forEach((sid, idx) => {
      const pick = PrepaidRules.pickPackage(mine.filter((p) => p.service.id === sid).map((p) => ({ p, active: p.active, remaining: left.get(p.id)!, expiresOn: p.expiresOn })), today);
      if (!pick) return;
      left.set(pick.p.id, pick.remaining - 1);
      plan.set(idx, pick.p);
    });
    return plan;
  }

  /** Trừ một lần của gói và ghi dòng giảm giá cho dòng dịch vụ `line` (đã có id). Bỏ qua nếu gói vừa hết lần do giao dịch khác. */
  async consume(m: EntityManager, inv: Invoice, line: InvoiceItem, pkg: CustomerPackage): Promise<void> {
    const amount = line.unitPrice * line.quantity - line.discount;
    if (amount <= 0) return;
    const [row]: { remaining: number }[] = await m.query('SELECT remaining FROM customer_packages WHERE id = $1 FOR UPDATE', [pkg.id]);
    if (!row || row.remaining <= 0) return;
    await m.update(CustomerPackage, pkg.id, { remaining: row.remaining - 1 });
    asLine(inv.addAdjustment(`Dùng gói "${pkg.name}" (còn ${row.remaining - 1} lần): ${line.description}`, -amount), InvoiceItemType.PACKAGE_USE, pkg.id);
  }

  // ---------------------------------------------------------------- Trả lại khi bỏ dòng / hủy hóa đơn

  /** Trả voucher hoặc một lần dùng gói tương ứng với dòng; dòng loại khác không làm gì. */
  async release(m: EntityManager, item: InvoiceItem): Promise<void> {
    if (item.type === InvoiceItemType.VOUCHER) await m.update(Voucher, item.refId, { invoiceId: null, usedAt: null });
    if (item.type === InvoiceItemType.PACKAGE_USE) await m.query('UPDATE customer_packages SET remaining = remaining + 1 WHERE id = $1', [item.refId]);
  }

  async releaseAll(m: EntityManager, inv: Invoice): Promise<void> {
    for (const item of inv.items) await this.release(m, item);
  }
}
