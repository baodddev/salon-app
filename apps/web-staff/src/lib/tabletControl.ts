import { api } from '@salon/shared/api';

export type TabletMode = 'home' | 'pay' | 'checkin' | 'menu' | 'message';

export interface TabletState {
  branchId: number | null;
  mode: TabletMode;
  invoiceId: number | null;
  theme: 'dark' | 'light';
  showQueue: boolean;
  messageTitle: string;
  messageBody: string;
  updatedAt: string;
  updatedBy: string | null;
}

export const TABLET_MODE_LABEL: Record<TabletMode, string> = {
  home: 'Trang chủ chào mừng',
  pay: 'Thanh toán & QR',
  checkin: 'Chấm công QR & PIN',
  menu: 'Bảng giá dịch vụ',
  message: 'Lời nhắn / Mời khách',
};

const CHANNEL_NAME = 'atelier-tablet-control';
const STORAGE_KEY = 'atelier:tablet:state';

export const DEFAULT_TABLET_STATE: TabletState = {
  branchId: null,
  mode: 'home',
  invoiceId: null,
  theme: 'dark',
  showQueue: true,
  messageTitle: '',
  messageBody: '',
  updatedAt: new Date(0).toISOString(),
  updatedBy: null,
};

function readLocal(): TabletState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as TabletState) : null;
  } catch {
    return null;
  }
}

function broadcastLocal(state: TabletState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore storage quota */
  }
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage(state);
    ch.close();
  } catch {
    /* BroadcastChannel unavailable */
  }
}

export async function fetchTabletState(branchId?: number | null): Promise<TabletState> {
  const remote = await api<TabletState>('/tablet/state', {
    query: branchId ? { branchId } : undefined,
  });
  const local = readLocal();
  if (local && local.updatedAt > remote.updatedAt) {
    return local;
  }
  return remote;
}

export async function pushTabletState(
  patch: Partial<Pick<TabletState, 'mode' | 'invoiceId' | 'theme' | 'showQueue' | 'messageTitle' | 'messageBody'>> & {
    branchId?: number | null;
  },
): Promise<TabletState> {
  const updated = await api<TabletState>('/tablet/state', {
    method: 'PATCH',
    body: patch,
  });
  broadcastLocal(updated);
  return updated;
}

export function subscribeTabletState(onChange: (state: TabletState) => void): () => void {
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev) => {
      if (ev.data && typeof ev.data === 'object') onChange(ev.data as TabletState);
    };
  } catch {
    ch = null;
  }
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === STORAGE_KEY && ev.newValue) {
      try {
        onChange(JSON.parse(ev.newValue) as TabletState);
      } catch {
        /* ignore */
      }
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    ch?.close();
    window.removeEventListener('storage', onStorage);
  };
}
