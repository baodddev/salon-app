import { BadRequestException, Controller, Delete, ForbiddenException, Get, Module, NotFoundException, Param, ParseIntPipe, Post, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Column, Entity, ManyToOne, Repository } from 'typeorm';
import { Response } from 'express';
import sharp from 'sharp';
import { BaseEntity } from '../common/base.entity';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { EmployeeStatus, Role } from '../common/enums';
import { Employee } from '../employees/employee.entities';

const MAX_STORED_BYTES = 1024 * 1024;
const MAX_PHOTOS_PER_STYLIST = 50;

@Entity('portfolio_photos')
export class PortfolioPhoto extends BaseEntity {
  @ManyToOne(() => Employee, { onDelete: 'CASCADE' }) stylist: Employee;
  @Column({ type: 'bytea', select: false }) beforeData: Buffer;
  @Column({ length: 20 }) beforeType: string;
  @Column({ type: 'bytea', select: false }) afterData: Buffer;
  @Column({ length: 20 }) afterType: string;
}
type Upload = { buffer: Buffer; size: number };
export async function validateImage(file?: Upload): Promise<{ data: Buffer; type: string }> {
  if (!file || !file.size || file.size > 400 * 1024) throw new BadRequestException('Mỗi ảnh phải có dung lượng tối đa 400 KB');
  try {
    const image = sharp(file.buffer, { failOn: 'warning', limitInputPixels: 25_000_000, animated: false });
    const metadata = await image.metadata();
    if (!metadata.format || !['jpeg', 'png', 'webp'].includes(metadata.format) || (metadata.pages ?? 1) !== 1) throw new Error('Unsupported image');
    // Decode and re-encode to reject damaged or disguised files and remove embedded metadata.
    const data = await image.rotate().toBuffer();
    if (data.length > MAX_STORED_BYTES) throw new BadRequestException('Ảnh sau giải mã vượt quá 1 MB');
    return { data, type: `image/${metadata.format}` };
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    throw new BadRequestException('Ảnh không hợp lệ; chỉ nhận JPEG, PNG hoặc WebP');
  }
}
@Controller('portfolio')
export class PortfolioController {
  constructor(@InjectRepository(PortfolioPhoto) private readonly photos: Repository<PortfolioPhoto>) {}
  @Roles(Role.STYLIST) @Post()
  @UseInterceptors(FileFieldsInterceptor([{ name: 'before', maxCount: 1 }, { name: 'after', maxCount: 1 }], { limits: { fileSize: 400 * 1024, files: 2 } }))
  async upload(@CurrentUser() u: AuthUser, @UploadedFiles() files: { before?: Upload[]; after?: Upload[] }) {
    if (!u.employeeId) throw new BadRequestException('Không tìm thấy hồ sơ thợ');
    const count = await this.photos.count({ where: { stylist: { id: u.employeeId } } });
    if (count >= MAX_PHOTOS_PER_STYLIST) throw new BadRequestException(`Mỗi thợ chỉ lưu tối đa ${MAX_PHOTOS_PER_STYLIST} ảnh mẫu`);
    const before = files?.before?.[0], after = files?.after?.[0];
    const [beforeImage, afterImage] = await Promise.all([validateImage(before), validateImage(after)]);
    const saved = await this.photos.save(this.photos.create({ stylist: { id: u.employeeId }, beforeData: beforeImage.data, beforeType: beforeImage.type, afterData: afterImage.data, afterType: afterImage.type }));
    return { id: saved.id };
  }
  @Roles(Role.OWNER, Role.STYLIST) @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const photo = await this.photos.findOne({ where: { id }, relations: { stylist: true } });
    if (!photo) throw new NotFoundException();
    if (u.role === Role.STYLIST && photo.stylist.id !== u.employeeId) throw new ForbiddenException('Không phải ảnh của bạn');
    await this.photos.delete(id);
    return { ok: true };
  }
  @Public() @Get('stylist/:id') async list(@Param('id', ParseIntPipe) id: number) {
    const rows = await this.photos.find({
      where: { stylist: { id, publicProfile: true, status: EmployeeStatus.ACTIVE } },
      order: { id: 'DESC' },
      take: MAX_PHOTOS_PER_STYLIST,
    });
    return rows.map(p => ({ id: p.id, createdAt: p.createdAt }));
  }
  @Public() @Get(':id/:side') async image(@Param('id', ParseIntPipe) id: number, @Param('side') side: string, @Res() res: Response) {
    if (side !== 'before' && side !== 'after') throw new NotFoundException();
    const col = side === 'before' ? 'p.beforeData' : 'p.afterData';
    const photo = await this.photos.createQueryBuilder('p')
      .innerJoin('p.stylist', 'e')
      .addSelect(col)
      .where('p.id = :id AND e."publicProfile" = true AND e.status <> :inactive', { id, inactive: EmployeeStatus.INACTIVE })
      .getOne();
    if (!photo) throw new NotFoundException();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type(side === 'before' ? photo.beforeType : photo.afterType).send(side === 'before' ? photo.beforeData : photo.afterData);
  }
}
@Module({ imports: [TypeOrmModule.forFeature([PortfolioPhoto])], controllers: [PortfolioController] })
export class PortfolioModule {}
