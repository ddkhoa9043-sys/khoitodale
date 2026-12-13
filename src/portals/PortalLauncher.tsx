import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  KeyRound,
  Monitor,
  ShieldCheck,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { BrandBadge } from '../components/DesignPrimitives';
import type { OverviewData } from '../hooks/useSmarkingLive';
import { formatDateTimeVi } from '../lib/api';
import { MobilePortal } from './mobile/MobilePortal';
import { KioskPortal } from './kiosk/KioskPortal';
import { StaffPortal } from './staff/StaffPortal';
import { AdminPortal } from './admin/AdminPortal';

const SAMPLE_ACCOUNTS: Array<[string, string]> = [
  ['Khách có tài khoản', '51G-889.24 / Smarking@2026'],
  ['Vé vãng lai (QR và Kiosk)', 'PS-20261128-0198'],
  ['Cổng ra: đã trả / quá hạn', '51F-118.04 / 51D-638.90'],
  ['Nhân viên trực', 'nv02 / 123456'],
];

function FloorMeter({ floor, total, available }: { floor: string; total: number; available: number }) {
  const used = Math.max(0, total - available);
  const pct = total ? Math.round((used / total) * 100) : 0;
  const color = pct >= 90 ? '#DC2626' : pct >= 70 ? '#F59E0B' : '#18202C';
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[14px] text-[#6B7280]">Tầng {floor}</span>
        <span className="text-[13px] tabular-nums text-[#6B7280]">{total} ô</span>
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-[56px] font-semibold leading-none tracking-tight tabular-nums text-[#111827]">{available}</span>
        <span className="text-[15px] text-[#6B7280]">chỗ trống</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#E5E7EB]" role="img" aria-label={`Tầng ${floor} đã dùng ${pct}%`}>
        <div className="bar-fill h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

function SamplePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="btn-press flex h-9 items-center gap-2 rounded-lg px-3 text-[13px] font-medium text-[#374151] hover:bg-[#F3F4F6]"
      >
        <KeyRound className="h-4 w-4" strokeWidth={1.75} />
        <span className="hidden sm:inline">Tài khoản mẫu</span>
      </button>
      {open && (
        <div className="toast-in absolute right-0 top-11 z-40 w-[320px] origin-top-right rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-[0_12px_32px_-8px_rgba(17,24,39,0.18)]">
          <div className="text-[13px] font-medium text-[#111827]">Dùng để thử nhanh</div>
          <dl className="mt-3 space-y-3">
            {SAMPLE_ACCOUNTS.map(([k, v]) => (
              <div key={k}>
                <dt className="text-[12px] text-[#6B7280]">{k}</dt>
                <dd className="font-mono-code text-[13px] text-[#111827]">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

const ENTRIES = [
  { path: '/kiosk', icon: Tablet, title: 'Kiosk tầng hầm', desc: 'Quét vé, nhập biển số và thanh toán tại máy.' },
  { path: '/staff', icon: Monitor, title: 'Nhân viên vận hành', desc: 'Cổng vào ra, sơ đồ ô đỗ và xử lý mất vé.' },
  { path: '/admin', icon: ShieldCheck, title: 'Quản lý bãi xe', desc: 'Ô đỗ, thiết bị, biểu phí và doanh thu.' },
];

export function PortalLauncher({
  overview,
  connected,
  onNavigate,
}: {
  overview: OverviewData | null;
  connected: boolean;
  onNavigate: (path: string) => void;
}) {
  const cap = overview?.capacity;
  const alerts = overview?.openIncidentsCount ?? 0;

  return (
    <div className="min-h-screen bg-[#FAFAFB] text-[#111827]">
      <header className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
          <div className="flex items-center gap-3">
            <BrandBadge size="sm" />
            <span className="text-[15px] font-semibold tracking-wide">SMARKING</span>
            <span className="hidden items-center gap-2 border-l border-[#E5E7EB] pl-3 text-[13px] text-[#6B7280] md:inline-flex">
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-[#22C55E]' : 'bg-[#F59E0B]'}`} />
              {connected ? 'Đang vận hành' : 'Đang kết nối'}
              <span className="tabular-nums">· {formatDateTimeVi(overview?.now)}</span>
            </span>
          </div>
          <div className="flex items-center gap-1">
            <SamplePopover />
            <button
              type="button"
              onClick={() => onNavigate('/split?left=mobile&right=staff')}
              className="btn-press flex h-9 items-center gap-2 rounded-lg bg-[#18202C] px-3.5 text-[13px] font-medium text-white hover:bg-[#212936]"
            >
              <Columns2 className="h-4 w-4 text-[#FBD449]" strokeWidth={1.75} />
              Chia đôi màn hình
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-12 px-5 py-12 md:py-20 lg:grid-cols-[1.1fr_1fr] lg:gap-20">
        <section className="view-in">
          <h1 className="max-w-[16ch] text-balance text-[34px] font-semibold leading-[1.1] tracking-tight md:text-[44px]">
            Gửi xe tại trung tâm thương mại, không phải chờ
          </h1>
          <p className="mt-4 max-w-[46ch] text-[16px] leading-relaxed text-[#6B7280]">
            Xem chỗ trống theo thời gian thực, giữ chỗ trong 15 phút và thanh toán bằng VietQR ngay trên điện thoại.
          </p>

          <div className="mt-10 grid max-w-md grid-cols-2 gap-10">
            <FloorMeter floor="B1" total={cap?.b1Total ?? 12} available={cap?.b1Available ?? 0} />
            <FloorMeter floor="B2" total={cap?.b2Total ?? 12} available={cap?.b2Available ?? 0} />
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/mobile')}
              className="btn-press flex h-12 items-center gap-2 rounded-xl bg-[#FBD449] px-6 text-[15px] font-semibold text-[#111827] hover:bg-[#F5CA32]"
            >
              <Smartphone className="h-[18px] w-[18px]" strokeWidth={1.75} />
              Vào cổng Khách hàng
              <ArrowRight className="h-4 w-4" />
            </button>
            <span className="text-[13px] text-[#6B7280]">Đặt chỗ, theo dõi lượt đỗ, thanh toán và vé điện tử</span>
          </div>
        </section>

        <section className="view-in self-center" aria-label="Lối vào theo vai trò">
          <div className="text-[13px] text-[#6B7280]">Dành cho vận hành</div>
          <ul className="mt-2 divide-y divide-[#E5E7EB] border-y border-[#E5E7EB]">
            {ENTRIES.map((e) => {
              const Icon = e.icon;
              return (
                <li key={e.path}>
                  <button
                    type="button"
                    onClick={() => onNavigate(e.path)}
                    className="group btn-press flex w-full items-center gap-4 py-5 text-left"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-[#374151] ring-1 ring-[#E5E7EB] transition-colors group-hover:bg-[#18202C] group-hover:text-[#FBD449] group-hover:ring-[#18202C]">
                      <Icon className="h-5 w-5" strokeWidth={1.75} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] font-medium text-[#111827]">{e.title}</span>
                      <span className="mt-0.5 block text-[14px] text-[#6B7280]">{e.desc}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#9CA3AF] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#111827]" />
                  </button>
                </li>
              );
            })}
          </ul>
          {alerts > 0 && (
            <p className="mt-4 text-[13px] text-[#B91C1C]">{alerts} sự cố đang chờ xử lý tại bãi.</p>
          )}
        </section>
      </main>
    </div>
  );
}
export function SplitDemoView({
  overview,
  liveVersion,
  connected,
  onActionDone,
  onNavigate,
  initialLeft = 'mobile',
  initialRight = 'staff',
  demoMode = true,
}: {
  overview: OverviewData | null;
  liveVersion: number;
  connected: boolean;
  onActionDone: () => void;
  onNavigate: (path: string) => void;
  initialLeft?: 'mobile' | 'kiosk';
  initialRight?: 'staff' | 'admin';
  demoMode?: boolean;
}) {
  const [leftPane, setLeftPane] = useState<'mobile' | 'kiosk'>(initialLeft);
  const [rightPane, setRightPane] = useState<'staff' | 'admin'>(initialRight);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#ECEEF2]">
      {/* Compact Dark Control Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 bg-[#212936] px-4 py-2.5 text-white">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-[12px] font-semibold hover:bg-white/20"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Trang chủ
          </button>
          <div className="flex items-center gap-2">
            <BrandBadge size="sm" />
            <span className="text-[14px] font-bold">Chia đôi màn hình</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <div className="flex items-center gap-1 rounded-xl bg-white/10 p-1">
            <span className="px-2 text-[11px] text-[#9CA3AF]">Trái:</span>
            <button
              type="button"
              onClick={() => setLeftPane('mobile')}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                leftPane === 'mobile' ? 'bg-[#FBD449] text-[#111827]' : 'text-white hover:bg-white/10'
              }`}
            >
              Mobile
            </button>
            <button
              type="button"
              onClick={() => setLeftPane('kiosk')}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                leftPane === 'kiosk' ? 'bg-[#FBD449] text-[#111827]' : 'text-white hover:bg-white/10'
              }`}
            >
              Kiosk
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-white/10 p-1">
            <span className="px-2 text-[11px] text-[#9CA3AF]">Phải:</span>
            <button
              type="button"
              onClick={() => setRightPane('staff')}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                rightPane === 'staff' ? 'bg-[#FBD449] text-[#111827]' : 'text-white hover:bg-white/10'
              }`}
            >
              Nhân viên
            </button>
            <button
              type="button"
              onClick={() => setRightPane('admin')}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                rightPane === 'admin' ? 'bg-[#FBD449] text-[#111827]' : 'text-white hover:bg-white/10'
              }`}
            >
              Quản lý
            </button>
          </div>

          <div className="hidden items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 font-mono text-[11px] xl:flex">
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-[#19C362]' : 'bg-[#F59E0B]'}`} />
            <span>{formatDateTimeVi(overview?.now)}</span>
          </div>
        </div>
      </div>

      {/* Dual Synchronized Viewports */}
      <div
        className={`grid min-h-0 flex-1 overflow-hidden ${
          leftPane === 'mobile'
            ? 'grid-cols-1 md:grid-cols-[395px_1fr]'
            : 'grid-cols-1 md:grid-cols-[440px_1fr]'
        }`}
      >
        {/* Left Pane: Customer (Mobile or Kiosk) */}
        <div className="flex min-h-0 flex-col items-center overflow-y-auto border-r border-[#D8DCE3] bg-[#E8ECF2] px-2 py-2.5">
          {leftPane === 'mobile' ? (
            <MobilePortal
              overview={overview}
              liveVersion={liveVersion}
              onActionDone={onActionDone}
              embedded
              demoMode={demoMode}
            />
          ) : (
            <div className="w-full">
              <KioskPortal overview={overview} onActionDone={onActionDone} compact />
            </div>
          )}
        </div>

        {/* Right Pane: Operations (Staff or Manager) */}
        <div className="min-h-0 overflow-y-auto bg-[#F5F6F8]">
          {rightPane === 'staff' ? (
            <StaffPortal overview={overview} onActionDone={onActionDone} embedded demoMode={demoMode} />
          ) : (
            <AdminPortal overview={overview} onActionDone={onActionDone} embedded demoMode={demoMode} />
          )}
        </div>
      </div>
    </div>
  );
}


