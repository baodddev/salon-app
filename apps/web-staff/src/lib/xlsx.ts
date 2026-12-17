import writeExcelFile from 'write-excel-file/browser';

type Cell = string | number | null;
export interface XlsxSheet {
  name: string;
  header: string[];
  rows: Cell[][];
}

/** Tải về file .xlsx: số là ô số (định dạng 1.234.567) để Excel cộng được, chữ là ô văn bản. */
export async function exportXlsx(fileName: string, sheets: XlsxSheet[]) {
  const cell = (c: Cell) => (typeof c === 'number' ? { value: c, type: Number, format: '#,##0.##' } : { value: c ?? '', type: String });
  await writeExcelFile(
    sheets.map((s) => ({
      sheet: s.name.slice(0, 31),
      data: [s.header.map((h) => ({ value: h, type: String, fontWeight: 'bold' as const })), ...s.rows.map((r) => r.map(cell))],
      columns: s.header.map((h, i) => ({ width: Math.min(40, Math.max(12, h.length + 2, ...s.rows.map((r) => String(r[i] ?? '').length + 2))) })),
    })),
  ).toFile(fileName);
}

/** Đuôi tên file theo khoảng ngày hoặc tháng, vd "2026-11-01_2026-11-30". */
export const rangeTag = (from: string, to: string) => (from === to ? from : `${from}_${to}`);
