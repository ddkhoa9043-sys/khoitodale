import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Calculator, Check, Clock, RefreshCw, ShieldCheck } from 'lucide-react';
import type { OverviewData } from '../../hooks/useSmarkingLive';
import { apiRequest, formatVnd, viLabel } from '../../lib/api';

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

const PRESET_DURATIONS = [
  { minutes: 60, label: '1 giờ' },
  { minutes: 120, label: '2 giờ' },
  { minutes: 180, label: '3 giờ' },
  { minutes: 240, label: '4 giờ' },
  { minutes: 360, label: '6 giờ' },
  { minutes: 720, label: '12 giờ' },
  { minutes: 1440, label: '24 giờ' },
];

function formatMinutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} phút`;
  if (m === 0) return `${h} giờ`;
  return `${h} giờ ${m} phút`;
}

export function FeeCalculator({
  tariff,
  tariffRules,
  onBookNow,
}: {
  tariff?: OverviewData['tariff'];
  tariffRules?: OverviewData['tariffRules'];
  onBookNow?: () => void;
}) {
  const [durationMinutes, setDurationMinutes] = useState<number>(180);
  const [estimate, setEstimate] = useState<FeeEstimateResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const reqSeqRef = useRef<number>(0);

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<FeeEstimateResponse>('/api/fees/estimate', {
          method: 'POST',
          body: { durationMinutes },
        });
        if (reqSeqRef.current === seq) {
          setEstimate(res);
          setError(null);
        }
      } catch (err: any) {
        if (reqSeqRef.current === seq) {
          setError(err?.message || 'Không thể kết nối máy chủ tính phí. Vui lòng thử lại.');
        }
      } finally {
        if (reqSeqRef.current === seq) {
          setLoading(false);
        }
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [durationMinutes, tariff?.MaBieuPhi, retryNonce]);

  const rules = tariffRules ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_0.95fr]">
      {/* Cột trái: Công cụ ước tính phí tương tác */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
          <div>
            <div className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
              <Calculator className="h-3.5 w-3.5 text-[var(--wayfinding-dark)]" />
              Công cụ ước tính phí gửi xe
            </div>
            <h3 className="mt-1.5 text-[20px] font-bold tracking-tight text-[var(--text-primary)]">
              Tính trước chi phí theo thời gian dự kiến
            </h3>
          </div>
          <div className="shrink-0 rounded-xl bg-[var(--wayfinding-dark)] px-3.5 py-2 text-right text-white">
            <div className="text-[11px] text-white/65">Thời lượng chọn</div>
            <div className="font-mono-code text-[15px] font-bold text-[var(--action-primary)] tabular-nums">
              {formatMinutesLabel(durationMinutes)}
            </div>
          </div>
        </div>

        {/* Nút chọn nhanh */}
        <div className="mt-5">
          <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">Chọn nhanh thời lượng</div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {PRESET_DURATIONS.map((p) => {
              const active = durationMinutes === p.minutes;
              return (
                <button
                  key={p.minutes}
                  type="button"
                  onClick={() => setDurationMinutes(p.minutes)}
                  className={`btn-press min-h-[40px] cursor-pointer rounded-xl px-3.5 text-[13.5px] font-semibold tabular-nums transition-colors ${
                    active
                      ? 'bg-[var(--wayfinding-dark)] text-[var(--action-primary)]'
                      : 'border border-[var(--border-subtle)] bg-[var(--surface-page)] text-[var(--text-primary)] hover:border-[var(--wayfinding-dark)]/40'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Thanh trượt thời lượng */}
        <div className="mt-6">
          <div className="flex items-center justify-between text-[12.5px]">
            <label htmlFor="smarking-duration-slider" className="font-medium text-[var(--text-secondary)]">
              Kéo để điều chỉnh chi tiết (mỗi 30 phút)
            </label>
            <span className="font-mono-code text-[13px] font-medium text-[var(--text-primary)] tabular-nums">
              {durationMinutes} phút
            </span>
          </div>
          <input
            id="smarking-duration-slider"
            type="range"
            min={30}
            max={1440}
            step={30}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
            className="mt-3 h-2 w-full cursor-pointer appearance-none rounded-full bg-[var(--border-subtle)] accent-[#18202C]"
            aria-label="Thời lượng gửi xe dự kiến tính bằng phút"
          />
          <div className="mt-2 flex justify-between font-mono-code text-[11px] font-normal text-[var(--text-muted)] tabular-nums">
            <span>30 phút</span>
            <span>2 giờ</span>
            <span>6 giờ</span>
            <span>12 giờ</span>
            <span>24 giờ</span>
          </div>
        </div>

        {/* Kết quả ước tính từ Backend */}
        <div className="mt-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-page)] p-5">
          {error ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5 text-[13.5px] text-[#B91C1C]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="btn-press inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-white px-3 text-[13px] font-semibold text-[var(--text-primary)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Thử lại
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-[13.5px]">
                <span className="text-[var(--text-secondary)]">Khối giờ đầu (trọn gói 2 giờ)</span>
                <span className="font-mono-code font-medium text-[var(--text-primary)] tabular-nums">
                  {estimate ? formatVnd(estimate.baseFee) : '—'}
                </span>
              </div>

              <div className="flex items-center justify-between text-[13.5px]">
                <span className="text-[var(--text-secondary)]">
                  Giờ phát sinh{' '}
                  {estimate ? (
                    <span className="font-mono-code text-[12px] font-normal text-[var(--text-muted)]">
                      ({estimate.extraHours > 0 ? `+${estimate.extraHours} giờ` : '0 giờ'})
                    </span>
                  ) : null}
                </span>
                <span className="font-mono-code font-medium text-[var(--text-primary)] tabular-nums">
                  {estimate ? formatVnd(estimate.extraFee) : '—'}
                </span>
              </div>

              {estimate?.cappedByDailyMax && (
                <div className="flex items-center justify-between rounded-xl bg-[var(--action-primary-tint)] px-3 py-2 text-[12.5px] font-medium text-[#92400E]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#B45309]" />
                    Đã áp dụng mức trần tối đa 24 giờ
                  </span>
                  <span className="font-mono-code font-bold tabular-nums">
                    {formatVnd(estimate.maxDailyFee)}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
                <div>
                  <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Tổng phí ước tính {loading ? '· đang cập nhật...' : ''}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    {estimate?.tenBieuPhi ?? tariff?.TenBieuPhi ?? 'Biểu phí hiện hành'}
                  </div>
                </div>
                <div
                  className={`font-mono-code text-[32px] font-bold leading-none tracking-tight text-[var(--text-hero)] tabular-nums transition-opacity ${
                    loading ? 'opacity-55' : 'opacity-100'
                  }`}
                >
                  {estimate ? formatVnd(estimate.totalFee) : '—'}
                </div>
              </div>
            </div>
          )}
        </div>

        {onBookNow && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[12.5px] text-[var(--text-secondary)]">
              Tính phí tự động từ lúc xe đi qua cổng vào · Không phụ thu đặt chỗ trước.
            </span>
            <button
              type="button"
              onClick={onBookNow}
              className="btn-press inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-[var(--action-primary)] px-5 text-[14px] font-semibold text-[var(--text-primary)] hover:bg-[var(--action-primary-pressed)]"
            >
              Đặt chỗ ngay
            </button>
          </div>
        )}
      </div>

      {/* Cột phải: Bảng biểu phí công khai từ CSDL */}
      <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 sm:p-7">
        <div>
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-5">
            <div>
              <div className="text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                Biểu phí công khai
              </div>
              <h3 className="mt-1.5 text-[20px] font-bold tracking-tight text-[var(--text-primary)]">
                {tariff?.TenBieuPhi ?? 'Biểu phí chuẩn Ô tô TTTM'}
              </h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DCFCE7] px-3 py-1 text-[12px] font-semibold text-[#15803D]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
              Đang áp dụng
            </span>
          </div>

          <div className="mt-5 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {rules.length > 0 ? (
              rules.map((r) => {
                const isFixed = r.CachTinh === 'CO_DINH_KHOI';
                const isDailyCap = r.CachTinh === 'TRAN_NGAY';
                const startHours = Math.round((r.TuPhut / 60) * 10) / 10;
                const endHours = r.DenPhut ? Math.round((r.DenPhut / 60) * 10) / 10 : null;
                const title = isDailyCap
                  ? 'Trần tối đa theo ngày'
                  : isFixed
                    ? `Khối đầu (${endHours ? `${endHours} giờ đầu` : `${r.DenPhut} phút`})`
                    : endHours
                      ? `Từ giờ thứ ${startHours} đến giờ thứ ${endHours}`
                      : `Mỗi giờ tiếp theo (sau ${startHours} giờ đầu)`;
                const subtext = isDailyCap
                  ? 'Tự động khống chế mức thu tối đa trong 24 giờ'
                  : viLabel(r.CachTinh);
                const unitLabel = isDailyCap
                  ? '/ 24 giờ'
                  : isFixed
                    ? endHours
                      ? `/ ${endHours} giờ đầu`
                      : '/ khối đầu'
                    : '/ mỗi giờ';

                return (
                  <div key={r.MaQuyTac} className="flex items-center justify-between gap-4 py-4">
                    <div>
                      <div className="text-[14.5px] font-semibold text-[var(--text-primary)]">{title}</div>
                      <div className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
                        {subtext}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono-code text-[17px] font-bold text-[var(--text-primary)] tabular-nums">
                        {formatVnd(r.DonGia)}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)]">{unitLabel}</div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="py-5 text-[13.5px] text-[var(--text-secondary)]">
                Đang đồng bộ biểu phí hiện hành từ hệ thống...
              </div>
            )}

            {!rules.some((r) => r.CachTinh === 'TRAN_NGAY') && (
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <div className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                    Trần tối đa theo ngày
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
                    Tự động khống chế mức thu tối đa trong 24 giờ
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-mono-code text-[17px] font-bold text-[var(--text-primary)] tabular-nums">
                    {formatVnd(tariff?.PhiToiDaNgay ?? 180000)}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">/ 24 giờ</div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Quy tắc minh bạch */}
        <ul className="mt-5 space-y-2.5 text-[13px] text-[var(--text-secondary)]">
          <li className="flex items-start gap-2.5">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
            <span>
              <strong className="font-semibold text-[var(--text-primary)]">Làm tròn giờ minh bạch:</strong> Thời gian vượt khối đầu được tính tròn lên theo từng khối 60 phút.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--wayfinding-dark)]" />
            <span>
              <strong className="font-semibold text-[var(--text-primary)]">15 phút ra bãi sau thanh toán:</strong> Lái xe thẳng qua Làn 1 tự động, camera nhận diện biển số không cần quét QR.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--wayfinding-dark)]" />
            <span>
              <strong className="font-semibold text-[var(--text-primary)]">Thanh toán linh hoạt:</strong> VietQR trực tuyến trên điện thoại, Ví điện tử, Kiosk tầng hầm B1/B2 hoặc Quầy Làn 2.
            </span>
          </li>
        </ul>
      </div>
    </div>
  );
}
