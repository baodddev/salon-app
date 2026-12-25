import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Link } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { APPOINTMENT_STATUS, date, shortDay, time, vnd } from '@salon/shared/format';
import type { Appointment } from '../lib/types';
import StatusBadge from './StatusBadge';
import { translateCatalog, useLanguage } from '../lib/language';

interface Props {
  appt: Appointment;
  hotline?: string | null;
  quotedTotal?: number;
  totalDuration?: number;
  isMember: boolean;
  onAgain: () => void;
}

interface DepositQr {
  payload: string;
  amount: number;
  content: string;
  accountNo: string;
  accountName: string;
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const { language } = useLanguage();
  const vi = language === 'vi';
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  return (
    <button
      type="button"
      className="copy-btn"
      onClick={handleCopy}
      aria-label={label ? `${vi ? 'Sao chép' : 'Copy'} ${label}` : undefined}
    >
      {copied ? (vi ? 'Đã chép' : 'Copied') : (vi ? 'Sao chép' : 'Copy')}
    </button>
  );
}

/** QR VietQR đặt cọc: quét bằng ứng dụng ngân hàng ra đúng số tiền và nội dung chuyển khoản. */
function DepositQrCard({ code }: { code: string }) {
  const { language } = useLanguage();
  const vi = language === 'vi';
  const [qr, setQr] = useState<{ info: DepositQr; image: string } | null>(null);

  useEffect(() => {
    let live = true;
    api<DepositQr>(`/deposit-qr/${encodeURIComponent(code)}`)
      .then(async (info) => {
        const image = await QRCode.toDataURL(info.payload, { margin: 1, width: 240 });
        if (live) setQr({ info, image });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [code]);

  if (!qr) return null;
  const { info, image } = qr;

  return (
    <div className="deposit-qr">
      <img
        src={image}
        width={160}
        height={160}
        alt={
          vi
            ? `Mã QR chuyển khoản đặt cọc ${vnd(info.amount)}, nội dung ${info.content}`
            : `Deposit QR for ${vnd(info.amount)}, transfer note ${info.content}`
        }
      />
      <dl className="stack-xs">
        <dt className="field__label">
          {vi ? 'Quét mã bằng ứng dụng ngân hàng, hoặc chuyển khoản thủ công' : 'Scan with your banking app, or transfer manually'}
        </dt>
        <dd className="text-sm">
          {vi ? 'Số tiền' : 'Amount'}: <strong className="tabular">{vnd(info.amount)}</strong>
        </dd>
        <dd className="text-sm copy-row">
          <span>
            {vi ? 'Số tài khoản' : 'Account'}: <strong className="tabular">{info.accountNo}</strong>
            {info.accountName ? `, ${info.accountName}` : ''}
          </span>
          <CopyButton value={info.accountNo} label={vi ? 'số tài khoản' : 'account number'} />
        </dd>
        <dd className="text-sm copy-row">
          <span>
            {vi ? 'Nội dung' : 'Transfer note'}: <strong>{info.content}</strong>
          </span>
          <CopyButton value={info.content} label={vi ? 'nội dung chuyển khoản' : 'transfer note'} />
        </dd>
      </dl>
    </div>
  );
}

/** Màn hình xác nhận sau khi gửi yêu cầu đặt lịch thành công. */
export default function BookingConfirmation({
  appt,
  hotline,
  quotedTotal,
  totalDuration,
  isMember,
  onAgain,
}: Props) {
  const { language, t } = useLanguage();
  const vi = language === 'vi';
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const stylists = [...new Set(appt.items.map((i) => i.leadStylist?.fullName).filter(Boolean))];
  const computedTotal =
    quotedTotal ??
    appt.items.reduce((sum, item) => sum + (item.quotedPrice ?? item.service?.basePrice ?? 0), 0);
  const computedDuration =
    totalDuration ?? appt.items.reduce((sum, item) => sum + (item.service?.durationMinutes ?? 0), 0);

  const formattedDate = vi
    ? `${shortDay(new Date(new Date(appt.startAt).getTime() + 7 * 3600000).toISOString().slice(0, 10))}/${date(appt.startAt).slice(6)}`
    : new Intl.DateTimeFormat('en', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Ho_Chi_Minh',
      }).format(new Date(appt.startAt));

  return (
    <section className="confirm-panel stack-lg" aria-labelledby="confirm-title">
      <div className="spread">
        <span className="text-sm muted">{t('text024')}</span>
        <StatusBadge status={appt.status} map={APPOINTMENT_STATUS} />
      </div>

      <h1 id="confirm-title" ref={headingRef} tabIndex={-1}>
        {t('text025')}
      </h1>

      <dl className="confirm-grid">
        <div>
          <dt>{t('text026')}</dt>
          <dd className="copy-row">
            <span className="confirm-code">{appt.code}</span>
            <CopyButton value={appt.code} label={t('text026')} />
          </dd>
        </div>

        <div>
          <dt>{t('text027')}</dt>
          <dd className="tabular">
            {formattedDate}, {time(appt.startAt)} - {time(appt.endAt)}
          </dd>
        </div>

        {appt.branch && (
          <div>
            <dt>{vi ? 'Chi nhánh' : 'Branch'}</dt>
            <dd>
              <div>{appt.branch.name}</div>
              {appt.branch.address && <div className="muted text-xs">{appt.branch.address}</div>}
            </dd>
          </div>
        )}

        <div>
          <dt>{vi ? 'Thợ phụ trách' : 'Stylist'}</dt>
          <dd>{stylists.join(', ') || t('text009')}</dd>
        </div>

        <div>
          <dt>{t('text028')}</dt>
          <dd>{appt.items.map((i) => translateCatalog(i.service.name, language)).join(', ')}</dd>
        </div>

        <div>
          <dt>{vi ? 'Tạm tính' : 'Estimated total'}</dt>
          <dd className="tabular">
            {vnd(computedTotal)}
            {computedDuration > 0 && (
              <span className="muted text-xs">
                {' '}
                ({computedDuration} {t('text144')})
              </span>
            )}
          </dd>
        </div>
      </dl>

      {appt.depositStatus === 'REQUIRED' && (
        <div className="alert alert--warn" role="note">
          <span>
            <strong>{t('dynamic004', { p0: vnd(appt.depositAmount) })}</strong> {t('text029')}
          </span>
        </div>
      )}

      {appt.depositStatus === 'REQUIRED' && <DepositQrCard code={appt.code} />}

      <div className="stack-xs text-sm muted">
        <p>
          {vi
            ? 'Bước tiếp theo: salon kiểm tra lịch và xác nhận qua số điện thoại bạn đã đăng ký. Bạn nên tới trước giờ hẹn 5 đến 10 phút.'
            : 'Next step: the salon will confirm by phone. Please arrive 5 to 10 minutes before your slot.'}
        </p>
        {hotline && (
          <p>
            {t('text030')} <strong className="tabular">{hotline}</strong>.
          </p>
        )}
      </div>

      <div className="cluster">
        {isMember ? (
          <Link to="/tai-khoan" className="btn btn-primary">
            {t('text031')}
          </Link>
        ) : (
          <Link to="/dang-ky" className="btn btn-primary">
            {t('text032')}
          </Link>
        )}
        <button type="button" className="btn btn-secondary" onClick={onAgain}>
          {t('text033')}
        </button>
        <Link to="/" className="btn btn-ghost">
          {t('text034')}
        </Link>
      </div>
    </section>
  );
}
