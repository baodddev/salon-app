import { useState, type FormEvent } from 'react';
import { api } from '@salon/shared/api';
import { dateTime } from '@salon/shared/format';
import { ErrorAlert, Field, Loading, PageHead } from '../../components/ui';
import { useAction, useLoad } from '../../lib/util';
import { AttendanceQrScanner } from './AttendanceQrScanner';

type Punch = { checkedInAt: string; checkedOutAt?: string; late: boolean; early: boolean };

export function AttendancePage() {
  const profile = useLoad(() => api<{ branch?: { name: string; status: string } }>('/employees/me'));
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [result, setResult] = useState<Punch | null>(null);
  const action = useAction();
  const [scanning, setScanning] = useState<'in' | 'out' | null>(null);
  const branch = profile.data?.branch;
  const ready = branch?.status === 'ACTIVE' && !profile.error;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || action.busy || !code.trim() || !/^\d{6}$/.test(pin)) return;
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    setResult(null);
    const saved = await action.run(() => api<Punch>(`/attendance/${button?.value === 'out' ? 'clock-out' : 'clock-in'}`, {
      body: { employeeCode: code.trim(), pin },
    }));
    setPin('');
    if (saved) { setCode(''); setResult(saved); }
  }

  async function scan(qrToken: string) {
    if (!ready || !scanning || action.busy) return;
    const endpoint = scanning;
    setScanning(null);
    setResult(null);
    const saved = await action.run(() => api<Punch>(`/attendance/${endpoint === 'out' ? 'clock-out' : 'clock-in'}`, {
      body: { qrToken },
    }));
    if (saved) { setCode(''); setPin(''); setResult(saved); }
  }

  return (
    <div className="page stack narrow-page">
      <PageHead title="Chấm công tại quầy" sub={branch?.name} />
      {profile.loading && <Loading />}
      <ErrorAlert error={profile.error ?? (!profile.loading && !ready ? 'Quầy chưa thuộc chi nhánh đang hoạt động.' : null)} />
      {profile.error && <button type="button" className="btn btn-outline" onClick={profile.reload}>Tải lại chi nhánh</button>}
      <form className="card stack" onSubmit={submit}>
        <Field label="Mã nhân viên"><input className="input" required maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <Field label="PIN cá nhân"><input className="input" required type="password" inputMode="numeric" pattern="[0-9]{6}" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
        <div className="row">
          <button className="btn btn-gold" value="in" disabled={!ready || action.busy}>Vào ca</button>
          <button className="btn btn-outline" value="out" disabled={!ready || action.busy}>Ra ca</button>
        </div>
      </form>
      <ErrorAlert error={action.error} />
      <div className="row">
        <button type="button" className="btn btn-outline" disabled={!ready || action.busy || !!scanning} onClick={() => setScanning('in')}>Quét QR vào ca</button>
        <button type="button" className="btn btn-outline" disabled={!ready || action.busy || !!scanning} onClick={() => setScanning('out')}>Quét QR ra ca</button>
      </div>
      {scanning && <AttendanceQrScanner key={scanning} checkout={scanning === 'out'} onScan={scan} onClose={() => setScanning(null)} />}
      {result && <div className="card stack" role="status">
        <span>Vào ca · {dateTime(result.checkedInAt)}{result.late && ' · Đi muộn'}</span>
        {result.checkedOutAt && <span>Ra ca · {dateTime(result.checkedOutAt)}{result.early && ' · Về sớm'}</span>}
      </div>}
    </div>
  );
}
