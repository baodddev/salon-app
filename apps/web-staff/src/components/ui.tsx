import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LabelMap } from '../lib/labels';

/** Nhãn trạng thái: màu luôn đi kèm chữ. */
export function StatusBadge({ map, value }: { map: LabelMap; value: string }) {
  const s = map[value] ?? { label: value, tone: 'neutral' };
  return <span className={`badge ${s.tone}`}>{s.label}</span>;
}

export function ErrorAlert({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return (
    <div className="alert bad" role="alert">
      {error}
    </div>
  );
}

export function OkAlert({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <div className="alert ok" role="status">
      {message}
    </div>
  );
}

export function Loading({ label = 'Đang tải…' }: { label?: string }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <div className="skeleton-row" aria-hidden="true">
        <span className="skeleton skeleton-kpi" />
        <span className="skeleton skeleton-kpi" />
        <span className="skeleton skeleton-kpi" />
      </div>
      <div className="muted small">{label}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function PageHead({ eyebrow, title, actions, sub }: { eyebrow?: ReactNode; title: ReactNode; actions?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="stack" style={{ gap: 4 }}>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        {sub && <p className="muted small" style={{ margin: 0 }}>{sub}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted small">{hint}</small>}
    </label>
  );
}

export function Section({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="section-head">
          {title && <h2 className="section-title">{title}</h2>}
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Ô KPI. */
export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'gold' | 'bad' }) {
  return (
    <div className="card kpi">
      <div className="eyebrow">{label}</div>
      <div className={`kpi-value${tone ? ' kpi-' + tone : ''}`}>{value}</div>
      {sub && <div className="muted small">{sub}</div>}
    </div>
  );
}

/** Nhóm nút chọn một (radio dạng nút) có nền trượt mượt (sliding pill indicator). */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  const groupRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const mountedRef = useRef(false);
  const [pill, setPill] = useState<{ left: number; width: number; top: number; height: number; animate: boolean } | null>(null);

  useLayoutEffect(() => {
    const measure = (animate: boolean) => {
      const btn = btnRefs.current[value];
      const group = groupRef.current;
      if (!btn || !group) return;
      setPill({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        top: btn.offsetTop,
        height: btn.offsetHeight,
        animate,
      });
    };
    measure(mountedRef.current);
    mountedRef.current = true;
    const group = groupRef.current;
    if (!group || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure(mountedRef.current));
    ro.observe(group);
    return () => ro.disconnect();
  }, [value, options]);

  useEffect(() => {
    const onResize = () => {
      const btn = btnRefs.current[value];
      if (!btn) return;
      setPill({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        top: btn.offsetTop,
        height: btn.offsetHeight,
        animate: false,
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [value]);

  return (
    <div ref={groupRef} className={`segmented${pill ? ' has-indicator' : ''}`} role="radiogroup" aria-label={label}>
      {pill && (
        <span
          className={`seg-indicator${pill.animate ? ' is-anim' : ''}`}
          aria-hidden="true"
          style={{
            width: `${pill.width}px`,
            height: `${pill.height}px`,
            transform: `translate3d(${pill.left}px, ${pill.top}px, 0)`,
          }}
        />
      )}
      {options.map((o) => (
        <button
          key={o.value}
          ref={(el) => { btnRefs.current[o.value] = el; }}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className="seg"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
