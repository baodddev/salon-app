import { useEffect, useRef, useState } from 'react';
import type { IScannerControls } from '@zxing/browser';
import { ErrorAlert } from '../../components/ui';

export function AttendanceQrScanner({ checkout, onScan, onClose }: {
  checkout: boolean;
  onScan: (token: string) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const submitted = useRef(false);
  const callback = useRef(onScan);
  callback.current = onScan;
  const [camera, setCamera] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  function submit(token: string) {
    if (submitted.current) return;
    submitted.current = true;
    callback.current(token);
  }

  useEffect(() => {
    if (!camera) return;
    let active = true;
    let controls: IScannerControls | undefined;
    const preview = video.current!;
    async function start() {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (!active) return;
        controls = await new BrowserQRCodeReader().decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: 'environment' } } }, preview, (result, _, scanner) => {
            if (active && result) {
              scanner.stop();
              submit(result.getText());
            }
          },
        );
        if (!active) controls.stop();
      } catch {
        if (!active) return;
        setError('Không mở được camera. Kiểm tra quyền camera hoặc chọn ảnh mã QR.');
        setCamera(false);
      }
    }
    void start();
    return () => {
      active = false;
      controls?.stop();
    };
  }, [camera]);

  async function readImage(file?: File) {
    if (!file) return;
    setCamera(false);
    setError(null);
    setReading(true);
    const url = URL.createObjectURL(file);
    try {
      const { BrowserQRCodeReader } = await import('@zxing/browser');
      const result = await new BrowserQRCodeReader().decodeFromImageUrl(url);
      submit(result.getText());
    } catch {
      setError('Không đọc được mã QR trong ảnh.');
    } finally {
      URL.revokeObjectURL(url);
      setReading(false);
    }
  }

  const fileInput = useRef<HTMLInputElement>(null);

  return <section className="card stack" aria-label={checkout ? 'Quét QR ra ca' : 'Quét QR vào ca'}>
    {camera && <video ref={video} muted playsInline style={{ maxWidth: '100%', borderRadius: 12 }} />}
    <ErrorAlert error={error} />
    <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
      <button type="button" className="btn btn-gold" disabled={camera || reading} onClick={() => { setError(null); setCamera(true); }}>Mở camera</button>
      <button type="button" className="btn btn-outline" disabled={reading} onClick={() => fileInput.current?.click()}>
        {reading ? 'Đang đọc ảnh…' : 'Chọn ảnh mã QR'}
      </button>
      {camera && <button type="button" className="btn btn-ghost" disabled={reading} onClick={onClose}>Đóng camera</button>}
    </div>
    <input
      ref={fileInput}
      type="file"
      accept="image/*"
      hidden
      disabled={reading}
      onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        void readImage(file);
      }}
    />
  </section>;
}
