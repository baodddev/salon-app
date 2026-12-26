import { useRef, useState, type FormEvent } from 'react';
import { api } from '@salon/shared/api';
import { APPOINTMENT_STATUS, shortDay, time, todayVN } from '@salon/shared/format';
import { Modal } from '../../components/Overlay';
import { Empty, ErrorAlert, Field, Loading, OkAlert, PageHead, StatusBadge } from '../../components/ui';
import { BranchStatus, branchLabel, useStaffBranch, type Branch } from '../../layout/StaffLayout';
import type { Appointment, AppointmentItem, Employee, Shift } from '../../lib/types';
import { addDays, customerName, hhmm, useAction, useLoad, vnMinutes } from '../../lib/util';
import { DatePicker } from '../../components/DatePicker';

type AtBranch<T> = T & { branch: Branch | null };
type Booking = AtBranch<Appointment>;
type Block = { booking: Booking; item: AppointmentItem; first: boolean };

const STEP = 15;
const MOVABLE = new Set<Appointment['status']>(['BOOKED', 'CONFIRMED', 'LATE']);

function minutes(value: string) {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

function orderedItems(booking: Appointment) {
  return [...booking.items].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || a.id - b.id);
}

export function BranchCalendarPage() {
  const scope = useStaffBranch();
  const [day, setDay] = useState(() => todayVN());
  const branch = scope.selectedBranch;
  return (
    <div className="page stack">
      <PageHead title={branch ? `Lịch theo thợ · ${branchLabel(branch)}` : 'Lịch theo thợ'} sub={shortDay(day)} />
      <div className="toolbar" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
        <button type="button" className="btn btn-outline" onClick={() => setDay(addDays(day, -1))} aria-label="Ngày trước">‹ Trước</button>
        <Field label="Ngày xem lịch">
          <DatePicker className="date-input" value={day} onChange={(v) => { if (v) setDay(v); }} />
        </Field>
        <button type="button" className="btn btn-outline" onClick={() => setDay(addDays(day, 1))} aria-label="Ngày sau">Sau ›</button>
        <button type="button" className="btn btn-outline" onClick={() => setDay(todayVN())}>Hôm nay</button>
      </div>
      {(!branch || scope.error) && <BranchStatus {...scope} />}
      {branch && <DayCalendar key={`${branch.id}:${day}`} branch={branch} day={day} branchReady={!scope.loading && !scope.error} />}
    </div>
  );
}

