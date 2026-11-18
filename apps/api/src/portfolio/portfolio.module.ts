import { BadRequestException, Controller, Get, Module, NotFoundException, Param, ParseIntPipe, Post, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Column, Entity, ManyToOne, Repository } from 'typeorm';
import { Response } from 'express';
import sharp from 'sharp';
import { BaseEntity } from '../common/base.entity';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { Role } from '../common/enums';
import { Employee } from '../employees/employee.entities';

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
    return { data, type: `image/${metadata.format}` };
  } catch {
    throw new BadRequestException('Ảnh không hợp lệ; chỉ nhận JPEG, PNG hoặc WebP');
  }
}
@Controller('portfolio')
export class PortfolioController {
  constructor(@InjectRepository(PortfolioPhoto) private readonly photos: Repository<PortfolioPhoto>) {}
  @Roles(Role.STYLIST) @Post()
  @UseInterceptors(FileFieldsInterceptor([{ name: 'before', maxCount: 1 }, { name: 'after', maxCount: 1 }], { limits: { fileSize: 400 * 1024, files: 2 } }))
  async upload(@CurrentUser() u: AuthUser, @UploadedFiles() files: { before?: Upload[]; after?: Upload[] }) {
    const before = files?.before?.[0], after = files?.after?.[0];
    const [beforeImage, afterImage] = await Promise.all([validateImage(before), validateImage(after)]);
    if (!u.employeeId) throw new BadRequestException('Không tìm thấy hồ sơ thợ');
    const saved = await this.photos.save(this.photos.create({ stylist: { id: u.employeeId }, beforeData: beforeImage.data, beforeType: beforeImage.type, afterData: afterImage.data, afterType: afterImage.type }));
    return { id: saved.id };
  }
  @Public() @Get('stylist/:id') async list(@Param('id', ParseIntPipe) id: number) {
    const rows = await this.photos.find({ where: { stylist: { id } }, order: { id: 'DESC' } });
    return rows.map(p => ({ id: p.id, createdAt: p.createdAt }));
  }
  @Public() @Get(':id/:side') async image(@Param('id', ParseIntPipe) id: number, @Param('side') side: string, @Res() res: Response) {
    if (side !== 'before' && side !== 'after') throw new NotFoundException();
    const photo = await this.photos.createQueryBuilder('p').addSelect(['p.beforeData', 'p.afterData']).where('p.id = :id', { id }).getOne();
    if (!photo) throw new NotFoundException();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(side === 'before' ? photo.beforeType : photo.afterType).send(side === 'before' ? photo.beforeData : photo.afterData);
  }
}
@Module({ imports: [TypeOrmModule.forFeature([PortfolioPhoto])], controllers: [PortfolioController] })
export class PortfolioModule {}
