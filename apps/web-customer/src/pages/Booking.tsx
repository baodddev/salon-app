import StylistPortfolio from '../components/StylistPortfolio';
import { translateCatalog, useLanguage } from '../lib/language';
import { customerError } from '../lib/errors';
import { FormEvent, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { shortDay, todayVN, vnd } from '@salon/shared/format';
import { priceText, useSalonData } from '../lib/salon-data';
import type { Appointment, Availability, Service, Stylist } from '../lib/types';
import SlotPicker from '../components/SlotPicker';
import BookingConfirmation from '../components/BookingConfirmation';

const PHONE_RE = /^0\d{9,10}$/;

/** Stylist có đủ kỹ năng cho mọi dịch vụ đã chọn không (skill id = service id). */
function canDo(st: Stylist, ids: number[]) {
  const skills = new Set(st.skills.map((k) => k.id));
  return ids.every((id) => skills.has(id));
}

/** Lý do không chọn thêm được dịch vụ (đã chọn thì luôn bỏ chọn được), null = chọn được. */
function blockReason(svcId: number, picked: number[], stylist: Stylist | null, stylists: Stylist[], language: 'vi' | 'en'): string | null {
  if (picked.includes(svcId) || !stylists.length) return null;
  if (stylist && !canDo(stylist, [svcId])) return language === 'vi' ? `${stylist.fullName} không làm dịch vụ này` : `${stylist.fullName} does not offer this service`;
  if (!stylists.some((st) => canDo(st, [...picked, svcId]))) return language === 'vi' ? 'Chưa stylist nào làm kèm được với dịch vụ đã chọn' : 'No stylist can perform this together with the selected services';
  return null;
}

function minutesUntil(date: string, time: string) {
  return (new Date(`${date}T${time}:00+07:00`).getTime() - Date.now()) / 60000;
}

export default function Booking() {
  const { language, t, translateStored } = useLanguage();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const isCustomer = user?.role === 'CUSTOMER';
  const { info, branches, services, stylists: allStylists, loading, error: dataError } = useSalonData();

  const initialServices = (params.get('services') ?? params.get('service') ?? '').split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0);
  const initialService = initialServices[0] ?? null;
  const [branchId, setBranchId] = useState<number | null>(Number(params.get('branch')) || null);
  const branch = branches.find((b) => b.id === branchId) ?? null;
  const stylists = branch ? allStylists.filter((s) => s.branchId === branch.id) : [];
  const initialDate = params.get('date') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('date')!) ? params.get('date')! : todayVN(1);
  const [selected, setSelected] = useState<number[]>(initialServices);
  const [aud, setAud] = useState<'LONG' | 'SHORT' | null>(null);
  const [stylistId, setStylistId] = useState<number | null>(Number(params.get('stylist')) || null);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState<string | null>(params.get('time'));
  const [avail, setAvail] = useState<Availability | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Appointment | null>(null);

  // Nhóm dịch vụ hiển thị: theo dịch vụ được chọn sẵn, mặc định tóc dài/nữ
  const preselected = services.find((s) => s.id === initialService);
  const audience = aud ?? (preselected?.audience === 'SHORT' ? 'SHORT' : 'LONG');
  const shown = services.filter((s) => s.audience === audience || s.audience === 'ALL');
  const picked = useMemo(() => selected.map((id) => services.find((s) => s.id === id)).filter(Boolean) as Service[], [selected, services]);
  const pickedIds = picked.map((s) => s.id);
  const stylist = stylists.find((s) => s.id === stylistId) ?? null;

  const duration = avail?.totalDuration ?? picked.reduce((a, s) => a + s.durationMinutes, 0);
  const total = avail?.totalPrice ?? picked.reduce((a, s) => a + s.basePrice, 0);
  const anyFrom = picked.some((s) => s.priceFrom);
  const lockH = info?.cancelLockHours ?? 2;
  const lastMinute = !!time && minutesUntil(date, time) < lockH * 60;
  const needDeposit = (avail?.depositRequired ?? picked.some((s) => s.depositRequired)) || lastMinute;

  function toggleService(id: number) {
    setError(null);
    setTime(null);
    setAvail(null);
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    setSelected(next);
    if (stylist && !canDo(stylist, next)) setStylistId(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!branch) return setError(t('Vui lòng chọn chi nhánh.', 'Please select a branch.'));
    if (pickedIds.length !== selected.length) return setError(t('Một số dịch vụ không còn khả dụng, vui lòng bỏ chọn.', 'Some services are no longer available; please remove them.'));
    if (stylistId && !stylist) return setError(t('Stylist không còn ở chi nhánh này, vui lòng chọn lại.', 'This stylist is no longer at this branch; please choose another.'));
    if (!pickedIds.length) return setError(t('text130'));
    if (!time || !avail?.slots.some((slot) => slot.time === time && slot.available)) return setError(t('text131'));
    if (!isCustomer) {
      if (!fullName.trim()) return setError(t('text132'));
      if (!PHONE_RE.test(phone.replace(/\s/g, ''))) return setError(t('text133'));
    }
    if (!consent) return setError(t('text134'));
    setSubmitting(true);
    try {
      const appt = await api<Appointment>('/appointments', {
        body: {
          date,
          time,
          branchId,
          serviceIds: pickedIds,
          stylistId: stylistId ?? undefined,
          note: note.trim() || undefined,
          customer: isCustomer ? undefined : { fullName: fullName.trim(), phone: phone.replace(/\s/g, '') },
        },
      });
      setDone(appt);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(customerError(err, language));
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setDone(null);
    setSelected([]);
    setStylistId(null);
    setTime(null);
    setNote('');
    setConsent(false);
  }

  if (done) {
    return (
      <div className="container page">
        <BookingConfirmation appt={done} hotline={info?.hotline} isMember={isCustomer} onAgain={reset} />
      </div>
    );
  }

  return (
    <div className="container page stack gap-24">
      <div className="spread align-end">
        <div className="stack gap-8">
          <div className="label">{t('text090')} · {isCustomer ? t('text121') : t('text135')}</div>
          <h1>{t('text136')}</h1>
        </div>
        {!isCustomer && (
          <p className="muted">
            {t('text137')} <Link to="/dang-nhap?next=/dat-lich">{t('text138')}</Link>
          </p>
        )}
      </div>

      {dataError && <div className="alert bad">{dataError}</div>}

      <form className="booking" onSubmit={submit} noValidate>
        <div className="booking__main stack gap-24">
          <section className="card stack" aria-labelledby="branch-title">
            <h2 id="branch-title" className="step-title">{t('Chọn chi nhánh', 'Choose a branch')}</h2>
            {loading && <p className="muted">{t('text143')}</p>}
            {!loading && !branches.length && <p className="muted">{t('Chưa có chi nhánh hoạt động.', 'No branches are currently open.')}</p>}
            <div className="grid gap-12" style={{ ['--min' as string]: '200px' }}>
              {branches.map((b) => <button key={b.id} type="button" className="pick" aria-pressed={branchId === b.id} onClick={() => {
                if (branchId !== b.id) { setBranchId(b.id); setStylistId(null); setTime(null); setAvail(null); setError(null); }
              }}><span className="pick__name">{b.name}</span><span className="small muted">{b.address}</span><span className="small muted">{b.openTime}–{b.closeTime}</span></button>)}
            </div>
            {branchId && !branch && !loading && <p className="alert warn">{t('Chi nhánh trước đây không còn hoạt động, vui lòng chọn chi nhánh khác.', 'The previous branch is no longer open; please choose another.')}</p>}
          </section>
          {selected.filter((id) => !services.some((s) => s.id === id)).map((id) => !loading && <div className="alert warn" key={id}>{t('Dịch vụ trước đây không còn khả dụng.', 'A previous service is no longer available.')} <button type="button" className="link-btn" onClick={() => setSelected((ids) => ids.filter((x) => x !== id))}>{t('Bỏ dịch vụ', 'Remove service')}</button></div>)}
          {stylistId && !stylist && !loading && <div className="alert warn">{t('Stylist trước đây không còn khả dụng tại chi nhánh này.', 'The previous stylist is no longer available at this branch.')} <button type="button" className="link-btn" onClick={() => { if (stylistId !== null) { setStylistId(null); setTime(null); setAvail(null); } }}>{t('Chọn stylist khác', 'Choose another stylist')}</button></div>}
          <section className="card stack" aria-labelledby="b-step1">
            <div className="spread">
              <h2 id="b-step1" className="step-title">
                {t('text139')}
              </h2>
              <div role="group" aria-label={t('text140')} className="segmented segmented--sm">
                <button type="button" aria-pressed={audience === 'LONG'} onClick={() => setAud('LONG')}>
                  {t('text141')}
                </button>
                <button type="button" aria-pressed={audience === 'SHORT'} onClick={() => setAud('SHORT')}>
                  {t('text142')}
                </button>
              </div>
            </div>
            {loading && <p className="muted">{t('text143')}</p>}
            <div className="grid gap-12" style={{ ['--min' as string]: '200px' }}>
              {shown.map((s) => {
                const blocked = blockReason(s.id, pickedIds, stylist, stylists, language);
                const able = stylists.filter((st) => canDo(st, [...new Set([...pickedIds, s.id])])).length;
                return (
                  <button key={s.id} type="button" className="pick pick--svc" aria-pressed={selected.includes(s.id)} disabled={!!blocked} onClick={() => toggleService(s.id)}>
                    <span className="pick__name">{translateCatalog(s.name, language)}</span>
                    <span className="small muted">
                      {priceText(s, vnd, language)} · {s.durationMinutes} {t('text144')}
                    </span>
                    {blocked ? (
                      <span className="small">{blocked}</span>
                    ) : (
                      !stylist && stylists.length > 0 && <span className="small muted">{t('bookingAvailable', { p0: able, p1: pickedIds.length && !selected.includes(s.id) ? t('bookingAvailableAll') : '' })}</span>
                    )}
                    {s.depositRequired && <span className="small pick__tag">{t('text145')}</span>}
                  </button>
                );
              })}
            </div>
            {stylist && (
              <p className="small muted">
                {t('text146')} <strong className="text">{stylist.fullName}</strong>.{' '}
                <button type="button" className="link-btn" onClick={() => { if (stylistId !== null) { setStylistId(null); setTime(null); setAvail(null); } }}>
                  {t('text147')}
                </button>
              </p>
            )}
            <p className="small muted">{t('text148')}</p>
          </section>

          <section className="card stack" aria-labelledby="b-step2">
            <h2 id="b-step2" className="step-title">
              {t('text149')}
            </h2>
            <div className="grid gap-12" style={{ ['--min' as string]: '150px' }}>
              <button type="button" className="pick" aria-pressed={stylistId === null} onClick={() => { if (stylistId !== null) { setStylistId(null); setTime(null); setAvail(null); } }}>
                <span className="pick__name">{t('text150')}</span>
                <span className="small muted">{t('text151')}</span>
              </button>
              {stylists.map((st) => {
                const ok = canDo(st, pickedIds);
                const missing = picked.filter((s) => !canDo(st, [s.id])).map((s) => translateCatalog(s.name, language));
                const specialties = [...new Set(st.skills.map((k) => translateCatalog(k.category, language)))].join(' · ');
                return (
                  <button
                    key={st.id}
                    type="button"
                    className="pick"
                    aria-pressed={stylistId === st.id}
                    disabled={!ok}
                    onClick={() => { if (stylistId !== st.id) { setStylistId(st.id); setTime(null); setAvail(null); } }}
                  >
                    <span className="pick__name">{st.fullName}</span>
                    <span className="small muted">{st.level ?? 'Stylist'}</span>
                    {ok ? (
                      specialties && <span className="small muted">{t('text152')}: {specialties}</span>
                    ) : (
                      <span className="small">{t('text153')}: {missing.join(', ')}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {stylist && <section className="card"><StylistPortfolio key={stylist.id} id={stylist.id} /></section>}

          <section className="card stack" aria-labelledby="b-step3">
            <h2 id="b-step3" className="step-title">
              {t('text154')}
            </h2>
            <SlotPicker
              serviceIds={branch ? pickedIds : []}
              branchId={branchId}
              stylistId={stylistId}
              date={date}
              time={time}
              onDateChange={(value) => { if (value !== date) { setDate(value); setAvail(null); } }}
              onTimeChange={setTime}
              onAvailability={setAvail}
              idPrefix="booking"
            />
          </section>

          <section className="card stack" aria-labelledby="b-step4">
            <h2 id="b-step4" className="step-title">
              {t('text155')}
            </h2>
            {isCustomer ? (
              <p className="muted">
                {t('text156')} <strong className="text">{user?.name}</strong>.
              </p>
            ) : (
              <div className="grid" style={{ ['--min' as string]: '220px' }}>
                <label className="field">
                  <span>{t('text069')}</span>
                  <input className="input" autoComplete="name" placeholder="Nguyễn Văn A" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                </label>
                <label className="field">
                  <span>{t('text074')}</span>
                  <input
                    className="input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="09xx xxx xxx"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                  />
                </label>
              </div>
            )}
            <label className="field">
              <span>{t('text157')}</span>
              <textarea
                className="input"
                rows={3}
                placeholder={t('text158')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <label className="check">
              <input type="checkbox" checked={consent} onChange={(e) => {
                  setConsent(e.target.checked);
                  setError(null);
                }} required />
              <span className="muted">
                {t('text159')}{' '}
                <Link to="/chinh-sach" target="_blank" rel="noopener">
                  {t('text160')}
                </Link>
                ).
              </span>
            </label>
          </section>
        </div>

        <aside className="sheet booking__aside stack" aria-label={t('text161')}>
          <div className="label">{t('text162')}</div>
          <div className="stack gap-10">
            {picked.length ? (
              picked.map((s) => (
                <div key={s.id} className="sum-row">
                  <span>{translateCatalog(s.name, language)}</span>
                  <strong>{priceText(s, vnd, language)}</strong>
                </div>
              ))
            ) : (
              <div className="muted">{t('text163')}</div>
            )}
          </div>
          <dl className="sum-meta">
            <div className="sum-row"><dt className="muted">{t('Chi nhánh', 'Branch')}</dt><dd>{branch?.name ?? t('Chưa chọn', 'Not selected')}</dd></div>
            <div className="sum-row">
              <dt className="muted">Stylist</dt>
              <dd>{stylist?.fullName ?? t('text009')}</dd>
            </div>
            <div className="sum-row">
              <dt className="muted">{t('text027')}</dt>
              <dd>{language === 'vi' ? shortDay(date) : new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(`${date}T12:00:00+07:00`))} · {time ?? t('text164')}</dd>
            </div>
            <div className="sum-row">
              <dt className="muted">{t('text165')}</dt>
              <dd>{duration} {t('text144')}</dd>
            </div>
          </dl>
          <div className="sum-row sum-total">
            <span className="display-14">{anyFrom ? t('text166') : t('text167')}</span>
            <span className="sum-total__value">{vnd(total)}</span>
          </div>
          {picked.length > 0 && needDeposit && (
            <div role="note" className="alert warn row nowrap align-start">
              <span className="dot dot--warn" aria-hidden="true" />
              <span>
                <strong className="text">{t('text168')}</strong>{' '}
                {lastMinute && !avail?.depositRequired
                  ? t('dynamic007', { p0: lockH })
                  : t('text169')}{' '}
                {t('text170')}
              </span>
            </div>
          )}
          {error && (
            <div className="alert bad" role="alert">
              {translateStored(error)}
            </div>
          )}
          <button type="submit" className="btn btn-gold btn-lg" disabled={submitting || !branch || !time || !avail?.slots.some((slot) => slot.time === time && slot.available)}>
            {submitting ? t('text049') : t('text171')}
          </button>
          <p className="small muted">
            {t('dynamic008', { p0: lockH })}
          </p>
        </aside>
      </form>
    </div>
  );
}
