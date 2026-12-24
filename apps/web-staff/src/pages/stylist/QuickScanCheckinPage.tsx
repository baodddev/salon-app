import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { dateTime } from '@salon/shared/format';
import { ErrorAlert, Loading } from '../../components/ui';
import { AttendanceQrScanner } from '../reception/AttendanceQrScanner';
import '../reception/desk-tablet.css';

interface ScanResult {
  action: 'in' | 'out';
  employeeName: string;
  employeeCode: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  late?: boolean;
  early?: boolean;
}

function extractDeskToken(raw: string): string {
  const trimmed = raw.trim();
  try {
    const url = new URL(trimmed);
    const t = url.searchParams.get('t');
    if (t) return t;
  } catch {
    /* raw JWT token */
  }
  return trimmed;
}

/**
 * Trang chấm công bằng QR quầy lễ tân cho app nhân viên (/cham-cong-nhanh).
 * - Có `?t=<token>` (mở từ camera điện thoại): tự xác thực & chấm công ngay.
 * - Không có `?t=` (mở từ menu app nhân viên): hiện máy quét QR trực tiếp trong app.
 */
export function QuickScanCheckinPage() {
  const [params, setParams] = useSearchParams();
  const initialToken = params.get('t') ?? '';
  const [scannerOpen, setScannerOpen] = useState(!initialToken);
  const [scannerKey, setScannerKey] = useState(0);
  const [loading, setLoading] = useState(Boolean(initialToken));
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const firedRef = useRef(false);

  const submitToken = useCallback(async (raw: string) => {
    const token = extractDeskToken(raw);
    if (!token) {
      setError('Mã QR không hợp lệ.');
      return;
    }
    setScannerOpen(false);
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const res = await api<ScanResult>('/tablet/attendance-qr/scan', {
        method: 'POST',
        body: { token },
      });
      setResult(res);
    } catch (err) {
      setError((err as Error).message || 'Không thể chấm công bằng mã QR này.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialToken || firedRef.current) return;
    firedRef.current = true;
    void submitToken(initialToken);
  }, [initialToken, submitToken]);

  function rescan() {
    setError(null);
    setResult(null);
    setScannerKey((k) => k + 1);
    setScannerOpen(true);
    if (params.has('t')) {
      setParams({}, { replace: true });
    }
  }

  return (
    <div className="page stack narrow-page" style={{ justifyContent: 'center', minHeight: '70dvh' }}>
      <div className="card stack" style={{ alignItems: 'center', textAlign: 'center', padding: '32px 24px', gap: 16 }}>
        <div className="eyebrow">Atelier Luxury Haircare · Chấm công QR</div>
        <h1 style={{ margin: 0, fontSize: 22 }}>Quét mã QR trên Tablet quầy</h1>

        {loading && <Loading label="Đang xác thực mã QR & chấm công…" />}

        {!loading && !result && scannerOpen && (
          <div style={{ width: '100%', textAlign: 'left' }}>
            <p className="muted small" style={{ textAlign: 'center', marginTop: 0 }}>
              Đưa camera về phía mã QR đang hiển thị trên Tablet lễ tân. Mã tự đổi mỗi 30 giây để chống gian lận.
            </p>
            <AttendanceQrScanner
              key={scannerKey}
              checkout={false}
              onScan={(raw) => void submitToken(raw)}
              onClose={() => setScannerOpen(false)}
            />
          </div>
        )}

        {error && (
          <>
            <ErrorAlert error={error} />
            <p className="muted small" style={{ margin: 0 }}>
              Vui lòng quay lại quầy và quét mã QR mới nhất trên màn hình Tablet.
            </p>
          </>
        )}

        {result && (
          <>
            <div className="kiosk-paid-check">✓</div>
            <h2 style={{ margin: 0, fontSize: 22 }}>
              {result.action === 'in' ? 'Đã chấm công VÀO CA' : 'Đã chấm công RA CA'}
            </h2>
            <div style={{ fontSize: 17, fontWeight: 600 }}>
              {result.employeeName} · {result.employeeCode}
            </div>
            <div className="muted" style={{ fontSize: 15 }}>
              {dateTime(result.action === 'in' ? result.checkedInAt : result.checkedOutAt ?? result.checkedInAt)}
            </div>
            {result.action === 'in' && result.late && <span className="badge warn">Đi muộn</span>}
            {result.action === 'out' && result.early && <span className="badge warn">Về sớm</span>}
          </>
        )}

        <div className="row" style={{ gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          {!loading && !scannerOpen && (
            <button type="button" className="btn btn-gold" onClick={rescan}>
              {result ? 'Quét lại mã khác' : 'Mở máy quét QR'}
            </button>
          )}
          <Link to="/ca-cua-toi" className="btn btn-outline">
            Xem ca làm việc của tôi
          </Link>
        </div>
      </div>
    </div>
  );
}
