import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Camera,
  ChevronRight,
  Clock,
  MapPin,
  Monitor,
  Phone,
  Search,
  ShieldCheck,
  Tablet,
  Ticket,
  User,
  Zap,
} from 'lucide-react';
import { BrandBadge, LicensePlatePill } from '../../components/DesignPrimitives';
import type { OverviewData, SlotItem } from '../../hooks/useSmarkingLive';
import { apiRequest, formatDateTimeVi, formatTimeHm, formatVnd, slotTypeLabel } from '../../lib/api';
import { FeeCalculator } from './FeeCalculator';

const SLOT_TYPE_ORDER = ['GAN_THANG_MAY', 'XE_DIEN_EV', 'O_RONG', 'TIEU_CHUAN'] as const;

interface LoggedInBrief {
  hoTen: string;
  bienSo: string | null;
}

export function HomeLanding({
  overview,
  connected,
  onNavigate,
}: {
  overview: OverviewData | null;
  connected: boolean;
  onNavigate: (path: string) => void;
}) {
  const [guestCode, setGuestCode] = useState('');
  const [guestCodeError, setGuestCodeError] = useState<string | null>(null);
  const [userBrief, setUserBrief] = useState<LoggedInBrief | null>(null);

  useEffect(() => {
    const maTK = localStorage.getItem('smarking_maTK');
    if (!maTK) {
      setUserBrief(null);
      return;
    }
    let cancelled = false;
    apiRequest<{
      account: { HoTen: string };
      vehicles: Array<{ BienSoXe: string; TrangThaiPhuongTien: string }>;
    }>(`/api/customer/${encodeURIComponent(maTK)}/dashboard`)
      .then((res) => {
        if (cancelled) return;
        const def =
          res.vehicles.find((v) => v.TrangThaiPhuongTien === 'MAC_DINH') ?? res.vehicles[0] ?? null;
        setUserBrief({ hoTen: res.account.HoTen, bienSo: def?.BienSoXe ?? null });
      })
      .catch(() => {
        if (!cancelled) setUserBrief(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const slots = overview?.slots ?? [];
  const cap = overview?.capacity;

  // Phân rã động theo Tầng & Khu vực (Khu A/B/C/D) trực tiếp từ overview.slots
  const floorBreakdowns = useMemo(() => {
    const computeFloor = (floor: 'B1' | 'B2') => {
      const floorSlots = slots.filter((s) => s.Tang === floor);
      const total = floorSlots.length || (floor === 'B1' ? (cap?.b1Total ?? 12) : (cap?.b2Total ?? 12));
      const available = floorSlots.length
        ? floorSlots.filter((s) => s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1).length
        : floor === 'B1'
          ? (cap?.b1Available ?? 0)
          : (cap?.b2Available ?? 0);
      const used = Math.max(0, total - available);
      const pct = total ? Math.round((used / total) * 100) : 0;

      const zoneMap = new Map<string, { total: number; available: number }>();
      for (const s of floorSlots) {
        const z = s.KhuVuc || 'Khu chung';
        const cur = zoneMap.get(z) ?? { total: 0, available: 0 };
        cur.total += 1;
        if (s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1) cur.available += 1;
        zoneMap.set(z, cur);
      }
      const zones = Array.from(zoneMap.entries())
        .sort(([a], [b]) => a.localeCompare(b, 'vi'))
        .map(([name, stat]) => ({ name, ...stat }));

      return { floor, total, available, used, pct, zones };
    };

    return [computeFloor('B1'), computeFloor('B2')];
  }, [slots, cap]);

  // Phân rã động theo 4 loại ô đỗ trực tiếp từ overview.slots
  const typeBreakdowns = useMemo(() => {
    const isOpenAvail = (s: SlotItem) => s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1;
    return SLOT_TYPE_ORDER.map((typeCode) => {
      const matching = slots.filter((s) => s.LoaiODo === typeCode);
      const avail = matching.filter(isOpenAvail);
      const b1Avail = avail.filter((s) => s.Tang === 'B1').length;
      const b2Avail = avail.filter((s) => s.Tang === 'B2').length;
      const preferredFloor: 'B1' | 'B2' = b1Avail > 0 ? 'B1' : b2Avail > 0 ? 'B2' : 'B1';
      return {
        code: typeCode,
        label: typeCode === 'O_RONG' ? 'Ô rộng' : slotTypeLabel(typeCode),
        total: matching.length,
        available: avail.length,
        preferredFloor,
      };
    });
  }, [slots]);

  function handleGuestLookup(e: React.FormEvent) {
    e.preventDefault();
    const clean = guestCode.trim();
    if (!clean) {
      setGuestCodeError('Vui lòng nhập mã lượt gửi hoặc mã vé QR in trên vé giấy.');
      return;
    }
    setGuestCodeError(null);
    onNavigate(`/mobile/guest?code=${encodeURIComponent(clean)}`);
  }

  const baseTariffFee = overview?.tariff?.PhiToiThieu ?? 30000;

  return (
    <div className="min-h-screen bg-[var(--surface-page)] text-[var(--text-primary)]">
      {/* ====================================================================
          HEADER THƯƠNG MẠI CỐ ĐỊNH
         ==================================================================== */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-2.5 px-4 sm:px-6 lg:px-8">
          {/* Logo + Live status */}
          <div className="flex shrink-0 items-center gap-2.5">
            <a
              href="#tinh-trang"
              onClick={(e) => {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex shrink-0 items-center gap-2.5 whitespace-nowrap"
            >
              <BrandBadge size="sm" />
              <span className="text-[15.5px] font-extrabold tracking-[0.04em] text-[var(--text-primary)]">
                SMARKING
              </span>
            </a>

            <span className="hidden shrink-0 items-center gap-2 whitespace-nowrap border-l border-[var(--border-subtle)] pl-3 text-[12.5px] text-[var(--text-secondary)] 2xl:inline-flex">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${connected ? 'bg-[#22C55E]' : 'bg-[#F59E0B]'}`}
              />
              <span>{connected ? 'Đang vận hành' : 'Đang kết nối'}</span>
              <span className="font-mono-code text-[12px] font-normal tabular-nums text-[var(--text-muted)]">
                · {formatDateTimeVi(overview?.now)}
              </span>
            </span>
          </div>

          {/* Menu neo giữa — chỉ hiển thị từ xl:flex để header luôn đúng 1 dòng gọn */}
          <nav aria-label="Điều hướng chính" className="hidden shrink-0 items-center gap-0.5 xl:flex">
            {[
              ['#tinh-trang', 'Tình trạng bãi'],
              ['#bieu-phi', 'Biểu phí'],
              ['#tra-cuu', 'Tra cứu vé'],
              ['#huong-dan', 'Hướng dẫn'],
            ].map(([href, label]) => (
              <a
                key={href}
                href={href}
                className="shrink-0 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13.5px] font-medium text-[#374151] transition-colors hover:bg-[#F3F4F6] hover:text-[var(--text-primary)]"
              >
                {label}
              </a>
            ))}
          </nav>

          {/* Actions phải */}
          <div className="flex shrink-0 items-center gap-2">
            {userBrief ? (
              <button
                type="button"
                onClick={() => onNavigate('/mobile')}
                className="btn-press inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border border-[var(--border-subtle)] bg-white px-3 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
              >
                <User className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="hidden max-w-[100px] truncate xl:inline">
                  {userBrief.hoTen.split(' ').slice(-2).join(' ')}
                </span>
                {userBrief.bienSo && (
                  <span className="font-mono-code text-[12px] font-bold text-[var(--wayfinding-dark)]">
                    {userBrief.bienSo}
                  </span>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('/mobile/login')}
                className="btn-press inline-flex h-10 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-xl border border-[var(--border-subtle)] bg-white px-3.5 text-[13.5px] font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
              >
                Đăng nhập
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate('/mobile/map')}
              className="btn-press inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--action-primary)] px-3.5 text-[13.5px] font-semibold text-[var(--text-primary)] hover:bg-[var(--action-primary-pressed)] sm:px-4"
            >
              <span>Đặt chỗ ngay</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </div>
      </header>

      {/* ====================================================================
          HERO ARCHITECTURAL WAYFINDING (#tinh-trang)
         ==================================================================== */}
      <section id="tinh-trang" className="scroll-mt-20 border-b border-[var(--border-subtle)] bg-white">
        <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:px-8 lg:py-16">
          {/* Cột trái: Thông điệp thương mại + CTA + Chỉ số nhanh */}
          <div className="view-in">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3 py-1 text-[12px] font-semibold text-[#374151]">
              <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
              Tầng hầm B1 – B2 · Trung tâm Thương mại
            </div>

            <h1 className="mt-5 max-w-[16ch] text-balance text-[34px] font-extrabold leading-[1.08] tracking-[-0.025em] text-[var(--text-hero)] sm:text-[44px] lg:text-[48px]">
              Đặt trước ô đỗ, vào hầm không cần chờ
            </h1>

            <p className="mt-4 max-w-[48ch] text-[16px] leading-relaxed text-[var(--text-secondary)]">
              Theo dõi chính xác từng ô trống tại tầng B1 và B2 theo thời gian thực, giữ chỗ miễn phí 15 phút trước khi tới và thanh toán VietQR một chạm để lái thẳng ra cổng tự động.
            </p>

            {/* Primary & Secondary CTA */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/mobile/map')}
                className="btn-press inline-flex min-h-[50px] cursor-pointer items-center gap-2 rounded-xl bg-[var(--action-primary)] px-6 text-[15px] font-semibold text-[var(--text-primary)] hover:bg-[var(--action-primary-pressed)]"
              >
                <span>Xem sơ đồ &amp; Đặt chỗ</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/mobile/guest')}
                className="btn-press inline-flex min-h-[50px] cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-white px-5 text-[15px] font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
              >
                <Ticket className="h-4 w-4 text-[var(--text-secondary)]" />
                <span>Tra cứu vé giấy</span>
              </button>
            </div>

            {/* Dải 3 chỉ số nhanh phẳng */}
            <dl className="mt-9 grid grid-cols-3 divide-x divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] py-4">
              <div className="pr-4">
                <dt className="text-[12px] font-medium text-[var(--text-secondary)]">Chỗ trống hiện tại</dt>
                <dd className="mt-1 flex items-baseline gap-1 font-mono-code text-[22px] font-bold text-[var(--text-hero)] tabular-nums sm:text-[26px]">
                  <span>{cap?.available ?? 0}</span>
                  <span className="text-[13px] font-normal text-[var(--text-muted)]">
                    /{cap?.total ?? 24} ô
                  </span>
                </dd>
              </div>
              <div className="px-4">
                <dt className="text-[12px] font-medium text-[var(--text-secondary)]">Giá 2 giờ đầu</dt>
                <dd className="mt-1 font-mono-code text-[20px] font-bold text-[var(--text-hero)] tabular-nums sm:text-[24px]">
                  {formatVnd(baseTariffFee)}
                </dd>
              </div>
              <div className="pl-4">
                <dt className="text-[12px] font-medium text-[var(--text-secondary)]">Quyền ra bãi</dt>
                <dd className="mt-1 font-mono-code text-[20px] font-bold text-[var(--text-hero)] tabular-nums sm:text-[24px]">
                  15 phút
                </dd>
              </div>
            </dl>
          </div>

          {/* Cột phải: Bảng điện tử chỉ dẫn tầng hầm B1 & B2 */}
          <div
            className="view-in overflow-hidden rounded-2xl bg-[var(--wayfinding-dark)] text-white shadow-[0_20px_48px_-16px_rgba(24,32,44,0.32)]"
            aria-label="Bảng điện tử chỉ dẫn chỗ trống tầng hầm"
          >
            {/* Dải vạch chỉ dẫn vàng kiểu bảng hiệu kiến trúc */}
            <div className="h-1.5 w-full bg-[var(--action-primary)]" />

            {/* Thanh tiêu đề bảng điện tử */}
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5 sm:px-6">
              <div className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                <span className="text-[12px] font-bold uppercase tracking-[0.12em] text-white/90">
                  Bảng chỉ dẫn tầng hầm
                </span>
              </div>
              <span className="font-mono-code text-[12px] font-medium text-[var(--action-primary)] tabular-nums">
                LIVE · {formatTimeHm(overview?.now)}
              </span>
            </div>

            {/* 2 Khối tầng B1 & B2 bấm trực tiếp */}
            <div className="grid divide-y divide-white/10 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              {floorBreakdowns.map((fb) => {
                const barColor =
                  fb.pct >= 90 ? '#EF4444' : fb.pct >= 70 ? '#F59E0B' : '#FBD449';
                return (
                  <button
                    key={fb.floor}
                    type="button"
                    onClick={() => onNavigate(`/mobile/map?floor=${fb.floor}`)}
                    className="group btn-press flex w-full cursor-pointer flex-col justify-between p-5 text-left transition-colors hover:bg-white/[0.04] sm:p-6"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="inline-flex h-8 min-w-[44px] items-center justify-center rounded-md bg-[var(--action-primary)] px-2.5 font-mono-code text-[14px] font-bold text-[#111827]">
                          {fb.floor}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-white/60 transition-colors group-hover:text-[var(--action-primary)]">
                          Mở sơ đồ
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>

                      <div className="mt-4 flex items-baseline gap-2">
                        <span className="font-mono-code text-[44px] font-bold leading-none tracking-tight text-white tabular-nums">
                          {fb.available}
                        </span>
                        <span className="text-[13.5px] text-white/65">
                          / {fb.total} ô trống
                        </span>
                      </div>

                      {/* Thanh lấp đầy */}
                      <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="bar-fill h-full rounded-full"
                          style={{ width: `${fb.pct}%`, backgroundColor: barColor }}
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[11.5px] text-white/55 tabular-nums">
                        <span>Đã dùng {fb.used}/{fb.total}</span>
                        <span>{fb.pct}%</span>
                      </div>
                    </div>

                    {/* Phân rã trực tiếp theo Khu A/B hoặc Khu C/D */}
                    {fb.zones.length > 0 && (
                      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-white/10 pt-3.5">
                        {fb.zones.map((z) => (
                          <div
                            key={z.name}
                            className="rounded-lg bg-white/[0.05] px-2.5 py-1.5"
                          >
                            <div className="text-[11px] text-white/60">{z.name}</div>
                            <div className="mt-0.5 font-mono-code text-[13px] font-bold text-white tabular-nums">
                              {z.available}
                              <span className="text-[11px] font-normal text-white/45">/{z.total}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Phân rã trực tiếp theo 4 loại ô đỗ */}
            <div className="border-t border-white/10 bg-black/15 px-5 py-4 sm:px-6">
              <div className="flex items-center justify-between text-[11.5px] font-semibold uppercase tracking-[0.08em] text-white/60">
                <span>Chọn nhanh theo loại ô đỗ</span>
                <span className="font-normal normal-case tracking-normal text-white/45">
                  Chạm để lọc trên sơ đồ
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {typeBreakdowns.map((tb) => (
                  <button
                    key={tb.code}
                    type="button"
                    onClick={() =>
                      onNavigate(`/mobile/map?floor=${tb.preferredFloor}&type=${tb.code}`)
                    }
                    className="btn-press flex cursor-pointer flex-col justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-left transition-colors hover:border-[var(--action-primary)]/70 hover:bg-white/[0.08]"
                  >
                    <span className="text-[12px] font-medium text-white/80 leading-snug">
                      {tb.label}
                    </span>
                    <div className="mt-1.5 flex items-baseline justify-between">
                      <span
                        className={`font-mono-code text-[16px] font-bold tabular-nums ${
                          tb.available > 0 ? 'text-[var(--action-primary)]' : 'text-white/40'
                        }`}
                      >
                        {tb.available}
                      </span>
                      <span className="text-[11px] text-white/45">trống</span>
                    </div>
                  </button>
                ))}
              </div>

              {cap?.walkInRestricted && (
                <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#B45309]/25 px-3 py-2 text-[12px] font-medium text-[#FDE68A]">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-[var(--action-primary)]" />
                  <span>Bãi còn rất ít chỗ trống — hệ thống ưu tiên xe đã đặt chỗ trước.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          CÔNG CỤ ƯỚC TÍNH PHÍ & BIỂU PHÍ CÔNG KHAI (#bieu-phi)
         ==================================================================== */}
      <section id="bieu-phi" className="scroll-mt-20 py-14 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                Minh bạch chi phí
              </div>
              <h2 className="mt-1.5 text-[26px] font-bold tracking-tight text-[var(--text-hero)] sm:text-[30px]">
                Ước tính phí &amp; Biểu phí chính thức
              </h2>
            </div>
            <p className="max-w-[46ch] text-[14px] text-[var(--text-secondary)]">
              Mọi phép tính đều được đồng bộ trực tiếp với hệ thống tính phí tại bãi, áp dụng thống nhất cho mọi làn vào ra và Kiosk.
            </p>
          </div>

          <FeeCalculator
            tariff={overview?.tariff}
            tariffRules={overview?.tariffRules}
            onBookNow={() => onNavigate('/mobile/map')}
          />
        </div>
      </section>

      {/* ====================================================================
          TRA CỨU NHANH VÉ GIẤY KHÁCH VÃNG LAI (#tra-cuu)
         ==================================================================== */}
      <section id="tra-cuu" className="scroll-mt-20 pb-14 sm:pb-16">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-white p-6 sm:p-8">
            <div className="grid items-center gap-6 lg:grid-cols-[1fr_1.15fr] lg:gap-10">
              <div>
                <div className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                  <Ticket className="h-3.5 w-3.5 text-[var(--wayfinding-dark)]" />
                  Dành cho khách vãng lai
                </div>
                <h2 className="mt-1.5 text-[24px] font-bold tracking-tight text-[var(--text-hero)]">
                  Tra cứu nhanh vé giấy không cần đăng nhập
                </h2>
                <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  Nhập mã lượt gửi in trên vé giấy nhận tại cổng vào hoặc quét mã QR bằng camera để xem vị trí ô đỗ, phí tạm tính và gửi yêu cầu hỗ trợ tại tầng hầm.
                </p>
              </div>

              <form onSubmit={handleGuestLookup} className="space-y-3">
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={guestCode}
                      onChange={(e) => {
                        setGuestCode(e.target.value);
                        if (guestCodeError) setGuestCodeError(null);
                      }}
                      placeholder="VD: PS-20261128-0198"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] pl-10 pr-4 font-mono-code text-[16px] font-medium text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--wayfinding-dark)] focus:bg-white"
                      aria-label="Mã vé giấy hoặc mã lượt gửi"
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn-press inline-flex h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--wayfinding-dark)] px-5 text-[14px] font-semibold text-white hover:bg-[var(--wayfinding-panel)]"
                  >
                    <span>Tra cứu trạng thái</span>
                    <ArrowRight className="h-4 w-4 text-[var(--action-primary)]" />
                  </button>
                </div>

                {guestCodeError && (
                  <p className="text-[13px] font-medium text-[#B91C1C]">{guestCodeError}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('/mobile/guest?scan=1')}
                    className="btn-press inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3.5 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[#ECEEF2]"
                  >
                    <Camera className="h-4 w-4 text-[var(--wayfinding-dark)]" />
                    <span>Quét bằng Camera</span>
                  </button>
                  <span className="text-[12.5px] text-[var(--text-muted)]">
                    Biển số luôn được che bảo mật · Thanh toán tại Kiosk B1/B2 hoặc Quầy Làn 2
                  </span>
                </div>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          HƯỚNG DẪN 3 BƯỚC THỰC TẾ (#huong-dan) — PHẲNG SẮC NÉT
         ==================================================================== */}
      <section
        id="huong-dan"
        className="scroll-mt-20 border-t border-[var(--border-subtle)] bg-white py-14 sm:py-16"
      >
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <div className="max-w-xl">
            <div className="text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
              Quy trình gửi xe
            </div>
            <h2 className="mt-1.5 text-[26px] font-bold tracking-tight text-[var(--text-hero)] sm:text-[30px]">
              3 bước gửi xe không chạm tại tầng hầm
            </h2>
          </div>

          <div className="mt-9 grid gap-8 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-3 md:gap-0 md:divide-x md:divide-[var(--border-subtle)]">
            {[
              {
                num: '01',
                title: 'Xem ô trống & Giữ chỗ 15 phút',
                desc: 'Kiểm tra trực tiếp sơ đồ tầng B1/B2 theo khu vực gần thang máy, sạc EV hoặc ô rộng. Giữ chỗ miễn phí trong 15 phút trước khi xe tới cổng.',
              },
              {
                num: '02',
                title: 'Vào hầm nhận diện biển số tự động',
                desc: 'Camera nhận diện biển số tại Cổng vào Làn 1 khớp xe đã đăng ký, tự động mở barie và hạ sẵn gờ chắn tại ô đỗ của bạn.',
              },
              {
                num: '03',
                title: 'Thanh toán VietQR & Ra cổng 15 phút',
                desc: 'Thanh toán ngay trên điện thoại hoặc tại Kiosk tầng hầm. Hệ thống kích hoạt quyền ra 15 phút để bạn lái thẳng qua Làn 1 tự động.',
              },
            ].map((step, idx) => (
              <div
                key={step.num}
                className={`${idx === 0 ? 'md:pr-8' : idx === 1 ? 'md:px-8' : 'md:pl-8'}`}
              >
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-8 w-10 items-center justify-center rounded-md bg-[var(--wayfinding-dark)] font-mono-code text-[13px] font-bold text-[var(--action-primary)]">
                    {step.num}
                  </span>
                  <span className="h-px flex-1 bg-[var(--border-subtle)]" />
                </div>
                <h3 className="mt-4 text-[17px] font-bold text-[var(--text-primary)]">
                  {step.title}
                </h3>
                <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ====================================================================
          FOOTER THƯƠNG MẠI 3 CỘT + CỔNG NỘI BỘ
         ==================================================================== */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--surface-page)]">
        <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid gap-10 md:grid-cols-3">
            {/* Cột 1: Thông tin bãi đỗ TTTM */}
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <BrandBadge size="sm" />
                <span className="text-[15px] font-extrabold tracking-[0.04em] text-[var(--text-primary)]">
                  SMARKING
                </span>
              </div>
              <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                Hệ thống quản lý bãi đỗ ô tô thông minh Trung tâm Thương mại — giám sát cảm biến ô đỗ &amp; nhận diện biển số theo thời gian thực.
              </p>
              <ul className="space-y-1.5 pt-1 text-[13px] text-[#374151]">
                <li className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <span>Giờ mở cửa: <strong className="font-mono-code font-medium">07:00 – 23:00</strong> hằng ngày</span>
                </li>
                <li className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <span>Tầng hầm B1 – B2 · Cổng vào Làn 1</span>
                </li>
                <li className="pl-5 text-[12.5px] text-[var(--text-secondary)]">
                  Cổng ra: Làn 1 tự động · Làn 2 thu ngân
                </li>
              </ul>
            </div>

            {/* Cột 2: Quy định & Hỗ trợ */}
            <div className="space-y-3">
              <div className="text-[12.5px] font-bold uppercase tracking-[0.08em] text-[var(--text-primary)]">
                Quy định &amp; Hỗ trợ
              </div>
              <ul className="space-y-2 text-[13.5px] text-[var(--text-secondary)]">
                <li>Giữ chỗ đặt trước tối đa <strong className="font-semibold text-[var(--text-primary)]">15 phút</strong></li>
                <li>Quyền ra bãi miễn phí <strong className="font-semibold text-[var(--text-primary)]">15 phút</strong> sau thanh toán</li>
                <li>Hiệu lực mã thanh toán VietQR: <strong className="font-semibold text-[var(--text-primary)]">5 phút</strong></li>
                <li className="flex items-center gap-2 pt-1 text-[var(--text-primary)]">
                  <Phone className="h-3.5 w-3.5 text-[var(--wayfinding-dark)]" />
                  <span>Hotline tầng hầm:</span>
                  <span className="font-mono-code font-bold">1900 6868</span>
                </li>
              </ul>
            </div>

            {/* Cột 3: Cổng nội bộ tinh tế */}
            <div className="space-y-3">
              <div className="text-[12.5px] font-bold uppercase tracking-[0.08em] text-[var(--text-primary)]">
                Cổng nội bộ
              </div>
              <p className="text-[13px] text-[var(--text-secondary)]">
                Lối vào dành cho thiết bị Kiosk tại tầng hầm và đội ngũ vận hành bãi đỗ xe.
              </p>
              <ul className="space-y-1.5 pt-1">
                {[
                  { path: '/kiosk', label: 'Kiosk tầng hầm (mở tab mới)', icon: Tablet, newTab: true },
                  { path: '/staff', label: 'Nhân viên vận hành', icon: Monitor, newTab: false },
                  { path: '/admin', label: 'Quản lý bãi xe', icon: ShieldCheck, newTab: false },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.path}>
                      <a
                        href={item.path}
                        target={item.newTab ? '_blank' : undefined}
                        rel={item.newTab ? 'noopener noreferrer' : undefined}
                        onClick={(e) => {
                          if (!item.newTab && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                            e.preventDefault();
                            onNavigate(item.path);
                          }
                        }}
                        className="group btn-press inline-flex cursor-pointer items-center gap-2 rounded-lg py-1.5 pr-2 text-[13.5px] font-medium text-[#374151] transition-colors hover:text-[var(--text-hero)]"
                      >
                        <Icon className="h-4 w-4 text-[var(--text-muted)] transition-colors group-hover:text-[var(--wayfinding-dark)]" />
                        <span>{item.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-6 text-[12px] text-[var(--text-muted)]">
            <span>© 2026 SMARKING · Hệ thống bãi đỗ ô tô thông minh Trung tâm Thương mại</span>
            {userBrief?.bienSo ? (
              <LicensePlatePill plate={userBrief.bienSo} size="sm" />
            ) : (
              <span>Vận hành liên tục · Đồng bộ dữ liệu thời gian thực</span>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
