import { useState, type FormEvent } from 'react';
import { api, apiUpload } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { getEmployeeId } from '../../lib/domain-helpers';
import { useAction, useLoad } from '../../lib/util';
import { Empty, ErrorAlert, Field, Loading, OkAlert, PageHead } from '../../components/ui';

const MAX_FILE_BYTES = 400 * 1024;

interface PortfolioPhoto {
  id: number;
}

export function PortfolioPage() {
  const { user } = useAuth();
  const employeeId = getEmployeeId(user);
  const [before, setBefore] = useState<File | null>(null);
  const [after, setAfter] = useState<File | null>(null);
  const act = useAction();

  const gallery = useLoad(
    () => (employeeId ? api<PortfolioPhoto[]>(`/portfolio/stylist/${employeeId}`) : Promise.resolve([])),
    [employeeId],
  );
  const photos = gallery.data ?? [];

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!before || !after) return;
    if (before.size > MAX_FILE_BYTES || after.size > MAX_FILE_BYTES) {
      act.setError('Mỗi ảnh tối đa 400 KB.');
      return;
    }
    const data = new FormData();
    data.append('before', before);
    data.append('after', after);
    const res = await act.run(() => apiUpload('/portfolio', data), 'Đã tải ảnh tác phẩm lên.');
    if (res !== undefined) {
      setBefore(null);
      setAfter(null);
      form.reset();
      await gallery.reload();
    }
  }

  async function removePhoto(id: number) {
    if (!window.confirm('Xóa cặp ảnh tác phẩm này?')) return;
    const res = await act.run(() => api(`/portfolio/${id}`, { method: 'DELETE' }), 'Đã xóa ảnh tác phẩm.');
    if (res !== undefined) await gallery.reload();
  }

  return (
    <div className="page stack">
      <PageHead
        eyebrow="Công việc"
        title="Ảnh tác phẩm"
        sub="Tải cặp ảnh trước / sau (JPEG, PNG hoặc WebP, tối đa 400 KB mỗi ảnh)."
      />
      <ErrorAlert error={act.error ?? gallery.error} />
      <OkAlert message={act.message} />

      <form className="card stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Ảnh trước">
            <input
              className="input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              onChange={(e) => setBefore(e.target.files?.[0] ?? null)}
            />
          </Field>
          <Field label="Ảnh sau">
            <input
              className="input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              onChange={(e) => setAfter(e.target.files?.[0] ?? null)}
            />
          </Field>
        </div>
        <div className="row">
          <button type="submit" className="btn btn-gold" disabled={act.busy || !employeeId}>
            {act.busy ? 'Đang tải lên…' : 'Tải ảnh lên'}
          </button>
        </div>
      </form>

      {gallery.loading && !gallery.data && <Loading />}
      {gallery.data && photos.length === 0 && <Empty>Chưa có ảnh tác phẩm nào.</Empty>}
      {photos.length > 0 && (
        <div className="grid" style={{ ['--min' as string]: '20rem' }}>
          {photos.map((p) => (
            <div key={p.id} className="card stack">
              <div className="portfolio-pair">
                <img src={`/api/portfolio/${p.id}/before`} alt="Trước" />
                <img src={`/api/portfolio/${p.id}/after`} alt="Sau" />
              </div>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-outline btn-sm" disabled={act.busy} onClick={() => void removePhoto(p.id)}>
                  Xóa
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
