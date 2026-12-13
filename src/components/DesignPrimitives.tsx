import React, { useMemo } from 'react';
import { Clock, Shield, Wrench, AlertTriangle, Check } from 'lucide-react';
import type { SlotItem } from '../hooks/useSmarkingLive';

export type BadgeTone = 'available' | 'reserved' | 'occupied' | 'maintenance' | 'paid' | 'warning';

export function StatusBadge({
  tone,
  children,
  className = '',
}: {
  tone: BadgeTone;
  children: React.ReactNode;
  className?: string;
}) {
  const styles: Record<BadgeTone, string> = {
    available: 'text-[#374151]',
    paid: 'text-[#15803D]',
    reserved: 'text-[#374151]',
    warning: 'text-[#B45309]',
    occupied: 'text-[#374151]',
    maintenance: 'text-[#6B7280]',
  };
  const dotColors: Record<BadgeTone, string> = {
    available: 'bg-[#22C55E]',
    paid: 'bg-[#22C55E]',
    reserved: 'bg-[#F59E0B]',
    warning: 'bg-[#F59E0B]',
    occupied: 'bg-[#EF4444]',
    maintenance: 'bg-[#64748B]',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[13px] font-medium leading-none whitespace-nowrap ${styles[tone]} ${className}`}
    >
      {tone === 'paid' ? (
        <Check className="w-3 h-3 stroke-[2.6]" />
      ) : tone === 'warning' ? (
        <AlertTriangle className="w-3 h-3 stroke-[2.2]" />
      ) : (
        <span className={`w-1.5 h-1.5 rounded-full ${dotColors[tone]}`} />
      )}
      {children}
    </span>
  );
}

export function LicensePlatePill({
  plate,
  masked = false,
  size = 'md',
}: {
  plate: string;
  masked?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const pad =
    size === 'sm'
      ? 'px-2.5 py-1 text-xs'
      : size === 'lg'
        ? 'px-3.5 py-1.5 text-base'
        : 'px-3 py-1 text-[13.5px]';

  if (masked) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-lg bg-[#F5F6F8] border border-[#E5E6EB] font-mono-code font-bold text-[#111827] tracking-wide ${pad}`}
      >
        <Shield className="w-3.5 h-3.5 text-[#6B7280]" />
        {plate}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center rounded-lg bg-white border-[1.5px] border-[#111827] font-mono-code font-bold text-[#111827] tracking-wide ${pad}`}
    >
      {plate}
    </span>
  );
}

