import React, { useEffect, useRef, useState } from 'react';
import { Panel } from '../../../components/Shell';
import { apiRequest, formatVnd } from '../../../lib/api';

interface FeeSimBlock {
  totalFee: number;
  baseFee: number;
  extraHours: number;
  extraFee: number;
  maxDailyFee?: number;
  cappedByDailyMax?: boolean;
}

const PRESETS = [
  { mins: 60, label: '1h' },
  { mins: 120, label: '2h' },
  { mins: 180, label: '3h' },
  { mins: 240, label: '4h' },
  { mins: 360, label: '6h' },
  { mins: 720, label: '12h' },
  { mins: 1440, label: '24h' },
];

function formatDurationHm(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} phút`;
  if (m === 0) return `${h} giờ`;
  return `${h} giờ ${m} phút`;
}

export function AdminTariffComparison({
  baseFee,
  hourlyFee,
  maxDaily,
  currentTariffSignature,
  className = '',
}: {
  baseFee: number;
  hourlyFee: number;
  maxDaily: number;
  currentTariffSignature: string;
  className?: string;
}) {
  const [durationMinutes, setDurationMinutes] = useState(180);
  const [currentSim, setCurrentSim] = useState<FeeSimBlock | null>(null);
  const [proposedSim, setProposedSim] = useState<FeeSimBlock | null>(null);
  const [loading, setLoading] = useState(false);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<any>('/api/admin/tariff/simulate', {
          method: 'POST',
          body: {
            durationMinutes,
            phiToiThieu: baseFee,
            giaGioTiep: hourlyFee,
            phiToiDaNgay: maxDaily,
          },
        });
        if (reqSeqRef.current !== seq) return;

        const draftSim = res?.draft ?? res?.proposed;
        if (res?.current && draftSim) {
          setCurrentSim(res.current);
          setProposedSim(draftSim);
        } else {
          // Tương thích nếu server chỉ trả 1 kết quả cho biểu phí đề xuất → gọi thêm 1 lượt không override cho biểu phí hiện hành
          setProposedSim(res);
          const curRes = await apiRequest<FeeSimBlock>('/api/admin/tariff/simulate', {
            method: 'POST',
            body: { durationMinutes },
          });
          if (reqSeqRef.current === seq) {
            setCurrentSim(curRes);
          }
        }
      } catch {
        // giữ nguyên kết quả cũ nếu mạng chập chờn
      } finally {
        if (reqSeqRef.current === seq) setLoading(false);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [durationMinutes, baseFee, hourlyFee, maxDaily, currentTariffSignature]);

  const diff =
    currentSim && proposedSim ? proposedSim.totalFee - currentSim.totalFee : 0;

  return (
    <Panel
      title="Mô phỏng & Đối chiếu biểu phí"
      className={className}
      action={
        <span className="font-mono-code text-[12px] font-medium text-[#6B7280] tabular-nums">
          {formatDurationHm(durationMinutes)}
        </span>
      }
    >
      <div className="space-y-4">
        {/* Preset thời lượng */}
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.mins}
              type="button"
              onClick={() => setDurationMinutes(p.mins)}
              className={`btn-press h-8 cursor-pointer rounded-md px-2.5 font-mono-code text-[12px] font-medium tabular-nums ${
                durationMinutes === p.mins
                  ? 'bg-[#18202C] text-[#FBD449]'
                  : 'border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#FAFAFB]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Thanh trượt chi tiết */}
        <div>
          <div className="mb-1.5 flex justify-between text-[12.5px]">
            <span className="text-[#6B7280]">Kéo chỉnh thời lượng giả lập</span>
            <span className="font-mono-code font-medium text-[#111827] tabular-nums">
              {durationMinutes} phút
            </span>
          </div>
          <input
            type="range"
            min={30}
            max={1440}
            step={30}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
            className="w-full cursor-pointer accent-[#18202C]"
            aria-label="Thời lượng mô phỏng biểu phí"
          />
          <div className="mt-1 flex justify-between font-mono-code text-[10.5px] font-normal text-[#9CA3AF] tabular-nums">
            <span>30p</span>
            <span>2h</span>
            <span>6h</span>
            <span>12h</span>
            <span>24h</span>
          </div>
        </div>

        {/* Bảng đối chiếu 2 cột: Hiện hành vs Biểu phí mới */}
        <div
          className={`grid grid-cols-1 gap-3 transition-opacity sm:grid-cols-2 ${
            loading ? 'opacity-65' : 'opacity-100'
          }`}
        >
          {/* Hiện hành */}
          <div className="rounded-xl border border-[#E5E7EB] bg-[#FAFAFB] p-3.5 space-y-2">
            <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#6B7280]">
              Biểu phí hiện hành
            </div>
            <div className="space-y-1.5 text-[12.5px]">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Khối 2 giờ đầu</span>
                <span className="font-mono-code font-medium text-[#111827] tabular-nums">
                  {currentSim ? formatVnd(currentSim.baseFee) : '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">
                  Giờ vượt ({currentSim?.extraHours ?? 0}g)
                </span>
                <span className="font-mono-code font-medium text-[#111827] tabular-nums">
                  {currentSim ? formatVnd(currentSim.extraFee) : '—'}
                </span>
              </div>
            </div>
            <div className="border-t border-[#E5E7EB] pt-2">
              <div className="text-[11px] text-[#6B7280]">Tổng thu hiện tại</div>
              <div className="font-mono-code text-[22px] font-bold text-[#111827] tabular-nums">
                {currentSim ? formatVnd(currentSim.totalFee) : '—'}
              </div>
            </div>
          </div>

          {/* Biểu phí mới đang chỉnh */}
          <div className="rounded-xl border border-[#FBD449] bg-[#FEF9E7]/55 p-3.5 space-y-2">
            <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#92400E]">
              Biểu phí mới đang chỉnh
            </div>
            <div className="space-y-1.5 text-[12.5px]">
              <div className="flex justify-between">
                <span className="text-[#4B5563]">Khối 2 giờ đầu</span>
                <span className="font-mono-code font-medium text-[#111827] tabular-nums">
                  {proposedSim ? formatVnd(proposedSim.baseFee) : '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#4B5563]">
                  Giờ vượt ({proposedSim?.extraHours ?? 0}g)
                </span>
                <span className="font-mono-code font-medium text-[#111827] tabular-nums">
                  {proposedSim ? formatVnd(proposedSim.extraFee) : '—'}
                </span>
              </div>
            </div>
            <div className="border-t border-[#FBD449]/60 pt-2">
              <div className="text-[11px] text-[#92400E]">Tổng thu dự kiến</div>
              <div className="font-mono-code text-[22px] font-bold text-[#111827] tabular-nums">
                {proposedSim ? formatVnd(proposedSim.totalFee) : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Nhãn chênh lệch ±đ */}
        <div className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-[13px]">
          <span className="text-[#4B5563]">Chênh lệch cho {formatDurationHm(durationMinutes)}</span>
          {diff === 0 ? (
            <span className="rounded-md bg-[#F3F4F6] px-2.5 py-0.5 text-[12.5px] font-semibold text-[#4B5563]">
              Không đổi
            </span>
          ) : diff > 0 ? (
            <span className="rounded-md bg-[#FEF3C7] px-2.5 py-0.5 font-mono-code text-[13px] font-bold text-[#B45309] tabular-nums">
              +{formatVnd(diff)}
            </span>
          ) : (
            <span className="rounded-md bg-[#DCFCE7] px-2.5 py-0.5 font-mono-code text-[13px] font-bold text-[#15803D] tabular-nums">
              -{formatVnd(Math.abs(diff))}
            </span>
          )}
        </div>
      </div>
    </Panel>
  );
}
