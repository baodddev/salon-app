import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import { EntityNotFoundError, QueryFailedError } from 'typeorm';

/** Tên cột trong thông báo "Key (code)=(X) already exists" -> nhãn tiếng Việt. */
const FIELD: Record<string, string> = { code: 'Mã', sku: 'Mã SKU', phone: 'Số điện thoại', username: 'Tên đăng nhập', reference: 'Mã giao dịch' };

/** Lỗi ràng buộc / dữ liệu đầu vào của PostgreSQL và TypeORM trả về 4xx/503 dễ hiểu thay vì 500. */
@Catch(QueryFailedError, EntityNotFoundError)
export class DbErrorFilter implements ExceptionFilter {
  catch(e: (QueryFailedError & { code?: string; detail?: string }) | EntityNotFoundError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (e instanceof EntityNotFoundError) {
      return res.status(HttpStatus.NOT_FOUND).json({ statusCode: 404, message: 'Không tìm thấy bản ghi' });
    }
    if (e.code === '23505') {
      const col = /Key \(([^)]+)\)/.exec(e.detail ?? '')?.[1]?.split(',')[0].replace(/"/g, '') ?? '';
      return res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: `${FIELD[col] ?? 'Giá trị'} đã tồn tại` });
    }
    if (e.code === '23P01') return res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: 'Dữ liệu bị trùng khoảng thời gian hoặc trạng thái' });
    if (e.code === '23503') return res.status(HttpStatus.BAD_REQUEST).json({ statusCode: 400, message: 'Dữ liệu tham chiếu không tồn tại hoặc đang được sử dụng' });
    if (['22P02', '22001', '22003', '22007', '22008', '23502', '23514'].includes(e.code ?? '')) {
      return res.status(HttpStatus.BAD_REQUEST).json({ statusCode: 400, message: 'Dữ liệu đầu vào không hợp lệ hoặc vi phạm ràng buộc' });
    }
    if (e.code === '40001' || e.code === '40P01') {
      return res.status(HttpStatus.SERVICE_UNAVAILABLE).json({ statusCode: 503, message: 'Xung đột đồng thời — vui lòng thử lại' });
    }
    console.error(e);
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Internal server error' });
  }
}
