import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  DoorOpen,
  LayoutGrid,
  LogOut,
  Receipt,
  Search,
  Tablet,
  Ticket,
} from 'lucide-react';
import {
  BrandBadge,
  LicensePlatePill,
  VietQrMatrix,
} from '../../components/DesignPrimitives';
import { ParkingFloorplanMap } from '../../components/ParkingFloorplanMap';
import {
  AppShell,
  FillBar,
  PageHeader,
  Panel,
  StatusDot,
  UrgentTag,
  type NavItem,
} from '../../components/Shell';
import type { EnrichedSession, OverviewData, SlotItem } from '../../hooks/useSmarkingLive';
import {
  apiRequest,
  computeElapsedSec,
  formatCountdownSec,
  formatDateTimeVi,
  formatDurationHms,
  formatTimeHm,
  formatVnd,
  guestTypeLabel,
  viLabel,
} from '../../lib/api';
import { StaffIncidentQueue } from './components/StaffIncidentQueue';
import { StaffLiveSessionsTable } from './components/StaffLiveSessionsTable';

type StaffTab = 'nv01' | 'nv02' | 'nv03' | 'nv04';
type BayStatusFilter = 'ALL' | 'TRONG' | 'GIU_CHO' | 'DANG_DO' | 'BAO_TRI';

const TAB_TO_PATH: Record<StaffTab, string> = {
  nv01: '/staff/entry',
  nv02: '/staff/monitor',
  nv03: '/staff/lost-ticket',
  nv04: '/staff/exit',
};

function resolveStaffTab(pathname: string): StaffTab {
  const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/staff';
  if (clean === '/staff/monitor') return 'nv02';
  if (clean === '/staff/lost-ticket') return 'nv03';
  if (clean === '/staff/exit') return 'nv04';
  return 'nv01';
}

/* ---------- Lớp CSS dùng chung trong màn hình nhân viên ---------- */
const INPUT =
  'h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-[14px] text-[#111827] outline-none focus:border-[#18202C] focus-visible:ring-2 focus-visible:ring-[#FBD449]/60';
const BTN_PRIMARY =
  'btn-press inline-flex h-11 cursor-pointer items-center justify-center rounded-lg bg-[#FBD449] px-4 text-[14px] font-semibold text-[#111827] hover:bg-[#F0C429] disabled:cursor-not-allowed disabled:opacity-45';
const BTN_DARK =
  'btn-press inline-flex h-11 cursor-pointer items-center justify-center rounded-lg bg-[#18202C] px-4 text-[14px] font-medium text-white hover:bg-[#232D3C] disabled:cursor-not-allowed disabled:opacity-45';
const BTN_GHOST =
  'btn-press inline-flex h-11 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white px-4 text-[14px] font-medium text-[#111827] hover:bg-[#FAFAFB] disabled:cursor-not-allowed disabled:opacity-45';
const LABEL = 'mb-1 block text-[12px] font-medium text-[#6B7280]';

/* Dòng "nhãn — giá trị" phẳng, ngăn bằng đường kẻ mảnh (tuyệt đối không dùng font-semibold với font-mono-code) */
function KV({
  k,
  v,
  mono = false,
  strong = false,
}: {
  k: string;
  v: React.ReactNode;
  mono?: boolean;
  strong?: boolean;
}) {
  const weightCls = mono ? (strong ? 'font-bold' : 'font-medium') : strong ? 'font-semibold' : 'font-medium';
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-[13px]">
      <span className="text-[#6B7280]">{k}</span>
      <span className={`tabular-nums text-[#111827] ${mono ? 'font-mono-code' : ''} ${weightCls}`}>
        {v}
      </span>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  urgent = false,
}: {
  label: string;
  value: string;
  sub: string;
  urgent?: boolean;
}) {
  return (
    <div className="px-5 py-4">
      <div className="text-[12px] text-[#6B7280]">{label}</div>
      <div
        className={`mt-1 text-[28px] font-semibold leading-none tabular-nums ${
          urgent ? 'text-[#B91C1C]' : 'text-[#111827]'
        }`}
      >
        {value}
      </div>
      <div className="mt-2 text-[12px] tabular-nums text-[#6B7280]">{sub}</div>
    </div>
  );
}

function effectiveSlotStatus(slot: SlotItem): Exclude<BayStatusFilter, 'ALL'> {
  if (slot.TrangThaiODo === 'BAO_TRI' || slot.ChoPhepCapPhat === 0) return 'BAO_TRI';
  return slot.TrangThaiODo;
}

const SWAP_REASON_CHIPS = [
  'Ô bị xe khác đỗ nhầm',
  'Gờ chắn lỗi',
  'Yêu cầu đổi sang ô gần thang máy',
];

