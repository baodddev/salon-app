import { useEffect, useRef } from 'react';

export interface DeskEvent {
  kind: 'appointment.created' | 'appointment.checked_in' | 'session.completed' | 'desk.waitlist';
  eventId: string;
  operationId?: string;
  businessDate: string;
  branchId: number;
  appointmentId?: number;
}

const listeners = new Set<(event: DeskEvent | null) => void>();

export function dispatchDeskEvent(event: DeskEvent | null) {
  for (const listener of listeners) listener(event);
}

export function useDeskRealtime(reload: () => Promise<unknown>, relevant: (event: DeskEvent) => boolean) {
  const latest = useRef({ reload, relevant });
  latest.current = { reload, relevant };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    let running = false;
    let pending = false;
    async function flush() {
      timer = undefined;
      running = true;
      try {
        while (active && pending) {
          pending = false;
          await latest.current.reload();
        }
      } finally {
        running = false;
      }
    }
    function receive(event: DeskEvent | null) {
      if (event && !latest.current.relevant(event)) return;
      pending = true;
      if (!running && !timer) timer = setTimeout(() => void flush(), 100);
    }
    listeners.add(receive);
    return () => { active = false; clearTimeout(timer); listeners.delete(receive); };
  }, []);
}
