import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@salon/shared/api';
import { useAuth } from '@salon/shared/auth';
import { useStickyScroll } from '@salon/shared/useStickyScroll';
import { ROLE_LABEL } from '../lib/labels';
import './assistant.css';

type ActionType = 'CREATE_APPOINTMENT' | 'CHECK_IN' | 'APPROVE_LEAVE' | 'REJECT_LEAVE';

interface AssistantRowAction {
  label: string;
  tone?: 'primary' | 'ghost';
  confirm?: { actionType: ActionType; payload: Record<string, unknown> };
  to?: string;
  prompt?: string;
}

interface AssistantCardRow {
  label: string;
  value: string;
  tone?: 'ok' | 'warn' | 'bad' | 'info' | 'muted';
  actions?: AssistantRowAction[];
}

interface AssistantCard {
  title: string;
  subtitle?: string;
  rows: AssistantCardRow[];
}

interface AssistantConfirmation {
  actionType: ActionType;
  title: string;
  fields: { label: string; value: string }[];
  warning?: string;
  confirmLabel: string;
  payload: Record<string, unknown>;
}

interface AssistantResponse {
  reply: string;
  mode: 'fast' | 'llm';
  elapsedMs: number;
  cards?: AssistantCard[];
  confirmation?: AssistantConfirmation;
  links?: { label: string; to: string }[];
  suggestions?: string[];
}

interface QuickAction {
  label: string;
  command: string;
}

interface NavShortcut {
  label: string;
  to: string;
}

interface AssistantMeta {
  role: string;
  branchId: number | null;
  llmEnabled: boolean;
  quickActions: QuickAction[];
  navShortcuts: NavShortcut[];
}

interface DoneState {
  actionType: ActionType;
  label: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: AssistantResponse;
  error?: string;
  doneMap?: Record<string, DoneState>;
  dismissed?: boolean;
}

function entityKey(actionType: ActionType, payload: Record<string, unknown>): string {
  if (actionType === 'APPROVE_LEAVE' || actionType === 'REJECT_LEAVE') {
    return `leave:${String(payload.id ?? '')}`;
  }
  if (actionType === 'CHECK_IN') {
    return `appt:${String(payload.appointmentId ?? '')}`;
  }
  return `book:${JSON.stringify(payload)}`;
}

function doneLabelFor(actionType: ActionType): string {
  if (actionType === 'APPROVE_LEAVE') return 'Đã duyệt';
  if (actionType === 'REJECT_LEAVE') return 'Đã từ chối';
  if (actionType === 'CHECK_IN') return 'Đã check-in';
  if (actionType === 'CREATE_APPOINTMENT') return 'Đã đặt lịch';
  return 'Đã xong';
}

interface SlashItem {
  id: string;
  label: string;
  hint: string;
  kind: 'command' | 'nav';
  value: string;
}

const SAMPLE_BY_ROLE: Record<string, string[]> = {
  OWNER: [
    'Doanh thu hôm nay CN1 vs CN2',
    'Hàng sắp hết trong kho',
    'Duyệt đơn nghỉ phép',
  ],
  RECEPTIONIST: [
    'Đặt chị Lan 0901234567 cắt 15:00 hôm nay ST-001',
    'Check-in 0901234567',
    'Ghế nào đang trống',
  ],
  BRANCH_MANAGER: [
    'Doanh thu hôm nay',
    'Hàng sắp hết',
    'Ghế trống',
  ],
  STYLIST: [
    'Lịch hôm nay của tôi',
    'Hoa hồng tháng này',
  ],
  ASSISTANT: [
    'Lịch hôm nay của tôi',
    'Hoa hồng tháng này',
  ],
};

function SparkIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9L12 3z" />
    </svg>
  );
}