export function BrandBadge({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const box =
    size === 'sm'
      ? 'w-8 h-8 rounded-[10px] text-base'
      : size === 'lg'
        ? 'w-11 h-11 rounded-[12px] text-2xl'
        : 'w-9 h-9 rounded-[10px] text-lg';
  return (
    <span
      className={`inline-flex items-center justify-center bg-[#FBD449] text-[#111827] font-extrabold shrink-0 select-none ${box}`}
    >
      P
    </span>
  );
}

export function CarTopDown({ className = 'w-14 h-28' }: { className?: string }) {
  return (
    <img
      src="/car-top-down.svg"
      alt="Xe ô tô nhìn từ trên xuống"
      className={`object-contain select-none pointer-events-none ${className}`}
      draggable={false}
    />
  );
}

export function ParkingSlotTopDown({
  slot,
  selected = false,
  compact = false,
  hideOtherPlates = false,
  ownPlates,
  onClick,
}: {
  slot: SlotItem;
  selected?: boolean;
  compact?: boolean;
  hideOtherPlates?: boolean;
  ownPlates?: string[];
  onClick?: () => void;
}) {
  const isMaint = slot.TrangThaiODo === 'BAO_TRI' || slot.ChoPhepCapPhat === 0;
  const isOccupied = !isMaint && slot.TrangThaiODo === 'DANG_DO';
  const isReserved = !isMaint && slot.TrangThaiODo === 'GIU_CHO';
  const isAvailable = !isMaint && slot.TrangThaiODo === 'TRONG';

  const normalizedOwn = (ownPlates ?? []).map((p) => p.trim().toUpperCase());
  const sessionPlate = slot.activeSession?.BienSoXeThucTe ?? '';
  const resvPlate = slot.activeReservation?.BienSoXe ?? '';
  const isOwnSession =
    Boolean(sessionPlate) && normalizedOwn.includes(sessionPlate.trim().toUpperCase());
  const isOwnReservation =
    Boolean(resvPlate) && normalizedOwn.includes(resvPlate.trim().toUpperCase());
  const isOwnSlot = hideOtherPlates && (isOwnSession || isOwnReservation);

  const containerCls = selected
    ? 'bg-[#FEF9E7]/85 border-2 border-[#FBD449] ring-2 ring-[#FBD449]/40 shadow-sm'
    : isOwnSlot
      ? 'bg-[#FEF9E7]/55 border-[1.5px] border-[#FBD449]'
      : isAvailable
        ? 'bg-[#DCFCE7]/35 border-[1.5px] border-dashed border-[#22C55E] hover:bg-[#DCFCE7]/60'
        : isReserved
          ? 'bg-[#FEF3C7]/60 border-[1.5px] border-dashed border-[#F59E0B]'
          : isOccupied
            ? 'bg-[#F5F6F8] border border-[#E5E6EB]'
            : 'hatch-maintenance border-[1.5px] border-dashed border-[#94A3B8]';

  const dotCls = isAvailable
    ? 'bg-[#22C55E]'
    : isReserved
      ? 'bg-[#F59E0B]'
      : isOccupied
        ? 'bg-[#EF4444]'
        : 'bg-[#64748B]';

  const barrierLabel =
    slot.TrangThaiGoChan === 'GO_HA'
      ? 'Gờ: Hạ'
      : isMaint
        ? 'Ngừng cấp'
        : isReserved
          ? 'Giữ 15p · Gờ: Nâng'
          : 'Gờ: Nâng';

  const interactive = Boolean(onClick);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!interactive}
      className={`relative flex flex-col justify-between rounded-2xl text-left transition-all ${
        compact ? 'p-2.5 h-[136px]' : 'p-3 h-[164px]'
      } w-full ${containerCls} ${interactive ? 'cursor-pointer pressable' : 'cursor-default'}`}
    >
      {/* Top row: Bay code + own tag / status dot */}
      <div className="flex items-center justify-between gap-1 w-full">
        <span className="font-mono-code font-bold text-[12.5px] text-[#111827]">{slot.MaODo}</span>
        <div className="flex items-center gap-1.5">
          {isOwnSlot && (
            <span className="rounded-md bg-[#18202C] px-1.5 py-0.5 text-[9.5px] font-bold text-[#FBD449] leading-none">
              Xe bạn
            </span>
          )}
          <span className={`w-2 h-2 rounded-full shrink-0 ${dotCls}`} />
        </div>
      </div>

      {/* Center visual */}
      <div className="flex-1 flex flex-col items-center justify-center gap-1 my-0.5">
        {isOccupied ? (
          <CarTopDown className={compact ? 'w-9 h-[70px]' : 'w-11 h-[88px]'} />
        ) : isAvailable ? (
          <>
            <span className="w-7 h-7 rounded-full bg-[#DCFCE7] flex items-center justify-center">
              <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E]" />
            </span>
            <span className="text-[12px] font-bold text-[#15803D]">Trống</span>
          </>
        ) : isReserved ? (
          <>
            <span className="w-7 h-7 rounded-full bg-[#FEF3C7] flex items-center justify-center">
              <Clock className="w-4 h-4 text-[#B45309]" />
            </span>
            <span className="text-[12px] font-bold text-[#B45309]">
              {slot.activeSession ? 'Chờ vào ô' : 'Giữ chỗ'}
            </span>
          </>
        ) : (
          <>
            <span className="w-7 h-7 rounded-full bg-[#E2E8F0] flex items-center justify-center">
              <Wrench className="w-4 h-4 text-[#475569]" />
            </span>
            <span className="text-[12px] font-bold text-[#475569]">Bảo trì</span>
          </>
        )}
      </div>

      {/* Footer: plate/barrier status (che biển số khách khác khi hideOtherPlates = true) */}
      <div className="w-full text-center truncate">
        {hideOtherPlates ? (
          isOccupied ? (
            isOwnSession ? (
              <span className="text-[10.5px] font-semibold text-[#18202C]">
                Xe bạn · <span className="font-mono-code font-bold">{sessionPlate}</span>
              </span>
            ) : (
              <span className="text-[10.5px] font-semibold text-[#6B7280]">Đang đỗ · Gờ: Hạ</span>
            )
          ) : isReserved ? (
            isOwnReservation || isOwnSession ? (
              <span className="text-[10.5px] font-semibold text-[#B45309]">
                Xe bạn · <span className="font-mono-code font-bold">{resvPlate || sessionPlate}</span>
              </span>
            ) : (
              <span className="text-[10.5px] font-semibold text-[#B45309]">
                {slot.activeSession ? 'Chờ vào ô · Gờ: Hạ' : 'Giữ 15p · Gờ: Nâng'}
              </span>
            )
          ) : (
            <span
              className={`text-[10.5px] font-semibold ${
                isAvailable ? 'text-[#15803D]' : 'text-[#64748B]'
              }`}
            >
              {barrierLabel}
            </span>
          )
        ) : isOccupied && slot.activeSession ? (
          <span className="text-[10.5px] font-semibold text-[#B91C1C]">
            <span className="font-mono-code font-bold">{slot.activeSession.BienSoXeThucTe}</span> · Gờ: Hạ
          </span>
        ) : isReserved && slot.activeSession ? (
          <span className="text-[10.5px] font-semibold text-[#B45309]">
            <span className="font-mono-code font-bold">{slot.activeSession.BienSoXeThucTe}</span> · Gờ: Hạ
          </span>
        ) : (
          <span
            className={`text-[10.5px] font-semibold ${
              isAvailable
                ? 'text-[#15803D]'
                : isReserved
                  ? 'text-[#B45309]'
                  : 'text-[#64748B]'
            }`}
          >
            {barrierLabel}
          </span>
        )}
      </div>
    </button>
  );
}

