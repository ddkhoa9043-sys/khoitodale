import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Car,
  Check,
  Clock,
  Lock,
  LogIn,
  MapPin,
  Minus,
  Navigation,
  Plus,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { LicensePlatePill, StatusBadge } from '../../../components/DesignPrimitives';
import { getSlotDirectionsSummary } from '../../../components/ParkingFloorplanMap';
import type { EnrichedSession, OverviewData, SlotItem } from '../../../hooks/useSmarkingLive';
import { apiRequest, formatTimeHm, formatVnd, slotTypeLabel } from '../../../lib/api';

export interface BookingVehicleOption {
  MaPhuongTien: string;
  BienSoXe: string;
  TrangThaiPhuongTien: string;
}

export interface OwnSlotReservationInfo {
  MaDatCho: string;
  MaODo: string;
  BienSoXe: string;
  ThoiDiemHetHan: string;
}

interface FeeEstimateResponse {
  maBieuPhi: string;
  tenBieuPhi: string;
  durationMinutes: number;
  totalFee: number;
  baseFee: number;
  extraHours: number;
  extraFee: number;
  maxDailyFee: number;
  cappedByDailyMax: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseLocalDateTime(dateStr: string, timeStr: string): Date | null {
  if (!dateStr || !timeStr) return null;
  const d = new Date(`${dateStr}T${timeStr}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatHm(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatShortDate(d: Date): string {
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
}

export function SlotBookingPanel({
  slot,
  overview,
  isLoggedIn,
  vehicles,
  selectedVehicleId,
  onSelectVehicle,
  arrivalDate,
  arrivalTime,
  onChangeArrivalDate,
  onChangeArrivalTime,
  onApplyQuickDelay,
  durationHours,
  onChangeDurationHours,
  busy,
  onConfirm,
  onRequireLogin,
  ownSession,
  ownReservation,
  onOpenOwnSession,
  onOpenOwnReservation,
  nearestAvailableSlot,
  onPickNearestAvailable,
  onClose,
  variant = 'sheet',
}: {
  slot: SlotItem | null;
  overview: OverviewData;
  isLoggedIn: boolean;
  vehicles: BookingVehicleOption[];
  selectedVehicleId: string;
  onSelectVehicle: (maPT: string) => void;
  arrivalDate: string;
  arrivalTime: string;
  onChangeArrivalDate: (date: string) => void;
  onChangeArrivalTime: (time: string) => void;
  onApplyQuickDelay: (mins: number) => void;
  durationHours: number;
  onChangeDurationHours: (hours: number) => void;
  busy: boolean;
  onConfirm: () => void;
  onRequireLogin: (slotCode: string, mode: 'login' | 'register') => void;
  ownSession?: EnrichedSession | null;
  ownReservation?: OwnSlotReservationInfo | null;
  onOpenOwnSession?: (maLuotGui: string) => void;
  onOpenOwnReservation?: () => void;
  nearestAvailableSlot?: SlotItem | null;
  onPickNearestAvailable?: (slot: SlotItem) => void;
  onClose?: () => void;
  /** 'sidebar' = khung cố định bên phải trên Desktop; 'sheet' = bottom sheet trên Mobile / Split */
  variant?: 'sidebar' | 'sheet';
}) {
  const [estimate, setEstimate] = useState<FeeEstimateResponse | null>(null);
  const [estLoading, setEstLoading] = useState(false);
  const reqSeqRef = useRef(0);

  // Luôn gọi /api/fees/estimate (1 nguồn tính phí duy nhất từ server/feeEngine.ts)
  useEffect(() => {
    const seq = ++reqSeqRef.current;
    setEstLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<FeeEstimateResponse>('/api/fees/estimate', {
          method: 'POST',
          body: { durationMinutes: Math.max(1, durationHours) * 60 },
        });
        if (reqSeqRef.current === seq) {
          setEstimate(res);
        }
      } catch {
        // Giữ giá trị gần nhất nếu mạng chập chờn
      } finally {
        if (reqSeqRef.current === seq) {
          setEstLoading(false);
        }
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [durationHours, overview.tariff?.MaBieuPhi]);

  const arrivalDt = useMemo(
    () => parseLocalDateTime(arrivalDate, arrivalTime),
    [arrivalDate, arrivalTime]
  );
  const holdUntilDt = useMemo(
    () => (arrivalDt ? new Date(arrivalDt.getTime() + 15 * 60_000) : null),
    [arrivalDt]
  );
  const leaveDt = useMemo(
    () => (arrivalDt ? new Date(arrivalDt.getTime() + durationHours * 3600_000) : null),
    [arrivalDt, durationHours]
  );

  const directionGuide = useMemo(() => {
    if (!slot) return null;
    return getSlotDirectionsSummary(slot, overview.slots, 'entry');
  }, [slot, overview.slots]);

  const isSidebar = variant === 'sidebar';

  // Trạng thái chưa chọn ô trên Desktop Sidebar
  if (!slot) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-white p-5 shadow-[0_6px_24px_-10px_rgba(17,24,39,0.08)]">
        <div className="flex items-start gap-3 border-b border-[var(--border-subtle)] pb-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FEF9E7] text-[#B45309]">
            <MapPin className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-[17px] font-bold text-[#111827]">Chọn một ô trên sơ đồ</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-[#6B7280]">
              Nhấn vào ô màu xanh để chọn ngày giờ đến, thời lượng gửi dự kiến và xem đường đi từ cổng vào.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[#FAFAFB] p-3.5 text-[12.5px]">
          <div className="flex items-center justify-between">
            <span className="text-[#6B7280]">2 giờ đầu tiên</span>
            <span className="font-mono-code font-bold text-[#111827] tabular-nums">
              {formatVnd(overview.tariff?.PhiToiThieu ?? 30000)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#6B7280]">Trần tối đa 24 giờ</span>
            <span className="font-mono-code font-bold text-[#111827] tabular-nums">
              {formatVnd(overview.tariff?.PhiToiDaNgay ?? 180000)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#6B7280]">Thời gian giữ chỗ</span>
            <span className="font-semibold text-[#15803D]">15 phút miễn phí</span>
          </div>
        </div>

        {nearestAvailableSlot && onPickNearestAvailable && (
          <button
            type="button"
            onClick={() => onPickNearestAvailable(nearestAvailableSlot)}
            className="pressable mt-4 flex h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
          >
            <Sparkles className="h-4 w-4" />
            <span>Chọn nhanh ô trống ({nearestAvailableSlot.MaODo})</span>
          </button>
        )}
      </div>
    );
  }

  const isMaint = slot.TrangThaiODo === 'BAO_TRI' || slot.ChoPhepCapPhat === 0;
  const isAvailable = !isMaint && slot.TrangThaiODo === 'TRONG';
  const isOccupied = !isMaint && slot.TrangThaiODo === 'DANG_DO';
  const isReserved = !isMaint && slot.TrangThaiODo === 'GIU_CHO';

  const statusTone = isAvailable
    ? 'available'
    : isReserved
      ? 'reserved'
      : isOccupied
        ? 'occupied'
        : 'maintenance';
  const statusLabel = isAvailable
    ? 'Trống'
    : isReserved
      ? 'Giữ chỗ'
      : isOccupied
        ? 'Đang đỗ'
        : 'Bảo trì';

  const barrierText = isMaint
    ? 'Đang bảo trì · Tạm ngừng cấp phát'
    : slot.TrangThaiGoChan === 'GO_HA'
      ? 'Gờ: Hạ'
      : 'Gờ: Nâng';

  const baseFeeFallback = overview.tariff?.PhiToiThieu ?? 30000;
  const extraRule = overview.tariffRules?.find((r) => r.CachTinh === 'THEO_GIO_LAM_TRON');
  const extraHourRate = extraRule?.DonGia ?? 15000;

  return (
    <div
      className={
        isSidebar
          ? 'space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-white p-5 shadow-[0_8px_28px_-10px_rgba(17,24,39,0.10)]'
          : 'phone-scroll max-h-[85dvh] space-y-3.5 overflow-y-auto overscroll-contain px-5 pt-3 pb-5'
      }
    >
      {!isSidebar && <div className="mx-auto h-1 w-10 rounded-full bg-[#D1D5DB]" />}

      {/* Header ô đang chọn */}
      <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-mono-code text-[22px] font-bold text-[#111827]">
              Ô {slot.MaODo}
            </h3>
            <StatusBadge tone={statusTone}>{statusLabel}</StatusBadge>
            {(ownSession || ownReservation) && (
              <span className="rounded-md bg-[#18202C] px-2 py-0.5 text-[11px] font-bold text-[#FBD449]">
                Xe của bạn
              </span>
            )}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-[#6B7280]">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span>
              Tầng {slot.Tang} · {slot.KhuVuc} · {slotTypeLabel(slot.LoaiODo)}
            </span>
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết ô đỗ"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#F5F6F8] text-[#111827] hover:bg-[#ECEEF2]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Tóm tắt dẫn đường nhanh từ cổng vào tới ô */}
      {directionGuide && (
        <div className="flex items-start gap-2.5 rounded-xl bg-[#18202C] px-3.5 py-2.5 text-white">
          <Navigation className="mt-0.5 h-4 w-4 shrink-0 text-[#FBD449]" />
          <div className="min-w-0 text-[12px] leading-snug">
            <div className="font-semibold text-[#FBD449]">
              Lộ trình gợi ý (~{directionGuide.distanceMeters}m)
            </div>
            <div className="mt-0.5 text-white/80">{directionGuide.steps[2]}</div>
          </div>
        </div>
      )}

      {/* ==================================================================
          1. Ô TRỐNG — CHỌN NGÀY GIỜ ĐẾN, THỜI LƯỢNG GỬI & PHƯƠNG TIỆN
         ================================================================== */}
      {isAvailable && (
        <div className="space-y-3.5">
          {/* Lưới 2 cột Ngày đến + Giờ đến (giống ParkEase, giữ chuẩn Smarking) */}
          <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[#FAFAFB] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-[#4B5563]">
                <Calendar className="h-3.5 w-3.5 text-[#18202C]" />
                Thời điểm dự kiến đến
              </span>
              <div className="flex items-center gap-1">
                {[10, 30, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onApplyQuickDelay(m)}
                    className="btn-press cursor-pointer rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 font-mono-code text-[11px] font-semibold text-[#374151] hover:border-[#18202C] hover:text-[#111827]"
                  >
                    +{m === 60 ? '1h' : `${m}p`}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 block text-[11.5px] font-semibold text-[#6B7280]">
                  Ngày đến
                </span>
                <input
                  type="date"
                  value={arrivalDate}
                  onChange={(e) => onChangeArrivalDate(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#D1D5DB] bg-white px-2.5 font-mono-code text-[13px] font-semibold text-[#111827] focus:border-[#18202C] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11.5px] font-semibold text-[#6B7280]">
                  Giờ đến
                </span>
                <input
                  type="time"
                  value={arrivalTime}
                  onChange={(e) => onChangeArrivalTime(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#D1D5DB] bg-white px-2.5 font-mono-code text-[13px] font-semibold text-[#111827] focus:border-[#18202C] focus:outline-none"
                />
              </label>
            </div>

            {holdUntilDt && (
              <div className="flex items-center justify-between rounded-lg bg-[#FEF9E7] px-2.5 py-1.5 text-[11.5px] text-[#92400E]">
                <span>Hạn giữ chỗ (+15 phút)</span>
                <span className="font-mono-code font-bold tabular-nums">
                  Đến {formatHm(holdUntilDt)} · {formatShortDate(holdUntilDt)}
                </span>
              </div>
            )}
          </div>

          {/* Thời lượng gửi dự kiến (Stepper - / + giờ) */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#FAFAFB] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[12px] font-bold uppercase tracking-wider text-[#4B5563]">
                  Thời gian gửi dự kiến
                </div>
                {arrivalDt && leaveDt && (
                  <div className="mt-0.5 font-mono-code text-[11.5px] text-[#6B7280] tabular-nums">
                    Dự kiến: {formatHm(arrivalDt)} → {formatHm(leaveDt)}
                    {leaveDt.getDate() !== arrivalDt.getDate()
                      ? ` (${formatShortDate(leaveDt)})`
                      : ''}
                  </div>
                )}
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#D1D5DB] bg-white p-1">
                <button
                  type="button"
                  aria-label="Giảm 1 giờ"
                  disabled={durationHours <= 1}
                  onClick={() => onChangeDurationHours(Math.max(1, durationHours - 1))}
                  className="btn-press flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-[#F5F6F8] text-[#111827] hover:bg-[#ECEEF2] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[54px] text-center font-mono-code text-[14px] font-bold text-[#111827] tabular-nums">
                  {durationHours} giờ
                </span>
                <button
                  type="button"
                  aria-label="Tăng 1 giờ"
                  disabled={durationHours >= 24}
                  onClick={() => onChangeDurationHours(Math.min(24, durationHours + 1))}
                  className="btn-press flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-[#F5F6F8] text-[#111827] hover:bg-[#ECEEF2] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {[2, 3, 4, 6, 8, 12].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => onChangeDurationHours(h)}
                  className={`btn-press cursor-pointer rounded-lg px-2.5 py-1 font-mono-code text-[11.5px] font-semibold tabular-nums transition-colors ${
                    durationHours === h
                      ? 'bg-[#18202C] text-[#FBD449]'
                      : 'border border-[#E5E7EB] bg-white text-[#4B5563] hover:border-[#18202C]/40'
                  }`}
                >
                  {h}h
                </button>
              ))}
            </div>
          </div>

          {/* Chọn phương tiện đã đăng ký */}
          <div className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[#FAFAFB] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-[#4B5563]">
                <Car className="h-3.5 w-3.5 text-[#18202C]" />
                Phương tiện đã đăng ký
              </span>
              {isLoggedIn && (
                <span className="text-[11px] font-medium text-[#6B7280]">
                  {vehicles.length} xe khả dụng
                </span>
              )}
            </div>

            {isLoggedIn ? (
              vehicles.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {vehicles.map((v) => {
                    const active = selectedVehicleId === v.MaPhuongTien;
                    return (
                      <button
                        key={v.MaPhuongTien}
                        type="button"
                        onClick={() => onSelectVehicle(v.MaPhuongTien)}
                        className={`btn-press flex min-h-[42px] cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-2 border-[#18202C] bg-[#18202C] text-[#FBD449]'
                            : 'border border-[#D1D5DB] bg-white text-[#111827] hover:border-[#18202C]/50'
                        }`}
                      >
                        <span className="font-mono-code text-[13px] font-bold">{v.BienSoXe}</span>
                        {v.TrangThaiPhuongTien === 'MAC_DINH' && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                              active
                                ? 'bg-[#FBD449]/20 text-[#FBD449]'
                                : 'bg-[#F3F4F6] text-[#6B7280]'
                            }`}
                          >
                            Mặc định
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white px-3 py-2.5 text-[12.5px] text-[#6B7280]">
                  Tài khoản chưa có xe đang hoạt động. Vui lòng thêm phương tiện trong mục Tài khoản.
                </div>
              )
            ) : (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-3 py-2.5 text-[12.5px] text-[#4B5563]">
                Đăng nhập bằng biển số xe hoặc SĐT để chọn phương tiện đã đăng ký và giữ ô{' '}
                <strong className="font-mono-code text-[#111827]">{slot.MaODo}</strong>.
              </div>
            )}
          </div>

