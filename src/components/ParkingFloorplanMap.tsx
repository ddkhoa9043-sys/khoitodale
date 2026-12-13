import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpLeft,
  Clock,
  Compass,
  LogIn,
  LogOut,
  Maximize2,
  Navigation,
  Wrench,
  Zap,
} from 'lucide-react';
import type { SlotItem } from '../hooks/useSmarkingLive';
import { slotTypeLabel } from '../lib/api';

export type FloorId = 'B1' | 'B2';
export type FloorplanMode = 'customer' | 'staff';
export type RouteDirection = 'entry' | 'exit';

export interface FloorplanBayPlacement {
  slot: SlotItem;
  row: 0 | 1 | 2 | 3;
  col: 0 | 1 | 2 | 3 | 4;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  mouthY: number;
  aisleY: number;
  aisleName: string;
}

export interface WayfindingGuide {
  title: string;
  steps: string[];
  distanceMeters: number;
  elevatorHint: string;
  direction: RouteDirection;
}

const VB_W = 1000;
const VB_H = 652;
const SLOT_W = 118;
const SLOT_H = 88;
const COL_XS = [116, 248, 380, 512, 644] as const;
const ROW_YS = [60, 222, 336, 498] as const;
const TOP_AISLE_Y = 185;
const BOT_AISLE_Y = 461;
const LEFT_SPINE_X = 63;
const RIGHT_SPINE_X = 815;

function parseBayOrder(maODo: string): { zone: string; num: number } {
  const m = maODo.match(/^[A-Z0-9]+-([A-Z]+)(\d+)$/i);
  if (!m) return { zone: maODo, num: 999 };
  return { zone: m[1].toUpperCase(), num: Number(m[2]) };
}

function getEffectiveStatus(slot: SlotItem): SlotItem['TrangThaiODo'] {
  if (slot.TrangThaiODo === 'BAO_TRI' || slot.ChoPhepCapPhat === 0) return 'BAO_TRI';
  return slot.TrangThaiODo;
}

export function layoutFloorSlots(floor: FloorId, slots: SlotItem[]): FloorplanBayPlacement[] {
  const floorSlots = slots
    .filter((s) => s.Tang === floor)
    .slice()
    .sort((a, b) => {
      const pa = parseBayOrder(a.MaODo);
      const pb = parseBayOrder(b.MaODo);
      if (pa.zone !== pb.zone) return pa.zone.localeCompare(pb.zone);
      return pa.num - pb.num;
    });

  return floorSlots.slice(0, 20).map((slot, idx) => {
    const row = Math.floor(idx / 5) as 0 | 1 | 2 | 3;
    const col = (idx % 5) as 0 | 1 | 2 | 3 | 4;
    const x = COL_XS[col];
    const y = ROW_YS[row];
    const cx = x + SLOT_W / 2;
    const cy = y + SLOT_H / 2;
    const isTopAisle = row === 0 || row === 1;
    const aisleY = isTopAisle ? TOP_AISLE_Y : BOT_AISLE_Y;
    const mouthY = row === 0 ? y + SLOT_H : row === 1 ? y : row === 2 ? y + SLOT_H : y;
    const aisleName =
      floor === 'B1'
        ? isTopAisle
          ? 'Làn Khu A (Bắc)'
          : 'Làn Khu B (Nam)'
        : isTopAisle
          ? 'Làn Khu A–B (Bắc)'
          : 'Làn Khu C–D (Nam)';

    return {
      slot,
      row,
      col,
      x,
      y,
      w: SLOT_W,
      h: SLOT_H,
      cx,
      cy,
      mouthY,
      aisleY,
      aisleName,
    };
  });
}

