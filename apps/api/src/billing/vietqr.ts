/**
 * Chuỗi VietQR (chuẩn EMVCo / NAPAS 247, chuyển nhanh tới số tài khoản) để app ngân hàng quét ra đúng
 * số tiền và nội dung. Thuần, không truy cập mạng; web khách vẽ chuỗi này thành ảnh QR.
 */
export interface VietQrInput {
  /** Mã BIN ngân hàng nhận (6 chữ số, vd 970422 = MB). */
  bankBin: string;
  accountNo: string;
  /** Số tiền VND, nguyên dương. */
  amount: number;
  /** Nội dung chuyển khoản (mã lịch), tối đa 25 ký tự ASCII. */
  content: string;
}

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC16/CCITT-FALSE (đa thức 0x1021, khởi tạo 0xFFFF) theo EMVCo, trả về 4 ký tự hoa. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function vietQrPayload(i: VietQrInput): string {
  if (!/^\d{6}$/.test(i.bankBin)) throw new Error('Mã BIN ngân hàng phải gồm 6 chữ số');
  if (!/^[0-9A-Za-z]{1,19}$/.test(i.accountNo)) throw new Error('Số tài khoản không hợp lệ');
  if (!Number.isInteger(i.amount) || i.amount <= 0) throw new Error('Số tiền phải là số nguyên dương');
  if (!/^[\x20-\x7E]{1,25}$/.test(i.content)) throw new Error('Nội dung chuyển khoản tối đa 25 ký tự ASCII');
  const account = tlv('38', tlv('00', 'A000000727') + tlv('01', tlv('00', i.bankBin) + tlv('01', i.accountNo)) + tlv('02', 'QRIBFTTA'));
  const body = '000201' + '010212' + account + '5303704' + tlv('54', String(i.amount)) + '5802VN' + tlv('62', tlv('08', i.content)) + '6304';
  return body + crc16(body);
}