export function StaffPortal({
  overview,
  onActionDone,
  embedded = false,
  pathname = '/staff',
  onNavigate,
  demoMode = false,
}: {
  overview: OverviewData | null;
  onActionDone: () => void;
  embedded?: boolean;
  pathname?: string;
  onNavigate?: (path: string) => void;
  demoMode?: boolean;
}) {
  const [staff, setStaff] = useState<{ MaNV: string; HoTen: string; VaiTro: string } | null>(() => {
    const saved = localStorage.getItem('smarking_staff');
    if (saved === 'LOGGED_OUT') return null;
    return saved ? JSON.parse(saved) : { MaNV: 'NV02', HoTen: 'Trần Minh Khôi', VaiTro: 'NHAN_VIEN' };
  });
  const [loginUser, setLoginUser] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [internalTab, setInternalTab] = useState<StaffTab>('nv01');
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  const useRouting = !embedded && Boolean(onNavigate);
  const tab: StaffTab = useRouting ? resolveStaffTab(pathname) : internalTab;

  const goTab = useCallback(
    (next: StaffTab) => {
      if (useRouting && onNavigate) {
        onNavigate(TAB_TO_PATH[next]);
      } else {
        setInternalTab(next);
      }
    },
    [useRouting, onNavigate]
  );

  // Cổng vào (NV01) — rỗng mặc định ở chế độ sản phẩm thật
  const [lprPlate, setLprPlate] = useState('');
  const [scanResult, setScanResult] = useState<any>(null);
  const [lastEntryConfirmed, setLastEntryConfirmed] = useState<{
    plate: string;
    maODo: string;
    tang: string;
    maLuotGui: string;
    maVeQR?: string;
    earlyArrival?: boolean;
    reassignedFromSlot?: string | null;
    originalExpectedArrival?: string | null;
  } | null>(null);
  const [entryBusy, setEntryBusy] = useState(false);

  // Giám sát & đổi ô (NV02)
  const [mapFloor, setMapFloor] = useState<'B1' | 'B2'>('B1');
  const [mapZone, setMapZone] = useState<string>('ALL');
  const [mapStatus, setMapStatus] = useState<BayStatusFilter>('ALL');
  const [mapQuery, setMapQuery] = useState('');
  const [selectedBay, setSelectedBay] = useState<SlotItem | null>(null);
  const [swapSessionId, setSwapSessionId] = useState<string>('');
  const [swapNewSlot, setSwapNewSlot] = useState<string>('');
  const [swapReason, setSwapReason] = useState('');
  const [swapBusy, setSwapBusy] = useState(false);
  const swapPanelRef = useRef<HTMLDivElement | null>(null);

  // Mất vé & cấp lại QR (NV03) — rỗng mặc định & checklist chưa tích
  const [lostQuery, setLostQuery] = useState('');
  const [lostResults, setLostResults] = useState<any[]>([]);
  const [selectedLostId, setSelectedLostId] = useState<string>('');
  const [lostChecks, setLostChecks] = useState([false, false, false]);
  const [lostNote, setLostNote] = useState('');
  const [reissuedTicket, setReissuedTicket] = useState<any>(null);
  const [reissueBusy, setReissueBusy] = useState(false);

  // Cổng ra 2 làn & thu ngân (NV04)
  const [lane1Query, setLane1Query] = useState('');
  const [lane1Plate, setLane1Plate] = useState('');
  const [lane1Result, setLane1Result] = useState<any>(null);
  const [lastLane1Opened, setLastLane1Opened] = useState<string | null>(null);
  const [lane2Query, setLane2Query] = useState('');
  const [lane2SessionId, setLane2SessionId] = useState('');
  const [lane2Method, setLane2Method] = useState<'TIEN_MAT_QUAY' | 'VIETQR_KIOSK'>('TIEN_MAT_QUAY');
  const [cashGiven, setCashGiven] = useState(0);
  const [lane2Busy, setLane2Busy] = useState(false);

  // Tick đếm ngược/xuôi từng giây cho Cổng ra Làn 1 (quyền ra 15p) & Làn 2 (thời lượng đỗ)
  const [overviewTickSec, setOverviewTickSec] = useState(0);
  useEffect(() => {
    setOverviewTickSec(0);
    const t = window.setInterval(() => setOverviewTickSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [overview?.now]);

  const [lane1TickSec, setLane1TickSec] = useState(0);
  useEffect(() => {
    setLane1TickSec(0);
    if (!lane1Result?.session) return;
    const t = window.setInterval(() => setLane1TickSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [lane1Result]);

  const notify = useCallback((ok: boolean, msg: string) => {
    setToast({ ok, msg });
    window.setTimeout(() => setToast((t) => (t?.msg === msg ? null : t)), 4000);
  }, []);

  const scanEntryPlate = useCallback(
    async (plate: string) => {
      const clean = plate.trim().toUpperCase();
      setLprPlate(clean);
      setLastEntryConfirmed(null);
      if (!clean) {
        setScanResult(null);
        return;
      }
      try {
        const res = await apiRequest('/api/gate/entry/scan', {
          method: 'POST',
          body: { bienSo: clean },
        });
        setScanResult(res);
      } catch (e: any) {
        notify(false, e?.message || 'Không thể kiểm tra biển số.');
      }
    },
    [notify]
  );

  async function confirmEntry() {
    if (!lprPlate.trim()) return;
    setEntryBusy(true);
    try {
      const res = await apiRequest<{
        session: EnrichedSession;
        issuedQr: any;
        earlyArrival?: boolean;
        reassignedFromSlot?: string | null;
        originalExpectedArrival?: string | null;
      }>('/api/gate/entry/confirm', {
        method: 'POST',
        body: { bienSo: lprPlate.trim(), maNV: staff?.MaNV ?? 'NV02' },
      });
      setLastEntryConfirmed({
        plate: res.session.BienSoXeThucTe,
        maODo: res.session.MaODo,
        tang: res.session.Tang,
        maLuotGui: res.session.MaLuotGui,
        maVeQR: res.issuedQr?.MaVeQR,
        earlyArrival: res.earlyArrival,
        reassignedFromSlot: res.reassignedFromSlot,
        originalExpectedArrival: res.originalExpectedArrival,
      });
      setScanResult(null);
      const earlyNote = res.reassignedFromSlot
        ? ` · Khách đến sớm, tự đổi ${res.reassignedFromSlot} → ${res.session.MaODo}`
        : res.earlyArrival
          ? ' · Đã kích hoạt sớm lịch đặt'
          : '';
      notify(
        true,
        `Đã mở barie cho ${res.session.BienSoXeThucTe} → Ô ${res.session.MaODo} (Gờ: Hạ)${earlyNote}${
          res.issuedQr ? ` · In vé ${res.issuedQr.MaVeQR}` : ''
        }`
      );
      onActionDone();
    } catch (e: any) {
      notify(false, e?.message || 'Không thể mở barie cổng vào.');
    } finally {
      setEntryBusy(false);
    }
  }

  const searchLostTicket = useCallback(async (q: string) => {
    const clean = q.trim();
    if (!clean) {
      setLostResults([]);
      setSelectedLostId('');
      return;
    }
    try {
      const res = await apiRequest<{ results: any[] }>(
        `/api/staff/lost-ticket/search?q=${encodeURIComponent(clean)}`
      );
      setLostResults(res.results);
      if (res.results.length > 0) {
        setSelectedLostId((prev) =>
          res.results.some((r) => r.MaLuotGui === prev) ? prev : res.results[0].MaLuotGui
        );
      } else {
        setSelectedLostId('');
      }
    } catch {
      // ignore search failure
    }
  }, []);

  const checkLane1 = useCallback(
    async (plate: string, executeOpen = false) => {
      const clean = plate.trim().toUpperCase();
      setLane1Plate(clean);
      if (!executeOpen) setLastLane1Opened(null);
      if (!clean) {
        setLane1Result(null);
        return;
      }
      try {
        const res = await apiRequest<any>('/api/gate/exit/lane1', {
          method: 'POST',
          body: { bienSo: clean, executeOpen, maNV: staff?.MaNV ?? 'NV02' },
        });
        setLane1Result(res);
        if (res.opened) {
          setLastLane1Opened(clean);
          notify(true, `Làn 1 đã tự động mở barie và đóng lượt gửi cho ${clean}!`);
          onActionDone();
        } else if (executeOpen && !res.allowed) {
          notify(false, res.reason || 'Chưa đủ điều kiện mở barie Làn 1.');
        }
      } catch (e: any) {
        notify(false, e?.message || 'Không thể kiểm tra Làn 1.');
      }
    },
    [staff?.MaNV, notify, onActionDone]
  );

  // Tự làm mới kết quả kiểm tra khi SSE cập nhật nếu đã có biển số đang chọn
  useEffect(() => {
    if (tab === 'nv01' && lprPlate.trim() && !lastEntryConfirmed) {
      scanEntryPlate(lprPlate);
    }
    if (tab === 'nv03' && lostQuery.trim()) {
      searchLostTicket(lostQuery);
    }
    if (tab === 'nv04' && lane1Plate.trim() && !lastLane1Opened) {
      checkLane1(lane1Plate, false);
    }
  }, [tab, overview?.now]);

  // Đồng bộ selectedBay theo dữ liệu real-time mới nhất
  useEffect(() => {
    if (!selectedBay || !overview) return;
    const latest = overview.slots.find((s) => s.MaODo === selectedBay.MaODo);
    if (latest && latest !== selectedBay) setSelectedBay(latest);
  }, [overview, selectedBay]);

  const emptySlots = useMemo(
    () => (overview?.slots ?? []).filter((s) => s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1),
    [overview]
  );

  useEffect(() => {
    if (overview?.activeSessions.length) {
      const stillValid = overview.activeSessions.some((s) => s.MaLuotGui === swapSessionId);
      if (!stillValid) setSwapSessionId(overview.activeSessions[0].MaLuotGui);
    } else if (swapSessionId) {
      setSwapSessionId('');
    }
    if (emptySlots.length) {
      const slotStillEmpty = emptySlots.some((s) => s.MaODo === swapNewSlot);
      if (!slotStillEmpty) setSwapNewSlot(emptySlots[0].MaODo);
    } else if (swapNewSlot) {
      setSwapNewSlot('');
    }
  }, [overview, emptySlots, swapSessionId, swapNewSlot]);

  // Dữ liệu sơ đồ 40 ô có lọc Tầng / Khu / Trạng thái / Tìm kiếm (NV02)
  const floorSlots = useMemo(
    () => (overview?.slots ?? []).filter((s) => s.Tang === mapFloor),
    [overview, mapFloor]
  );

  const floorZones = useMemo(
    () => Array.from(new Set(floorSlots.map((s) => s.KhuVuc))).sort((a, b) => a.localeCompare(b, 'vi')),
    [floorSlots]
  );

  useEffect(() => {
    if (mapZone !== 'ALL' && floorZones.length > 0 && !floorZones.includes(mapZone)) {
      setMapZone('ALL');
    }
  }, [floorZones, mapZone]);

  const filteredMapSlots = useMemo(() => {
    const q = mapQuery.trim().toUpperCase();
    return floorSlots.filter((s) => {
      if (mapZone !== 'ALL' && s.KhuVuc !== mapZone) return false;
      if (mapStatus !== 'ALL' && effectiveSlotStatus(s) !== mapStatus) return false;
      if (!q) return true;
      return (
        s.MaODo.toUpperCase().includes(q) ||
        (s.activeSession?.BienSoXeThucTe ?? '').toUpperCase().includes(q) ||
        (s.activeReservation?.BienSoXe ?? '').toUpperCase().includes(q)
      );
    });
  }, [floorSlots, mapZone, mapStatus, mapQuery]);

  const staffHighlightedSlotIds = useMemo(() => {
    const isFiltering = mapZone !== 'ALL' || mapStatus !== 'ALL' || mapQuery.trim().length > 0;
    if (!isFiltering) return null;
    return new Set(filteredMapSlots.map((s) => s.MaODo));
  }, [filteredMapSlots, mapZone, mapStatus, mapQuery]);

  const over10MinSlotIds = useMemo(
    () => new Set((overview?.over10MinList ?? []).map((s) => s.MaODo)),
    [overview]
  );

  // NV03: Lượt khách vãng lai đang gửi để đối chiếu nhanh
  const walkInActiveSessions = useMemo(
    () => (overview?.activeSessions ?? []).filter((s) => s.LoaiKhach === 'VANG_LAI'),
    [overview]
  );

  const selectedLost = useMemo(() => {
    if (lostResults.length === 0) return null;
    return lostResults.find((r) => r.MaLuotGui === selectedLostId) ?? lostResults[0];
  }, [lostResults, selectedLostId]);

  // NV04: Danh sách động xe đủ điều kiện ra Làn 1 và xe cần thu phí Làn 2
  const lane1EligibleSessions = useMemo(
    () =>
      (overview?.activeSessions ?? []).filter(
        (s) => s.exitPassValid && s.fee.dueAmount === 0
      ),
    [overview]
  );

  const lane2DueSessions = useMemo(() => {
    const all = overview?.activeSessions ?? [];
    const due = all.filter((s) => s.fee.dueAmount > 0);
    return due.length > 0 ? due : all;
  }, [overview]);

  const lane2FilteredSessions = useMemo(() => {
    const q = lane2Query.trim().toUpperCase();
    if (!q) return lane2DueSessions;
    return (overview?.activeSessions ?? []).filter(
      (s) =>
        s.BienSoXeThucTe.toUpperCase().includes(q) ||
        s.MaLuotGui.toUpperCase().includes(q) ||
        s.MaODo.toUpperCase().includes(q)
    );
  }, [lane2Query, lane2DueSessions, overview]);

  const lane2Session = useMemo(() => {
    if (!overview) return null;
    return (
      overview.activeSessions.find((s) => s.MaLuotGui === lane2SessionId) ??
      overview.activeSessions.find((s) => s.fee.dueAmount > 0) ??
      overview.activeSessions[0] ??
      null
    );
  }, [overview, lane2SessionId]);

  // Tự đồng bộ số tiền khách đưa theo số tiền cần thu khi đổi xe Làn 2
  useEffect(() => {
    if (lane2Session) {
      setCashGiven(lane2Session.fee.dueAmount);
    }
  }, [lane2Session?.MaLuotGui, lane2Session?.fee.dueAmount]);

  /* ======================= ĐĂNG NHẬP ======================= */
  if (!staff) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAFAFB] p-4">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const res = await apiRequest<{ staff: any }>('/api/staff/login', {
                method: 'POST',
                body: { tenDangNhap: loginUser, password: loginPw },
              });
              localStorage.setItem('smarking_staff', JSON.stringify(res.staff));
              setStaff(res.staff);
            } catch (err: any) {
              notify(false, err?.message || 'Đăng nhập thất bại.');
            }
          }}
          className="view-in w-full max-w-sm space-y-4 rounded-xl border border-[#E5E7EB] bg-white p-7"
        >
          <div className="flex items-center gap-3">
            <BrandBadge size="md" />
            <div>
              <h1 className="text-[20px] font-semibold text-[#111827]">Đăng nhập nhân viên</h1>
              <p className="text-[13px] text-[#6B7280]">Vận hành bãi đỗ SMARKING</p>
            </div>
          </div>
          <div>
            <label className={LABEL}>Tên đăng nhập</label>
            <input
              required
              value={loginUser}
              onChange={(e) => setLoginUser(e.target.value)}
              placeholder="VD: nv02"
              className={`${INPUT} font-mono-code font-medium`}
            />
          </div>
          <div>
            <label className={LABEL}>Mật khẩu</label>
            <input
              required
              type="password"
              value={loginPw}
              onChange={(e) => setLoginPw(e.target.value)}
              placeholder="Nhập mật khẩu ca trực"
              className={INPUT}
            />
          </div>
          {demoMode && (
            <button
              type="button"
              onClick={() => {
                setLoginUser('nv02');
                setLoginPw('123456');
              }}
              className="btn-press w-full cursor-pointer rounded-lg border border-[#FBD449] bg-[#FEF9E7] px-3 py-2 text-[12.5px] font-semibold text-[#92400E]"
            >
              Điền nhanh ca trực (nv02 / 123456)
            </button>
          )}
          {toast && !toast.ok && <p className="text-[13px] text-[#B91C1C]">{toast.msg}</p>}
          <button type="submit" className={`${BTN_PRIMARY} w-full`}>
            Đăng nhập ca trực
          </button>
        </form>
      </div>
    );
  }

  /* ======================= KHUNG SIDEBAR ======================= */
  const urgentCount = overview ? overview.openIncidentsCount + overview.over10MinList.length : 0;
  const navItems: NavItem[] = [
    { id: 'nv01', label: 'Cổng vào', icon: DoorOpen },
    { id: 'nv02', label: 'Giám sát & Đổi ô', icon: LayoutGrid, count: urgentCount || undefined, urgent: true },
    { id: 'nv03', label: 'Mất vé QR', icon: Ticket },
    { id: 'nv04', label: 'Cổng ra & Thu ngân', icon: Receipt },
  ];
  const initials = staff.HoTen.split(' ')
    .slice(-2)
    .map((w) => w.charAt(0))
    .join('')
    .toUpperCase();

  const footer = (
    <div className={`flex flex-col items-center gap-3 ${embedded ? '' : '@3xl:items-stretch'}`}>
      <div className="flex items-center gap-3">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[12px] font-semibold text-[#FBD449]">
          {initials}
        </span>
        {!embedded && (
          <div className="hidden min-w-0 flex-1 @3xl:block">
            <div className="truncate text-[13px] font-medium leading-tight text-white">{staff.HoTen}</div>
            <div className="truncate text-[12px] leading-tight text-white/55">Nhân viên trực · {staff.MaNV}</div>
          </div>
        )}
      </div>
      {!embedded && (
        <div className="hidden items-center justify-between text-[12px] text-white/60 @3xl:flex">
          <span className="inline-flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
            Đang trong ca
          </span>
          <span className="tabular-nums">{formatTimeHm(overview?.now)}</span>
        </div>
      )}
      <a
        href="/kiosk"
        target="_blank"
        rel="noopener noreferrer"
        title="Mở màn hình Kiosk tầng hầm (tab mới)"
        className="btn-press inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 text-[12.5px] font-medium text-[#FBD449] hover:bg-white/10"
      >
        <Tablet className="h-4 w-4 shrink-0" strokeWidth={1.75} />
        {!embedded && <span className="hidden @3xl:inline">Mở màn hình Kiosk</span>}
      </a>
      <button
        type="button"
        title="Đăng xuất ca trực"
        onClick={() => {
          localStorage.setItem('smarking_staff', 'LOGGED_OUT');
          setStaff(null);
        }}
        className="btn-press inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg text-[13px] text-white/70 hover:bg-white/5 hover:text-white"
      >
        <LogOut className="h-4 w-4" strokeWidth={1.75} />
        {!embedded && <span className="hidden @3xl:inline">Đăng xuất</span>}
      </button>
    </div>
  );

  const titles: Record<StaffTab, { title: string; sub: string }> = {
    nv01: { title: 'Cổng vào', sub: 'Nhận diện biển số, cấp ô trống và hạ gờ chắn ngay sau khi mở barie.' },
    nv02: { title: 'Giám sát bãi & Đổi ô', sub: 'Theo dõi sơ đồ 40 ô trực tiếp, lượt gửi hoạt động, sự cố và xử lý đổi ô.' },
    nv03: { title: 'Mất vé QR', sub: 'Xác minh chủ xe, vô hiệu vé cũ và cấp lại vé mới trên cùng lượt gửi.' },
    nv04: { title: 'Cổng ra & Thu ngân', sub: 'Làn 1 tự động theo biển số, Làn 2 thu tiền và xử lý quá hạn tại quầy.' },
  };

  const ToastView = toast && (
    <div
      role="status"
      className={`view-in fixed bottom-5 right-5 z-[60] flex max-w-[420px] items-start gap-2.5 rounded-lg border px-4 py-3 text-[13px] shadow-md ${
        toast.ok
          ? 'border-[#E5E7EB] bg-white text-[#111827]'
          : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
      }`}
    >
      <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${toast.ok ? 'bg-[#22C55E]' : 'bg-[#DC2626]'}`} />
      <span>{toast.msg}</span>
    </div>
  );

  return (
    <div className={embedded ? 'min-h-full' : 'min-h-screen'}>
      <AppShell
        brandRole="Nhân viên"
        items={navItems}
        active={tab}
        onSelect={(id) => goTab(id as StaffTab)}
        footer={footer}
        embedded={embedded}
      >
        <PageHeader
          title={titles[tab].title}
          sub={titles[tab].sub}
          actions={
            <span className="hidden text-[13px] tabular-nums text-[#6B7280] sm:inline">
              {formatDateTimeVi(overview?.now)}
            </span>
          }
        />
        {ToastView}

        {/* ===================== NV01 · CỔNG VÀO ===================== */}
        {tab === 'nv01' && overview && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="space-y-5 xl:col-span-8">
              <Panel
                title="Cổng vào Làn 1 · Nhận diện biển số"
                action={<StatusDot tone="ok">Camera trực tuyến</StatusDot>}
              >
                {/* Hàng chờ xe đặt trước sắp đến (luôn hiện, bấm 1 chạm nạp biển số) */}
                {overview.activeReservations.length > 0 && (
                  <div className="mb-4 rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] p-3">
                    <div className="mb-2 flex items-center justify-between text-[12px]">
                      <span className="font-medium text-[#374151]">
                        Xe đặt trước sắp đến cổng ({overview.activeReservations.length})
                      </span>
                      <span className="text-[#6B7280]">Bấm để kiểm tra ngay</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {overview.activeReservations.map((r) => (
                        <button
                          key={r.MaDatCho}
                          type="button"
                          onClick={() => scanEntryPlate(r.BienSoXe)}
                          className={`btn-press cursor-pointer rounded-lg border px-2.5 py-1.5 text-[12px] ${
                            lprPlate === r.BienSoXe
                              ? 'border-[#18202C] bg-[#18202C] text-white'
                              : 'border-[#E5E7EB] bg-white text-[#111827] hover:border-[#18202C]'
                          }`}
                        >
                          <span className="font-mono-code font-bold">{r.BienSoXe}</span>
                          <span className="ml-1.5 text-[11.5px] opacity-80">
                            Ô {r.MaODo} · Hạn {formatTimeHm(r.ThoiDiemHetHan)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Dải kịch bản mẫu CHỈ hiện khi bật Chế độ Demo */}
                {demoMode && (
                  <div className="mb-4 rounded-lg border border-[#FBD449] bg-[#FEF9E7]/70 p-3">
                    <div className="mb-2 text-[11.5px] font-semibold text-[#92400E]">
                      Chế độ Demo · Chọn nhanh kịch bản xe đến cổng
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        ['51G-889.24', 'Khách tài khoản'],
                        ['59A-218.45', 'Đặt trước B1-A05'],
                        ['51K-888.99', 'Khách vãng lai mới'],
                        ['51F-552.10', 'Trùng lượt đang mở'],
                      ].map(([pl, lbl]) => (
                        <button
                          key={pl}
                          type="button"
                          onClick={() => scanEntryPlate(pl)}
                          className={`btn-press cursor-pointer rounded-lg border px-2.5 py-1 text-[12px] ${
                            lprPlate === pl
                              ? 'border-[#18202C] bg-[#18202C] text-white'
                              : 'border-[#FBD449]/80 bg-white text-[#111827]'
                          }`}
                        >
                          <span className="font-mono-code font-medium">{pl}</span> · {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
                  {/* Khung camera */}
                  <div className="relative flex min-h-[240px] flex-col justify-between overflow-hidden rounded-lg bg-[#18202C] p-4">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 font-mono-code text-[11px] font-normal tabular-nums text-[#F3F4F6]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                        CAM-IN-01 · {formatTimeHm(overview.now)}
                      </span>
                      <Camera className="h-4 w-4 text-[#9CA3AF]" />
                    </div>
                    <div className="my-3 flex flex-col items-center justify-center">
                      <div className="relative flex h-24 w-44 flex-col items-center justify-end rounded-b-xl rounded-t-[40px] bg-[#CBD5E1] pb-2.5">
                        <div className="mb-1.5 h-8 w-28 rounded-t-2xl bg-[#334155]" />
                        <div className="rounded-md border-2 border-[#22C55E] bg-white px-3 py-1 font-mono-code text-[14px] font-bold tabular-nums text-[#111827]">
                          {lprPlate || '---'}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono-code text-[11px] font-normal tabular-nums text-[#86EFAC]">
                      {scanResult?.loaiKhach
                        ? `OCR 99.4% · ${guestTypeLabel(scanResult.loaiKhach)}`
                        : 'Sẵn sàng nhận diện biển số'}
                    </span>
                  </div>

                  {/* Kết quả nhận diện */}
                  <div className="flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-end justify-between gap-2">
                        <div className="min-w-[180px] flex-1">
                          <label htmlFor="staff-entry-plate" className={LABEL}>
                            Biển số nhận diện (nhấn Enter để kiểm tra)
                          </label>
                          <input
                            id="staff-entry-plate"
                            value={lprPlate}
                            onChange={(e) => {
                              setLprPlate(e.target.value.toUpperCase());
                              if (lastEntryConfirmed) setLastEntryConfirmed(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                scanEntryPlate(lprPlate);
                              }
                            }}
                            placeholder="Nhập hoặc quét biển số, VD: 51G-889.24"
                            className={`${INPUT} font-mono-code text-[15px] font-bold tabular-nums`}
                          />
                        </div>
                        <div className="pb-2">
                          {lastEntryConfirmed ? (
                            <StatusDot tone="ok">Đã mở barie</StatusDot>
                          ) : scanResult?.status === 'READY' ? (
                            <StatusDot tone="ok">{guestTypeLabel(scanResult.loaiKhach)}</StatusDot>
                          ) : scanResult?.status === 'DUPLICATE_ACTIVE' ? (
                            <UrgentTag>Trùng lượt mở</UrgentTag>
                          ) : (
                            <StatusDot tone="off">Chờ kiểm tra</StatusDot>
                          )}
                        </div>
                      </div>

                      {lastEntryConfirmed ? (
                        <div className="space-y-1.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-3 text-[13px] text-[#166534]">
                          <div className="font-semibold">
                            Đã mở barie &amp; cấp ô {lastEntryConfirmed.maODo} (Gờ: Hạ)
                          </div>
                          <div className="font-mono-code text-[12px] font-medium text-[#15803D]">
                            Xe {lastEntryConfirmed.plate} · Lượt {lastEntryConfirmed.maLuotGui} · Tầng{' '}
                            {lastEntryConfirmed.tang}
                            {lastEntryConfirmed.maVeQR ? ` · Vé ${lastEntryConfirmed.maVeQR}` : ''}
                          </div>
                          {lastEntryConfirmed.earlyArrival && (
                            <div className="rounded-md border border-[#FBD449] bg-[#FEF9E7] px-2.5 py-1.5 text-[12px] font-medium text-[#92400E]">
                              {lastEntryConfirmed.reassignedFromSlot
                                ? `Khách đến sớm (lịch gốc ${formatDateTimeVi(
                                    lastEntryConfirmed.originalExpectedArrival
                                  )}): Đã tự đổi từ ô ${lastEntryConfirmed.reassignedFromSlot} → ${
                                    lastEntryConfirmed.maODo
                                  } và cập nhật tài khoản khách.`
                                : `Khách đến sớm (lịch gốc ${formatDateTimeVi(
                                    lastEntryConfirmed.originalExpectedArrival
                                  )}): Đã kích hoạt sớm ô ${
                                    lastEntryConfirmed.maODo
                                  } và cập nhật tài khoản khách.`}
                            </div>
                          )}
                        </div>
                      ) : scanResult ? (
                        <div
                          className={`space-y-2 rounded-lg border px-3.5 py-3 text-[13px] ${
                            scanResult.status === 'DUPLICATE_ACTIVE'
                              ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
                              : scanResult.earlyArrival
                                ? 'border-[#FBD449] bg-[#FEF9E7] text-[#78350F]'
                                : 'border-[#E5E7EB] bg-[#FAFAFB]'
                          }`}
                        >
                          {scanResult.earlyArrival && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-md bg-[#18202C] px-2 py-0.5 text-[11px] font-bold text-[#FBD449]">
                                ĐẾN SỚM SO VỚI LỊCH ĐẶT
                              </span>
                              {scanResult.reassignedFromSlot && (
                                <span className="rounded-md bg-[#F59E0B] px-2 py-0.5 font-mono-code text-[11px] font-bold text-white">
                                  ĐỔI Ô: {scanResult.reassignedFromSlot} → {scanResult.assignedSlot?.MaODo}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="font-medium">{scanResult.message}</div>
                          <div className="divide-y divide-[#E5E7EB]">
                            {scanResult.assignedSlot && (
                              <KV
                                k={scanResult.reassignedFromSlot ? 'Ô thay thế tự bố trí' : 'Ô dự kiến cấp'}
                                v={`${scanResult.assignedSlot.MaODo} · Tầng ${scanResult.assignedSlot.Tang}`}
                                mono
                                strong
                              />
                            )}
                            {scanResult.reservation && (
                              <KV k="Mã đặt chỗ" v={scanResult.reservation.MaDatCho} mono />
                            )}
                            {scanResult.earlyArrival && scanResult.originalExpectedArrival && (
                              <KV
                                k="Lịch đặt gốc"
                                v={formatDateTimeVi(scanResult.originalExpectedArrival)}
                                mono
                              />
                            )}
                          </div>
                          {scanResult.needsPaperQr && (
                            <div className="pt-1.5 text-[12px] text-[#4B5563]">
                              Máy in vé QR: {scanResult.printer?.MaThietBi ?? 'Không khả dụng'}
                              {scanResult.printer?.isBackup
                                ? ' (đã tự chuyển sang máy in dự phòng)'
                                : ''}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#FAFAFB] px-3.5 py-4 text-[13px] text-[#6B7280]">
                          Nhập biển số xe đến cổng hoặc chọn 1 xe đặt trước phía trên, sau đó nhấn{' '}
                          <strong className="font-semibold text-[#111827]">Kiểm tra biển số</strong>.
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        disabled={entryBusy || !scanResult?.canAutoOpen}
                        onClick={confirmEntry}
                        className={`${BTN_PRIMARY} h-12 min-w-[200px] flex-1`}
                      >
                        {entryBusy ? 'Đang mở barie...' : 'Xác nhận vào bãi & Mở barie'}
                      </button>
                      <button
                        type="button"
                        disabled={!lprPlate.trim()}
                        onClick={() => scanEntryPlate(lprPlate)}
                        className={`${BTN_GHOST} h-12`}
                      >
                        Kiểm tra biển số
                      </button>
                    </div>
                  </div>
                </div>
              </Panel>

              <Panel
                title="Các lượt xe vào gần đây"
                action={<span className="text-[12px] text-[#6B7280]">Cập nhật trực tiếp</span>}
                flush
              >
                <div className="divide-y divide-[#E5E7EB]">
                  {overview.activeSessions.slice(0, 5).map((s) => (
                    <div
                      key={s.MaLuotGui}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 text-[13px]"
                    >
                      <span className="w-12 font-mono-code font-normal tabular-nums text-[#6B7280]">
                        {formatTimeHm(s.GioVao)}
                      </span>
                      <span className="font-mono-code font-bold tabular-nums text-[#111827]">
                        {s.BienSoXeThucTe}
                      </span>
                      <span className="text-[#4B5563]">{guestTypeLabel(s.LoaiKhach)}</span>
                      <span className="font-mono-code font-medium tabular-nums text-[#111827]">
                        Ô {s.MaODo}
                      </span>
                      <StatusDot tone={s.TrangThaiLuotGui === 'CHO_VAO_O' ? 'wait' : 'ok'}>
                        {viLabel(s.TrangThaiLuotGui)} ·{' '}
                        {s.TrangThaiGoChan === 'GO_HA' ? 'Gờ: Hạ' : 'Gờ: Nâng'}
                      </StatusDot>
                    </div>
                  ))}
                </div>
              </Panel>
            </div>

            {/* Cột phải: Cảnh báo trùng biển số ĐỘNG (chỉ hiện khi DUPLICATE_ACTIVE) + Sức chứa */}
            <div className="space-y-5 xl:col-span-4">
              {scanResult?.status === 'DUPLICATE_ACTIVE' && (
                <section className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2]">
                  <div className="flex items-center justify-between gap-2 border-b border-[#FCA5A5]/60 px-5 py-3.5">
                    <h2 className="text-[14px] font-semibold text-[#991B1B]">
                      Cảnh báo biển số trùng lượt
                    </h2>
                    <UrgentTag>Tạm chặn barie</UrgentTag>
                  </div>
                  <div className="space-y-3 p-5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono-code text-[20px] font-bold tabular-nums text-[#991B1B]">
                        {scanResult.bienSo}
                      </span>
                      {scanResult.conflictSession?.MaLuotGui && (
                        <span className="font-mono-code text-[12px] font-medium tabular-nums text-[#991B1B]">
                          Lượt mở: {scanResult.conflictSession.MaLuotGui}
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] leading-relaxed text-[#7F1D1D]">
                      Biển số đang có lượt gửi chưa kết thúc tại ô{' '}
                      <strong className="font-mono-code font-bold">
                        {scanResult.conflictSession?.MaODo ?? '—'}
                      </strong>
                      . Hệ thống đã chặn mở barie tự động để nhân viên xác minh.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (scanResult.conflictSession) {
                            setMapFloor(
                              scanResult.conflictSession.Tang === 'B2' ? 'B2' : 'B1'
                            );
                            const matchedSlot = overview.slots.find(
                              (s) => s.MaODo === scanResult.conflictSession.MaODo
                            );
                            if (matchedSlot) setSelectedBay(matchedSlot);
                            goTab('nv02');
                          }
                        }}
                        className={`${BTN_DARK} h-10 flex-1 text-[13px]`}
                      >
                        Xem ô trên sơ đồ
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScanResult(null);
                          setLprPlate('');
                          notify(true, 'Đã từ chối mở barie tự động và ghi nhận kiểm tra.');
                        }}
                        className={`${BTN_GHOST} h-10 flex-1 border-[#FCA5A5] text-[13px]`}
                      >
                        Từ chối vào
                      </button>
                    </div>
                  </div>
                </section>
              )}

              <Panel
                title="Sức chứa & Ưu tiên"
                action={
                  <span className="text-[13px] tabular-nums text-[#374151]">
                    {overview.capacity.available}/{overview.capacity.total} trống
                  </span>
                }
              >
                <div className="space-y-5">
                  <FillBar
                    label={`Tầng B1 · ${overview.capacity.b1Available}/${overview.capacity.b1Total} trống`}
                    used={overview.capacity.b1Total - overview.capacity.b1Available}
                    total={overview.capacity.b1Total}
                  />
                  <FillBar
                    label={`Tầng B2 · ${overview.capacity.b2Available}/${overview.capacity.b2Total} trống`}
                    used={overview.capacity.b2Total - overview.capacity.b2Available}
                    total={overview.capacity.b2Total}
                  />
                  <div
                    className={`rounded-lg border px-3.5 py-3 text-[13px] ${
                      overview.capacity.walkInRestricted
                        ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
                        : 'border-[#E5E7EB] bg-[#FAFAFB] text-[#374151]'
                    }`}
                  >
                    <div className="font-medium">
                      {overview.capacity.walkInRestricted
                        ? 'Gần hết chỗ — chỉ tiếp nhận xe đặt trước'
                        : 'Chính sách ưu tiên khách đặt trước'}
                    </div>
                    <p className="mt-1 leading-relaxed text-[#6B7280]">
                      Đang giữ <span className="tabular-nums">{overview.activeReservations.length}</span> ô đặt trước.
                      Khi ô trống ≤ 2, hệ thống ưu tiên khách đặt chỗ hợp lệ và tạm dừng khách vãng lai.
                    </p>
                  </div>
                </div>
              </Panel>

              <Panel
                title={`Lịch đặt trước đang giữ (${overview.activeReservations.length})`}
                flush
              >
                {overview.activeReservations.length === 0 ? (
                  <div className="px-5 py-6 text-center text-[13px] text-[#6B7280]">
                    Hiện không có lịch đặt trước nào đang chờ vào cổng.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E5E7EB]">
                    {overview.activeReservations.map((r) => (
                      <button
                        key={r.MaDatCho}
                        type="button"
                        onClick={() => scanEntryPlate(r.BienSoXe)}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 px-5 py-3 text-left hover:bg-[#FAFAFB]"
                      >
                        <div>
                          <div className="font-mono-code text-[13px] font-bold text-[#111827]">
                            {r.BienSoXe}
                          </div>
                          <div className="text-[12px] text-[#6B7280]">
                            {r.HoTen} · Ô {r.MaODo}
                          </div>
                        </div>
                        <span className="font-mono-code text-[12px] font-medium text-[#B45309] tabular-nums">
                          Hạn {formatTimeHm(r.ThoiDiemHetHan)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </Panel>
            </div>
          </div>
        )}

        {/* ===================== NV02 · GIÁM SÁT & ĐỔI Ô ===================== */}
        {tab === 'nv02' && overview && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 divide-x divide-y divide-[#E5E7EB] overflow-hidden rounded-xl border border-[#E5E7EB] bg-white lg:grid-cols-4 lg:divide-y-0">
              <Stat
                label="Ô trống khả dụng"
                value={`${overview.capacity.available}/${overview.capacity.total}`}
                sub={`Tầng B1: ${overview.capacity.b1Available}/${overview.capacity.b1Total} · Tầng B2: ${overview.capacity.b2Available}/${overview.capacity.b2Total}`}
              />
              <Stat
                label="Xe đang đỗ trong bãi"
                value={String(overview.capacity.occupied)}
                sub={`Giữ chỗ: ${overview.capacity.reserved} · Bảo trì: ${overview.capacity.maintenance}`}
              />
              <Stat
                label="Sự cố cần xác minh"
                value={String(overview.openIncidentsCount)}
                sub="Thiết bị & yêu cầu hỗ trợ từ khách"
                urgent={overview.openIncidentsCount > 0}
              />
              <Stat
                label="Cảnh báo quá 10 phút"
                value={String(overview.over10MinList.length)}
                sub="Xe qua cổng chưa ghi nhận vào ô"
                urgent={overview.over10MinList.length > 0}
              />
            </div>

            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
              <div className="space-y-5 xl:col-span-8">
                {/* Sơ đồ trực tiếp 40 ô có lọc Tầng / Khu / Trạng thái / Tìm kiếm */}
                <Panel
                  title={`Sơ đồ trực tiếp · Tầng ${mapFloor} (${floorSlots.length} ô)`}
                  action={
                    <div className="inline-flex rounded-lg border border-[#E5E7EB] p-0.5">
                      {(['B1', 'B2'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setMapFloor(f)}
                          className={`btn-press cursor-pointer rounded-md px-3 py-1 text-[13px] tabular-nums ${
                            mapFloor === f
                              ? 'bg-[#18202C] font-medium text-white'
                              : 'text-[#6B7280] hover:text-[#111827]'
                          }`}
                        >
                          Tầng {f} (
                          {f === 'B1'
                            ? `${overview.capacity.b1Available}/${overview.capacity.b1Total}`
                            : `${overview.capacity.b2Available}/${overview.capacity.b2Total}`}
                          )
                        </button>
                      ))}
                    </div>
                  }
                >
                  {/* Bộ lọc Khu + Trạng thái + Tìm nhanh */}
                  <div className="mb-4 space-y-2.5 border-b border-[#E5E7EB] pb-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative min-w-[200px] flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                        <input
                          type="text"
                          value={mapQuery}
                          onChange={(e) => setMapQuery(e.target.value)}
                          placeholder="Tìm nhanh mã ô hoặc biển số trên tầng..."
                          className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] pl-8 pr-3 text-[13px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                        />
                      </div>

                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setMapZone('ALL')}
                          className={`btn-press h-8 cursor-pointer rounded-md px-2.5 text-[12px] font-medium ${
                            mapZone === 'ALL'
                              ? 'bg-[#18202C] text-white'
                              : 'border border-[#E5E7EB] bg-white text-[#4B5563]'
                          }`}
                        >
                          Tất cả khu
                        </button>
                        {floorZones.map((z) => (
                          <button
                            key={z}
                            type="button"
                            onClick={() => setMapZone(z)}
                            className={`btn-press h-8 cursor-pointer rounded-md px-2.5 text-[12px] font-medium ${
                              mapZone === z
                                ? 'bg-[#18202C] text-white'
                                : 'border border-[#E5E7EB] bg-white text-[#4B5563]'
                            }`}
                          >
                            {z}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['ALL', 'Mọi trạng thái'],
                          ['TRONG', 'Trống'],
                          ['GIU_CHO', 'Giữ chỗ'],
                          ['DANG_DO', 'Đang đỗ'],
                          ['BAO_TRI', 'Bảo trì'],
                        ] as const
                      ).map(([st, lbl]) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setMapStatus(st)}
                          className={`btn-press h-7 cursor-pointer rounded-full px-2.5 text-[11.5px] font-medium ${
                            mapStatus === st
                              ? 'bg-[#FBD449] font-semibold text-[#111827]'
                              : 'bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E5E7EB]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sơ đồ kiến trúc tầng hầm thực tế (mode="staff" hiển thị biển số thật & gờ chắn) */}
                  {staffHighlightedSlotIds && filteredMapSlots.length === 0 && (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-[#FEF9E7] px-3.5 py-2 text-[12.5px] text-[#92400E]">
                      <span>Không có ô nào khớp bộ lọc hiện tại trên Tầng {mapFloor}.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setMapZone('ALL');
                          setMapStatus('ALL');
                          setMapQuery('');
                        }}
                        className="btn-press cursor-pointer rounded-md bg-[#18202C] px-2.5 py-1 text-[11.5px] font-semibold text-[#FBD449]"
                      >
                        Đặt lại bộ lọc
                      </button>
                    </div>
                  )}

                  <ParkingFloorplanMap
                    floor={mapFloor}
                    slots={overview.slots}
                    selectedSlotId={selectedBay?.MaODo ?? null}
                    onSelectSlot={(slot) => setSelectedBay(slot)}
                    onChangeFloor={(next) => {
                      setMapFloor(next);
                      setSelectedBay(null);
                    }}
                    mode="staff"
                    highlightedSlotIds={staffHighlightedSlotIds}
                    over10MinSlotIds={over10MinSlotIds}
                    compact={embedded}
                  />

                  <p className="mt-3 text-[12px] text-[#6B7280]">
                    Chọn ô trên sơ đồ để xem lộ trình vào/ra, chi tiết lượt gửi và thao tác điều khiển gờ chắn.
                  </p>

                  {selectedBay && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#18202C] p-4 text-white">
                      <div>
                        <div className="font-mono-code text-[14px] font-bold tabular-nums text-[#FBD449]">
                          Ô {selectedBay.MaODo} · {viLabel(selectedBay.TrangThaiODo)} ·{' '}
                          {viLabel(selectedBay.TrangThaiGoChan)}
                        </div>
                        <div className="mt-0.5 text-[13px] text-[#D1D5DB]">
                          {selectedBay.activeSession
                            ? `Lượt ${selectedBay.activeSession.MaLuotGui} · Xe ${selectedBay.activeSession.BienSoXeThucTe} (${viLabel(selectedBay.activeSession.TrangThaiLuotGui)})`
                            : selectedBay.activeReservation
                              ? `Giữ chỗ ${selectedBay.activeReservation.MaDatCho} · Xe ${selectedBay.activeReservation.BienSoXe}`
                              : 'Chưa có xe hoặc lượt đặt'}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {selectedBay.activeSession?.TrangThaiLuotGui === 'CHO_VAO_O' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(
                                `/api/sessions/${selectedBay.activeSession!.MaLuotGui}/sensor-parked`,
                                { method: 'POST' }
                              );
                              notify(
                                true,
                                `Đã xác nhận xe đỗ vào ô ${selectedBay.MaODo} (duy trì Gờ: Hạ).`
                              );
                              onActionDone();
                            }}
                            className="btn-press h-9 cursor-pointer rounded-lg bg-[#22C55E] px-3.5 text-[13px] font-semibold text-white"
                          >
                            Xác nhận xe đã vào ô (Hạ gờ)
                          </button>
                        )}
                        {selectedBay.activeSession && selectedBay.TrangThaiODo === 'DANG_DO' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(
                                `/api/sessions/${selectedBay.activeSession!.MaLuotGui}/sensor-left`,
                                { method: 'POST' }
                              );
                              notify(
                                true,
                                `Đã giải phóng ô ${selectedBay.MaODo} (Nâng gờ) — lượt gửi vẫn mở đến khi qua cổng ra.`
                              );
                              onActionDone();
                            }}
                            className="btn-press h-9 cursor-pointer rounded-lg bg-[#FBD449] px-3.5 text-[13px] font-semibold text-[#111827]"
                          >
                            Giải phóng ô thủ công (Nâng gờ)
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {overview.over10MinList.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-4">
                      <div>
                        <div className="text-[13px] font-semibold text-[#991B1B]">
                          Xe qua cổng quá 10 phút chưa xác nhận vào ô ({overview.over10MinList.length} xe)
                        </div>
                        <div className="mt-1 font-mono-code text-[12px] font-medium tabular-nums text-[#7F1D1D]">
                          {overview.over10MinList
                            .map((s) => `${s.BienSoXeThucTe} (${s.fee.durationMinutes}p · Ô ${s.MaODo})`)
                            .join('  ·  ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSwapSessionId(overview.over10MinList[0].MaLuotGui);
                          swapPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className={`${BTN_DARK} h-9 text-[13px]`}
                      >
                        Chọn xử lý đổi ô
                      </button>
                    </div>
                  )}
                </Panel>

                {/* Bảng toàn bộ lượt gửi đang hoạt động + Thao tác 1 chạm */}
                <StaffLiveSessionsTable
                  sessions={overview.activeSessions}
                  onConfirmParked={async (s) => {
                    await apiRequest(`/api/sessions/${s.MaLuotGui}/sensor-parked`, {
                      method: 'POST',
                    });
                    notify(true, `Đã xác nhận xe ${s.BienSoXeThucTe} đỗ vào ô ${s.MaODo} (Gờ: Hạ).`);
                    onActionDone();
                  }}
                  onSelectSwap={(s) => {
                    setSwapSessionId(s.MaLuotGui);
                    swapPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    notify(true, `Đã chọn lượt ${s.MaLuotGui} (${s.BienSoXeThucTe}) để đổi ô.`);
                  }}
                  onSendToExit={(s) => {
                    if (s.exitPassValid && s.fee.dueAmount === 0) {
                      setLane1Plate(s.BienSoXeThucTe);
                      setLane1Query(s.BienSoXeThucTe);
                      checkLane1(s.BienSoXeThucTe, false);
                    } else {
                      setLane2SessionId(s.MaLuotGui);
                    }
                    goTab('nv04');
                  }}
                />
              </div>

              <div className="space-y-5 xl:col-span-4">
                <div ref={swapPanelRef}>
                  <Panel title="Xử lý đổi ô khi ô bị chiếm">
                    <div className="space-y-3">
                      <div>
                        <label className={LABEL}>Chọn lượt gửi cần đổi ô</label>
                        <select
                          value={swapSessionId}
                          onChange={(e) => setSwapSessionId(e.target.value)}
                          className={`${INPUT} font-mono-code font-medium tabular-nums`}
                        >
                          {overview.activeSessions.map((s) => (
                            <option key={s.MaLuotGui} value={s.MaLuotGui}>
                              {s.BienSoXeThucTe} · Ô {s.MaODo} ({s.MaLuotGui})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={LABEL}>Chọn ô trống mới cấp phát</label>
                        <select
                          value={swapNewSlot}
                          onChange={(e) => setSwapNewSlot(e.target.value)}
                          className={`${INPUT} font-mono-code font-medium tabular-nums`}
                        >
                          {emptySlots.map((s) => (
                            <option key={s.MaODo} value={s.MaODo}>
                              {s.MaODo} · Tầng {s.Tang} ({s.KhuVuc})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={LABEL}>Lý do đổi ô</label>
                        <input
                          value={swapReason}
                          onChange={(e) => setSwapReason(e.target.value)}
                          placeholder="Nhập lý do đổi ô hoặc chọn gợi ý bên dưới..."
                          className={INPUT}
                        />
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {SWAP_REASON_CHIPS.map((reason) => (
                            <button
                              key={reason}
                              type="button"
                              onClick={() => setSwapReason(reason)}
                              className={`btn-press cursor-pointer rounded-md border px-2 py-1 text-[11.5px] ${
                                swapReason === reason
                                  ? 'border-[#18202C] bg-[#18202C] text-white'
                                  : 'border-[#E5E7EB] bg-[#FAFAFB] text-[#4B5563] hover:bg-[#F3F4F6]'
                              }`}
                            >
                              {reason}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={swapBusy || !swapSessionId || !swapNewSlot}
                        onClick={async () => {
                          if (!swapReason.trim()) {
                            notify(false, 'Vui lòng nhập hoặc chọn lý do đổi ô trước khi xác nhận.');
                            return;
                          }
                          setSwapBusy(true);
                          try {
                            const res = await apiRequest<{
                              MaLuotGuiMoi: string;
                              MaODoMoi: string;
                            }>('/api/staff/swap-slot', {
                              method: 'POST',
                              body: {
                                maLuotGuiCu: swapSessionId,
                                maODoMoi: swapNewSlot,
                                lyDoDoi: swapReason.trim(),
                                maNV: staff.MaNV,
                              },
                            });
                            setSwapReason('');
                            notify(
                              true,
                              `Đã hủy lượt cũ & mở lượt mới ${res.MaLuotGuiMoi} tại ô ${res.MaODoMoi}.`
                            );
                            onActionDone();
                          } catch (e: any) {
                            notify(false, e?.message || 'Không thể đổi ô.');
                          } finally {
                            setSwapBusy(false);
                          }
                        }}
                        className={`${BTN_PRIMARY} w-full`}
                      >
                        {swapBusy ? 'Đang đổi ô...' : 'Xác nhận đổi ô & Mở lượt mới'}
                      </button>
                    </div>
                  </Panel>
                </div>

                {/* Hàng đợi sự cố đầy đủ (không cắt 5 dòng) */}
                <StaffIncidentQueue
                  incidents={overview.incidents}
                  onUpdateStatus={async (maSuCo, nextStatus) => {
                    await apiRequest(`/api/staff/incidents/${maSuCo}/resolve`, {
                      method: 'POST',
                      body: { maNV: staff.MaNV, trangThai: nextStatus },
                    });
                    notify(
                      true,
                      nextStatus === 'DA_XAC_MINH'
                        ? `Đã xác minh hiện trường sự cố ${maSuCo}.`
                        : `Đã hoàn tất & đóng sự cố ${maSuCo}.`
                    );
                    onActionDone();
                  }}
                  onHighlightSlot={(maODo) => {
                    const slot = overview.slots.find((s) => s.MaODo === maODo);
                    if (slot) {
                      setMapFloor(slot.Tang === 'B2' ? 'B2' : 'B1');
                      setMapZone('ALL');
                      setMapStatus('ALL');
                      setMapQuery('');
                      setSelectedBay(slot);
                      notify(true, `Đã chọn ô ${maODo} trên sơ đồ Tầng ${slot.Tang}.`);
                    }
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* ===================== NV03 · MẤT VÉ QR ===================== */}
        {tab === 'nv03' && (
          <div className="space-y-5">
            <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative min-w-[240px] flex-1">
                  <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    value={lostQuery}
                    onChange={(e) => setLostQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && searchLostTicket(lostQuery)}
                    placeholder="Nhập biển số, mã lượt gửi hoặc mã ô (VD: 51K-704.77)..."
                    className={`${INPUT} h-11 pl-10 font-mono-code text-[14px] font-medium tabular-nums`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => searchLostTicket(lostQuery)}
                  className={BTN_PRIMARY}
                >
                  Tìm lượt gửi
                </button>
              </div>

              {/* Danh sách nhanh lượt vãng lai đang gửi để đối chiếu 1 chạm */}
              {walkInActiveSessions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F0F1F3] pt-2.5">
                  <span className="text-[12px] text-[#6B7280]">
                    Khách vãng lai đang gửi ({walkInActiveSessions.length}):
                  </span>
                  {walkInActiveSessions.map((s) => (
                    <button
                      key={s.MaLuotGui}
                      type="button"
                      onClick={() => {
                        setLostQuery(s.BienSoXeThucTe);
                        setLostChecks([false, false, false]);
                        setReissuedTicket(null);
                        searchLostTicket(s.BienSoXeThucTe);
                      }}
                      className="btn-press cursor-pointer rounded-md border border-[#E5E7EB] bg-[#FAFAFB] px-2.5 py-1 text-[12px] text-[#111827] hover:border-[#18202C]"
                    >
                      <span className="font-mono-code font-bold">{s.BienSoXeThucTe}</span> · Ô {s.MaODo}
                    </button>
                  ))}
                </div>
              )}

              {demoMode && walkInActiveSessions.length === 0 && (
                <div className="flex items-center gap-2 text-[12px] text-[#92400E]">
                  <span>Chế độ Demo:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setLostQuery('51K-704.77');
                      searchLostTicket('51K-704.77');
                    }}
                    className="cursor-pointer rounded border border-[#FBD449] bg-[#FEF9E7] px-2 py-0.5 font-mono-code font-medium"
                  >
                    51K-704.77
                  </button>
                </div>
              )}
            </div>

            {/* Nếu có nhiều hơn 1 kết quả khớp → cho chọn từng lượt */}
            {lostResults.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3">
                <span className="text-[12.5px] font-medium text-[#6B7280]">
                  Tìm thấy {lostResults.length} lượt khớp — chọn lượt cần xử lý:
                </span>
                {lostResults.map((r) => (
                  <button
                    key={r.MaLuotGui}
                    type="button"
                    onClick={() => {
                      setSelectedLostId(r.MaLuotGui);
                      setLostChecks([false, false, false]);
                      setReissuedTicket(null);
                    }}
                    className={`btn-press cursor-pointer rounded-lg border px-3 py-1.5 text-[12.5px] ${
                      selectedLost?.MaLuotGui === r.MaLuotGui
                        ? 'border-[#18202C] bg-[#18202C] text-white'
                        : 'border-[#E5E7EB] bg-white text-[#111827]'
                    }`}
                  >
                    <span className="font-mono-code font-bold">{r.BienSoXeThucTe}</span> · {r.MaLuotGui} · Ô{' '}
                    {r.MaODo}
                  </button>
                ))}
              </div>
            )}

            {selectedLost ? (
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                <Panel
                  className="xl:col-span-7"
                  title="Đối chiếu ảnh cổng vào & bằng chứng chủ xe"
                  action={<StatusDot tone="ok">Khớp lượt đang mở</StatusDot>}
                >
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div className="flex min-h-[190px] flex-col justify-between rounded-lg bg-[#18202C] p-4">
                      <span className="font-mono-code text-[11px] font-normal tabular-nums text-[#F3F4F6]">
                        CAM-IN-02 · {formatTimeHm(selectedLost.GioVao)}
                      </span>
                      <div className="mx-auto my-2 rounded-md border-2 border-[#22C55E] bg-white px-4 py-1.5 font-mono-code text-[16px] font-bold tabular-nums text-[#111827]">
                        {selectedLost.BienSoXeThucTe}
                      </div>
                      <span className="font-mono-code text-[11px] font-normal tabular-nums text-[#86EFAC]">
                        Ảnh vào gốc · OCR 99.1%
                      </span>
                    </div>
                    <div className="divide-y divide-[#E5E7EB]">
                      <KV k="Mã lượt gốc (giữ nguyên)" v={selectedLost.MaLuotGui} mono />
                      <KV k="Biển số thực tế" v={selectedLost.BienSoXeThucTe} mono strong />
                      <KV k="Vị trí đang đỗ" v={`Ô ${selectedLost.MaODo} · Tầng ${selectedLost.Tang}`} />
                      <KV
                        k="Thời lượng / Tạm tính"
                        v={`${selectedLost.durationText} · ${formatVnd(selectedLost.fee.dueAmount)}`}
                        mono
                      />
                    </div>
                  </div>

                  <div className="mt-5 border-t border-[#E5E7EB] pt-4">
                    <div className="mb-1 flex items-center justify-between text-[14px] font-semibold text-[#111827]">
                      <span>
                        Danh mục kiểm tra bắt buộc (
                        <span className="tabular-nums">{lostChecks.filter(Boolean).length}/3</span> đạt)
                      </span>
                      {demoMode && !lostChecks.every(Boolean) && (
                        <button
                          type="button"
                          onClick={() => setLostChecks([true, true, true])}
                          className="cursor-pointer text-[12px] font-semibold text-[#B45309] hover:underline"
                        >
                          Tích nhanh 3/3 (Demo)
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-[#E5E7EB]">
                      {[
                        `Đối chiếu ảnh cổng vào (${selectedLost.BienSoXeThucTe}) khớp xe tại ô ${selectedLost.MaODo}`,
                        'Đã kiểm tra Giấy đăng ký xe / CCCD chính chủ phương tiện',
                        `Xác nhận lượt gửi ${selectedLost.MaLuotGui} chưa có giao dịch đóng lượt`,
                      ].map((lbl, idx) => (
                        <label
                          key={idx}
                          className="flex cursor-pointer items-center gap-3 py-2.5 text-[13px] text-[#111827]"
                        >
                          <input
                            type="checkbox"
                            checked={lostChecks[idx]}
                            onChange={(e) =>
                              setLostChecks((prev) =>
                                prev.map((v, i) => (i === idx ? e.target.checked : v))
                              )
                            }
                            className="h-4 w-4 accent-[#18202C]"
                          />
                          <span>{lbl}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4">
                    <label className={LABEL}>Ghi chú xác minh (lưu nhật ký kiểm toán)</label>
                    <input
                      value={lostNote}
                      onChange={(e) => setLostNote(e.target.value)}
                      placeholder="VD: Đã đối chiếu giấy đăng ký xe và CCCD của chủ xe..."
                      className={INPUT}
                    />
                  </div>
                </Panel>

                <div className="space-y-5 xl:col-span-5">
                  <Panel title="Vô hiệu hóa vé cũ & Cấp lại vé QR">
                    <div className="divide-y divide-[#E5E7EB]">
                      {(selectedLost.qrHistory ?? []).length === 0 ? (
                        <div className="py-3 text-[13px] text-[#6B7280]">
                          Lượt này chưa phát hành vé QR giấy trước đó.
                        </div>
                      ) : (
                        (selectedLost.qrHistory ?? []).map((qr: any) => (
                          <div key={qr.MaVeQR} className="flex items-center justify-between gap-3 py-2.5">
                            <div>
                              <div className="font-mono-code text-[13px] font-medium tabular-nums text-[#111827]">
                                {qr.MaVeQR}
                              </div>
                              <div className="text-[12px] tabular-nums text-[#6B7280]">
                                {qr.TrangThaiVe === 'HIEU_LUC'
                                  ? `Hiệu lực từ ${formatTimeHm(qr.ThoiDiemPhatHanh)}`
                                  : `Đã vô hiệu lúc ${formatTimeHm(qr.ThoiDiemVoHieu)}`}
                              </div>
                            </div>
                            <StatusDot tone={qr.TrangThaiVe === 'HIEU_LUC' ? 'ok' : 'off'}>
                              {qr.TrangThaiVe === 'HIEU_LUC' ? 'Đang hiệu lực' : 'Đã vô hiệu'}
                            </StatusDot>
                          </div>
                        ))
                      )}
                    </div>

                    {reissuedTicket && (
                      <div className="mt-4 flex items-center gap-4 border-t border-[#E5E7EB] pt-4">
                        <VietQrMatrix seedText={reissuedTicket.MaVeQR} size={104} />
                        <div className="space-y-1 text-[13px]">
                          <div className="text-[12px] font-semibold text-[#15803D]">
                            Vé QR mới đã cấp lại
                          </div>
                          <div className="font-mono-code font-bold tabular-nums text-[#111827]">
                            {reissuedTicket.MaVeQR}
                          </div>
                          <div className="text-[#6B7280]">
                            Giữ nguyên lượt {reissuedTicket.MaLuotGui} · Vé cũ đã vô hiệu vĩnh viễn.
                          </div>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={reissueBusy || !lostChecks.every(Boolean)}
                      onClick={async () => {
                        setReissueBusy(true);
                        try {
                          const res = await apiRequest<{ newTicket: any }>('/api/staff/reissue-qr', {
                            method: 'POST',
                            body: {
                              maLuotGui: selectedLost.MaLuotGui,
                              maNV: staff.MaNV,
                              ghiChu:
                                lostNote.trim() ||
                                'Đã đối chiếu ảnh xe tại cổng vào và giấy tờ chính chủ.',
                            },
                          });
                          setReissuedTicket(res.newTicket);
                          setLostChecks([false, false, false]);
                          notify(
                            true,
                            `Đã vô hiệu hóa QR cũ & cấp lại vé mới ${res.newTicket.MaVeQR} trên cùng lượt ${selectedLost.MaLuotGui}!`
                          );
                          onActionDone();
                          searchLostTicket(lostQuery);
                        } catch (e: any) {
                          notify(false, e?.message || 'Không thể cấp lại vé QR.');
                        } finally {
                          setReissueBusy(false);
                        }
                      }}
                      className={`${BTN_PRIMARY} mt-4 h-12 w-full`}
                    >
                      {reissueBusy ? 'Đang cấp lại vé...' : 'Vô hiệu hóa QR cũ & Cấp lại vé QR mới'}
                    </button>
                  </Panel>

                  <div className="rounded-xl border border-[#E5E7EB] bg-[#FAFAFB] p-5 text-[13px] text-[#374151]">
                    <div className="mb-1.5 text-[14px] font-semibold text-[#111827]">
                      Nguyên tắc bảo toàn lượt gửi
                    </div>
                    <p>• Không tạo lượt gửi trùng, giữ nguyên giờ vào gốc và biểu phí đang tính.</p>
                    <p className="mt-1">
                      • Vé QR cũ sau khi vô hiệu sẽ bị từ chối ngay khi quét lại tại Kiosk hoặc điện thoại.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-10 text-center text-[14px] text-[#6B7280]">
                {lostQuery.trim()
                  ? `Không tìm thấy lượt gửi đang hoạt động khớp với "${lostQuery}".`
                  : 'Nhập biển số xe, mã lượt gửi hoặc chọn 1 lượt khách vãng lai ở trên để đối chiếu và cấp lại vé QR.'}
              </div>
            )}
          </div>
        )}

        {/* ===================== NV04 · CỔNG RA & THU NGÂN ===================== */}
        {tab === 'nv04' && overview && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {/* Làn 1 */}
            <Panel
              title="Làn 1 · Cổng ra tự động"
              action={
                lane1Result?.allowed ? (
                  <StatusDot tone="ok">Đủ điều kiện mở</StatusDot>
                ) : lane1Result ? (
                  <StatusDot tone="wait">Cần xử lý ở Làn 2</StatusDot>
                ) : (
                  <StatusDot tone="ok">Camera sẵn sàng</StatusDot>
                )
              }
            >
              <p className="-mt-1 mb-3 text-[13px] text-[#6B7280]">
                Camera CAM-OUT-01 · Tìm nhanh biển số hoặc chọn xe đã có quyền ra 15 phút
              </p>

              {/* Tìm nhanh biển số / mã lượt cho Làn 1 */}
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                  <input
                    type="text"
                    value={lane1Query}
                    onChange={(e) => setLane1Query(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (
                          lane1Result?.allowed &&
                          lane1Plate === lane1Query.trim().toUpperCase()
                        ) {
                          checkLane1(lane1Plate, true);
                        } else {
                          const match = overview.activeSessions.find(
                            (s) =>
                              s.BienSoXeThucTe.toUpperCase() === lane1Query.trim().toUpperCase() ||
                              s.MaLuotGui.toUpperCase() === lane1Query.trim().toUpperCase()
                          );
                          checkLane1(match ? match.BienSoXeThucTe : lane1Query, false);
                        }
                      }
                    }}
                    placeholder="Nhập biển số hoặc mã lượt (Enter để kiểm tra / mở)..."
                    className={`${INPUT} pl-9 font-mono-code font-medium`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const match = overview.activeSessions.find(
                      (s) =>
                        s.BienSoXeThucTe.toUpperCase() === lane1Query.trim().toUpperCase() ||
                        s.MaLuotGui.toUpperCase() === lane1Query.trim().toUpperCase()
                    );
                    checkLane1(match ? match.BienSoXeThucTe : lane1Query, false);
                  }}
                  className={`${BTN_GHOST} h-10 shrink-0`}
                >
                  Kiểm tra
                </button>
              </div>

              {/* Danh sách động xe đủ điều kiện ra Làn 1 (exitPassValid) */}
              <div className="mt-3">
                <div className="mb-1.5 text-[12px] font-medium text-[#6B7280]">
                  Xe đủ điều kiện ra Làn 1 ({lane1EligibleSessions.length})
                </div>
                {lane1EligibleSessions.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#FAFAFB] px-3 py-2.5 text-[12.5px] text-[#6B7280]">
                    Chưa có xe nào đang có quyền ra 15 phút. Bạn vẫn có thể nhập biển số để kiểm tra.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {lane1EligibleSessions.map((s) => (
                      <button
                        key={s.MaLuotGui}
                        type="button"
                        onClick={() => {
                          setLane1Query(s.BienSoXeThucTe);
                          checkLane1(s.BienSoXeThucTe, false);
                        }}
                        className={`btn-press cursor-pointer rounded-lg border px-3 py-1.5 font-mono-code text-[12px] font-medium tabular-nums ${
                          lane1Plate === s.BienSoXeThucTe
                            ? 'border-[#18202C] bg-[#18202C] text-white'
                            : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534] hover:border-[#18202C]'
                        }`}
                      >
                        {s.BienSoXeThucTe} ·{' '}
                        {formatCountdownSec(Math.max(0, s.exitPassRemainingSec - overviewTickSec))}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {lane1Result?.session && (() => {
                const liveLane1Left = Math.max(
                  0,
                  (lane1Result.session.exitPassRemainingSec ?? 0) - lane1TickSec
                );
                const liveLane1Valid = Boolean(lane1Result.session.exitPassValid) && liveLane1Left > 0;
                return (
                  <div className="mt-4 flex items-center justify-between rounded-lg bg-[#18202C] p-5 text-white">
                    <div className="space-y-1.5">
                      <div className="text-[12px] text-[#9CA3AF]">Xe tại Làn 1</div>
                      <LicensePlatePill plate={lane1Result.session.BienSoXeThucTe} />
                      <div className="font-mono-code text-[12px] font-normal tabular-nums text-[#D1D5DB]">
                        {lane1Result.session.MaLuotGui} · Ô {lane1Result.session.MaODo}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[12px] text-[#9CA3AF]">
                        {liveLane1Left > 900 ? 'Thời hạn đỗ & ra cổng còn lại' : 'Quyền ra 15 phút còn lại'}
                      </div>
                      <div
                        className={`font-mono-code text-[30px] font-bold tabular-nums ${
                          liveLane1Valid ? 'text-[#4ADE80]' : 'text-[#F87171]'
                        }`}
                      >
                        {liveLane1Valid ? formatCountdownSec(liveLane1Left) : 'Hết hạn'}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="mt-4 divide-y divide-[#E5E7EB] border-y border-[#E5E7EB]">
                {[
                  ['Khớp biển số với lượt gửi đang hoạt động', lane1Result?.checks?.plateMatched],
                  ['Đã thanh toán đủ', lane1Result?.checks?.paidInFull],
                  ['Quyền ra bãi còn hiệu lực', lane1Result?.checks?.exitPassValid],
                ].map(([lbl, ok]) => (
                  <div key={String(lbl)} className="flex items-center justify-between py-2.5 text-[13px]">
                    <span className="text-[#111827]">{lbl}</span>
                    <StatusDot tone={ok ? 'ok' : 'wait'}>{ok ? 'Đạt' : 'Chưa đạt'}</StatusDot>
                  </div>
                ))}
              </div>

              <div
                className={`mt-4 rounded-lg border px-3.5 py-3 text-[13px] font-medium ${
                  lastLane1Opened
                    ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
                    : lane1Result?.allowed
                      ? 'border-[#E5E7EB] bg-[#FAFAFB] text-[#15803D]'
                      : 'border-[#E5E7EB] bg-[#FAFAFB] text-[#92400E]'
                }`}
              >
                {lastLane1Opened
                  ? `Làn 1 đã tự động mở barie & đóng lượt gửi cho xe ${lastLane1Opened}.`
                  : lane1Result?.reason ?? 'Chọn một xe đủ điều kiện hoặc nhập biển số để kiểm tra Làn 1.'}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={!lane1Result?.allowed}
                  onClick={() => checkLane1(lane1Plate, true)}
                  className={`${BTN_PRIMARY} h-12`}
                >
                  Mở barie Làn 1 &amp; Đóng lượt
                </button>
                <button
                  type="button"
                  disabled={!lane1Result?.session}
                  onClick={() => {
                    if (lane1Result?.session) {
                      setLane2SessionId(lane1Result.session.MaLuotGui);
                      notify(true, `Đã điều hướng xe ${lane1Plate} sang Quầy Làn 2.`);
                    }
                  }}
                  className={`${BTN_DARK} h-12`}
                >
                  Chuyển sang Làn 2 →
                </button>
              </div>
            </Panel>

            {/* Làn 2 */}
            <div className="space-y-5">
              <Panel
                title="Làn 2 · Quầy thu ngân & Hỗ trợ"
                action={<StatusDot tone="wait">Thu ngân Làn 2</StatusDot>}
              >
                <p className="-mt-1 mb-3 text-[13px] text-[#6B7280]">
                  Thu tiền mặt, thu phí quá 15 phút quyền ra và mở barie.
                </p>

                {/* Tìm nhanh & danh sách 1 chạm xe cần thu phí */}
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                    <input
                      type="text"
                      value={lane2Query}
                      onChange={(e) => setLane2Query(e.target.value)}
                      placeholder="Tìm biển số, mã lượt hoặc mã ô cần thu phí..."
                      className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] pl-8 pr-3 text-[13px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                    />
                  </div>

                  <div className="thin-scroll flex max-h-[126px] flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] p-2">
                    {lane2FilteredSessions.length === 0 ? (
                      <span className="px-2 py-1 text-[12px] text-[#6B7280]">
                        Không có lượt gửi khớp từ khóa.
                      </span>
                    ) : (
                      lane2FilteredSessions.map((s) => {
                        const selected = lane2Session?.MaLuotGui === s.MaLuotGui;
                        return (
                          <button
                            key={s.MaLuotGui}
                            type="button"
                            onClick={() => setLane2SessionId(s.MaLuotGui)}
                            className={`btn-press cursor-pointer rounded-lg border px-2.5 py-1.5 text-left text-[12px] ${
                              selected
                                ? 'border-[#18202C] bg-[#18202C] text-white'
                                : 'border-[#E5E7EB] bg-white text-[#111827] hover:border-[#18202C]'
                            }`}
                          >
                            <span className="font-mono-code font-bold">{s.BienSoXeThucTe}</span>
                            <span
                              className={`ml-1.5 font-mono-code text-[11.5px] font-medium tabular-nums ${
                                selected ? 'text-[#FBD449]' : 'text-[#B45309]'
                              }`}
                            >
                              {formatVnd(s.fee.dueAmount)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {lane2Session && (
                  <>
                    <div className="mt-4 flex items-center justify-between gap-3 border-y border-[#E5E7EB] py-3">
                      <div>
                        <LicensePlatePill plate={lane2Session.BienSoXeThucTe} />
                        <p className="mt-1.5 text-[12px] tabular-nums text-[#6B7280]">
                          Lượt {lane2Session.MaLuotGui} · Ô {lane2Session.MaODo} · Thời lượng{' '}
                          {formatDurationHms(
                            computeElapsedSec(
                              lane2Session.GioVao,
                              overview.now,
                              lane2Session.fee.durationMinutes,
                              overviewTickSec
                            )
                          )}
                        </p>
                      </div>
                      {lane2Session.fee.paidAmount > 0 && lane2Session.fee.dueAmount > 0 ? (
                        <UrgentTag>Quá hạn quyền ra 15 phút</UrgentTag>
                      ) : (
                        <StatusDot tone="wait">Thanh toán trực tiếp</StatusDot>
                      )}
                    </div>

                    <div className="divide-y divide-[#E5E7EB]">
                      <KV k="Tổng phí toàn lượt" v={formatVnd(lane2Session.fee.totalFee)} mono />
                      <KV
                        k="Đã thanh toán trước"
                        v={`- ${formatVnd(lane2Session.fee.paidAmount)}`}
                        mono
                      />
                      <div className="flex items-center justify-between py-3">
                        <span className="text-[14px] font-medium text-[#111827]">
                          Số tiền cần thu thêm
                        </span>
                        <span className="font-mono-code text-[26px] font-bold tabular-nums text-[#111827]">
                          {formatVnd(lane2Session.fee.dueAmount)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-2.5">
                      {(
                        [
                          ['TIEN_MAT_QUAY', 'Thu tiền mặt tại quầy'],
                          ['VIETQR_KIOSK', 'Quét VietQR bổ sung'],
                        ] as const
                      ).map(([m, lbl]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setLane2Method(m)}
                          className={`btn-press h-10 cursor-pointer rounded-lg border text-[13px] ${
                            lane2Method === m
                              ? 'border-[#18202C] bg-[#18202C] font-medium text-white'
                              : 'border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#FAFAFB]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    {lane2Method === 'TIEN_MAT_QUAY' && (
                      <div className="mt-4 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className={LABEL}>Tiền khách đưa</label>
                            <input
                              type="number"
                              step={5000}
                              min={0}
                              value={cashGiven}
                              onChange={(e) => setCashGiven(Number(e.target.value))}
                              className={`${INPUT} h-12 font-mono-code text-[20px] font-bold tabular-nums`}
                            />
                          </div>
                          <div>
                            <label className={LABEL}>Tiền thối lại khách</label>
                            <div className="flex h-12 items-center rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] px-3 font-mono-code text-[20px] font-bold tabular-nums text-[#15803D]">
                              {formatVnd(Math.max(0, cashGiven - lane2Session.fee.dueAmount))}
                            </div>
                          </div>
                        </div>

                        {/* 4 nút mệnh giá thông minh: Vừa đủ, 50k, 100k, 200k */}
                        <div className="grid grid-cols-4 gap-2">
                          {[
                            { val: lane2Session.fee.dueAmount, label: 'Vừa đủ' },
                            { val: 50000, label: '50.000 đ' },
                            { val: 100000, label: '100.000 đ' },
                            { val: 200000, label: '200.000 đ' },
                          ].map((btn) => (
                            <button
                              key={btn.label}
                              type="button"
                              onClick={() => setCashGiven(btn.val)}
                              className={`btn-press h-9 cursor-pointer rounded-lg border text-[12px] font-medium tabular-nums ${
                                cashGiven === btn.val
                                  ? 'border-[#18202C] bg-[#18202C] text-white'
                                  : 'border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#FAFAFB]'
                              }`}
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {lane2Method === 'VIETQR_KIOSK' && (
                      <div className="mt-4 flex items-center gap-4 rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] p-4">
                        <div className="rounded-lg border border-[#E5E7EB] bg-white p-2">
                          <VietQrMatrix seedText={`LANE2-${lane2Session.MaLuotGui}`} size={136} />
                        </div>
                        <div className="space-y-1 text-[13px]">
                          <div className="font-semibold text-[#111827]">
                            Mã VietQR thu bổ sung tại Làn 2
                          </div>
                          <div className="font-mono-code text-[18px] font-bold tabular-nums text-[#111827]">
                            {formatVnd(lane2Session.fee.dueAmount)}
                          </div>
                          <p className="text-[12px] text-[#6B7280]">
                            Đưa mã cho tài xế quét bằng ứng dụng ngân hàng, sau đó bấm xác nhận bên dưới để mở barie.
                          </p>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={lane2Busy}
                      onClick={async () => {
                        setLane2Busy(true);
                        try {
                          const res = await apiRequest<{ soTienThu: number; tienThoi: number }>(
                            '/api/gate/exit/lane2',
                            {
                              method: 'POST',
                              body: {
                                maLuotGui: lane2Session.MaLuotGui,
                                phuongThuc: lane2Method,
                                tienKhachDua: cashGiven,
                                maNV: staff.MaNV,
                              },
                            }
                          );
                          notify(
                            true,
                            `Đã thu ${formatVnd(res.soTienThu)}${
                              lane2Method === 'TIEN_MAT_QUAY'
                                ? ` (thối ${formatVnd(res.tienThoi)})`
                                : ''
                            } & Mở barie Làn 2 thành công!`
                          );
                          onActionDone();
                        } catch (e: any) {
                          notify(false, e?.message || 'Không thể thu phí tại Làn 2.');
                        } finally {
                          setLane2Busy(false);
                        }
                      }}
                      className={`${BTN_PRIMARY} mt-4 h-12 w-full`}
                    >
                      {lane2Busy
                        ? 'Đang xử lý...'
                        : `Xác nhận thu ${formatVnd(lane2Session.fee.dueAmount)} & Mở barie Làn 2`}
                    </button>
                  </>
                )}
              </Panel>

              <div className="flex items-center justify-between rounded-xl bg-[#18202C] p-5 text-white">
                <div>
                  <div className="text-[13px] text-[#9CA3AF]">
                    Tổng thu tiền mặt ca trực ({staff.MaNV})
                  </div>
                  <div className="mt-1 text-[20px] font-semibold tabular-nums">
                    {formatVnd(overview.revenue.cash.amount)}{' '}
                    <span className="text-[13px] font-normal text-[#9CA3AF]">
                      ({overview.revenue.cash.count} lượt)
                    </span>
                  </div>
                </div>
                <span className="inline-flex items-center gap-2 text-[13px] text-white/80">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                  Khớp sổ ca
                </span>
              </div>
            </div>
          </div>
        )}
      </AppShell>
    </div>
  );
}