function roundedOrthogonalPath(points: Array<[number, number]>, radius = 14): string {
  if (points.length < 2) return '';
  const clean: Array<[number, number]> = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = clean[clean.length - 1];
    if (Math.hypot(points[i][0] - prev[0], points[i][1] - prev[1]) > 1) {
      clean.push(points[i]);
    }
  }
  if (clean.length < 2) return '';
  let d = `M ${clean[0][0]} ${clean[0][1]}`;
  for (let i = 1; i < clean.length - 1; i++) {
    const [x0, y0] = clean[i - 1];
    const [x1, y1] = clean[i];
    const [x2, y2] = clean[i + 1];
    const d1 = Math.hypot(x1 - x0, y1 - y0);
    const d2 = Math.hypot(x2 - x1, y2 - y1);
    const r = Math.min(radius, d1 / 2, d2 / 2);
    const p1x = x1 - ((x1 - x0) / d1) * r;
    const p1y = y1 - ((y1 - y0) / d1) * r;
    const p2x = x1 + ((x2 - x1) / d2) * r;
    const p2y = y1 + ((y2 - y1) / d2) * r;
    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${x1} ${y1} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }
  const last = clean[clean.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

export function buildWayfinding(
  floor: FloorId,
  bay: FloorplanBayPlacement,
  direction: RouteDirection
): { pathD: string; start: [number, number]; end: [number, number]; guide: WayfindingGuide } {
  const isTopAisle = bay.row === 0 || bay.row === 1;
  const baySideFromLeft = bay.row === 0 || bay.row === 2 ? 'bên trái' : 'bên phải';
  const baySideFromRight = bay.row === 0 || bay.row === 2 ? 'bên phải' : 'bên trái';
  const elevDist = Math.max(8, Math.round((4 - bay.col) * 7 + (isTopAisle ? 8 : 24)));

  if (direction === 'entry') {
    if (floor === 'B1') {
      const start: [number, number] = [LEFT_SPINE_X, 38];
      const end: [number, number] = [bay.cx, bay.mouthY];
      const pts: Array<[number, number]> = [
        start,
        [LEFT_SPINE_X, bay.aisleY],
        [bay.cx, bay.aisleY],
        end,
      ];
      const straightM = Math.round(10 + bay.col * 7);
      const spineM = isTopAisle ? 12 : 30;
      const dist = straightM + spineM;
      return {
        pathD: roundedOrthogonalPath(pts),
        start,
        end,
        guide: {
          title: `Đường từ Cổng vào Làn 1 → Ô ${bay.slot.MaODo}`,
          steps: [
            'Qua Barie Cổng vào Làn 1 (Camera LPR tự nhận biển số)',
            isTopAisle
              ? `Đi thẳng ${spineM}m rồi rẽ trái vào ${bay.aisleName}`
              : `Chạy dọc trục chính ${spineM}m rồi rẽ trái vào ${bay.aisleName}`,
            `Tiếp tục ${straightM}m → Ô ${bay.slot.MaODo} nằm ${baySideFromLeft}`,
          ],
          distanceMeters: dist,
          elevatorHint: `Cách Sảnh Thang máy T1 & Kiosk #01 khoảng ${elevDist}m`,
          direction,
        },
      };
    }

    // Floor B2: enter via Ramp from B1 at top-right (RIGHT_SPINE_X, 38)
    const start: [number, number] = [RIGHT_SPINE_X, 38];
    const end: [number, number] = [bay.cx, bay.mouthY];
    const pts: Array<[number, number]> = [
      start,
      [RIGHT_SPINE_X, bay.aisleY],
      [bay.cx, bay.aisleY],
      end,
    ];
    const straightM = Math.round(10 + (4 - bay.col) * 7);
    const spineM = isTopAisle ? 14 : 32;
    const dist = straightM + spineM;
    return {
      pathD: roundedOrthogonalPath(pts),
      start,
      end,
      guide: {
        title: `Đường từ Dốc B1 → Ô ${bay.slot.MaODo}`,
        steps: [
          'Từ Cổng vào B1 đi hết trục phải xuống Ram dốc Tầng B2',
          isTopAisle
            ? `Cuối dốc rẽ phải vào ${bay.aisleName}`
            : `Chạy dọc trục phải ${spineM}m rồi rẽ phải vào ${bay.aisleName}`,
          `Đi tiếp ${straightM}m → Ô ${bay.slot.MaODo} nằm ${baySideFromRight}`,
        ],
        distanceMeters: dist,
        elevatorHint: `Cách Sảnh Thang máy T2 & Kiosk #02 khoảng ${elevDist}m`,
        direction,
      },
    };
  }

  // direction === 'exit': from bay mouth -> aisle -> left spine -> bottom-left exit/ramp
  const start: [number, number] = [bay.cx, bay.mouthY];
  const end: [number, number] = [LEFT_SPINE_X, 616];
  const pts: Array<[number, number]> = [
    start,
    [bay.cx, bay.aisleY],
    [LEFT_SPINE_X, bay.aisleY],
    end,
  ];
  const straightM = Math.round(10 + bay.col * 7);
  const exitSpineM = isTopAisle ? 32 : 14;
  return {
    pathD: roundedOrthogonalPath(pts),
    start,
    end,
    guide: {
      title:
        floor === 'B1'
          ? `Đường từ Ô ${bay.slot.MaODo} → Cổng ra Làn 1 / 2`
          : `Đường từ Ô ${bay.slot.MaODo} → Dốc lên Cổng ra B1`,
      steps: [
        `Lùi xe ra ${bay.aisleName} và hướng về phía trục trái`,
        `Chạy thẳng ${straightM}m tới ngã rẽ trục thoát xe`,
        floor === 'B1'
          ? `Rẽ trái ${exitSpineM}m ra Cổng ra Làn 1 (tự động) hoặc Làn 2 (thu ngân)`
          : `Rẽ trái ${exitSpineM}m lên Dốc B1 để ra Cổng ra Làn 1 / Làn 2`,
      ],
      distanceMeters: straightM + exitSpineM,
      elevatorHint:
        floor === 'B1'
          ? 'Thanh toán xong trước khi ra để đi Làn 1 Tự động (hiệu lực 15 phút)'
          : 'Có thể thanh toán nhanh tại Kiosk #02 ngay sảnh thang máy trước khi lấy xe',
      direction,
    },
  };
}

export function getSlotDirectionsSummary(
  slot: SlotItem,
  allSlots: SlotItem[],
  direction: RouteDirection = 'entry'
): WayfindingGuide | null {
  const floor: FloorId = slot.Tang === 'B2' ? 'B2' : 'B1';
  const placements = layoutFloorSlots(floor, allSlots);
  const bay = placements.find((p) => p.slot.MaODo === slot.MaODo);
  if (!bay) return null;
  return buildWayfinding(floor, bay, direction).guide;
}

export function ParkingFloorplanMap({
  floor,
  slots,
  selectedSlotId,
  onSelectSlot,
  onChangeFloor,
  mode = 'customer',
  ownPlates = [],
  highlightedSlotIds,
  over10MinSlotIds,
  routeDirection: controlledDirection,
  onChangeRouteDirection,
  compact = false,
}: {
  floor: FloorId;
  slots: SlotItem[];
  selectedSlotId: string | null;
  onSelectSlot: (slot: SlotItem) => void;
  onChangeFloor?: (next: FloorId) => void;
  mode?: FloorplanMode;
  ownPlates?: string[];
  /** Nếu truyền, các ô KHÔNG nằm trong tập này sẽ mờ nhẹ (opacity) thay vì bị xóa khỏi mặt bằng kiến trúc */
  highlightedSlotIds?: Set<string> | null;
  /** Các ô có xe qua cổng >10p chưa vào ô (Staff mode) */
  over10MinSlotIds?: Set<string>;
  routeDirection?: RouteDirection;
  onChangeRouteDirection?: (dir: RouteDirection) => void;
  compact?: boolean;
}) {
  const [internalDir, setInternalDir] = useState<RouteDirection>('entry');
  const routeDirection = controlledDirection ?? internalDir;
  const setRouteDirection = onChangeRouteDirection ?? setInternalDir;

  const normalizedOwn = useMemo(
    () => new Set(ownPlates.map((p) => p.trim().toUpperCase()).filter(Boolean)),
    [ownPlates]
  );

  const placements = useMemo(() => layoutFloorSlots(floor, slots), [floor, slots]);

  const selectedBay = useMemo(
    () => placements.find((p) => p.slot.MaODo === selectedSlotId) ?? null,
    [placements, selectedSlotId]
  );

  const wayfinding = useMemo(() => {
    if (!selectedBay) return null;
    return buildWayfinding(floor, selectedBay, routeDirection);
  }, [floor, selectedBay, routeDirection]);

  const showFilterDim = Boolean(highlightedSlotIds);

  return (
    <div className="space-y-3">
      {/* Thanh chú thích + nút đổi tuyến đường vào/ra */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-white px-3.5 py-2.5 text-[12px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[#374151]">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-3.5 w-3.5 rounded-[4px] border border-[#16A34A] bg-[#DCFCE7]" />
            Trống
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-3.5 w-3.5 rounded-[4px] border border-dashed border-[#D97706] bg-[#FEF3C7]" />
            Giữ chỗ
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-3.5 w-3.5 rounded-[4px] border border-[#334155] bg-[#1E293B]" />
            Đang đỗ
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="hatch-maintenance h-3.5 w-3.5 rounded-[4px] border border-dashed border-[#94A3B8]" />
            Bảo trì
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#111827]">
            <span className="h-3.5 w-3.5 rounded-[4px] border-2 border-[#18202C] bg-[#FBD449]" />
            Đang chọn
          </span>
          <span className="hidden items-center gap-1 text-[#0284C7] sm:inline-flex">
            <Zap className="h-3.5 w-3.5" />
            Sạc EV
          </span>
          <span className="hidden items-center gap-1 text-[#4B5563] sm:inline-flex">
            <Maximize2 className="h-3 w-3" />
            Ô rộng
          </span>
        </div>

        {selectedBay && (
          <div className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[#F5F6F8] p-0.5 text-[11.5px] font-semibold">
            <button
              type="button"
              onClick={() => setRouteDirection('entry')}
              className={`btn-press flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${
                routeDirection === 'entry'
                  ? 'bg-[#18202C] text-[#FBD449]'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <LogIn className="h-3 w-3" />
              <span>Đường vào ô</span>
            </button>
            <button
              type="button"
              onClick={() => setRouteDirection('exit')}
              className={`btn-press flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${
                routeDirection === 'exit'
                  ? 'bg-[#18202C] text-[#FBD449]'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <LogOut className="h-3 w-3" />
              <span>Đường ra cổng</span>
            </button>
          </div>
        )}
      </div>

      {/* Khung bản vẽ kiến trúc tầng hầm */}
      <div className="overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_6px_24px_-8px_rgba(17,24,39,0.10)]">
        {/* Thanh đầu bản vẽ kiểu bảng chỉ dẫn hầm xe */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#18202C] px-4 py-2.5 text-white">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-md bg-[#FBD449] px-2 font-mono-code text-[11.5px] font-bold text-[#111827]">
              TẦNG {floor}
            </span>
            <span className="text-[12.5px] font-semibold text-white/90">
              {floor === 'B1'
                ? 'Hầm B1 · Khu A (Gần thang máy) & Khu B (Xe điện EV)'
                : 'Hầm B2 · Khu A, B, C & D (Liên thông dốc B1)'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11.5px] text-white/70">
            <Compass className="h-3.5 w-3.5 text-[#FBD449]" />
            <span>Bấm vào bất kỳ ô nào để xem đường đi &amp; chi tiết</span>
          </div>
        </div>

        {/* Sân khấu bản đồ tỉ lệ cố định 1000×652 (cuộn ngang mượt khi khung nhỏ < 640px) */}
        <div className="thin-scroll overflow-x-auto bg-[#F1F5F9] p-2.5 sm:p-4">
          <div
            className={`relative mx-auto w-full ${compact ? 'min-w-[600px]' : 'min-w-[680px]'} max-w-[1000px] select-none`}
            style={{ aspectRatio: `${VB_W} / ${VB_H}` }}
          >
            {/* LỚP 1: SVG KIẾN TRÚC TẦNG HẦM, LÀN XE, VẠCH KẺ, CỘT TRỤ */}
            <svg
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              <defs>
                <pattern
                  id={`asphalt-grid-${floor}`}
                  width="24"
                  height="24"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 24 0 L 0 0 0 24"
                    fill="none"
                    stroke="#CBD5E1"
                    strokeOpacity="0.35"
                    strokeWidth="0.7"
                  />
                </pattern>
                <pattern
                  id={`zebra-${floor}`}
                  width="8"
                  height="8"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="8" height="4" fill="#FFFFFF" fillOpacity="0.85" />
                </pattern>
              </defs>

              {/* Sàn bê tông tổng thể tầng hầm */}
              <rect
                x="6"
                y="6"
                width={VB_W - 12}
                height={VB_H - 12}
                rx="18"
                fill="#F8FAFC"
                stroke="#94A3B8"
                strokeWidth="2.5"
              />
              <rect
                x="10"
                y="10"
                width={VB_W - 20}
                height={VB_H - 20}
                rx="15"
                fill={`url(#asphalt-grid-${floor})`}
              />

              {/* Hệ thống làn đường nhựa xám liên thông */}
              {/* Trục dọc bên trái (Nối Cổng vào <-> Làn trên <-> Làn dưới <-> Cổng ra) */}
              <rect x="24" y="42" width="78" height="568" rx="14" fill="#DCE3EC" />
              {/* Trục dọc bên phải (Nối Làn trên <-> Làn dưới <-> Dốc B2, tách biệt hoàn toàn sảnh thang máy) */}
              <rect x="776" y="42" width="78" height="568" rx="14" fill="#DCE3EC" />
              {/* Làn ngang trên (giữa Hàng 1 & Hàng 2) */}
              <rect x="24" y="154" width="830" height="62" rx="10" fill="#DCE3EC" />
              {/* Làn ngang dưới (giữa Hàng 3 & Hàng 4) */}
              <rect x="24" y="430" width="830" height="62" rx="10" fill="#DCE3EC" />

              {/* Vạch phân làn nét đứt giữa đường */}
              {/* Trục dọc trái */}
              <line
                x1={LEFT_SPINE_X}
                y1="62"
                x2={LEFT_SPINE_X}
                y2="590"
                stroke="#94A3B8"
                strokeWidth="2"
                strokeDasharray="10 8"
              />
              {/* Trục dọc phải */}
              <line
                x1={RIGHT_SPINE_X}
                y1="62"
                x2={RIGHT_SPINE_X}
                y2="590"
                stroke="#94A3B8"
                strokeWidth="2"
                strokeDasharray="10 8"
              />
              {/* Làn ngang trên */}
              <line
                x1="102"
                y1={TOP_AISLE_Y}
                x2="776"
                y2={TOP_AISLE_Y}
                stroke="#94A3B8"
                strokeWidth="2"
                strokeDasharray="12 10"
              />
              {/* Làn ngang dưới */}
              <line
                x1="102"
                y1={BOT_AISLE_Y}
                x2="776"
                y2={BOT_AISLE_Y}
                stroke="#94A3B8"
                strokeWidth="2"
                strokeDasharray="12 10"
              />

              {/* Vạch qua đường cho người đi bộ nối sang Sảnh Thang máy & Kiosk (bên phải trục đường) */}
              <rect x="832" y="158" width="22" height="54" rx="2" fill={`url(#zebra-${floor})`} />
              <rect x="832" y="434" width="22" height="54" rx="2" fill={`url(#zebra-${floor})`} />

              {/* Mũi tên chỉ hướng lưu thông in trên mặt đường */}
              {/* Trục trái hướng xuống */}
              {[112, 315, 540].map((ay) => (
                <path
                  key={`ld-${ay}`}
                  d={`M ${LEFT_SPINE_X - 7} ${ay - 6} L ${LEFT_SPINE_X} ${ay + 6} L ${LEFT_SPINE_X + 7} ${ay - 6}`}
                  fill="none"
                  stroke="#64748B"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {/* Làn ngang trên: B1 hướng phải ->, B2 hướng trái <- */}
              {[196, 390, 588].map((ax) =>
                floor === 'B1' ? (
                  <path
                    key={`ta-${ax}`}
                    d={`M ${ax - 6} ${TOP_AISLE_Y - 7} L ${ax + 6} ${TOP_AISLE_Y} L ${ax - 6} ${TOP_AISLE_Y + 7}`}
                    fill="none"
                    stroke="#64748B"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : (
                  <path
                    key={`ta-${ax}`}
                    d={`M ${ax + 6} ${TOP_AISLE_Y - 7} L ${ax - 6} ${TOP_AISLE_Y} L ${ax + 6} ${TOP_AISLE_Y + 7}`}
                    fill="none"
                    stroke="#64748B"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )
              )}
              {/* Làn ngang dưới: hướng trái <- về phía Cổng ra */}
              {[196, 390, 588].map((ax) => (
                <path
                  key={`ba-${ax}`}
                  d={`M ${ax + 6} ${BOT_AISLE_Y - 7} L ${ax - 6} ${BOT_AISLE_Y} L ${ax + 6} ${BOT_AISLE_Y + 7}`}
                  fill="none"
                  stroke="#64748B"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {/* Trục phải: lưu thông xuống dốc B2 hoặc từ dốc B1 phân làn */}
              {[112, 315, 540].map((ay) => (
                <path
                  key={`rd-${ay}`}
                  d={`M ${RIGHT_SPINE_X - 7} ${ay - 6} L ${RIGHT_SPINE_X} ${ay + 6} L ${RIGHT_SPINE_X + 7} ${ay - 6}`}
                  fill="none"
                  stroke="#64748B"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}

              {/* Nhãn làn đường trên mặt đường */}
              <g fontFamily="JetBrains Mono, monospace" fontSize="10.5" fontWeight="700" fill="#475569">
                <rect x="402" y="175" width="176" height="20" rx="6" fill="#F8FAFC" fillOpacity="0.92" />
                <text x="490" y="189" textAnchor="middle">
                  {floor === 'B1' ? 'LÀN KHU A · HAI CHIỀU' : 'LÀN KHU A–B · HAI CHIỀU'}
                </text>
                <rect x="402" y="451" width="176" height="20" rx="6" fill="#F8FAFC" fillOpacity="0.92" />
                <text x="490" y="465" textAnchor="middle">
                  {floor === 'B1' ? 'LÀN KHU B · HƯỚNG RA' : 'LÀN KHU C–D · HƯỚNG RA'}
                </text>
              </g>

              {/* Dải phân cách bê tông + Cột kết cấu giữa Hàng 2 & Hàng 3 */}
              <rect x="112" y="316" width="654" height="14" rx="4" fill="#CBD5E1" />
              {[112, 238, 370, 502, 634, 752].map((px, i) => (
                <g key={`pillar-${i}`}>
                  <rect
                    x={px}
                    y="314"
                    width="14"
                    height="18"
                    rx="3"
                    fill="#334155"
                    stroke="#0F172A"
                    strokeWidth="1"
                  />
                </g>
              ))}
              {/* Vách ngăn tường + cột trên & dưới */}
              {[112, 370, 634, 752].map((px, i) => (
                <React.Fragment key={`wallcol-${i}`}>
                  <rect x={px} y="46" width="12" height="10" rx="2" fill="#475569" />
                  <rect x={px} y="592" width="12" height="10" rx="2" fill="#475569" />
                </React.Fragment>
              ))}

              {/* Nhãn tên Khu vực in chìm trên dải phân cách */}
              <g fontFamily="Plus Jakarta Sans, sans-serif" fontSize="10" fontWeight="700">
                <rect x="260" y="32" width="176" height="20" rx="6" fill="#18202C" />
                <text x="348" y="45" textAnchor="middle" fill="#FBD449">
                  {floor === 'B1' ? 'KHU A · GẦN THANG MÁY' : 'KHU A & B · GẦN THANG'}
                </text>
                <rect x="260" y="596" width="204" height="20" rx="6" fill="#18202C" />
                <text x="362" y="609" textAnchor="middle" fill="#FBD449">
                  {floor === 'B1' ? 'KHU B · XE ĐIỆN EV & RỘNG' : 'KHU C & D · BẢO TRÌ KHU D'}
                </text>
              </g>

              {/* Sảnh bộ hành + Thang máy + Kiosk đặt hẳn bên ngoài làn xe (x = 868..986) */}
              <g>
                <rect
                  x="868"
                  y="144"
                  width="116"
                  height="360"
                  rx="14"
                  fill="#EEF2F6"
                  stroke="#CBD5E1"
                  strokeWidth="1.5"
                />
                <rect
                  x="876"
                  y="164"
                  width="100"
                  height="152"
                  rx="12"
                  fill="#18202C"
                  stroke="#FBD449"
                  strokeWidth="2"
                />
                <rect x="884" y="176" width="84" height="24" rx="6" fill="#FBD449" />
                <text
                  x="926"
                  y="192"
                  textAnchor="middle"
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="10.5"
                  fontWeight="800"
                  fill="#111827"
                >
                  THANG MÁY {floor === 'B1' ? 'T1' : 'T2'}
                </text>
                <text
                  x="926"
                  y="218"
                  textAnchor="middle"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize="10"
                  fontWeight="600"
                  fill="#E2E8F0"
                >
                  Lên sảnh TTTM
                </text>
                <line x1="888" y1="232" x2="964" y2="232" stroke="#FFFFFF" strokeOpacity="0.16" />
                <rect x="884" y="244" width="84" height="40" rx="8" fill="#212936" stroke="#334155" />
                <text
                  x="926"
                  y="261"
                  textAnchor="middle"
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="10.5"
                  fontWeight="700"
                  fill="#FBD449"
                >
                  KIOSK #{floor === 'B1' ? '01' : '02'}
                </text>
                <text
                  x="926"
                  y="275"
                  textAnchor="middle"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize="9"
                  fill="#94A3B8"
                >
                  Thanh toán QR
                </text>
                <text
                  x="926"
                  y="304"
                  textAnchor="middle"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize="9"
                  fontWeight="600"
                  fill="#CBD5E1"
                >
                  Thang bộ thoát hiểm
                </text>

                {/* Lối đi bộ hành an toàn nối 2 vạch zebra */}
                <rect x="876" y="336" width="100" height="150" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeDasharray="5 4" />
                <text
                  x="926"
                  y="394"
                  textAnchor="middle"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize="10"
                  fontWeight="700"
                  fill="#334155"
                >
                  LỐI ĐI BỘ
                </text>
                <text
                  x="926"
                  y="412"
                  textAnchor="middle"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize="9.5"
                  fill="#64748B"
                >
                  An toàn tách làn
                </text>
                <text
                  x="926"
                  y="428"
                  textAnchor="middle"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize="9.5"
                  fill="#64748B"
                >
                  vào sảnh TTTM
                </text>
              </g>
            </svg>

            {/* LỚP 2: CÁC NÚT CỔNG VÀO / CỔNG RA / RAM DỐC TƯƠNG TÁC */}
            {/* Góc Trên-Trái: Cổng vào B1 hoặc Lối vào trục B2 */}
            {floor === 'B1' ? (
              <div
                className="absolute z-10 flex items-center gap-1.5 rounded-xl border-2 border-[#18202C] bg-[#FBD449] px-2.5 py-1.5 shadow-sm"
                style={{ left: '1.8%', top: '1.6%' }}
              >
                <LogIn className="h-3.5 w-3.5 shrink-0 text-[#111827]" />
                <div className="leading-tight">
                  <div className="font-mono-code text-[10.5px] font-extrabold text-[#111827]">
                    CỔNG VÀO LÀN 1
                  </div>
                  <div className="text-[9px] font-semibold text-[#18202C]/80">Barie + LPR</div>
                </div>
              </div>
            ) : (
              <div
                className="absolute z-10 flex items-center gap-1.5 rounded-xl border border-[#94A3B8] bg-white px-2.5 py-1.5 shadow-xs"
                style={{ left: '1.8%', top: '1.8%' }}
              >
                <Navigation className="h-3.5 w-3.5 shrink-0 text-[#475569]" />
                <div className="leading-tight">
                  <div className="font-mono-code text-[10px] font-bold text-[#334155]">
                    TRỤC LƯU THÔNG TRÁI
                  </div>
                  <div className="text-[9px] text-[#64748B]">Dẫn về dốc lên B1</div>
                </div>
              </div>
            )}

            {/* Góc Trên-Phải: Dốc từ B1 (ở tầng B2) hoặc Camera lối thang máy (ở B1) */}
            {floor === 'B2' ? (
              <button
                type="button"
                onClick={() => onChangeFloor?.('B1')}
                className="btn-press absolute z-10 flex cursor-pointer items-center gap-1.5 rounded-xl border-2 border-[#18202C] bg-[#FBD449] px-2.5 py-1.5 text-left shadow-sm hover:bg-[#F0C429]"
                style={{ right: '1.8%', top: '1.6%' }}
              >
                <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-[#111827]" />
                <div className="leading-tight">
                  <div className="font-mono-code text-[10.5px] font-extrabold text-[#111827]">
                    DỐC TỪ TẦNG B1
                  </div>
                  <div className="text-[9px] font-semibold text-[#18202C]/80">Bấm lên B1</div>
                </div>
              </button>
            ) : (
              <div
                className="absolute z-10 flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white/95 px-2.5 py-1.5 shadow-xs"
                style={{ right: '1.8%', top: '1.8%' }}
              >
                <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                <div className="leading-tight">
                  <div className="font-mono-code text-[10px] font-bold text-[#18202C]">
                    LỐI BỘ HÀNH TTTM
                  </div>
                  <div className="text-[9px] text-[#64748B]">Sảnh Thang máy T1</div>
                </div>
              </div>
            )}

            {/* Góc Dưới-Trái: Cổng ra (B1) hoặc Dốc lên Cổng ra B1 (B2) */}
            {floor === 'B1' ? (
              <div
                className="absolute z-10 flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#18202C] px-2.5 py-1.5 text-white shadow-sm"
                style={{ left: '1.8%', bottom: '1.6%' }}
              >
                <LogOut className="h-3.5 w-3.5 shrink-0 text-[#FBD449]" />
                <div className="leading-tight">
                  <div className="font-mono-code text-[10.5px] font-bold text-[#FBD449]">
                    CỔNG RA · LÀN 1 / 2
                  </div>
                  <div className="text-[9px] text-white/70">Làn 1 Tự động · Làn 2 Quầy</div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onChangeFloor?.('B1')}
                className="btn-press absolute z-10 flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FBD449]/40 bg-[#18202C] px-2.5 py-1.5 text-left text-white shadow-sm hover:bg-[#212936]"
                style={{ left: '1.8%', bottom: '1.6%' }}
              >
                <ArrowUpLeft className="h-3.5 w-3.5 shrink-0 text-[#FBD449]" />
                <div className="leading-tight">
                  <div className="font-mono-code text-[10.5px] font-bold text-[#FBD449]">
                    DỐC LÊN CỔNG RA B1
                  </div>
                  <div className="text-[9px] text-white/75">Bấm xem Tầng B1</div>
                </div>
              </button>
            )}

            {/* Góc Dưới-Phải: Dốc xuống Tầng B2 (trên B1) */}
            {floor === 'B1' ? (
              <button
                type="button"
                onClick={() => onChangeFloor?.('B2')}
                className="btn-press absolute z-10 flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FBD449]/40 bg-[#18202C] px-2.5 py-1.5 text-left text-white shadow-sm hover:bg-[#212936]"
                style={{ right: '1.8%', bottom: '1.6%' }}
              >
                <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-[#FBD449]" />
                <div className="leading-tight">
                  <div className="font-mono-code text-[10.5px] font-bold text-[#FBD449]">
                    DỐC XUỐNG TẦNG B2
                  </div>
                  <div className="text-[9px] text-white/75">Bấm xem Tầng B2</div>
                </div>
              </button>
            ) : (
              <div
                className="absolute z-10 flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white/95 px-2.5 py-1.5 shadow-xs"
                style={{ right: '1.8%', bottom: '1.8%' }}
              >
                <Wrench className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                <div className="leading-tight">
                  <div className="font-mono-code text-[10px] font-bold text-[#334155]">
                    PHÒNG KỸ THUẬT B2
                  </div>
                  <div className="text-[9px] text-[#64748B]">Gần Khu D</div>
                </div>
              </div>
            )}

            {/* LỚP 3: 20 Ô ĐỖ TƯƠNG TÁC NẰM ĐÚNG TỌA ĐỘ MẶT BẰNG */}
            {placements.map((bay) => {
              const { slot } = bay;
              const status = getEffectiveStatus(slot);
              const isSelected = selectedSlotId === slot.MaODo;
              const isDimmed = showFilterDim && !highlightedSlotIds?.has(slot.MaODo) && !isSelected;
              const isOver10 = Boolean(over10MinSlotIds?.has(slot.MaODo));

              const sessionPlate = slot.activeSession?.BienSoXeThucTe ?? '';
              const resvPlate = slot.activeReservation?.BienSoXe ?? '';
              const isOwn =
                mode === 'customer' &&
                ((Boolean(sessionPlate) && normalizedOwn.has(sessionPlate.trim().toUpperCase())) ||
                  (Boolean(resvPlate) && normalizedOwn.has(resvPlate.trim().toUpperCase())));

              const bayStyle = isSelected
                ? 'border-2 border-[#18202C] bg-[#FBD449] text-[#111827] ring-4 ring-[#FBD449]/45 shadow-md z-20 scale-[1.03]'
                : isOver10 && mode === 'staff'
                  ? 'border-2 border-[#DC2626] bg-[#FEF2F2] text-[#991B1B] z-10'
                  : isOwn
                    ? 'border-2 border-[#F59E0B] bg-[#FEF9E7] text-[#111827] shadow-xs z-10'
                    : status === 'TRONG'
                      ? 'border-[1.5px] border-[#22C55E] bg-[#F0FDF4] text-[#14532D] hover:bg-[#DCFCE7] hover:-translate-y-0.5'
                      : status === 'GIU_CHO'
                        ? 'border-[1.5px] border-dashed border-[#D97706] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7]'
                        : status === 'DANG_DO'
                          ? 'border-[1.5px] border-[#334155] bg-[#1E293B] text-white hover:bg-[#273549]'
                          : 'hatch-maintenance border-[1.5px] border-dashed border-[#94A3B8] text-[#475569] hover:border-[#64748B]';

              const shortCode = slot.MaODo.replace(`${floor}-`, '');

              return (
                <button
                  key={slot.MaODo}
                  type="button"
                  onClick={() => onSelectSlot(slot)}
                  aria-label={`Ô ${slot.MaODo} · ${slot.KhuVuc} · ${slotTypeLabel(slot.LoaiODo)} · ${status}`}
                  aria-pressed={isSelected}
                  style={{
                    left: `${(bay.x / VB_W) * 100}%`,
                    top: `${(bay.y / VB_H) * 100}%`,
                    width: `${(bay.w / VB_W) * 100}%`,
                    height: `${(bay.h / VB_H) * 100}%`,
                  }}
                  className={`absolute flex cursor-pointer flex-col justify-between rounded-xl px-2 py-1.5 text-left transition-all duration-150 ${bayStyle} ${
                    isDimmed ? 'opacity-25' : 'opacity-100'
                  }`}
                >
                  {/* Hàng trên: Mã ô + badge chủ xe / cảnh báo / chấm trạng thái */}
                  <div className="flex w-full items-center justify-between gap-1">
                    <span
                      className={`font-mono-code text-[11px] font-extrabold leading-none ${
                        status === 'DANG_DO' && !isSelected && !isOwn
                          ? 'text-white'
                          : 'text-[#111827]'
                      }`}
                    >
                      {shortCode}
                    </span>

                    <div className="flex items-center gap-1">
                      {isOwn && (
                        <span className="rounded bg-[#18202C] px-1 py-0.5 text-[8.5px] font-bold leading-none text-[#FBD449]">
                          XE BẠN
                        </span>
                      )}
                      {isOver10 && mode === 'staff' && (
                        <span className="rounded bg-[#DC2626] px-1 py-0.5 text-[8px] font-bold leading-none text-white">
                          &gt;10P
                        </span>
                      )}
                      {slot.LoaiODo === 'XE_DIEN_EV' && (
                        <Zap
                          className={`h-3 w-3 shrink-0 ${
                            isSelected
                              ? 'text-[#111827]'
                              : status === 'DANG_DO'
                                ? 'text-[#38BDF8]'
                                : 'text-[#0284C7]'
                          }`}
                        />
                      )}
                      {slot.LoaiODo === 'O_RONG' && (
                        <Maximize2
                          className={`h-2.5 w-2.5 shrink-0 ${
                            status === 'DANG_DO' && !isSelected ? 'text-white/70' : 'text-[#64748B]'
                          }`}
                        />
                      )}
                    </div>
                  </div>

                  {/* Giữa ô: Hình xe top-down / trạng thái */}
                  <div className="flex flex-1 items-center justify-center overflow-hidden">
                    {isSelected ? (
                      <div className="flex flex-col items-center">
                        <span className="whitespace-nowrap rounded-md bg-[#18202C] px-1.5 py-0.5 font-mono-code text-[9px] font-extrabold tracking-wide text-[#FBD449]">
                          {status === 'TRONG' ? 'ĐANG CHỌN' : slot.MaODo}
                        </span>
                      </div>
                    ) : status === 'DANG_DO' ? (
                      <img
                        src="/car-top-down.svg"
                        alt="Xe đang đỗ"
                        draggable={false}
                        className="pointer-events-none h-9 w-auto -rotate-90 object-contain opacity-95 drop-shadow-xs"
                      />
                    ) : status === 'TRONG' ? (
                      <span className="font-mono-code text-[10.5px] font-bold tracking-wider text-[#15803D]">
                        TRỐNG
                      </span>
                    ) : status === 'GIU_CHO' ? (
                      <div className="flex items-center gap-1 whitespace-nowrap text-[#B45309]">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span className="text-[9.5px] font-bold">
                          {slot.activeSession ? 'CHỜ VÀO' : 'GIỮ 15P'}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 whitespace-nowrap text-[#64748B]">
                        <Wrench className="h-3 w-3 shrink-0" />
                        <span className="text-[9.5px] font-bold">BẢO TRÌ</span>
                      </div>
                    )}
                  </div>

                  {/* Hàng dưới: Biển số đầy đủ (Staff hoặc xe của chính khách) / Loại ô / Trạng thái gờ */}
                  <div className="flex w-full items-center justify-between gap-1 text-[8.5px] font-semibold leading-none">
                    {mode === 'staff' ? (
                      <>
                        <span
                          title={
                            slot.activeSession?.BienSoXeThucTe ||
                            slot.activeReservation?.BienSoXe ||
                            slot.KhuVuc
                          }
                          className={`truncate font-mono-code tracking-tight ${
                            status === 'DANG_DO' && !isSelected
                              ? 'text-[#FBD449]'
                              : status === 'GIU_CHO'
                                ? 'text-[#92400E]'
                                : 'text-[#475569]'
                          }`}
                        >
                          {slot.activeSession?.BienSoXeThucTe ||
                            slot.activeReservation?.BienSoXe ||
                            slot.KhuVuc}
                        </span>
                        <span
                          title={
                            status === 'BAO_TRI'
                              ? 'Ngừng cấp phát'
                              : slot.TrangThaiGoChan === 'GO_HA'
                                ? 'Gờ: Hạ'
                                : 'Gờ: Nâng'
                          }
                          className={`shrink-0 whitespace-nowrap ${
                            slot.TrangThaiGoChan === 'GO_HA'
                              ? status === 'DANG_DO' && !isSelected
                                ? 'text-[#86EFAC]'
                                : 'text-[#15803D]'
                              : status === 'BAO_TRI'
                                ? 'text-[#64748B]'
                                : 'text-[#6B7280]'
                          }`}
                        >
                          {status === 'BAO_TRI'
                            ? 'Khóa'
                            : slot.TrangThaiGoChan === 'GO_HA'
                              ? 'Hạ'
                              : 'Nâng'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span
                          className={`truncate ${
                            status === 'DANG_DO' && !isSelected && !isOwn
                              ? 'text-white/75'
                              : 'text-[#4B5563]'
                          }`}
                        >
                          {isOwn
                            ? sessionPlate || resvPlate
                            : slot.LoaiODo === 'GAN_THANG_MAY'
                              ? 'Gần thang'
                              : slot.LoaiODo === 'XE_DIEN_EV'
                                ? 'Sạc EV'
                                : slot.LoaiODo === 'O_RONG'
                                  ? 'Ô rộng'
                                  : slot.KhuVuc}
                        </span>
                        <span
                          className={`shrink-0 ${
                            status === 'DANG_DO' && !isSelected && !isOwn
                              ? 'text-[#86EFAC]'
                              : status === 'TRONG'
                                ? 'text-[#15803D]'
                                : status === 'GIU_CHO'
                                  ? 'text-[#B45309]'
                                  : 'text-[#64748B]'
                          }`}
                        >
                          {status === 'DANG_DO'
                            ? 'Gờ: Hạ'
                            : status === 'BAO_TRI'
                              ? 'Đóng'
                              : status === 'GIU_CHO'
                                ? '15p'
                                : 'Sẵn sàng'}
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}

            {/* LỚP 4: ĐƯỜNG DẪN HƯỚNG ĐỘNG SVG (WAYFINDING ROUTE OVERLAY) */}
            {wayfinding && (
              <svg
                viewBox={`0 0 ${VB_W} ${VB_H}`}
                className="pointer-events-none absolute inset-0 z-30 h-full w-full"
                aria-hidden="true"
              >
                {/* Viền tối tạo tương phản rõ trên mặt đường xám */}
                <path
                  d={wayfinding.pathD}
                  fill="none"
                  stroke="#18202C"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity="0.88"
                />
                {/* Đường nét đứt phát sáng màu Vàng Smarking chạy mượt */}
                <path
                  d={wayfinding.pathD}
                  fill="none"
                  stroke="#FBD449"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="10 6"
                  className="wayfinding-route-flow"
                />
                {/* Điểm xuất phát */}
                <circle
                  cx={wayfinding.start[0]}
                  cy={wayfinding.start[1]}
                  r="8"
                  fill="#18202C"
                  stroke="#FBD449"
                  strokeWidth="3"
                />
                {/* Điểm đích tại cửa ô đỗ */}
                <circle
                  cx={wayfinding.end[0]}
                  cy={wayfinding.end[1]}
                  r="8"
                  fill="#FBD449"
                  stroke="#18202C"
                  strokeWidth="3"
                />
              </svg>
            )}
          </div>
        </div>

        {/* Thanh chỉ đường từng bước cho tài xế ngay chân bản vẽ */}
        {wayfinding ? (
          <div className="border-t border-[#E2E8F0] bg-[#18202C] px-4 py-3 text-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FBD449] text-[#111827]">
                  <Navigation className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-[13px] font-bold text-[#FBD449]">
                    {wayfinding.guide.title}
                  </div>
                  <div className="text-[11.5px] text-white/70">
                    {wayfinding.guide.elevatorHint}
                  </div>
                </div>
              </div>
              <span className="rounded-full bg-white/10 px-3 py-1 font-mono-code text-[12px] font-bold text-white tabular-nums">
                ~{wayfinding.guide.distanceMeters}m
              </span>
            </div>

            <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
              {wayfinding.guide.steps.map((step, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 rounded-xl bg-white/6 px-3 py-2 text-[12px] leading-snug text-white/90"
                >
                  <span className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-[#FBD449] font-mono-code text-[10.5px] font-extrabold text-[#111827]">
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#FAFAFB] px-4 py-2.5 text-[12px] text-[#6B7280]">
            <span>
              Mẹo: Chọn một ô trống màu xanh trên sơ đồ để xem tuyến đường di chuyển từ cổng vào và đặt chỗ ngay.
            </span>
            <span className="font-mono-code font-semibold text-[#111827]">
              Tầng {floor} · {placements.length} ô
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
