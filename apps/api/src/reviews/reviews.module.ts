import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { TypeOrmModule, InjectDataSource } from '@nestjs/typeorm';
import { Column, Entity, Index, ManyToOne, DataSource } from 'typeorm';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { BaseEntity } from '../common/base.entity';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { InvoiceItemType, InvoiceStatus, Role } from '../common/enums';
import { AuditService } from '../common/shared.services';
import { Invoice } from '../billing/billing.entities';
import { Employee } from '../employees/employee.entities';

@Entity('reviews')
export class Review extends BaseEntity {
  @Index({ unique: true }) @ManyToOne(() => Invoice, { onDelete: 'CASCADE' }) invoice: Invoice;
  @ManyToOne(() => Employee, { eager: true }) stylist: Employee;
  @Column({ type: 'int' }) rating: number;
  @Column({ type: 'varchar', length: 1000, default: '' }) comment: string;
  @Column({ default: false }) hidden: boolean;
}
class CreateReviewDto {
  @IsInt() @Min(1) invoiceId: number;
  @IsInt() @Min(1) stylistId: number;
  @IsInt() @Min(1) @Max(5) rating: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}
function billedAssignments(invoice: Invoice) {
  const billed = new Set((invoice.items ?? []).filter(i => i.type === InvoiceItemType.SERVICE).map(i => i.refId));
  return (invoice.session?.items ?? []).filter(i => billed.has(i.id)).flatMap(i => i.assignments ?? []).filter(a => a.role === 'LEAD_STYLIST');
}
@Injectable()
export class ReviewsService {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly audit: AuditService) {}
  async eligible(customerId: number) {
    if (!customerId) return [];
    const invoices = await this.ds.getRepository(Invoice).find({ where: { customer: { id: customerId }, status: InvoiceStatus.PAID }, order: { id: 'DESC' } });
    const reviews = await this.ds.getRepository(Review).find({ where: { invoice: { customer: { id: customerId } } }, relations: { invoice: true } });
    return invoices
      .map(inv => ({
        invoiceId: inv.id,
        reviewed: reviews.some(r => r.invoice.id === inv.id),
        stylists: [...new Map(billedAssignments(inv).map(a => [a.employee.id, { id: a.employee.id, name: a.employee.fullName }] as const)).values()],
      }))
      .filter(x => x.stylists.length > 0);
  }
  async create(customerId: number, dto: CreateReviewDto) {
    return this.ds.transaction(async m => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [dto.invoiceId]);
      const invoice = await m.findOne(Invoice, { where: { id: dto.invoiceId } });
      if (!invoice || invoice.status !== InvoiceStatus.PAID || invoice.customer?.id !== customerId) throw new BadRequestException('Chỉ được đánh giá hóa đơn đã thanh toán của bạn');
      const stylist = billedAssignments(invoice).find(a => a.employee.id === dto.stylistId)?.employee;
      if (!stylist) throw new BadRequestException('Thợ không thuộc hóa đơn này');
      if (await m.findOne(Review, { where: { invoice: { id: invoice.id } } })) throw new ConflictException('Hóa đơn đã được đánh giá');
      const review = m.create(Review, { invoice, stylist, rating: dto.rating, comment: (dto.comment ?? '').trim() });
      await m.save(review);
      return { id: review.id };
    });
  }
  async publicFor(stylistId: number) {
    const emp = await this.ds.getRepository(Employee).findOneBy({ id: stylistId });
    if (!emp || !emp.publicProfile || emp.status === 'INACTIVE') return { average: null, count: 0, reviews: [] };
    const reviews = await this.ds.getRepository(Review).find({ where: { stylist: { id: stylistId }, hidden: false, invoice: { status: InvoiceStatus.PAID } }, order: { id: 'DESC' }, take: 100 });
    return { average: reviews.length ? reviews.reduce((n, r) => n + r.rating, 0) / reviews.length : null, count: reviews.length, reviews: reviews.map(r => ({ id: r.id, rating: r.rating, comment: r.comment, createdAt: r.createdAt })) };
  }
  async all() {
    const reviews = await this.ds.getRepository(Review).find({ relations: { invoice: true }, order: { id: 'DESC' } });
    return reviews.map(r => ({ id: r.id, stylist: r.stylist.fullName, invoice: r.invoice.code, rating: r.rating, comment: r.comment, hidden: r.hidden, createdAt: r.createdAt }));
  }
  async hide(id: number, user?: AuthUser) {
    const result = await this.ds.getRepository(Review).update(id, { hidden: true });
    if (!result.affected) throw new NotFoundException('Không tìm thấy đánh giá');
    if (user) await this.audit.log(user, 'REVIEW_HIDE', 'Review', id, `Ẩn đánh giá #${id}`, null, { hidden: true });
    return { ok: true };
  }
  async unhide(id: number, user?: AuthUser) {
    const result = await this.ds.getRepository(Review).update(id, { hidden: false });
    if (!result.affected) throw new NotFoundException('Không tìm thấy đánh giá');
    if (user) await this.audit.log(user, 'REVIEW_UNHIDE', 'Review', id, `Hiển thị lại đánh giá #${id}`, null, { hidden: false });
    return { ok: true };
  }
}
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly service: ReviewsService) {}
  @Roles(Role.CUSTOMER) @Get('eligible') eligible(@CurrentUser() u: AuthUser) { return this.service.eligible(u.customerId!); }
  @Roles(Role.CUSTOMER) @Post() create(@CurrentUser() u: AuthUser, @Body() dto: CreateReviewDto) { return this.service.create(u.customerId!, dto); }
  @Roles(Role.OWNER) @Get('manage') all() { return this.service.all(); }
  @Roles(Role.OWNER) @Patch(':id/hide') hide(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) { return this.service.hide(id, u); }
  @Roles(Role.OWNER) @Patch(':id/unhide') unhide(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) { return this.service.unhide(id, u); }
  @Public() @Get('stylist/:id') publicFor(@Param('id', ParseIntPipe) id: number) { return this.service.publicFor(id); }
}
@Module({ imports: [TypeOrmModule.forFeature([Review])], providers: [ReviewsService], controllers: [ReviewsController] })
export class ReviewsModule {}