function ExpandIcon({ expanded }: { expanded: boolean }) {
  return expanded ? (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" />
    </svg>
  ) : (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 5l7 7-7 7" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function getSpeechCtor(): (new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as ReturnType<typeof getSpeechCtor>;
}

/**
 * Pop-up AI Copilot gọn nhẹ cho cổng nhân viên Atelier:
 * - Ctrl+K / ⌘K mở nhanh ở mọi trang, không che mất bảng lịch làm việc nền.
 * - Gõ `/` để hiện menu lệnh nhanh + chuyển trang 0ms (bằng ↑↓ + Enter).
 * - Mọi thao tác ghi (đặt lịch, check-in, duyệt nghỉ) đều qua thẻ xác nhận 1 chạm.
 */
export function AssistantPopup({ branchId, branchName }: { branchId?: number | null; branchName?: string | null }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [meta, setMeta] = useState<AssistantMeta | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmBusyId, setConfirmBusyId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [listening, setListening] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const { listRef: bodyRef, maybeFollow, handleScroll } = useStickyScroll(48);
  const recognitionRef = useRef<InstanceType<NonNullable<ReturnType<typeof getSpeechCtor>>> | null>(null);
  const speechSupported = useMemo(() => Boolean(getSpeechCtor()), []);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let alive = true;
    api<AssistantMeta>('/assistant/meta')
      .then((m) => { if (alive) setMeta(m); })
      .catch(() => { /* fallback client labels */ });
    return () => { alive = false; };
  }, [user?.accountId, user?.role, user?.mustChangePassword]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (open) maybeFollow();
  }, [messages, busy, open, maybeFollow]);

  const quickActions = meta?.quickActions ?? [];
  const navShortcuts = meta?.navShortcuts ?? [];
  const showSlashMenu = input.startsWith('/');
  const slashQuery = showSlashMenu ? input.slice(1).trim().toLowerCase() : '';
  const slashItems: SlashItem[] = useMemo(() => {
    if (!showSlashMenu) return [];
    const cmdItems: SlashItem[] = quickActions.map((q) => ({
      id: `cmd:${q.command}`,
      label: q.label,
      hint: q.command,
      kind: 'command',
      value: q.command,
    }));
    const navItems: SlashItem[] = navShortcuts.map((n) => ({
      id: `nav:${n.to}`,
      label: `Mở ${n.label}`,
      hint: n.to,
      kind: 'nav',
      value: n.to,
    }));
    const all = [...cmdItems, ...navItems];
    if (!slashQuery) return all;
    return all.filter((x) => x.label.toLowerCase().includes(slashQuery) || x.hint.toLowerCase().includes(slashQuery));
  }, [showSlashMenu, slashQuery, quickActions, navShortcuts]);

  useEffect(() => {
    setSlashIndex(0);
  }, [input]);

  if (!user || user.mustChangePassword) return null;

  const samples = SAMPLE_BY_ROLE[user.role] ?? SAMPLE_BY_ROLE.RECEPTIONIST;

  async function sendCommand(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text };
    setMessages((prev) => [...prev.slice(-24), userMsg]);
    setInput('');
    setBusy(true);
    try {
      const res = await api<AssistantResponse>('/assistant/query', {
        method: 'POST',
        body: { message: text, branchId: branchId ?? undefined },
      });
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: 'assistant', text: res.reply, response: res }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: '', error: (err as Error).message || 'Không gọi được trợ lý.' },
      ]);
    } finally {
      setBusy(false);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }

  async function executeConfirm(msgId: string, actionType: ActionType, payload: Record<string, unknown>) {
    if (confirmBusyId) return;
    const eKey = entityKey(actionType, payload);
    setConfirmBusyId(`${msgId}:${actionType}:${eKey}`);
    try {
      const res = await api<AssistantResponse>('/assistant/confirm', {
        method: 'POST',
        body: { actionType, payload },
      });
      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === msgId
            ? { ...m, doneMap: { ...(m.doneMap ?? {}), [eKey]: { actionType, label: doneLabelFor(actionType) } } }
            : m,
        ),
        { id: `c-${Date.now()}`, role: 'assistant', text: res.reply, response: res },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `ce-${Date.now()}`, role: 'assistant', text: '', error: (err as Error).message || 'Thao tác thất bại.' },
      ]);
    } finally {
      setConfirmBusyId(null);
    }
  }

  function dismissConfirm(msgId: string) {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, dismissed: true } : m)));
  }

  function runSlashItem(item: SlashItem) {
    setInput('');
    if (item.kind === 'nav') {
      navigate(item.value);
      setOpen(false);
      return;
    }
    void sendCommand(item.value);
  }

  function toggleVoice() {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'vi-VN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (showSlashMenu && slashItems.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % slashItems.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + slashItems.length) % slashItems.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        runSlashItem(slashItems[slashIndex]);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendCommand(input);
    }
  }

  const contextSubtitle = `${ROLE_LABEL[user.role]}${branchName ? ` · ${branchName}` : user.role === 'OWNER' ? ' · Tất cả chi nhánh' : ''}`;

  return (
    <>
      {open && (
        <section
          className={`ai-panel${expanded ? ' expanded' : ''}`}
          role="dialog"
          aria-modal="false"
          aria-label="Trợ lý Atelier"
        >
          <header className="ai-head">
            <div className="ai-head-left">
              <span className="ai-avatar"><SparkIcon /></span>
              <div className="ai-title-wrap">
                <span className="ai-title">Trợ lý Atelier</span>
                <span className="ai-subtitle">{contextSubtitle}</span>
              </div>
            </div>
            <div className="ai-head-actions">
              {messages.length > 0 && (
                <button
                  type="button"
                  className="ai-icon-btn"
                  title="Xóa đoạn hội thoại"
                  aria-label="Xóa đoạn hội thoại"
                  onClick={() => setMessages([])}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>Mới</span>
                </button>
              )}
              <button
                type="button"
                className="ai-icon-btn"
                title={expanded ? 'Thu gọn về pop-up' : 'Mở rộng thành cửa sổ'}
                aria-label={expanded ? 'Thu gọn về pop-up' : 'Mở rộng thành cửa sổ'}
                onClick={() => setExpanded((x) => !x)}
              >
                <ExpandIcon expanded={expanded} />
              </button>
              <button
                type="button"
                className="ai-icon-btn"
                title="Đóng (Esc)"
                aria-label="Đóng trợ lý"
                onClick={() => setOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>
          </header>

          <div className="ai-body" ref={bodyRef} onScroll={handleScroll}>
            {messages.length === 0 ? (
              <div className="ai-empty">
                <p className="ai-empty-lead">
                  Chọn thao tác 1 chạm hoặc gõ lệnh ngắn để làm nhanh hơn bấm form. Gõ <strong>/</strong> để mở menu lệnh và chuyển trang tức thì.
                </p>

                {samples.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="ai-slash-item"
                    style={{ border: '1px solid var(--line)', borderRadius: 8 }}
                    onClick={() => void sendCommand(s)}
                  >
                    <span>{s}</span>
                    <span className="ai-slash-hint">Chạy</span>
                  </button>
                ))}

                {navShortcuts.length > 0 && (
                  <>
                    <div className="eyebrow" style={{ marginTop: 6 }}>Chuyển nhanh màn hình</div>
                    <div className="ai-nav-grid">
                      {navShortcuts.map((n) => (
                        <Link key={n.to} to={n.to} className="ai-nav-item" onClick={() => setOpen(false)}>
                          <span>{n.label}</span>
                          <span aria-hidden="true" style={{ color: 'var(--faint)' }}>→</span>
                        </Link>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`ai-msg ${m.role}`}>
                  {m.error ? (
                    <div className="ai-error">{m.error}</div>
                  ) : (
                    <div className="ai-bubble">{m.text}</div>
                  )}

                  {m.response?.cards?.map((card, idx) => (
                    <div key={`${m.id}-c${idx}`} className="ai-card">
                      <div className="ai-card-head">
                        <span>{card.title}</span>
                        {card.subtitle && <span className="ai-card-sub">{card.subtitle}</span>}
                      </div>
                      {card.rows.map((row, rIdx) => {
                        const rowActions = row.actions ?? [];
                        const firstConfirm = rowActions.find((a) => a.confirm)?.confirm;
                        const rowEntityKey = firstConfirm ? entityKey(firstConfirm.actionType, firstConfirm.payload) : null;
                        const doneState = rowEntityKey ? m.doneMap?.[rowEntityKey] : undefined;
                        return (
                          <div key={rIdx} className="ai-card-row">
                            <span className="ai-card-label">{row.label}</span>
                            <span className="ai-card-right">
                              <span
                                className={`ai-card-value ${
                                  doneState
                                    ? doneState.actionType === 'REJECT_LEAVE' ? 'muted' : 'ok'
                                    : row.tone ?? ''
                                }`}
                              >
                                {doneState ? doneState.label : row.value}
                              </span>
                              {!doneState && rowActions.map((act, aIdx) => {
                                if (act.confirm) {
                                  const aKey = entityKey(act.confirm.actionType, act.confirm.payload);
                                  const actBusy = confirmBusyId === `${m.id}:${act.confirm.actionType}:${aKey}`;
                                  return (
                                    <button
                                      key={`${rIdx}-a${aIdx}`}
                                      type="button"
                                      className={`ai-btn-xs${act.tone === 'ghost' ? ' ghost' : ''}`}
                                      disabled={confirmBusyId !== null}
                                      onClick={() => void executeConfirm(m.id, act.confirm!.actionType, act.confirm!.payload)}
                                    >
                                      {actBusy ? '…' : act.label}
                                    </button>
                                  );
                                }
                                if (act.to) {
                                  return (
                                    <Link key={`${rIdx}-a${aIdx}`} to={act.to} className="ai-btn-xs ghost" onClick={() => setOpen(false)}>
                                      {act.label}
                                    </Link>
                                  );
                                }
                                if (act.prompt) {
                                  return (
                                    <button
                                      key={`${rIdx}-a${aIdx}`}
                                      type="button"
                                      className="ai-btn-xs ghost"
                                      disabled={busy}
                                      onClick={() => void sendCommand(act.prompt!)}
                                    >
                                      {act.label}
                                    </button>
                                  );
                                }
                                return null;
                              })}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ))}

                  {(() => {
                    const conf = m.response?.confirmation;
                    if (!conf || m.dismissed) return null;
                    const cKey = entityKey(conf.actionType, conf.payload);
                    if (m.doneMap?.[cKey]) return null;
                    const cBusy = confirmBusyId === `${m.id}:${conf.actionType}:${cKey}`;
                    return (
                      <div className="ai-confirm">
                        <div className="ai-confirm-title">
                          <span>{conf.title}</span>
                          <span className="badge info">Xác nhận</span>
                        </div>
                        <dl className="ai-confirm-fields">
                          {conf.fields.map((f) => (
                            <div key={f.label} style={{ display: 'contents' }}>
                              <dt>{f.label}</dt>
                              <dd>{f.value}</dd>
                            </div>
                          ))}
                        </dl>
                        {conf.warning && (
                          <div className="ai-confirm-warn">{conf.warning}</div>
                        )}
                        <div className="ai-confirm-actions">
                          <button
                            type="button"
                            className="ai-btn-primary"
                            disabled={confirmBusyId !== null}
                            onClick={() => void executeConfirm(m.id, conf.actionType, conf.payload)}
                          >
                            {cBusy ? 'Đang thực hiện…' : conf.confirmLabel}
                          </button>
                          <button type="button" className="ai-btn-ghost" disabled={confirmBusyId !== null} onClick={() => dismissConfirm(m.id)}>
                            Hủy
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {m.response?.links && m.response.links.length > 0 && (
                    <div className="ai-links">
                      {m.response.links.map((l) => (
                        <Link key={l.to} to={l.to} className="ai-link-pill" onClick={() => setOpen(false)}>
                          {l.label} →
                        </Link>
                      ))}
                    </div>
                  )}

                  {m.response && (
                    <div className="ai-meta-line">
                      <span>{m.response.mode === 'llm' ? 'AI' : 'Nhanh'}</span>
                      <span>·</span>
                      <span>{m.response.elapsedMs}ms</span>
                      {m.doneMap && Object.keys(m.doneMap).length > 0 && (
                        <><span>·</span><span style={{ color: 'var(--ok-ink)' }}>Đã xử lý {Object.keys(m.doneMap).length} mục</span></>
                      )}
                      {m.dismissed && <><span>·</span><span>Đã bỏ qua</span></>}
                    </div>
                  )}
                </div>
              ))
            )}
            {busy && (
              <div className="ai-msg assistant">
                <div className="ai-bubble" style={{ color: 'var(--muted)' }}>Đang xử lý…</div>
              </div>
            )}
          </div>

          {quickActions.length > 0 && !showSlashMenu && (
            <div className="ai-chips" aria-label="Thao tác nhanh">
              {quickActions.map((q) => (
                <button key={q.command} type="button" className="ai-chip" disabled={busy} onClick={() => void sendCommand(q.command)}>
                  {q.label}
                </button>
              ))}
            </div>
          )}

          {showSlashMenu && slashItems.length > 0 && (
            <div className="ai-slash-menu" role="listbox" aria-label="Lệnh nhanh">
              {slashItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === slashIndex}
                  className={`ai-slash-item${idx === slashIndex ? ' active' : ''}`}
                  onClick={() => runSlashItem(item)}
                >
                  <span>{item.label}</span>
                  <span className="ai-slash-hint">{item.hint}</span>
                </button>
              ))}
            </div>
          )}

          <footer className="ai-foot">
            <div className="ai-composer">
              <button
                type="button"
                className="ai-icon-btn"
                title="Mở menu lệnh nhanh (/)"
                aria-label="Mở menu lệnh nhanh"
                onClick={() => {
                  setInput((prev) => (prev.startsWith('/') ? '' : '/'));
                  inputRef.current?.focus();
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 13 }}>/</span>
              </button>
              <input
                ref={inputRef}
                className="ai-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder="Gõ nhanh hoặc gõ / để xem lệnh…"
                aria-label="Nhập lệnh cho Trợ lý Atelier"
                disabled={busy}
              />
              {speechSupported && (
                <button
                  type="button"
                  className={`ai-icon-btn${listening ? ' ai-mic-active' : ''}`}
                  title={listening ? 'Đang nghe… bấm để dừng' : 'Nhập bằng giọng nói (tiếng Việt)'}
                  aria-label="Nhập bằng giọng nói"
                  onClick={toggleVoice}
                >
                  <MicIcon />
                </button>
              )}
              <button
                type="button"
                className="ai-send"
                disabled={busy || !input.trim()}
                aria-label="Gửi lệnh"
                onClick={() => void sendCommand(input)}
              >
                <SendIcon />
              </button>
            </div>
          </footer>
        </section>
      )}

      <button
        type="button"
        className="ai-fab"
        aria-expanded={open}
        aria-label={open ? 'Thu gọn Trợ lý Atelier' : 'Mở Trợ lý Atelier (Ctrl+K)'}
        onClick={() => setOpen((x) => !x)}
      >
        <span className="ai-fab-dot" aria-hidden="true" />
        <span>Trợ lý Atelier</span>
        <span className="ai-fab-kbd">Ctrl+K</span>
      </button>
    </>
  );
}
