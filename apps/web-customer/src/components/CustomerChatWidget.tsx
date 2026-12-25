import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, apiStream, ApiError } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { useLanguage } from '../lib/language';
import { useSalonData, resolveSalonHotline } from '../lib/salon-data';
import { SafeMarkdown } from './customer-markdown';
import './customer-chat.css';

interface CardAction {
  label: string;
  prompt?: string;
  to?: string;
  tone?: 'primary' | 'ghost';
}

interface CardRow {
  label: string;
  value: string;
  tone?: 'ok' | 'warn' | 'bad' | 'info' | 'muted';
  actions?: CardAction[];
}

interface ChatCard {
  title: string;
  subtitle?: string;
  rows: CardRow[];
}

interface Confirmation {
  actionType: 'CREATE_APPOINTMENT' | 'CANCEL_APPOINTMENT' | 'RESCHEDULE_APPOINTMENT';
  actionToken: string;
  expiresAt: string;
  title: string;
  fields: { label: string; value: string }[];
  warning?: string;
  confirmLabel: string;
}

interface AssistantPayload {
  reply: string;
  mode: 'fast' | 'llm' | 'guard';
  elapsedMs: number;
  requiresLogin?: boolean;
  draft?: Record<string, unknown> | null;
  cards?: ChatCard[];
  confirmation?: Confirmation;
  links?: { label: string; to: string }[];
  suggestions?: string[];
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isError?: boolean;
  retryPrompt?: string;
  cards?: ChatCard[];
  confirmation?: Confirmation;
  confirmationDone?: boolean;
  links?: { label: string; to: string }[];
  suggestions?: string[];
}

interface MetaResponse {
  llmEnabled: boolean;
  quickActions: { label: string; prompt: string }[];
}

const SESSION_KEY = 'salon_customer_chat_sid';

function getOrCreateGuestSessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing && existing.length >= 22) return existing;
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const created = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return 'guest_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

