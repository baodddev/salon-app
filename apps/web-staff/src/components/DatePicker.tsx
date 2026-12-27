import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { todayVN } from '@salon/shared/format';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function isValidYmd(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function formatVi(ymd: string): string {
  if (!isValidYmd(ymd)) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function parseYm(ymd: string): { year: number; month: number } {
  const base = isValidYmd(ymd) ? ymd : todayVN();
  const [y, m] = base.split('-').map(Number);
  return { year: y, month: m - 1 }; // 0-indexed month
}

function toYmd(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month, day));
  return d.toISOString().slice(0, 10);
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + month + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

function buildCalendarGrid(year: number, month: number): { ymd: string; day: number; inMonth: boolean }[] {
  const firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay(); // 0=Sun..6=Sat
  const offset = firstDow === 0 ? 6 : firstDow - 1; // Monday=0..Sunday=6
  const startDay = 1 - offset;
  const cells: { ymd: string; day: number; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(Date.UTC(year, month, startDay + i));
    const ymd = dt.toISOString().slice(0, 10);
    cells.push({
      ymd,
      day: dt.getUTCDate(),
      inMonth: dt.getUTCFullYear() === year && dt.getUTCMonth() === month,
    });
  }
  return cells;
}

function daysBetween(from: string, to: string): number {
  if (!isValidYmd(from) || !isValidYmd(to)) return 0;
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
}

function CalendarIcon({ size = 15 }: { size?: number }) {
  return (
    <svg className="dp-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="18" rx="3" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

function ChevronIcon({ dir }: { dir: 'left' | 'right' | 'down' }) {
  const d = dir === 'left' ? 'm15 18-6-6 6-6' : dir === 'right' ? 'm9 18 6-6-6-6' : 'm6 9 6 6 6-6';
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  /** Highlight khoảng ngày khi dùng cặp Từ / Đến. */
  rangeStart?: string;
  rangeEnd?: string;
  /** Biến thể tối giản khi nằm trong DateRangeBar. */
  variant?: 'default' | 'inline';
}

export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = 'Chọn ngày',
  allowClear = false,
  disabled = false,
  className = '',
  ariaLabel,
  rangeStart,
  rangeEnd,
  variant = 'default',
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => parseYm(value || min || max || todayVN()));
  const [pos, setPos] = useState<{ top: number; left: number; placement: 'bottom' | 'top' } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const today = todayVN();

  useEffect(() => {
    if (open) {
      setView(parseYm(value || min || today));
    }
  }, [open, value, min, today]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const update = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const popW = 296;
      const popH = 342;
      const pad = 10;
      const spaceBelow = window.innerHeight - r.bottom;
      const placement: 'bottom' | 'top' = spaceBelow < popH + pad && r.top > popH + pad ? 'top' : 'bottom';
      const top = placement === 'bottom' ? Math.min(r.bottom + 6, window.innerHeight - popH - pad) : Math.max(pad, r.top - popH - 6);
      const left = Math.max(pad, Math.min(r.left, window.innerWidth - popW - pad));
      setPos({ top, left, placement });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer, { passive: true });
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const cells = useMemo(() => buildCalendarGrid(view.year, view.month), [view.year, view.month]);

  function isDisabled(ymd: string): boolean {
    if (min && ymd < min) return true;
    if (max && ymd > max) return true;
    return false;
  }

  function pick(ymd: string) {
    if (isDisabled(ymd)) return;
    onChange(ymd);
    setOpen(false);
    triggerRef.current?.focus();
  }

  const todayDisabled = isDisabled(today);
  const display = formatVi(value);
  const showClear = Boolean(allowClear && display && !disabled);

  const currentYear = Number(today.slice(0, 4));
  const minYear = min && isValidYmd(min) ? Number(min.slice(0, 4)) : 1930;
  const maxYear = max && isValidYmd(max) ? Number(max.slice(0, 4)) : currentYear + 5;
  const startYear = Math.min(minYear, view.year);
  const endYear = Math.max(maxYear, view.year);
  const years = useMemo(
    () => Array.from({ length: endYear - startYear + 1 }, (_, i) => endYear - i),
    [startYear, endYear],
  );

  return (
    <span className={`dp-wrap${variant === 'inline' ? ' dp-inline' : ''}${showClear ? ' has-clear' : ''} ${className}`.trim()}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`dp-trigger${open ? ' is-open' : ''}${!display ? ' is-empty' : ''}`}
        onClick={() => setOpen((o) => !o)}
      >
        {variant === 'default' && <CalendarIcon />}
        <span className="dp-value">{display || placeholder}</span>
        {!showClear && <span className="dp-caret"><ChevronIcon dir="down" /></span>}
      </button>
      {showClear && (
        <button
          type="button"
          className="dp-clear"
          aria-label="Xóa ngày"
          onClick={() => {
            onChange('');
            triggerRef.current?.focus();
          }}
        >
          ×
        </button>
      )}

      {open && pos && createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label="Chọn ngày"
          className={`dp-pop place-${pos.placement}`}
          style={{ top: pos.top, left: pos.left }}
        >
          <div className="dp-head">
            <button
              type="button"
              className="dp-nav"
              aria-label="Tháng trước"
              onClick={() => setView((v) => shiftMonth(v.year, v.month, -1))}
            >
              <ChevronIcon dir="left" />
            </button>
            <div className="dp-ym">
              <select
                className="dp-select"
                aria-label="Chọn tháng"
                value={view.month}
                onChange={(e) => setView((v) => ({ ...v, month: Number(e.target.value) }))}
              >
                {Array.from({ length: 12 }, (_, m) => (
                  <option key={m} value={m}>Tháng {m + 1}</option>
                ))}
              </select>
              <select
                className="dp-select"
                aria-label="Chọn năm"
                value={view.year}
                onChange={(e) => setView((v) => ({ ...v, year: Number(e.target.value) }))}
              >
                {years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="dp-nav"
              aria-label="Tháng sau"
              onClick={() => setView((v) => shiftMonth(v.year, v.month, 1))}
            >
              <ChevronIcon dir="right" />
            </button>
          </div>

          <div className="dp-weekdays" aria-hidden="true">
            {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
          </div>

          <div className="dp-grid" role="grid">
            {cells.map((c) => {
              const dis = isDisabled(c.ymd);
              const sel = c.ymd === value;
              const isToday = c.ymd === today;
              const inRange = Boolean(rangeStart && rangeEnd && c.ymd > rangeStart && c.ymd < rangeEnd);
              const isEdgeStart = Boolean(rangeStart && rangeEnd && c.ymd === rangeStart && rangeStart < rangeEnd);
              const isEdgeEnd = Boolean(rangeStart && rangeEnd && c.ymd === rangeEnd && rangeStart < rangeEnd);
              const cls = [
                'dp-day',
                !c.inMonth && 'is-out',
                sel && 'is-selected',
                isToday && 'is-today',
                inRange && 'is-in-range',
                isEdgeStart && 'is-range-start',
                isEdgeEnd && 'is-range-end',
              ].filter(Boolean).join(' ');
              return (
                <button
                  key={c.ymd}
                  type="button"
                  disabled={dis}
                  className={cls}
                  aria-label={formatVi(c.ymd)}
                  aria-pressed={sel}
                  onClick={() => pick(c.ymd)}
                >
                  {c.day}
                </button>
              );
            })}
          </div>

          <div className="dp-foot">
            <button
              type="button"
              className="dp-foot-btn"
              disabled={todayDisabled}
              onClick={() => pick(today)}
            >
              Hôm nay
            </button>
            {allowClear && value ? (
              <button
                type="button"
                className="dp-foot-btn muted"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                Xóa
              </button>
            ) : (
              <button
                type="button"
                className="dp-foot-btn muted"
                onClick={() => {
                  const p = parseYm(today);
                  setView(p);
                }}
              >
                {formatVi(today)}
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}

export interface DateRangeBarProps {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  presets?: { label: string; from: string; to: string }[];
}

export function DateRangeBar({ from, to, onChange, presets }: DateRangeBarProps) {
  const count = daysBetween(from, to);
  return (
    <div className="date-range-bar" role="group" aria-label="Chọn khoảng ngày">
      <div className="date-range-pill">
        <CalendarIcon size={15} />
        <span className="date-range-lbl">Từ</span>
        <DatePicker
          variant="inline"
          ariaLabel="Từ ngày"
          value={from}
          max={to}
          rangeStart={from}
          rangeEnd={to}
          onChange={(v) => v && onChange({ from: v, to })}
        />
        <span className="date-range-arrow" aria-hidden="true">→</span>
        <span className="date-range-lbl">Đến</span>
        <DatePicker
          variant="inline"
          ariaLabel="Đến ngày"
          value={to}
          min={from}
          rangeStart={from}
          rangeEnd={to}
          onChange={(v) => v && onChange({ from, to: v })}
        />
        {count > 0 && <span className="date-range-count">{count} ngày</span>}
      </div>

      {presets && presets.length > 0 && (
        <div className="date-range-presets">
          {presets.map((p) => {
            const active = p.from === from && p.to === to;
            return (
              <button
                key={p.label}
                type="button"
                className={`dp-preset${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => onChange({ from: p.from, to: p.to })}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Helper cho preset "Tháng trước" theo giờ VN. */
export function lastMonthRange(today: string): { from: string; to: string } {
  const { year, month } = parseYm(today);
  const prev = shiftMonth(year, month, -1);
  const lastDay = new Date(Date.UTC(prev.year, prev.month + 1, 0)).getUTCDate();
  return {
    from: toYmd(prev.year, prev.month, 1),
    to: toYmd(prev.year, prev.month, lastDay),
  };
}