function DayCalendar({ branch, day, branchReady }: { branch: Branch; day: string; branchReady: boolean }) {
  const data = useLoad(async () => {
    const [appointments, employees, shifts] = await Promise.all([
      api<Booking[]>('/appointments', { query: { date: day, branchId: branch.id } }),
      api<AtBranch<Employee>[]>('/employees'),
      api<AtBranch<Shift>[]>('/shifts', { query: { from: day, to: day } }),
    ]);
    return {
      appointments: appointments.filter((booking) => booking.branch?.id === branch.id),
      employees: employees.filter((employee) => employee.branch?.id === branch.id),
      shifts: shifts.filter((shift) => shift.branch?.id === branch.id),
    };
  });
  const act = useAction();
  const saving = useRef(false);
  const drag = useRef<{ id: number; branchId: number; day: string } | null>(null);
  const [form, setForm] = useState<{ id: number; stylistId: number; time: string } | null>(null);

  const bookings = data.data?.appointments ?? [];
  const active = (data.data?.employees ?? []).filter((employee) => employee.position === 'STYLIST' && employee.status === 'ACTIVE');
  const stylists = new Map<number, Employee>(active.map((employee) => [employee.id, employee]));
  const blocks = bookings.flatMap((booking) => orderedItems(booking).map((item, index) => ({ booking, item, first: index === 0 })))
    .sort((a, b) => Date.parse(a.item.startAt) - Date.parse(b.item.startAt) || a.item.id - b.item.id);
  for (const { item } of blocks) {
    if (!stylists.has(item.leadStylist.id)) stylists.set(item.leadStylist.id, item.leadStylist);
  }
  const columns = [...stylists.values()].sort((a, b) => a.id - b.id);
  const opening = minutes(branch.openTime);
  const closing = minutes(branch.closeTime);
  const rows = Array.from({ length: Math.max(0, Math.ceil((closing - opening) / STEP)) }, (_, index) => opening + index * STEP);
  const activeIds = new Set(active.map((employee) => employee.id));
  const ready = branch.status === 'ACTIVE' && branchReady && !data.loading && !data.error && !act.busy;
  const byCell = new Map<string, Block[]>();
  const outside: Block[] = [];
  const cancelled: Block[] = [];
  for (const block of blocks) {
    const start = vnMinutes(block.item.startAt);
    if (block.booking.status === 'CANCELLED') cancelled.push(block);
    else if (start < opening || start >= closing || vnMinutes(block.item.endAt) > closing) outside.push(block);
    else {
      const row = Math.floor((start - opening) / STEP);
      const key = `${block.item.leadStylist.id}:${row}`;
      const cell = byCell.get(key) ?? [];
      cell.push(block);
      byCell.set(key, cell);
    }
  }

  async function moveAppointment(id: number, stylistId: number, targetTime: string) {
    drag.current = null;
    if (saving.current || !ready) return;
    const booking = bookings.find((entry) => entry.id === id);
    if (!booking || booking.branch?.id !== branch.id || !MOVABLE.has(booking.status)
      || !activeIds.has(stylistId) || todayOf(booking.startAt) !== day) return;
    if (!/^\d{2}:\d{2}$/.test(targetTime) || minutes(targetTime) < opening || minutes(targetTime) >= closing) {
      act.setError('Giờ bắt đầu phải nằm trong giờ hoạt động của chi nhánh.');
      return;
    }
    if (orderedItems(booking)[0]?.leadStylist.id === stylistId && hhmm(vnMinutes(booking.startAt)) === targetTime) {
      setForm(null);
      return;
    }

    saving.current = true;
    try {
      const updated = await act.run(() => api<Booking>(`/appointments/${booking.id}/reschedule`, {
        method: 'POST', body: { date: day, time: targetTime, stylistId },
      }), (result) => `Đã dời ${result.code} · ${orderedItems(result)[0]?.leadStylist.fullName ?? 'Thợ đã cập nhật'} · ${time(result.startAt)}.`);
      if (updated) {
        setForm(null);
        data.setData((current) => current && ({
          ...current, appointments: current.appointments.map((entry) => entry.id === updated.id ? updated : entry),
        }));
      }
      await data.reload();
    } finally {
      saving.current = false;
    }
  }

  function blockCard({ booking, item, first }: Block) {
    const movable = first && branch.status === 'ACTIVE' && MOVABLE.has(booking.status) && active.length > 0;
    return (
      <div key={item.id} className="card" style={{ padding: 8, marginBottom: 4 }}
        title={movable ? `Dời toàn bộ lịch ${booking.code}` : undefined}
        draggable={movable && ready}
        onDragStart={(event) => {
          if (!movable || !ready || saving.current) {
            event.preventDefault();
            return;
          }
          drag.current = { id: booking.id, branchId: branch.id, day };
          event.dataTransfer.setData('text/plain', String(booking.id));
          event.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => { drag.current = null; }}>
        <strong>{booking.code} · {customerName(booking.customer)}</strong>
        <div>{item.service.name} · {time(item.startAt)}–{time(item.endAt)}</div>
        {item.assistant && <div className="small">Thợ phụ: {item.assistant.fullName}</div>}
        <StatusBadge map={APPOINTMENT_STATUS} value={booking.status} />
        {movable && <button type="button" className="btn btn-outline btn-sm" disabled={!ready}
          aria-label={`Dời toàn bộ lịch ${booking.code}`} onClick={() => {
            act.reset();
            setForm({ id: booking.id, stylistId: activeIds.has(item.leadStylist.id) ? item.leadStylist.id : 0, time: hhmm(vnMinutes(booking.startAt)) });
          }}>Dời lịch</button>}
      </div>
    );
  }

  function listedBlocks(title: string, entries: Block[]) {
    return entries.length > 0 && <section><h2>{title}</h2>{entries.map(blockCard)}</section>;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (form) void moveAppointment(form.id, form.stylistId, form.time);
  }

  const editing = bookings.find((booking) => booking.id === form?.id);
  return (
    <>
      <div>
        <span>{branch.openTime.slice(0, 5)}–{branch.closeTime.slice(0, 5)}</span>{' '}
        <button type="button" className="btn btn-outline btn-sm" disabled={data.loading || act.busy} onClick={() => { drag.current = null; void data.reload(); }}>Làm mới</button>
      </div>
      {branch.status === 'INACTIVE' && <p>Chi nhánh đã ngừng hoạt động. Lịch chỉ dùng để tra cứu.</p>}
      <ErrorAlert error={data.error} />
      {!form && <ErrorAlert error={act.error} />}
      <OkAlert message={act.message} />
      {data.loading && !data.data && <Loading />}
      {data.data && <>
        {!columns.length && <Empty>Chi nhánh chưa có thợ để hiển thị.</Empty>}
        {columns.length > 0 && !bookings.length && <Empty>Chưa có lịch hẹn ngày này.</Empty>}
        {columns.length > 0 && (
          <div className="timetable-box">
            <table className="table" aria-label="Lịch ngày theo thợ">
              <thead>
                <tr><th scope="col">Giờ</th>{columns.map((stylist) => {
                  const shifts = data.data?.shifts.filter((shift) => shift.employee.id === stylist.id) ?? [];
                  return <th key={stylist.id} scope="col" style={{ minWidth: 185, whiteSpace: 'normal' }}>
                    {stylist.fullName}
                    {!activeIds.has(stylist.id) && <div className="small">Chỉ xem</div>}
                    {!shifts.length && <div className="muted small">Không có ca</div>}
                    {shifts.map((shift) => <div className="muted small" key={shift.id}>
                      {shift.status === 'ABSENT' ? 'Nghỉ · ' : 'Có ca · '}{shift.startTime.slice(0, 5)}–{shift.endTime.slice(0, 5)}
                      {shift.leaveStart && shift.leaveEnd && <div>Nghỉ giữa ca {shift.leaveStart.slice(0, 5)}–{shift.leaveEnd.slice(0, 5)}</div>}
                    </div>)}
                  </th>;
                })}</tr>
              </thead>
              <tbody>
                {rows.map((minute, row) => <tr key={minute}>
                  <th scope="row" className="small">{hhmm(minute)}</th>
                  {columns.map((stylist) => {
                    const target = ready && activeIds.has(stylist.id);
                    const occupied = blocks.some(({ booking, item }) => booking.status !== 'CANCELLED'
                      && item.leadStylist.id === stylist.id && vnMinutes(item.startAt) < minute + STEP && vnMinutes(item.endAt) > minute);
                    return <td key={stylist.id} className={occupied ? 'tt-cell tt-offshift' : 'tt-cell'} style={{ whiteSpace: 'normal', verticalAlign: 'top' }}
                      onDragOver={(event) => {
                        if (target && drag.current && !saving.current) {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                        }
                      }}
                      onDrop={(event) => {
                        const source = drag.current;
                        if (!target || !source || source.branchId !== branch.id || source.day !== day) return;
                        event.preventDefault();
                        void moveAppointment(source.id, stylist.id, hhmm(minute));
                      }}>
                      {(byCell.get(`${stylist.id}:${row}`) ?? []).map(blockCard)}
                    </td>;
                  })}
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
        {listedBlocks('Ngoài giờ hoạt động', outside)}
        {listedBlocks('Lịch đã hủy', cancelled)}
      </>}
      {form && editing && <Modal title={`Dời toàn bộ lịch ${editing.code}`} onClose={() => { if (!saving.current) setForm(null); }}
        footer={<button type="submit" className="btn btn-gold" form="move-booking" disabled={!ready || !form.stylistId}>Lưu</button>}>
        <form id="move-booking" className="stack" onSubmit={submit}>
          <p>{branch.name} · {shortDay(day)}</p>
          <Field label="Thợ đích">
            <select className="input" required disabled={act.busy} value={form.stylistId || ''} onChange={(e) => setForm({ ...form, stylistId: Number(e.target.value) })}>
              <option value="">Chọn thợ</option>
              {active.map((stylist) => <option key={stylist.id} value={stylist.id}>{stylist.fullName}</option>)}
            </select>
          </Field>
          <Field label="Giờ bắt đầu">
            <input className="input" type="time" required disabled={act.busy} value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
          </Field>
          <ErrorAlert error={act.error ?? data.error} />
          {data.error && <button type="button" className="btn btn-outline" disabled={data.loading} onClick={data.reload}>Tải lại lịch</button>}
        </form>
      </Modal>}
    </>
  );
}

function todayOf(iso: string) {
  return new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(0, 10);
}