/** Deterministic authentic 21x21 VietQR SVG with 3 real 7x7 finder patterns + yellow P emblem */
export function VietQrMatrix({
  seedText = 'SMARKING-2026',
  size = 210,
}: {
  seedText?: string;
  size?: number;
}) {
  const cells = useMemo(() => {
    const N = 21;
    const grid: number[][] = Array.from({ length: N }, () => Array(N).fill(0));
    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const edge = r === 0 || r === 6 || c === 0 || c === 6;
          const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = edge || inner ? 1 : 0;
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, N - 7);
    drawFinder(N - 7, 0);
    for (let i = 8; i <= N - 9; i++) {
      grid[6][i] = i % 2 === 0 ? 1 : 0;
      grid[i][6] = i % 2 === 0 ? 1 : 0;
    }

    let seed = 20261128;
    for (let i = 0; i < seedText.length; i++) {
      seed = (seed * 31 + seedText.charCodeAt(i)) >>> 0;
    }
    const nextBit = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed >>> 24) & 1;
    };

    const inFinder = (r: number, c: number) =>
      (r < 8 && c < 8) || (r < 8 && c >= N - 8) || (r >= N - 8 && c < 8);
    const inCenter = (r: number, c: number) => r >= 8 && r <= 12 && c >= 8 && c <= 12;

    const rects: Array<{ x: number; y: number }> = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!inFinder(r, c) && r !== 6 && c !== 6 && !inCenter(r, c)) {
          grid[r][c] = nextBit();
        }
        if (grid[r][c]) rects.push({ x: 12 + c * 8, y: 12 + r * 8 });
      }
    }
    return rects;
  }, [seedText]);

  const vb = 21 * 8 + 24;
  const cx = vb / 2;
  const cy = vb / 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${vb} ${vb}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="select-none"
    >
      <rect width={vb} height={vb} rx="12" fill="#FFFFFF" />
      {cells.map((c, idx) => (
        <rect key={idx} x={c.x} y={c.y} width="8" height="8" rx="1.4" fill="#111827" />
      ))}
      <rect x={cx - 18} y={cy - 18} width="36" height="36" rx="9" fill="#FFFFFF" />
      <rect x={cx - 14} y={cy - 14} width="28" height="28" rx="7" fill="#FBD449" />
      <text
        x={cx}
        y={cy + 6}
        textAnchor="middle"
        fill="#111827"
        fontSize="17"
        fontWeight="800"
        fontFamily="Plus Jakarta Sans, sans-serif"
      >
        P
      </text>
    </svg>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  dotColor = '#22C55E',
  subColor = 'text-[#15803D]',
}: {
  label: string;
  value: string;
  sub: string;
  dotColor?: string;
  subColor?: string;
}) {
  return (
    <div className="card-soft rounded-[18px] p-4 flex flex-col justify-between min-h-[106px]">
      <div className="flex items-center gap-2 text-[12.5px] font-medium text-[#6B7280]">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dotColor }} />
        <span className="truncate">{label}</span>
      </div>
      <div className="text-[28px] font-extrabold text-[#000000] tracking-tight leading-tight tabular-nums my-1">
        {value}
      </div>
      <div className={`text-[12px] font-semibold truncate ${subColor}`}>{sub}</div>
    </div>
  );
}