function uid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function CustomerChatWidget() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const { pathname } = useLocation();
  const { info, branches } = useSalonData();

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [quickActions, setQuickActions] = useState<{ label: string; prompt: string }[]>([]);
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
  const [showScrollPill, setShowScrollPill] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text:
        language === 'en'
          ? 'Hi! I am **Atelier Assistant**. Ask me about services, prices, branches, open slots, or book an appointment right here.'
          : 'Chào bạn! Mình là **Trợ lý Atelier**. Bạn có thể hỏi bảng giá, tư vấn dịch vụ, xem giờ trống hoặc đặt lịch ngay tại đây.',
    },
  ]);

  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const stickyRef = useRef(true);
  const prevAccountRef = useRef<number | null>(user?.accountId ?? null);
  const loadedHistoryForRef = useRef<number | null>(null);

  const hotline = resolveSalonHotline(info, branches);
  const hidden = Boolean(user?.role === 'CUSTOMER' && user.mustChangePassword);

  // Đồng bộ class body để né .toast-stack và .mobile-booking-bar
  useEffect(() => {
    if (hidden) return;
    document.body.classList.add('has-customer-chat');
    return () => {
      document.body.classList.remove('has-customer-chat');
    };
  }, [hidden]);

  useEffect(() => {
    const isBooking = pathname === '/dat-lich';
    document.body.classList.toggle('on-booking-page', isBooking);
    return () => {
      document.body.classList.remove('on-booking-page');
    };
  }, [pathname]);

  // Reset draft và hủy stream khi đổi tài khoản (login / logout)
  useEffect(() => {
    const nextAcc = user?.accountId ?? null;
    if (prevAccountRef.current !== nextAcc) {
      prevAccountRef.current = nextAcc;
      loadedHistoryForRef.current = null;
      abortRef.current?.abort();
      setStreaming(false);
      setStatusLabel(null);
      setDraft(null);
      setMessages([
        {
          id: 'welcome',
          role: 'assistant',
          text:
            language === 'en'
              ? nextAcc
                ? `Welcome back${user?.name ? `, ${user.name}` : ''}! How can I help with your appointments today?`
                : 'You have signed out. I can still help you browse services, check open slots, or book as a guest.'
              : nextAcc
                ? `Chào mừng ${user?.name ?? 'bạn'} quay lại! Mình có thể hỗ trợ xem lịch, đổi/hủy lịch hoặc đặt lịch mới ạ.`
                : 'Bạn đã đăng xuất. Mình vẫn có thể tư vấn dịch vụ, xem giờ trống và hỗ trợ đặt lịch mới.',
        },
      ]);
    }
  }, [user?.accountId, user?.name, language]);

  // Cập nhật câu chào mặc định khi đổi ngôn ngữ VI <-> EN (nếu khách chưa chat gì)
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length !== 1 || prev[0].id !== 'welcome') return prev;
      const nextText = user?.accountId
        ? language === 'en'
          ? `Welcome back${user?.name ? `, ${user.name}` : ''}! How can I help with your appointments today?`
          : `Chào mừng ${user?.name ?? 'bạn'} quay lại! Mình có thể hỗ trợ xem lịch, đổi/hủy lịch hoặc đặt lịch mới ạ.`
        : language === 'en'
          ? 'Hi! I am **Atelier Assistant**. Ask me about services, prices, branches, open slots, or book an appointment right here.'
          : 'Chào bạn! Mình là **Trợ lý Atelier**. Bạn có thể hỏi bảng giá, tư vấn dịch vụ, xem giờ trống hoặc đặt lịch ngay tại đây.';
      if (prev[0].text === nextText) return prev;
      return [{ ...prev[0], text: nextText }];
    });
  }, [language, user?.accountId, user?.name]);

  // Lấy meta quick actions
  useEffect(() => {
    if (!open || hidden) return;
    api<MetaResponse>('/customer-assistant/meta', { query: { language } })
      .then((res) => setQuickActions(res.quickActions ?? []))
      .catch(() => {
        /* giữ mặc định nếu lỗi */
      });
  }, [open, hidden, language, user?.accountId]);

  // Tải lại lịch sử hội thoại đã lưu (CHỈ cho khách hàng đã đăng nhập)
  useEffect(() => {
    const isCustomer = user?.role === 'CUSTOMER' && user.accountId != null;
    if (!open || hidden || !isCustomer) return;
    if (loadedHistoryForRef.current === user.accountId) return;
    loadedHistoryForRef.current = user.accountId;

    let active = true;
    api<{ messages: { id: string; role: 'user' | 'assistant'; text: string; cards?: ChatCard[]; links?: { label: string; to: string }[] }[] }>(
      '/customer-assistant/history',
      { query: { limit: 30 } },
    )
      .then((res) => {
        if (!active || !res.messages?.length) return;
        setMessages((prev) => {
          if (prev.length > 1 || (prev.length === 1 && prev[0].id !== 'welcome')) return prev;
          return res.messages.map((m) => ({
            id: m.id,
            role: m.role,
            text: m.text,
            cards: m.cards,
            links: m.links,
          }));
        });
      })
      .catch(() => {
        /* giữ welcome nếu chưa tải được lịch sử */
      });
    return () => {
      active = false;
    };
  }, [open, hidden, user?.role, user?.accountId]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    stickyRef.current = true;
    setShowScrollPill(false);
  }, []);

  useEffect(() => {
    if (open && stickyRef.current) {
      scrollToBottom(false);
    } else if (open && !stickyRef.current) {
      setShowScrollPill(true);
    }
  }, [messages, statusLabel, open, scrollToBottom]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isBottom = distance < 48;
    stickyRef.current = isBottom;
    if (isBottom) setShowScrollPill(false);
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStatusLabel(null);
  };

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || streaming) return;

      const userMsg: ChatMessage = { id: uid(), role: 'user', text };
      const assistantId = uid();
      const historyPayload = messages
        .filter((m) => !m.isError && m.id !== 'welcome')
        .slice(-8)
        .map((m) => ({ role: m.role, content: m.text.slice(0, 400) }));

      setInput('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      stickyRef.current = true;
      setStreaming(true);
      setStatusLabel(language === 'en' ? 'Connecting...' : 'Đang kết nối...');
      setMessages((prev) => [
        ...prev,
        userMsg,
        { id: assistantId, role: 'assistant', text: '' },
      ]);

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const guestSid = user?.accountId ? null : getOrCreateGuestSessionId();

      const applyFinal = (data: AssistantPayload) => {
        if (data.draft !== undefined) setDraft(data.draft ?? null);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  text: data.reply,
                  cards: data.cards,
                  confirmation: data.confirmation,
                  links: data.links,
                  suggestions: data.suggestions,
                }
              : m,
          ),
        );
      };

      const applyError = (msg: string) => {
        const suffix = hotline
          ? language === 'en'
            ? ` You can also call ${hotline}.`
            : ` Bạn cũng có thể gọi ${hotline}.`
          : '';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, text: `${msg}${suffix}`, isError: true, retryPrompt: text }
              : m,
          ),
        );
      };

      try {
        const res = await apiStream('/customer-assistant/stream', {
          body: {
            message: text,
            language,
            history: historyPayload,
            draft,
          },
          headers: guestSid ? { 'X-Chat-Session': guestSid } : undefined,
          signal: ctrl.signal,
        });

        if (!res.body) {
          throw new Error('Empty stream');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let receivedFinal = false;

        const processBlock = (block: string) => {
          const dataLine = block
            .split(/\r?\n/)
            .find((l) => l.startsWith('data:'));
          if (!dataLine) return;
          const rawJson = dataLine.slice(5).trim();
          if (!rawJson) return;
          let evt: any;
          try {
            evt = JSON.parse(rawJson);
          } catch {
            return;
          }
          if (evt.type === 'status') {
            setStatusLabel(evt.label);
          } else if (evt.type === 'delta' && typeof evt.text === 'string') {
            setStatusLabel(null);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + evt.text } : m)),
            );
          } else if (evt.type === 'final' && evt.data) {
            receivedFinal = true;
            setStatusLabel(null);
            applyFinal(evt.data as AssistantPayload);
          } else if (evt.type === 'error') {
            receivedFinal = true;
            setStatusLabel(null);
            applyError(evt.message || (language === 'en' ? 'Something went wrong.' : 'Có lỗi xảy ra.'));
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? '';
          for (const block of blocks) {
            processBlock(block);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) processBlock(buffer);

        if (!receivedFinal && !ctrl.signal.aborted) {
          applyError(language === 'en' ? 'Connection closed unexpectedly.' : 'Kết nối bị gián đoạn giữa chừng.');
        }
      } catch (err) {
        if (ctrl.signal.aborted) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId && !m.text
                ? { ...m, text: language === 'en' ? '(Stopped)' : '(Đã dừng trả lời)' }
                : m,
            ),
          );
        } else if (err instanceof ApiError) {
          applyError(err.message);
        } else {
          applyError(language === 'en' ? 'Network error. Please try again.' : 'Lỗi mạng, bạn vui lòng thử lại.');
        }
      } finally {
        if (abortRef.current === ctrl) abortRef.current = null;
        setStreaming(false);
        setStatusLabel(null);
      }
    },
    [draft, hotline, language, messages, streaming, user?.accountId],
  );

  const handleConfirm = async (msgId: string, confirmation: Confirmation) => {
    if (confirmingId) return;
    setConfirmingId(msgId);
    const guestSid = user?.accountId ? null : getOrCreateGuestSessionId();
    try {
      const res = await api<AssistantPayload>('/customer-assistant/confirm', {
        body: { actionToken: confirmation.actionToken, language },
        headers: guestSid ? { 'X-Chat-Session': guestSid } : undefined,
      });
      setDraft(null);
      setMessages((prev) => [
        ...prev.map((m) => (m.id === msgId ? { ...m, confirmationDone: true } : m)),
        {
          id: uid(),
          role: 'assistant',
          text: res.reply,
          links: res.links,
          suggestions: res.suggestions,
        },
      ]);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : language === 'en' ? 'Could not confirm action.' : 'Chưa thể xác nhận thao tác.';
      setMessages((prev) => [
        ...prev,
        { id: uid(), role: 'assistant', text: msg, isError: true },
      ]);
    } finally {
      setConfirmingId(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  };

  if (hidden) return null;

  return (
    <>
      {open && (
        <section
          className="cc-panel"
          role="dialog"
          aria-label={language === 'en' ? 'Atelier Customer Assistant' : 'Trợ lý Atelier'}
        >
          <header className="cc-header">
            <div>
              <h2 className="cc-header__title">{language === 'en' ? 'Atelier Assistant' : 'Trợ lý Atelier'}</h2>
              <span className="cc-header__sub">
                {language === 'en' ? 'Services, open slots & bookings' : 'Tư vấn dịch vụ, giờ trống & đặt lịch'}
              </span>
            </div>
            <div className="cc-header__actions">
              <button
                type="button"
                className="cc-icon-btn"
                title={language === 'en' ? 'Reset conversation' : 'Làm mới hội thoại'}
                aria-label={language === 'en' ? 'Reset conversation' : 'Làm mới hội thoại'}
                onClick={() => {
                  stopStreaming();
                  setDraft(null);
                  if (user?.role === 'CUSTOMER' && user.accountId != null) {
                    void api('/customer-assistant/history', { method: 'DELETE' }).catch(() => {
                      /* bỏ qua lỗi xóa lịch sử */
                    });
                  }
                  setMessages([
                    {
                      id: 'welcome',
                      role: 'assistant',
                      text:
                        language === 'en'
                          ? user?.accountId
                            ? `Welcome back${user?.name ? `, ${user.name}` : ''}! How can I help with your appointments today?`
                            : 'Conversation cleared. How can I help you?'
                          : user?.accountId
                            ? `Chào mừng ${user?.name ?? 'bạn'} quay lại! Mình có thể hỗ trợ xem lịch, đổi/hủy lịch hoặc đặt lịch mới ạ.`
                            : 'Đã làm mới cuộc trò chuyện. Mình giúp gì cho bạn nhé?',
                    },
                  ]);
                }}
              >
                ↺
              </button>
              <button
                type="button"
                className="cc-icon-btn"
                aria-label={language === 'en' ? 'Close chat' : 'Đóng khung chat'}
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
          </header>

          {quickActions.length > 0 && (
            <div className="cc-quick">
              {quickActions.map((qa) => (
                <button
                  key={qa.label}
                  type="button"
                  className="cc-chip"
                  disabled={streaming}
                  onClick={() => void sendMessage(qa.prompt)}
                >
                  {qa.label}
                </button>
              ))}
            </div>
          )}

          <div className="cc-messages-wrap">
            <div className="cc-messages" ref={listRef} onScroll={handleScroll}>
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`cc-msg cc-msg--${m.role}${m.isError ? ' cc-msg--error' : ''}`}
                >
                  {(m.text || m.role === 'user') && (
                    <div className="cc-bubble">
                      {m.role === 'assistant' ? <SafeMarkdown text={m.text} /> : m.text}
                    </div>
                  )}

                  {m.retryPrompt && (
                    <button
                      type="button"
                      className="cc-mini-btn"
                      onClick={() => void sendMessage(m.retryPrompt!)}
                    >
                      {language === 'en' ? 'Retry' : 'Thử lại'}
                    </button>
                  )}

                  {m.cards?.map((card, cIdx) => (
                    <div key={`${m.id}-c-${cIdx}`} className="cc-card">
                      <div className="cc-card__head">
                        <h3 className="cc-card__title">{card.title}</h3>
                        {card.subtitle && <span className="cc-card__sub">{card.subtitle}</span>}
                      </div>
                      <div className="cc-card__rows">
                        {card.rows.map((row, rIdx) => (
                          <div key={`${m.id}-r-${cIdx}-${rIdx}`} className="cc-row">
                            <div className="cc-row__top">
                              <span className="cc-row__label">{row.label}</span>
                              <span className={`cc-row__value${row.tone ? ` cc-row__value--${row.tone}` : ''}`}>
                                {row.value}
                              </span>
                            </div>
                            {row.actions && row.actions.length > 0 && (
                              <div className="cc-row__actions">
                                {row.actions.map((act, aIdx) =>
                                  act.to ? (
                                    <Link key={aIdx} to={act.to} className="cc-mini-btn" onClick={() => setOpen(false)}>
                                      {act.label}
                                    </Link>
                                  ) : (
                                    <button
                                      key={aIdx}
                                      type="button"
                                      className={`cc-mini-btn${act.tone === 'ghost' ? ' cc-mini-btn--ghost' : ''}`}
                                      disabled={streaming}
                                      onClick={() => act.prompt && void sendMessage(act.prompt)}
                                    >
                                      {act.label}
                                    </button>
                                  ),
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}

                  {m.confirmation && !m.confirmationDone && (
                    <div className="cc-confirm">
                      <h3 className="cc-confirm__title">{m.confirmation.title}</h3>
                      {m.confirmation.fields.map((f, fIdx) => (
                        <div key={fIdx} className="cc-confirm__field">
                          <span>{f.label}</span>
                          <span>{f.value}</span>
                        </div>
                      ))}
                      {m.confirmation.warning && (
                        <div className="cc-confirm__warning">{m.confirmation.warning}</div>
                      )}
                      <div className="cc-confirm__actions">
                        <button
                          type="button"
                          className="cc-btn"
                          disabled={confirmingId === m.id}
                          onClick={() => void handleConfirm(m.id, m.confirmation!)}
                        >
                          {confirmingId === m.id
                            ? language === 'en'
                              ? 'Processing...'
                              : 'Đang xử lý...'
                            : m.confirmation.confirmLabel}
                        </button>
                        <button
                          type="button"
                          className="cc-btn cc-btn--ghost"
                          disabled={confirmingId === m.id}
                          onClick={() =>
                            setMessages((prev) =>
                              prev.map((x) => (x.id === m.id ? { ...x, confirmationDone: true } : x)),
                            )
                          }
                        >
                          {language === 'en' ? 'Cancel' : 'Bỏ qua'}
                        </button>
                      </div>
                    </div>
                  )}

                  {m.links && m.links.length > 0 && (
                    <div className="cc-links">
                      {m.links.map((lk) => (
                        <Link key={lk.to + lk.label} to={lk.to} className="cc-link-pill" onClick={() => setOpen(false)}>
                          {lk.label}
                        </Link>
                      ))}
                    </div>
                  )}

                  {m.suggestions && m.suggestions.length > 0 && (
                    <div className="cc-suggestions">
                      {m.suggestions.map((sg) => (
                        <button
                          key={sg}
                          type="button"
                          className="cc-chip"
                          disabled={streaming}
                          onClick={() => void sendMessage(sg)}
                        >
                          {sg}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {streaming && statusLabel && (
                <div className="cc-status">
                  <span className="cc-spinner" aria-hidden="true" />
                  <span>{statusLabel}</span>
                </div>
              )}
            </div>

            {showScrollPill && (
              <button type="button" className="cc-scroll-pill" onClick={() => scrollToBottom(true)}>
                ↓ {language === 'en' ? 'New messages' : 'Tin nhắn mới'}
              </button>
            )}
          </div>

          <div className="cc-composer">
            <textarea
              ref={textareaRef}
              className="cc-input"
              rows={1}
              maxLength={500}
              value={input}
              placeholder={
                language === 'en'
                  ? 'Ask about prices, slots, or book...'
                  : 'Hỏi bảng giá, giờ trống hoặc đặt lịch...'
              }
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
            />
            {streaming ? (
              <button type="button" className="cc-send cc-send--stop" onClick={stopStreaming}>
                {language === 'en' ? 'Stop' : 'Dừng'}
              </button>
            ) : (
              <button
                type="button"
                className="cc-send"
                disabled={!input.trim()}
                onClick={() => void sendMessage(input)}
              >
                {language === 'en' ? 'Send' : 'Gửi'}
              </button>
            )}
          </div>
        </section>
      )}

      <button
        type="button"
        className="cc-fab"
        aria-expanded={open}
        aria-label={language === 'en' ? 'Open Atelier Assistant chat' : 'Mở chat Trợ lý Atelier'}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="cc-fab__dot" aria-hidden="true" />
        <span>{open ? (language === 'en' ? 'Close' : 'Đóng') : language === 'en' ? 'Ask Atelier' : 'Trợ lý Atelier'}</span>
      </button>
    </>
  );
}
