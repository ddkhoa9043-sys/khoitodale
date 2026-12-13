import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Home, type LucideIcon } from 'lucide-react';

/* ---------- Chấm trạng thái + chữ trung tính (thay badge màu) ---------- */
export type DotTone = 'ok' | 'wait' | 'busy' | 'off' | 'alert';
const DOT_BG: Record<DotTone, string> = {
  ok: 'bg-[#22C55E]',
  wait: 'bg-[#F59E0B]',
  busy: 'bg-[#6B7280]',
  off: 'bg-[#9CA3AF]',
  alert: 'bg-[#DC2626]',
};
export function StatusDot({
  tone,
  children,
  className = '',
}: {
  tone: DotTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap text-[13px] text-[#374151] ${className}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_BG[tone]} ${tone === 'alert' ? 'pulse-dot' : ''}`} />
      {children}
    </span>
  );
}

/* Chỉ dùng cho cảnh báo thực sự khẩn: kẹt máy in, trùng biển số, quá hạn 15 phút */
export function UrgentTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-md bg-[#B91C1C] px-2 py-0.5 text-[12px] font-semibold text-white whitespace-nowrap">
      {children}
    </span>
  );
}

/* ---------- Thanh tỷ lệ lấp đầy ---------- */
export function FillBar({
  label,
  used,
  total,
  hint,
}: {
  label: string;
  used: number;
  total: number;
  hint?: string;
}) {
  const pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const color = pct >= 90 ? '#DC2626' : pct >= 70 ? '#F59E0B' : '#18202C';
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-[#111827]">{label}</span>
        <span className="tabular-nums text-[#6B7280]">
          {used}/{total} ô đã dùng · {pct}%
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#ECEEF2]" role="img" aria-label={`${label} lấp đầy ${pct}%`}>
        <div className="bar-fill h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      {hint && <div className="mt-1.5 text-[12px] text-[#6B7280]">{hint}</div>}
    </div>
  );
}

/* ---------- Bottom sheet với animation mở/đóng ---------- */
export function Sheet({
  open,
  onClose,
  children,
  wide = false,
  viewportFixed = false,
  labelledBy,
  className = '',
}: {
  open: boolean;
  onClose?: () => void;
  children: React.ReactNode;
  /** Trên màn hình rộng, hiển thị như modal căn giữa */
  wide?: boolean;
  /** Bám cố định theo viewport khi trang cuộn tự nhiên (không nằm trong khung điện thoại embedded) */
  viewportFixed?: boolean;
  labelledBy?: string;
  className?: string;
}) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const t = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, 240);
    return () => window.clearTimeout(t);
  }, [open, mounted]);

  if (!mounted) return null;

  const sheetNode = (
    <div
      className={`${wide ? 'sheet-wide' : ''} ${
        viewportFixed
          ? 'fixed inset-0 z-50 flex h-[100dvh] items-end justify-center'
          : `${wide ? 'absolute sm:fixed' : 'absolute'} inset-0 z-50 flex items-end justify-center`
      } ${wide ? 'sm:items-center' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <div
        className="sheet-backdrop absolute inset-0 bg-[#111827]/45"
        data-closing={closing}
        onClick={onClose}
      />
      <div
        className={`sheet-panel relative w-full rounded-t-[24px] bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_40px_rgba(17,24,39,0.16)] ${
          wide ? 'sm:max-w-[440px] sm:rounded-[20px]' : ''
        } ${className}`}
        data-closing={closing}
      >
        {children}
      </div>
    </div>
  );

  if (viewportFixed && typeof document !== 'undefined') {
    return createPortal(sheetNode, document.body);
  }

  return sheetNode;
}

/* ---------- Khung Sidebar dùng chung cho Staff / Admin ---------- */
export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  urgent?: boolean;
}

export function AppShell({
  brandRole,
  items,
  active,
  onSelect,
  footer,
  topBar,
  embedded = false,
  children,
}: {
  brandRole: string;
  items: NavItem[];
  active: string;
  onSelect: (id: string) => void;
  footer: React.ReactNode;
  topBar?: React.ReactNode;
  embedded?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="@container w-full">
      <div className={`flex w-full bg-[#FAFAFB] text-[#111827] ${embedded ? 'min-h-full' : 'min-h-screen'}`}>
        <aside
          className={`nav-dark on-dark sticky top-0 flex w-16 shrink-0 flex-col bg-[#18202C] text-white ${
            embedded ? 'h-[calc(100vh-52px)]' : 'h-screen @3xl:w-60'
          }`}
        >
          <a
            href="/"
            title="Về trang chủ SMARKING"
            className="flex h-14 items-center justify-center gap-3 border-b border-white/10 px-4 transition-colors hover:bg-white/5"
          >
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[#FBD449] text-[16px] font-bold text-[#111827]">
              P
            </span>
            {!embedded && (
              <div className="hidden min-w-0 flex-1 @3xl:block">
                <div className="text-[14px] font-semibold leading-tight tracking-wide">SMARKING</div>
                <div className="truncate text-[12px] leading-tight text-white/55">{brandRole}</div>
              </div>
            )}
          </a>
          <nav className="thin-scroll flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
            {items.map((it) => {
              const Icon = it.icon;
              const isActive = it.id === active;
              return (
                <button
                  key={it.id}
                  type="button"
                  title={it.label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelect(it.id)}
                  className={`nav-item btn-press relative flex h-10 w-full items-center justify-center gap-3 rounded-lg text-[14px] ${
                    embedded ? '' : '@3xl:justify-start @3xl:px-3'
                  } ${
                    isActive ? 'bg-white/10 font-medium text-white' : 'text-white/60 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-[#FBD449]' : ''}`} strokeWidth={1.75} />
                  {!embedded && <span className="hidden flex-1 truncate text-left @3xl:block">{it.label}</span>}
                  {!embedded && it.count ? (
                    <span
                      className={`hidden min-w-[20px] rounded-full px-1.5 text-center text-[11px] font-semibold leading-5 tabular-nums @3xl:block ${
                        it.urgent ? 'bg-[#DC2626] text-white' : 'bg-white/10 text-white/80'
                      }`}
                    >
                      {it.count}
                    </span>
                  ) : null}
                  {it.count && it.urgent ? (
                    <span
                      className={`absolute right-2 top-2 h-2 w-2 rounded-full bg-[#DC2626] ${
                        embedded ? '' : '@3xl:hidden'
                      }`}
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>
          {!embedded && (
            <div className="px-2 pb-2">
              <a
                href="/"
                title="Về trang chủ SMARKING"
                className="btn-press flex h-9 w-full items-center justify-center gap-2.5 rounded-lg text-[13px] font-medium text-white/70 transition-colors hover:bg-white/5 hover:text-white @3xl:justify-start @3xl:px-3"
              >
                <Home className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="hidden truncate @3xl:inline">Về trang chủ</span>
              </a>
            </div>
          )}
          <div className="border-t border-white/10 p-3">{footer}</div>
        </aside>
        <div className="min-w-0 flex-1">
          {topBar}
          <main className={`view-in mx-auto w-full max-w-[1200px] ${embedded ? 'px-4 py-5 pb-20' : 'px-5 py-6 pb-20 @3xl:px-8 @3xl:py-8 @3xl:pb-20'}`}>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

/* Tiêu đề trang + dòng phụ */
export function PageHeader({
  title,
  sub,
  actions,
}: {
  title: string;
  sub?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-balance text-[22px] font-semibold leading-tight tracking-tight text-[#111827]">{title}</h1>
        {sub && <p className="mt-1 max-w-[65ch] text-[14px] text-[#6B7280]">{sub}</p>}
      </div>
      {actions}
    </div>
  );
}

/* Bảng phẳng: viền mảnh, không đổ bóng */
export function Panel({
  title,
  action,
  children,
  className = '',
  flush = false,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section className={`rounded-xl border border-[#E5E7EB] bg-white ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3.5">
          {title && <h2 className="text-[14px] font-semibold text-[#111827]">{title}</h2>}
          {action}
        </div>
      )}
      <div className={flush ? '' : 'p-5'}>{children}</div>
    </section>
  );
}