          {/* Bảng chiết tính phí tạm tính trực tiếp từ server/feeEngine.ts */}
          <div className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-white p-3.5">
            <div className="flex items-center justify-between text-[12.5px] text-[#4B5563]">
              <span>Khối cơ bản (2 giờ đầu)</span>
              <span className="font-mono-code font-semibold text-[#111827] tabular-nums">
                {formatVnd(estimate?.baseFee ?? baseFeeFallback)}
              </span>
            </div>
            {(estimate?.extraHours ?? 0) > 0 && (
              <div className="flex items-center justify-between text-[12.5px] text-[#4B5563]">
                <span>
                  Vượt khối (+{estimate!.extraHours} giờ × {formatVnd(extraHourRate)})
                </span>
                <span className="font-mono-code font-semibold text-[#111827] tabular-nums">
                  {formatVnd(estimate!.extraFee)}
                </span>
              </div>
            )}
            {estimate?.cappedByDailyMax && (
              <div className="flex items-center justify-between text-[12px] font-semibold text-[#15803D]">
                <span>Áp dụng trần tối đa ngày</span>
                <span className="font-mono-code tabular-nums">
                  Tối đa {formatVnd(estimate.maxDailyFee)}/24h
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5">
              <div>
                <div className="text-[13px] font-bold text-[#111827]">
                  Phí dự kiến ({durationHours} giờ)
                </div>
                <div className="text-[11px] text-[#6B7280]">
                  Không thu phí giữ chỗ · Tính tiền theo giờ thực tế
                </div>
              </div>
              <span className="font-mono-code text-[21px] font-bold text-[#000000] tabular-nums">
                {estLoading && !estimate ? '...' : formatVnd(estimate?.totalFee ?? baseFeeFallback)}
              </span>
            </div>
          </div>

          {/* CTA Xác nhận đặt chỗ / Đăng nhập */}
          {isLoggedIn ? (
            <div className="flex gap-2.5 pt-0.5">
              {!isSidebar && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="pressable h-[50px] cursor-pointer rounded-xl border border-[#E5E7EB] bg-white px-4 text-[14.5px] font-medium text-[#374151]"
                >
                  Hủy
                </button>
              )}
              <button
                type="button"
                disabled={busy || vehicles.length === 0}
                onClick={onConfirm}
                className="pressable flex h-[50px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[15px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Check className="h-4.5 w-4.5" />
                <span>{busy ? 'Đang giữ chỗ...' : `Xác nhận đặt ô ${slot.MaODo}`}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => onRequireLogin(slot.MaODo, 'login')}
                className="pressable flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[15px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
              >
                <LogIn className="h-4.5 w-4.5" />
                <span>Đăng nhập để giữ ô {slot.MaODo}</span>
              </button>

              <button
                type="button"
                onClick={() => onRequireLogin(slot.MaODo, 'register')}
                className="btn-press h-11 w-full cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-white text-[13.5px] font-semibold text-[#111827] hover:bg-[#F5F6F8]"
              >
                Chưa có tài khoản? Đăng ký xe mới
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================
          2. Ô ĐANG ĐỖ — XE CỦA BẠN HOẶC BẢO MẬT XE KHÁCH KHÁC
         ================================================================== */}
      {isOccupied && (
        <div className="space-y-3.5">
          {ownSession ? (
            <>
              <div className="space-y-3 rounded-2xl bg-[#18202C] p-4 text-white">
                <div className="flex items-center justify-between gap-2">
                  <LicensePlatePill plate={ownSession.BienSoXeThucTe} size="sm" />
                  <span className="rounded-full bg-[#22C55E]/20 px-2.5 py-1 text-[11.5px] font-semibold text-[#86EFAC]">
                    {barrierText}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-[12.5px]">
                  <div>
                    <div className="text-white/60">Thời lượng đỗ</div>
                    <div className="mt-0.5 font-mono-code font-bold text-white">
                      {ownSession.durationText}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-white/60">
                      {ownSession.fee.dueAmount === 0 ? 'Trạng thái phí' : 'Phí tạm tính'}
                    </div>
                    <div className="mt-0.5 font-mono-code font-bold text-[#FBD449] tabular-nums">
                      {ownSession.fee.dueAmount === 0
                        ? 'Đã thanh toán'
                        : formatVnd(ownSession.fee.dueAmount)}
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenOwnSession?.(ownSession.MaLuotGui)}
                className="pressable flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[15px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
              >
                <Car className="h-4.5 w-4.5" />
                <span>Xem lượt gửi &amp; Thanh toán</span>
              </button>
            </>
          ) : (
            <>
              <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[#FAFAFB] p-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FEE2E2] text-[#B91C1C]">
                    <Lock className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-[13.5px] font-bold text-[#111827]">
                      Ô hiện đang có xe đỗ (Gờ: Hạ)
                    </div>
                    <div className="text-[12px] text-[#6B7280]">
                      Biển số xe của khách khác được ẩn để bảo mật thông tin.
                    </div>
                  </div>
                </div>
              </div>

              {nearestAvailableSlot && onPickNearestAvailable ? (
                <button
                  type="button"
                  onClick={() => onPickNearestAvailable(nearestAvailableSlot)}
                  className="pressable flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
                >
                  <span>Chọn ô trống gần nhất (Ô {nearestAvailableSlot.MaODo})</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-11 w-full cursor-pointer rounded-xl border border-[#E5E7EB] text-[14px] font-semibold text-[#111827]"
                  >
                    Đóng
                  </button>
                )
              )}
            </>
          )}
        </div>
      )}

      {/* ==================================================================
          3. Ô ĐANG GIỮ CHỖ — XE CỦA BẠN HOẶC KHÁCH KHÁC
         ================================================================== */}
      {isReserved && (
        <div className="space-y-3.5">
          {ownReservation ? (
            <>
              <div className="space-y-2.5 rounded-2xl border border-[#FBD449] bg-[#FEF9E7] p-4">
                <div className="flex items-center justify-between gap-2">
                  <LicensePlatePill plate={ownReservation.BienSoXe} size="sm" />
                  <span className="text-[12px] font-semibold text-[#B45309]">{barrierText}</span>
                </div>
                <div className="flex items-center justify-between text-[12.5px] text-[#4B5563]">
                  <span>Mã đặt chỗ</span>
                  <span className="font-mono-code font-bold text-[#111827]">
                    {ownReservation.MaDatCho}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[12.5px] text-[#4B5563]">
                  <span>Hạn vào cổng</span>
                  <span className="font-mono-code font-bold text-[#B45309]">
                    {formatTimeHm(ownReservation.ThoiDiemHetHan)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenOwnReservation}
                className="pressable flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#18202C] text-[14.5px] font-semibold text-white hover:bg-[#212936]"
              >
                <Clock className="h-4.5 w-4.5 text-[#FBD449]" />
                <span>Quản lý đặt chỗ</span>
              </button>
            </>
          ) : (
            <>
              <div className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[#FAFAFB] p-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#B45309]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-[13.5px] font-bold text-[#111827]">
                      Ô đang được khách khác giữ chỗ
                    </div>
                    <div className="text-[12px] text-[#6B7280]">
                      Trạng thái {barrierText} · Tự động giải phóng nếu quá hạn 15 phút.
                    </div>
                  </div>
                </div>
              </div>

              {nearestAvailableSlot && onPickNearestAvailable ? (
                <button
                  type="button"
                  onClick={() => onPickNearestAvailable(nearestAvailableSlot)}
                  className="pressable flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
                >
                  <span>Chọn ô trống gần nhất (Ô {nearestAvailableSlot.MaODo})</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-11 w-full cursor-pointer rounded-xl border border-[#E5E7EB] text-[14px] font-semibold text-[#111827]"
                  >
                    Đóng
                  </button>
                )
              )}
            </>
          )}
        </div>
      )}

      {/* ==================================================================
          4. Ô ĐANG BẢO TRÌ
         ================================================================== */}
      {isMaint && (
        <div className="space-y-3.5">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#F8FAFC] p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E2E8F0] text-[#475569]">
                <Wrench className="h-4 w-4" />
              </span>
              <div>
                <div className="text-[13.5px] font-bold text-[#111827]">
                  Ô đang tạm đóng bảo trì kỹ thuật
                </div>
                <p className="mt-0.5 text-[12px] leading-relaxed text-[#64748B]">
                  Ô tạm ngừng cấp phát trong thời gian kiểm tra cảm biến hoặc gờ chắn.
                </p>
              </div>
            </div>
          </div>

          {nearestAvailableSlot && onPickNearestAvailable ? (
            <button
              type="button"
              onClick={() => onPickNearestAvailable(nearestAvailableSlot)}
              className="pressable flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
            >
              <span>Chọn ô trống gần nhất (Ô {nearestAvailableSlot.MaODo})</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            onClose && (
              <button
                type="button"
                onClick={onClose}
                className="h-11 w-full cursor-pointer rounded-xl border border-[#E5E7EB] text-[14px] font-semibold text-[#111827]"
              >
                Đóng
              </button>
            )
          )}
        </div>
      )}

      {/* Gợi ý riêng tư nhỏ */}
      {!isAvailable && !ownSession && !ownReservation && (
        <div className="flex items-center justify-center gap-1.5 text-[11.5px] text-[#9CA3AF]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Trạng thái ô đồng bộ thời gian thực từ cảm biến tầng hầm</span>
        </div>
      )}
    </div>
  );
}
