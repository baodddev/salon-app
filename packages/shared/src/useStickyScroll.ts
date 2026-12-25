import { useCallback, useRef, useState } from 'react';

/**
 * Hook quản lý sticky auto-scroll dùng chung cho cả `CustomerChatWidget` và `AssistantPopup`.
 * Chỉ tự cuộn xuống khi người dùng đang đứng gần đáy; hiện nút "Cuộn xuống" nếu họ đã kéo lên đọc tin cũ.
 */
export function useStickyScroll(thresholdPx = 72) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const stuckRef = useRef(true);
  const [showScrollPill, setShowScrollPill] = useState(false);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    stuckRef.current = true;
    setShowScrollPill(false);
  }, []);

  const maybeFollow = useCallback(() => {
    if (stuckRef.current) {
      scrollToBottom(false);
    } else {
      setShowScrollPill(true);
    }
  }, [scrollToBottom]);

  const handleScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isBottom = distance <= thresholdPx;
    stuckRef.current = isBottom;
    if (isBottom) setShowScrollPill(false);
  }, [thresholdPx]);

  return {
    listRef,
    stuckRef,
    showScrollPill,
    scrollToBottom,
    maybeFollow,
    handleScroll,
  };
}
