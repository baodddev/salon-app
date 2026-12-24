import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '@salon/shared/api';
import type { Branch, SalonInfo, Service, Stylist } from './types';
import { customerError } from './errors';
import { useLanguage } from './language';

/** Dữ liệu công khai dùng chung (thông tin salon, chi nhánh, dịch vụ, stylist). */
interface SalonData {
  info: SalonInfo | null;
  branches: Branch[];
  services: Service[];
  stylists: Stylist[];
  loading: boolean;
  error: string | null;
  retry: () => void;
}

const Ctx = createContext<SalonData>({
  info: null,
  branches: [],
  services: [],
  stylists: [],
  loading: true,
  error: null,
  retry: () => {},
});

export function SalonDataProvider({ children }: { children: ReactNode }) {
  const { language } = useLanguage();
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<Omit<SalonData, 'retry'>>({
    info: null,
    branches: [],
    services: [],
    stylists: [],
    loading: true,
    error: null,
  });

  const retry = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<SalonInfo>('/salon-info'),
      api<Service[]>('/services'),
      api<Stylist[]>('/stylists'),
      api<Branch[]>('/branches'),
    ])
      .then(([info, services, stylists, branches]) => {
        if (active) {
          setState({
            info,
            branches,
            services: services.filter((s) => s.status === 'ACTIVE'),
            stylists,
            loading: false,
            error: null,
          });
        }
      })
      .catch((e: unknown) => {
        if (active) {
          setState((s) => ({ ...s, loading: false, error: customerError(e, language) }));
        }
      });
    return () => {
      active = false;
    };
  }, [language, tick]);

  return <Ctx.Provider value={{ ...state, retry }}>{children}</Ctx.Provider>;
}

export const useSalonData = () => useContext(Ctx);

/** Giá hiển thị: "Từ 500.000 ₫" khi là giá khởi điểm. */
export function priceText(
  s: Pick<Service, 'basePrice' | 'priceFrom'>,
  vnd: (n: number) => string,
  language: 'vi' | 'en' = 'vi',
) {
  return (s.priceFrom ? (language === 'vi' ? 'Từ ' : 'From ') : '') + vnd(s.basePrice);
}

/** Chuẩn hóa tỉ lệ cọc: API có thể trả 0.2 (20%) hoặc 35 (35%). */
export function depositRatePercent(rate: number | undefined | null): number {
  if (typeof rate !== 'number' || Number.isNaN(rate)) return 20;
  return rate <= 1 ? Math.round(rate * 100) : Math.round(rate);
}

function isPlaceholder(value: string | null | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return !trimmed || (trimmed.startsWith('[') && trimmed.endsWith(']'));
}

/** Tránh hiện chuỗi placeholder dev như "[SỐ HOTLINE]" khi chi nhánh đã có số thật. */
export function resolveSalonHotline(info: SalonInfo | null, branches: Branch[]): string | null {
  if (info && !isPlaceholder(info.hotline)) return info.hotline;
  const branchPhone = branches.find((b) => !isPlaceholder(b.phone))?.phone;
  return branchPhone ?? null;
}

export function resolveSalonAddress(info: SalonInfo | null, branches: Branch[]): string | null {
  if (info && !isPlaceholder(info.address)) return info.address;
  const branchAddress = branches.find((b) => !isPlaceholder(b.address))?.address;
  return branchAddress ?? null;
}
