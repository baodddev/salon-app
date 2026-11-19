import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { api } from '@salon/shared/api';
import type { Branch, SalonInfo, Service, Stylist } from './types';
import { customerError } from './errors';
import { useLanguage } from './language';

/** Dữ liệu công khai dùng chung (thông tin salon, dịch vụ, stylist) — tải một lần. */
interface SalonData {
  info: SalonInfo | null;
  branches: Branch[];
  services: Service[];
  stylists: Stylist[];
  loading: boolean;
  error: string | null;
}

const Ctx = createContext<SalonData>({ info: null, branches: [], services: [], stylists: [], loading: true, error: null });

export function SalonDataProvider({ children }: { children: ReactNode }) {
  const { language } = useLanguage();
  const [state, setState] = useState<SalonData>({ info: null, branches: [], services: [], stylists: [], loading: true, error: null });

  useEffect(() => {
    let active = true;
    Promise.all([api<SalonInfo>('/salon-info'), api<Service[]>('/services'), api<Stylist[]>('/stylists'), api<Branch[]>('/branches')])
      .then(([info, services, stylists, branches]) => {
        if (active) setState({ info, branches, services: services.filter((s) => s.status === 'ACTIVE'), stylists, loading: false, error: null });
      })
      .catch((e: unknown) => { if (active) setState((s) => ({ ...s, loading: false, error: customerError(e, language) })); });
    return () => { active = false; };
  }, [language]);

  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const useSalonData = () => useContext(Ctx);

/** Giá hiển thị: "Từ 500.000 ₫" khi giá khởi điểm. */
export function priceText(s: Pick<Service, 'basePrice' | 'priceFrom'>, vnd: (n: number) => string, language: 'vi' | 'en' = 'vi') {
  return (s.priceFrom ? (language === 'vi' ? 'Từ ' : 'From ') : '') + vnd(s.basePrice);
}
