import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  HelpCircle,
  Home,
  LogIn,
  LogOut,
  Map as MapIcon,
  Monitor,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import {
  BrandBadge,
  LicensePlatePill,
  StatusBadge,
  VietQrMatrix,
} from '../../components/DesignPrimitives';
import { ParkingFloorplanMap } from '../../components/ParkingFloorplanMap';
import { FillBar, Sheet } from '../../components/Shell';
import type { EnrichedSession, OverviewData, SlotItem } from '../../hooks/useSmarkingLive';
import {
  apiRequest,
  computeElapsedSec,
  formatCountdownSec,
  formatDateTimeVi,
  formatDurationHms,
  formatTimeHm,
  formatVnd,
  slotTypeLabel,
  viLabel,
} from '../../lib/api';
import { GuestFlowViews } from './GuestFlowViews';
import { AccountProfilePanel } from './components/AccountProfilePanel';
import { CustomerSupportSheet } from './components/CustomerSupportSheet';
import {
  LiveCountdownBanner,
  computeReservationRemainingSec,
} from './components/LiveCountdownBanner';
import { SlotBookingPanel } from './components/SlotBookingPanel';

interface CustomerDashboard {
  now: string;
  account: {
    MaTK: string;
    HoTen: string;
    SDT: string;
    Email: string | null;
    NgayTao?: string | null;
  };
  vehicles: Array<{
    MaPhuongTien: string;
    BienSoXe: string;
    SoGiayDangKiXe: string;
    TrangThaiPhuongTien: string;
  }>;
  reservations: Array<{
    MaDatCho: string;
    GioDuKienDen: string;
    ThoiDiemHetHan: string;
    ThoiLuongDuKienGio?: number | null;
    TrangThaiDatCho: string;
    MaPhuongTien: string;
    BienSoXe: string;
    MaODo: string;
    Tang: string;
    KhuVuc: string;
    remainingSec?: number;
  }>;
  activeSessions: EnrichedSession[];
  historySessions: Array<
    EnrichedSession & {
      lastTx?: { PhuongThucThanhToan?: string; MaGiaoDich?: string } | null;
    }
  >;
}

type MobileView =
  | 'auth'
  | 'guest'
  | 'home'
  | 'map'
  | 'session'
  | 'payMethod'
  | 'payQr'
  | 'ticket'
  | 'account';

type AccountTab = 'reservations' | 'vehicles' | 'profile' | 'history';
type SlotStatusFilter = 'ALL' | 'TRONG' | 'GIU_CHO' | 'DANG_DO' | 'BAO_TRI';

const PENDING_SLOT_KEY = 'smarking_pending_slot';

const VIEW_TO_PATH: Record<MobileView, string> = {
  home: '/mobile',
  auth: '/mobile/login',
  map: '/mobile/map',
  session: '/mobile/session',
  payMethod: '/mobile/pay',
  payQr: '/mobile/pay/qr',
  ticket: '/mobile/ticket',
  guest: '/mobile/guest',
  account: '/mobile/account',
};

function resolveViewFromPath(pathname: string, hasAccount: boolean): MobileView {
  const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/mobile';
  if (clean === '/mobile/login') return 'auth';
  if (clean === '/mobile/map') return 'map';
  if (clean === '/mobile/session') return 'session';
  if (clean === '/mobile/pay/qr') return 'payQr';
  if (clean === '/mobile/pay') return 'payMethod';
  if (clean === '/mobile/ticket') return 'ticket';
  if (clean === '/mobile/guest') return 'guest';
  if (clean === '/mobile/account') return 'account';
  return hasAccount ? 'home' : 'auth';
}

function useHeld<T>(v: T | null): T | null {
  const ref = useRef<T | null>(v);
  if (v !== null) ref.current = v;
  return v !== null ? v : ref.current;
}

function getEffectiveSlotStatus(slot: SlotItem): Exclude<SlotStatusFilter, 'ALL'> {
  if (slot.TrangThaiODo === 'BAO_TRI' || slot.ChoPhepCapPhat === 0) return 'BAO_TRI';
  return slot.TrangThaiODo;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseServerNow(sqlStr?: string | null): Date {
  if (!sqlStr) return new Date();
  const d = new Date(sqlStr.includes('T') ? sqlStr : sqlStr.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function toDateInputValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toTimeInputValue(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function MobilePortal({
  overview,
  liveVersion,
  onActionDone,
  embedded = false,
  pathname = '/mobile',
  search = '',
  onNavigate,
  demoMode = false,
}: {
  overview: OverviewData | null;
  liveVersion: number;
  onActionDone: () => void;
  embedded?: boolean;
  pathname?: string;
  search?: string;
  onNavigate?: (path: string) => void;
  demoMode?: boolean;
}) {
  const [accountId, setAccountId] = useState<string | null>(() =>
    localStorage.getItem('smarking_maTK')
  );
  const [dashboard, setDashboard] = useState<CustomerDashboard | null>(null);
  const [internalView, setInternalView] = useState<MobileView>(() =>
    localStorage.getItem('smarking_maTK') ? 'home' : 'auth'
  );
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const useRouting = !embedded && Boolean(onNavigate);
  const view: MobileView = useRouting
    ? resolveViewFromPath(pathname, Boolean(accountId))
    : internalView;

  const goView = useCallback(
    (next: MobileView, query?: string) => {
      if (useRouting && onNavigate) {
        const base = VIEW_TO_PATH[next];
        onNavigate(query ? `${base}?${query}` : base);
      } else {
        setInternalView(next);
      }
    },
    [useRouting, onNavigate]
  );

  // Auth states (rỗng mặc định ở chế độ sản phẩm thật)
  const [authRole, setAuthRole] = useState<'customer' | 'staff' | 'admin'>('customer');
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [loginId, setLoginId] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [internalUser, setInternalUser] = useState('');
  const [internalPw, setInternalPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [regForm, setRegForm] = useState({
    hoTen: '',
    sdt: '',
    bienSoXe: '',
    soGiayDangKiXe: '',
    email: '',
    password: '',
  });
  const [authBusy, setAuthBusy] = useState(false);

  // Map & Booking states
  const [floor, setFloor] = useState<'B1' | 'B2'>('B1');
  const [statusFilter, setStatusFilter] = useState<SlotStatusFilter>('ALL');
  const [slotFilter, setSlotFilter] = useState<string>('ALL');
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [pendingSlotCode, setPendingSlotCode] = useState<string | null>(null);
  const [bookVehicleId, setBookVehicleId] = useState<string>('');
  const [arrivalDate, setArrivalDate] = useState<string>(() => {
    const d = new Date(Date.now() + 10 * 60_000);
    return toDateInputValue(d);
  });
  const [arrivalTime, setArrivalTime] = useState<string>(() => {
    const d = new Date(Date.now() + 10 * 60_000);
    return toTimeInputValue(d);
  });
  const [durationHours, setDurationHours] = useState<number>(2);
  const arrivalTouchedRef = useRef(false);
  const [bookBusy, setBookBusy] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsDesktopViewport(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Đồng bộ ngày giờ mặc định với đồng hồ hệ thống (kể cả khi tua DemoSimulatorDrawer)
  useEffect(() => {
    if (!overview?.now || arrivalTouchedRef.current) return;
    const base = new Date(parseServerNow(overview.now).getTime() + 10 * 60_000);
    setArrivalDate(toDateInputValue(base));
    setArrivalTime(toTimeInputValue(base));
  }, [overview?.now]);

  const applyQuickArrivalDelay = useCallback(
    (mins: number) => {
      arrivalTouchedRef.current = true;
      const base = new Date(parseServerNow(overview?.now).getTime() + mins * 60_000);
      setArrivalDate(toDateInputValue(base));
      setArrivalTime(toTimeInputValue(base));
    },
    [overview?.now]
  );

  // Active session & Payment flow
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [showSupportSheet, setShowSupportSheet] = useState(false);
  const [payMethod, setPayMethod] = useState<
    'VIETQR' | 'VI_DIEN_TU' | 'THE_NGAN_HANG' | 'KIOSK'
  >('VIETQR');
  const [payPlan, setPayPlan] = useState<'BOOKED_PACKAGE' | 'ACTUAL'>('BOOKED_PACKAGE');
  const [paymentReq, setPaymentReq] = useState<{
    MaYeuCau: string;
    SoTienYeuCau: number;
    MaLuotGui: string;
    expiresLeft: number;
    payMode?: 'BOOKED_PACKAGE' | 'ACTUAL';
    bookedDurationHours?: number | null;
  } | null>(null);
  const [paidResult, setPaidResult] = useState<{
    session: EnrichedSession;
    transaction: { MaGiaoDich: string; SoTien: number; ThoiDiemThanhToan: string };
    exitPass: { MaQuyenRa: string; ThoiDiemHetHan: string };
  } | null>(null);
  const [payBusy, setPayBusy] = useState(false);

  // Account tabs & Sheets
  const [accTab, setAccTab] = useState<AccountTab>('reservations');
  const [histFilter, setHistFilter] = useState<'ALL' | 'DONE' | 'CANCELLED'>('ALL');
  const [cancelTarget, setCancelTarget] = useState<
    CustomerDashboard['reservations'][number] | null
  >(null);
  const [removeVehicleTarget, setRemoveVehicleTarget] = useState<
    CustomerDashboard['vehicles'][number] | null
  >(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [newVeh, setNewVeh] = useState({ bienSoXe: '', soGiayDangKiXe: '', setDefault: true });

  const heldSlot = useHeld(selectedSlot);
  const heldCancel = useHeld(cancelTarget);
  const heldRemoveVeh = useHeld(removeVehicleTarget);
  const shownToast = useHeld(toast);

  const urlParams = useMemo(() => new URLSearchParams(search), [search]);

  useEffect(() => {
    if (!useRouting) return;
    if (view === 'map') {
      const f = urlParams.get('floor')?.toUpperCase();
      if (f === 'B1' || f === 'B2') setFloor(f);
      const t = urlParams.get('type')?.toUpperCase();
      if (
        t === 'ALL' ||
        t === 'GAN_THANG_MAY' ||
        t === 'XE_DIEN_EV' ||
        t === 'O_RONG' ||
        t === 'TIEU_CHUAN'
      ) {
        setSlotFilter(t);
      }
      const st = urlParams.get('status')?.toUpperCase();
      if (
        st === 'ALL' ||
        st === 'TRONG' ||
        st === 'GIU_CHO' ||
        st === 'DANG_DO' ||
        st === 'BAO_TRI'
      ) {
        setStatusFilter(st);
      }
    } else if (view === 'account') {
      const tb = urlParams.get('tab');
      if (tb === 'reservations' || tb === 'vehicles' || tb === 'profile' || tb === 'history') {
        setAccTab(tb);
      }
    }
  }, [useRouting, view, urlParams]);

  // Pre-login Map Flow: mở sẵn ô đã chọn sau khi đăng nhập
  useEffect(() => {
    if (!pendingSlotCode || !overview) return;
    const found = overview.slots.find((s) => s.MaODo === pendingSlotCode);
    if (found) {
      setFloor(found.Tang === 'B2' ? 'B2' : 'B1');
      setStatusFilter('ALL');
      setSlotFilter('ALL');
      setSelectedSlot(found);
      setPendingSlotCode(null);
    }
  }, [pendingSlotCode, overview]);

  // Giữ selectedSlot luôn phản ánh dữ liệu real-time mới nhất từ overview (cho MỌI trạng thái ô)
  useEffect(() => {
    if (!selectedSlot || !overview) return;
    const latest = overview.slots.find((s) => s.MaODo === selectedSlot.MaODo);
    if (latest && latest !== selectedSlot) {
      setSelectedSlot(latest);
    }
  }, [overview, selectedSlot]);

  const showNotice = useCallback((type: 'ok' | 'err', msg: string) => {
    setToast({ type, msg });
    window.setTimeout(() => setToast((t) => (t?.msg === msg ? null : t)), 3800);
  }, []);

  const loadDashboard = useCallback(async (id: string) => {
    try {
      const data = await apiRequest<CustomerDashboard>(
        `/api/customer/${encodeURIComponent(id)}/dashboard`
      );
      setDashboard(data);
      const defVeh =
        data.vehicles.find((v) => v.TrangThaiPhuongTien === 'MAC_DINH') ?? data.vehicles[0];
      if (defVeh) {
        setBookVehicleId((prev) =>
          prev && data.vehicles.some((v) => v.MaPhuongTien === prev) ? prev : defVeh.MaPhuongTien
        );
      }
    } catch {
      localStorage.removeItem('smarking_maTK');
      setAccountId(null);
      setDashboard(null);
    }
  }, []);

  useEffect(() => {
    if (accountId) loadDashboard(accountId);
  }, [accountId, liveVersion, loadDashboard]);

  // Tick đếm ngược cho VietQR (M07)
  useEffect(() => {
    if (view !== 'payQr' || !paymentReq) return;
    const t = window.setInterval(() => {
      setPaymentReq((prev) =>
        prev ? { ...prev, expiresLeft: Math.max(0, prev.expiresLeft - 1) } : null
      );
    }, 1000);
    return () => window.clearInterval(t);
  }, [view, paymentReq?.MaYeuCau]);

  // Tick đếm xuôi/ngược từng giây cho thời gian đỗ (M02/M05), Vé điện tử (M08) và thẻ Đặt chỗ
  const [liveTickSec, setLiveTickSec] = useState(0);
  useEffect(() => {
    setLiveTickSec(0);
    const t = window.setInterval(() => setLiveTickSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [liveVersion, dashboard?.now, overview?.now]);

  const defaultVehicle = useMemo(
    () =>
      dashboard?.vehicles.find((v) => v.TrangThaiPhuongTien === 'MAC_DINH') ??
      dashboard?.vehicles[0],
    [dashboard]
  );

  // Hạng mục 3: Hỗ trợ ĐA XE (.filter() thay cho .find())
  const activeReservations = useMemo(
    () => dashboard?.reservations.filter((r) => r.TrangThaiDatCho === 'GIU_CHO') ?? [],
    [dashboard]
  );

  const exitPassSessions = useMemo(
    () =>
      dashboard?.activeSessions.filter(
        (s) => s.exitPassValid && s.exitPassRemainingSec > 0
      ) ?? [],
    [dashboard]
  );

  // Danh sách biển số thuộc tài khoản đang đăng nhập (để đánh dấu "Xe bạn" và che xe khách khác)
  const ownPlates = useMemo(
    () => (dashboard?.vehicles ?? []).map((v) => v.BienSoXe),
    [dashboard]
  );

  // Các xe chưa có đặt chỗ & chưa đang đỗ (để hiện nút "+ Đặt thêm chỗ cho xe khác")
  const freeVehiclesForBooking = useMemo(() => {
    if (!dashboard) return [];
    const busyVehicleIds = new Set(activeReservations.map((r) => r.MaPhuongTien));
    const busyPlates = new Set(
      dashboard.activeSessions.map((s) => s.BienSoXeThucTe.trim().toUpperCase())
    );
    return dashboard.vehicles.filter(
      (v) =>
        !busyVehicleIds.has(v.MaPhuongTien) &&
        !busyPlates.has(v.BienSoXe.trim().toUpperCase())
    );
  }, [dashboard, activeReservations]);

  const selectedSession = useMemo(() => {
    if (!dashboard || dashboard.activeSessions.length === 0) return null;
    return (
      dashboard.activeSessions.find((s) => s.MaLuotGui === activeSessionId) ??
      dashboard.activeSessions[0]
    );
  }, [dashboard, activeSessionId]);

  const hasPrepaidPackageOption = Boolean(
    selectedSession?.prepaidPackage &&
      !selectedSession.prepaidPackage.isPrepaidComplete &&
      selectedSession.prepaidPackage.dueAmount > 0
  );

  useEffect(() => {
    if (view === 'payMethod') {
      setPayPlan(hasPrepaidPackageOption ? 'BOOKED_PACKAGE' : 'ACTUAL');
    }
  }, [view, selectedSession?.MaLuotGui, hasPrepaidPackageOption]);

  const effectivePaidResult = useMemo(() => {
    if (paidResult) return paidResult;
    const firstExit = exitPassSessions[0];
    if (firstExit && firstExit.exitPass) {
      return {
        session: firstExit,
        transaction: {
          MaGiaoDich: 'DA-XAC-NHAN',
          SoTien: firstExit.fee.paidAmount || firstExit.fee.totalFee,
          ThoiDiemThanhToan: firstExit.exitPass.ThoiDiemBatDau,
        },
        exitPass: {
          MaQuyenRa: firstExit.exitPass.MaQuyenRa,
          ThoiDiemHetHan: firstExit.exitPass.ThoiDiemHetHan,
        },
      };
    }
    return null;
  }, [paidResult, exitPassSessions]);

  // ---- TÍNH TOÁN SƠ ĐỒ 20 Ô/TẦNG + LỌC 4 TRẠNG THÁI + GOM NHÓM THEO KHU ----
  const floorSlots = useMemo(
    () => (overview?.slots ?? []).filter((s) => s.Tang === floor),
    [overview, floor]
  );

  const floorStatusCounts = useMemo(() => {
    const counts = { ALL: floorSlots.length, TRONG: 0, GIU_CHO: 0, DANG_DO: 0, BAO_TRI: 0 };
    for (const s of floorSlots) {
      counts[getEffectiveSlotStatus(s)] += 1;
    }
    return counts;
  }, [floorSlots]);

  const filteredSlots = useMemo(() => {
    return floorSlots.filter((s) => {
      if (statusFilter !== 'ALL' && getEffectiveSlotStatus(s) !== statusFilter) return false;
      if (slotFilter !== 'ALL' && s.LoaiODo !== slotFilter) return false;
      return true;
    });
  }, [floorSlots, statusFilter, slotFilter]);

  const highlightedSlotIds = useMemo(() => {
    if (statusFilter === 'ALL' && slotFilter === 'ALL') return null;
    return new Set(filteredSlots.map((s) => s.MaODo));
  }, [statusFilter, slotFilter, filteredSlots]);

  const floorNearestAvailable = useMemo(() => {
    if (!overview) return null;
    const isAvail = (s: SlotItem) => s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1;
    return (
      overview.slots.find((s) => s.Tang === floor && s.LoaiODo === 'GAN_THANG_MAY' && isAvail(s)) ??
      overview.slots.find((s) => s.Tang === floor && isAvail(s)) ??
      overview.slots.find(isAvail) ??
      null
    );
  }, [overview, floor]);

  // Tìm ô trống gần nhất cho nút gợi ý 1 chạm khi khách chạm vào ô đang bận / bảo trì
  const findNearestAvailableFor = useCallback(
    (target: SlotItem | null): SlotItem | null => {
      if (!overview || !target) return null;
      const isAvail = (s: SlotItem) => s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1;
      const sameZone = overview.slots.find(
        (s) => s.Tang === target.Tang && s.KhuVuc === target.KhuVuc && isAvail(s)
      );
      if (sameZone) return sameZone;
      const sameFloor = overview.slots.find((s) => s.Tang === target.Tang && isAvail(s));
      if (sameFloor) return sameFloor;
      return overview.slots.find(isAvail) ?? null;
    },
    [overview]
  );

  const guestTicketQuickList = useMemo(() => {
    if (!overview) return [];
    return overview.activeSessions
      .filter((s) => s.LoaiKhach === 'VANG_LAI')
      .map((s) => ({ MaLuotGui: s.MaLuotGui, MaODo: s.MaODo, BienSoChe: s.BienSoChe }));
  }, [overview]);

  const storedPendingSlot =
    typeof window !== 'undefined' ? sessionStorage.getItem(PENDING_SLOT_KEY) : null;

  // ---- HANDLERS ----
  function finishAuthAndRedirect(hoTen: string, isRegister: boolean) {
    const savedSlot = sessionStorage.getItem(PENDING_SLOT_KEY);
    if (savedSlot) {
      sessionStorage.removeItem(PENDING_SLOT_KEY);
      setPendingSlotCode(savedSlot);
      const found = overview?.slots.find((s) => s.MaODo === savedSlot);
      if (found) {
        setFloor(found.Tang === 'B2' ? 'B2' : 'B1');
        setStatusFilter('ALL');
        setSlotFilter('ALL');
        setSelectedSlot(found);
      }
      goView('map');
      showNotice(
        'ok',
        `${isRegister ? 'Đăng ký thành công' : `Xin chào ${hoTen}`} · Mở sẵn ô ${savedSlot}!`
      );
    } else {
      goView('home');
      showNotice(
        'ok',
        isRegister ? 'Đăng ký tài khoản và liên kết xe thành công!' : `Xin chào ${hoTen}!`
      );
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ account: { MaTK: string; HoTen: string } }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: { identifier: loginId, password: loginPw },
        }
      );
      localStorage.setItem('smarking_maTK', res.account.MaTK);
      setAccountId(res.account.MaTK);
      await loadDashboard(res.account.MaTK);
      finishAuthAndRedirect(res.account.HoTen, false);
    } catch (err: any) {
      showNotice('err', err?.message || 'Đăng nhập thất bại.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleInternalLogin(e: React.FormEvent) {
    e.preventDefault();
    if (authRole === 'customer') return;
    setAuthBusy(true);
    try {
      const res = await apiRequest<{
        staff: { MaNV: string; HoTen: string; VaiTro: string; TenDangNhap: string };
        simToken?: string;
      }>('/api/staff/login', {
        method: 'POST',
        body: { tenDangNhap: internalUser.trim(), password: internalPw },
      });

      if (authRole === 'admin') {
        if (res.staff.VaiTro !== 'QUAN_LY') {
          showNotice('err', 'Tài khoản này không có quyền Quản lý bãi xe. Vui lòng chọn tab Nhân viên.');
          return;
        }
        localStorage.setItem('smarking_admin', JSON.stringify(res.staff));
        if (res.simToken) localStorage.setItem('smarking_admin_token', res.simToken);
        onNavigate?.('/admin');
        return;
      }

      localStorage.setItem('smarking_staff', JSON.stringify(res.staff));
      onNavigate?.('/staff');
    } catch (err: any) {
      showNotice('err', err?.message || 'Đăng nhập tài khoản nội bộ thất bại.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ account: { MaTK: string; HoTen: string } }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: regForm,
        }
      );
      localStorage.setItem('smarking_maTK', res.account.MaTK);
      setAccountId(res.account.MaTK);
      await loadDashboard(res.account.MaTK);
      onActionDone();
      finishAuthAndRedirect(res.account.HoTen, true);
    } catch (err: any) {
      showNotice('err', err?.message || 'Đăng ký tài khoản thất bại.');
    } finally {
      setAuthBusy(false);
    }
  }

  function handleRequireLoginFromMap(slotCode: string, mode: 'login' | 'register') {
    sessionStorage.setItem(PENDING_SLOT_KEY, slotCode);
    setAuthTab(mode);
    setSelectedSlot(null);
    goView('auth');
  }

  async function handleConfirmBooking() {
    if (!accountId || !selectedSlot) return;
    const vehId = bookVehicleId || defaultVehicle?.MaPhuongTien;
    if (!vehId) {
      showNotice('err', 'Vui lòng chọn phương tiện để đặt chỗ.');
      return;
    }
    if (!arrivalDate || !arrivalTime) {
      showNotice('err', 'Vui lòng chọn đầy đủ ngày và giờ dự kiến đến.');
      return;
    }
    setBookBusy(true);
    try {
      const res = await apiRequest<{
        MaDatCho: string;
        MaODo: string;
        ThoiDiemHetHan?: string;
      }>('/api/reservations', {
        method: 'POST',
        body: {
          maTK: accountId,
          maPhuongTien: vehId,
          maODo: selectedSlot.MaODo,
          expectedArrival: `${arrivalDate} ${arrivalTime}:00`,
          expectedDurationHours: durationHours,
        },
      });
      setSelectedSlot(null);
      arrivalTouchedRef.current = false;
      await loadDashboard(accountId);
      onActionDone();
      setAccTab('reservations');
      goView('account', 'tab=reservations');
      showNotice(
        'ok',
        `Đã giữ ô ${res.MaODo} (${res.MaDatCho}) · dự kiến ${durationHours} giờ · hạn vào ${formatTimeHm(res.ThoiDiemHetHan)}!`
      );
    } catch (err: any) {
      showNotice('err', err?.message || 'Không thể đặt chỗ.');
    } finally {
      setBookBusy(false);
    }
  }

  async function handleCancelReservation() {
    if (!cancelTarget || !accountId) return;
    try {
      await apiRequest(`/api/reservations/${encodeURIComponent(cancelTarget.MaDatCho)}/cancel`, {
        method: 'POST',
      });
      const freed = cancelTarget.MaODo;
      setCancelTarget(null);
      await loadDashboard(accountId);
      onActionDone();
      showNotice('ok', `Đã hủy giữ chỗ và giải phóng ô ${freed}.`);
    } catch (err: any) {
      showNotice('err', err?.message || 'Không thể hủy đặt chỗ.');
    }
  }

  async function handleAddVehicle(e: React.FormEvent) {
    e.preventDefault();
    if (!accountId) return;
    try {
      await apiRequest(`/api/customer/${encodeURIComponent(accountId)}/vehicles`, {
        method: 'POST',
        body: newVeh,
      });
      setShowAddVehicle(false);
      setNewVeh({ bienSoXe: '', soGiayDangKiXe: '', setDefault: false });
      await loadDashboard(accountId);
      onActionDone();
      showNotice('ok', 'Đã lưu phương tiện mới vào tài khoản!');
    } catch (err: any) {
      showNotice('err', err?.message || 'Không thể thêm phương tiện.');
    }
  }

  async function handleRemoveVehicle() {
    if (!accountId || !removeVehicleTarget) return;
    setRemoveBusy(true);
    try {
      await apiRequest(
        `/api/customer/${encodeURIComponent(accountId)}/vehicles/${encodeURIComponent(
          removeVehicleTarget.MaPhuongTien
        )}`,
        { method: 'DELETE' }
      );
      const plate = removeVehicleTarget.BienSoXe;
      setRemoveVehicleTarget(null);
      await loadDashboard(accountId);
      onActionDone();
      showNotice('ok', `Đã ngừng sử dụng phương tiện ${plate}.`);
    } catch (err: any) {
      showNotice('err', err?.message || 'Không thể ngừng sử dụng phương tiện này.');
    } finally {
      setRemoveBusy(false);
    }
  }

  async function handleCreatePaymentReq() {
    if (!selectedSession) return;
    if (payMethod === 'KIOSK') {
      showNotice(
        'ok',
        `Vui lòng nhập mã ${selectedSession.MaLuotGui} tại Kiosk tầng hầm B1/B2.`
      );
      return;
    }
    setPayBusy(true);
    try {
      const effectiveMode = hasPrepaidPackageOption ? payPlan : 'ACTUAL';
      const res = await apiRequest<{
        MaYeuCau: string;
        SoTienYeuCau: number;
        MaLuotGui: string;
        expiresInSeconds: number;
        payMode?: 'BOOKED_PACKAGE' | 'ACTUAL';
        bookedDurationHours?: number | null;
      }>('/api/payments/request', {
        method: 'POST',
        body: {
          maLuotGui: selectedSession.MaLuotGui,
          phuongThuc: payMethod,
          payMode: effectiveMode,
        },
      });
      setPaymentReq({
        MaYeuCau: res.MaYeuCau,
        SoTienYeuCau: res.SoTienYeuCau,
        MaLuotGui: res.MaLuotGui,
        expiresLeft: res.expiresInSeconds,
        payMode: res.payMode ?? effectiveMode,
        bookedDurationHours: res.bookedDurationHours ?? null,
      });
      goView('payQr');
    } catch (err: any) {
      showNotice('err', err?.message || 'Không thể tạo yêu cầu thanh toán.');
    } finally {
      setPayBusy(false);
    }
  }

  async function handleConfirmPayment() {
    if (!paymentReq) return;
    setPayBusy(true);
    try {
      const res = await apiRequest<{
        transaction: { MaGiaoDich: string; SoTien: number; ThoiDiemThanhToan: string };
        exitPass: { MaQuyenRa: string; ThoiDiemHetHan: string };
        session: EnrichedSession;
      }>(`/api/payments/${encodeURIComponent(paymentReq.MaYeuCau)}/confirm`, {
        method: 'POST',
        body: { channel: 'WEB' },
      });
      setPaidResult(res);
      if (accountId) await loadDashboard(accountId);
      onActionDone();
      goView('ticket');
      if (res.session.prepaidPackage?.isPrepaidComplete) {
        showNotice(
          'ok',
          `Thanh toán thành công gói ${res.session.prepaidPackage.durationHours} giờ · Đỗ đến ${formatTimeHm(
            res.session.prepaidPackage.parkUntil
          )} (+15 phút ra cổng)!`
        );
      } else {
        showNotice('ok', 'Thanh toán thành công · Quyền ra bãi 15 phút đã kích hoạt!');
      }
    } catch (err: any) {
      showNotice('err', err?.message || 'Không thể xác nhận thanh toán.');
    } finally {
      setPayBusy(false);
    }
  }

  async function handleCancelPaymentReq() {
    if (!paymentReq) return;
    try {
      await apiRequest(`/api/payments/${encodeURIComponent(paymentReq.MaYeuCau)}/cancel`, {
        method: 'POST',
      });
      setPaymentReq(null);
      goView('session');
      showNotice('ok', 'Đã hủy yêu cầu thanh toán (giữ nguyên lượt gửi).');
    } catch (err: any) {
      showNotice('err', err?.message || 'Không thể hủy yêu cầu thanh toán.');
    }
  }

  function openExitPassForSession(sess: EnrichedSession) {
    setActiveSessionId(sess.MaLuotGui);
    setPaidResult({
      session: sess,
      transaction: {
        MaGiaoDich: 'DA-XAC-NHAN',
        SoTien: sess.fee.paidAmount || sess.fee.totalFee,
        ThoiDiemThanhToan: sess.exitPass?.ThoiDiemBatDau ?? '',
      },
      exitPass: {
        MaQuyenRa: sess.exitPass?.MaQuyenRa ?? 'QUYEN-RA',
        ThoiDiemHetHan: sess.exitPass?.ThoiDiemHetHan ?? '',
      },
    });
    goView('ticket');
  }

  function logout() {
    localStorage.removeItem('smarking_maTK');
    setAccountId(null);
    setDashboard(null);
    setSelectedSlot(null);
    setPaidResult(null);
    setPaymentReq(null);
    goView('auth');
    showNotice('ok', 'Đã đăng xuất khỏi tài khoản.');
  }

  const showBottomTab = ['home', 'map', 'session', 'account'].includes(view);
  const sheetAlignClass = !embedded ? 'sm:max-w-[520px] sm:mx-auto' : '';

  // Thông tin sở hữu cho ô đang chọn trên sơ đồ (dùng cho cả Sidebar Desktop & Sheet Mobile)
  const selectedSlotOwnSession = useMemo(() => {
    if (!selectedSlot || !dashboard) return null;
    return dashboard.activeSessions.find((s) => s.MaODo === selectedSlot.MaODo) ?? null;
  }, [selectedSlot, dashboard]);

  const selectedSlotOwnReservation = useMemo(() => {
    if (!selectedSlot) return null;
    return activeReservations.find((r) => r.MaODo === selectedSlot.MaODo) ?? null;
  }, [selectedSlot, activeReservations]);

  const selectedSlotNearestAvail = useMemo(
    () => (selectedSlot ? findNearestAvailableFor(selectedSlot) : floorNearestAvailable),
    [findNearestAvailableFor, selectedSlot, floorNearestAvailable]
  );

  const heldSlotOwnSession = useMemo(() => {
    if (!heldSlot || !dashboard) return null;
    return dashboard.activeSessions.find((s) => s.MaODo === heldSlot.MaODo) ?? null;
  }, [heldSlot, dashboard]);

  const heldSlotOwnReservation = useMemo(() => {
    if (!heldSlot) return null;
    return activeReservations.find((r) => r.MaODo === heldSlot.MaODo) ?? null;
  }, [heldSlot, activeReservations]);

  const heldSlotNearestAvail = useMemo(
    () => findNearestAvailableFor(heldSlot) ?? floorNearestAvailable,
    [findNearestAvailableFor, heldSlot, floorNearestAvailable]
  );

  // =========================================================================
  // NỘI DUNG 1 CỘT MOBILE-FIRST (DÙNG CHUNG CHO APP CHÍNH & EMBEDDED /split)
  // =========================================================================
  const mainContent = (
    <>
      {/* ===================================================================
          M01 · ĐĂNG NHẬP HỢP NHẤT 3 VAI TRÒ (KHÁCH HÀNG NỔI BẬT | NHÂN VIÊN | QUẢN LÝ)
         =================================================================== */}
      {view === 'auth' && (
        <div
          className={
            embedded
              ? 'phone-scroll flex h-full flex-col gap-4 overflow-y-auto px-4 pt-3 pb-6'
              : 'space-y-4'
          }
        >
          {/* Thanh chọn 3 vai trò: Khách hàng nổi bật mặc định + Nhân viên + Quản lý */}
          {!embedded && (
            <div
              role="tablist"
              aria-label="Chọn vai trò đăng nhập"
              className="flex items-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-white p-1.5 shadow-[0_2px_10px_-4px_rgba(17,24,39,0.06)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authRole === 'customer'}
                onClick={() => setAuthRole('customer')}
                className={`btn-press flex min-h-[44px] flex-[1.35] cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-[13.5px] transition-all ${
                  authRole === 'customer'
                    ? 'bg-[var(--action-primary)] font-bold text-[#111827] shadow-xs'
                    : 'font-semibold text-[#4B5563] hover:bg-[#F5F6F8] hover:text-[#111827]'
                }`}
              >
                <Car className="h-4 w-4 shrink-0" />
                <span>Khách hàng</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authRole === 'staff'}
                onClick={() => {
                  setAuthRole('staff');
                  setInternalUser('');
                  setInternalPw('');
                }}
                className={`btn-press flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 text-[13px] transition-all ${
                  authRole === 'staff'
                    ? 'bg-[#18202C] font-semibold text-[#FBD449] shadow-xs'
                    : 'font-medium text-[#6B7280] hover:bg-[#F5F6F8] hover:text-[#111827]'
                }`}
              >
                <Monitor className="h-3.5 w-3.5 shrink-0" />
                <span>Nhân viên</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authRole === 'admin'}
                onClick={() => {
                  setAuthRole('admin');
                  setInternalUser('');
                  setInternalPw('');
                }}
                className={`btn-press flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 text-[13px] transition-all ${
                  authRole === 'admin'
                    ? 'bg-[#18202C] font-semibold text-[#FBD449] shadow-xs'
                    : 'font-medium text-[#6B7280] hover:bg-[#F5F6F8] hover:text-[#111827]'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>Quản lý</span>
              </button>
            </div>
          )}

          {authRole === 'customer' ? (
          <div className="space-y-4 rounded-2xl border-2 border-[#FBD449]/70 bg-white p-5 shadow-[0_8px_28px_-12px_rgba(24,32,44,0.12)]">
            <div className={authTab === 'register' ? 'flex items-center gap-3' : 'space-y-2.5'}>
              <BrandBadge size={authTab === 'register' ? 'md' : 'lg'} />
              <div>
                <h1 className="text-[20px] font-bold leading-tight tracking-tight text-[#111827]">
                  {authTab === 'login' ? 'Đăng nhập SMARKING' : 'Tạo tài khoản & Đăng ký xe'}
                </h1>
                <p className="mt-0.5 text-[12.5px] text-[#6B7280]">
                  {authTab === 'login'
                    ? 'Đặt trước ô đỗ tầng hầm & thanh toán VietQR nhanh'
                    : 'Liên kết biển số để tự nhận diện tại cổng vào Làn 1'}
                </p>
              </div>
            </div>

            {storedPendingSlot && (
              <div className="flex items-center gap-2 rounded-xl border border-[#FBD449] bg-[#FEF9E7] px-3 py-2.5 text-[12px] text-[#92400E]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#B45309]" />
                <span>
                  Đăng nhập xong sẽ mở sẵn{' '}
                  <strong className="font-mono-code font-bold text-[#111827]">
                    Ô {storedPendingSlot}
                  </strong>{' '}
                  để bạn xác nhận giữ chỗ ngay.
                </span>
              </div>
            )}

            {/* Segmented Auth Tabs */}
            <div className="relative grid grid-cols-2 rounded-[14px] bg-[#F5F6F8] p-1">
              <span
                aria-hidden
                className="seg-thumb absolute top-1 bottom-1 left-1 rounded-[10px] border border-[#E5E7EB] bg-white"
                style={{
                  width: 'calc((100% - 8px) / 2)',
                  transform: `translateX(${(authTab === 'login' ? 0 : 1) * 100}%)`,
                }}
              />
              <button
                type="button"
                onClick={() => setAuthTab('login')}
                className={`btn-press relative z-10 min-h-[44px] cursor-pointer rounded-[11px] text-[13.5px] font-semibold transition-colors ${
                  authTab === 'login' ? 'text-[#111827]' : 'text-[#6B7280]'
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                onClick={() => setAuthTab('register')}
                className={`btn-press relative z-10 min-h-[44px] cursor-pointer rounded-[11px] text-[13.5px] font-semibold transition-colors ${
                  authTab === 'register' ? 'text-[#111827]' : 'text-[#6B7280]'
                }`}
              >
                Đăng ký xe
              </button>
            </div>

            {authTab === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="mobile-login-id"
                    className="mb-1.5 block text-[12.5px] font-semibold text-[#111827]"
                  >
                    Biển số xe hoặc Số điện thoại
                  </label>
                  <input
                    id="mobile-login-id"
                    type="text"
                    required
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    className="h-12 w-full rounded-[14px] border-[1.5px] border-[#18202C] bg-white px-4 text-[16px] font-medium text-[#111827] outline-none"
                    placeholder="VD: 51G-889.24 hoặc 0908412889"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mobile-login-pw"
                    className="mb-1.5 block text-[12.5px] font-semibold text-[#111827]"
                  >
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <input
                      id="mobile-login-pw"
                      type={showPw ? 'text' : 'password'}
                      required
                      value={loginPw}
                      onChange={(e) => setLoginPw(e.target.value)}
                      placeholder="Nhập mật khẩu đăng nhập"
                      className="h-12 w-full rounded-[14px] border border-[#E5E7EB] bg-[#F5F6F8] pl-4 pr-12 text-[16px] font-medium text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#6B7280] hover:text-[#111827]"
                      aria-label="Ẩn hoặc hiện mật khẩu"
                    >
                      {showPw ? <Eye className="h-4.5 w-4.5" /> : <EyeOff className="h-4.5 w-4.5" />}
                    </button>
                  </div>
                </div>

                {demoMode && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11.5px] font-medium text-[#6B7280]">Điền nhanh:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginId('51G-889.24');
                        setLoginPw('Smarking@2026');
                      }}
                      className="cursor-pointer rounded-full border border-[#FBD449] bg-[#FEF9E7] px-2.5 py-1 text-[11.5px] font-semibold text-[#111827]"
                    >
                      Minh Tuấn (51G-889.24)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginId('59A-218.45');
                        setLoginPw('Smarking@2026');
                      }}
                      className="cursor-pointer rounded-full bg-[#F5F6F8] px-2.5 py-1 text-[11.5px] font-semibold text-[#4B5563]"
                    >
                      Hoàng Anh (59A-218.45)
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="pressable h-[50px] w-full cursor-pointer rounded-2xl bg-[var(--action-primary)] text-[15px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)] disabled:opacity-60"
                >
                  {authBusy ? 'Đang xác thực...' : 'Đăng nhập'}
                </button>

                <div className="flex items-center justify-between pt-0.5 text-[12.5px] text-[#6B7280]">
                  <button
                    type="button"
                    onClick={() => goView('map')}
                    className="cursor-pointer font-medium text-[#374151] hover:underline"
                  >
                    Xem sơ đồ bãi trước
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthTab('register')}
                    className="cursor-pointer font-semibold text-[#111827] hover:underline"
                  >
                    Đăng ký xe mới
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-[#111827]">
                    Họ và tên chủ xe *
                  </label>
                  <input
                    type="text"
                    required
                    value={regForm.hoTen}
                    onChange={(e) => setRegForm({ ...regForm, hoTen: e.target.value })}
                    placeholder="VD: Phạm Gia Huy"
                    className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 text-[16px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-[#111827]">
                    Số điện thoại đăng nhập *
                  </label>
                  <input
                    type="tel"
                    required
                    value={regForm.sdt}
                    onChange={(e) => setRegForm({ ...regForm, sdt: e.target.value })}
                    placeholder="VD: 0909123456"
                    className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 font-mono-code text-[16px] font-medium text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-[#111827]">
                      Biển số xe *
                    </label>
                    <input
                      type="text"
                      required
                      value={regForm.bienSoXe}
                      onChange={(e) => setRegForm({ ...regForm, bienSoXe: e.target.value })}
                      placeholder="VD: 51K-992.18"
                      className="h-11 w-full rounded-xl border-[1.5px] border-[#18202C] bg-white px-3 font-mono-code text-[16px] font-bold text-[#111827] outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-[#111827]">
                      Số GCNĐK xe *
                    </label>
                    <input
                      type="text"
                      required
                      value={regForm.soGiayDangKiXe}
                      onChange={(e) => setRegForm({ ...regForm, soGiayDangKiXe: e.target.value })}
                      placeholder="VD: 07419284"
                      className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 font-mono-code text-[16px] font-medium text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-[#111827]">
                    Email (không bắt buộc)
                  </label>
                  <input
                    type="email"
                    value={regForm.email}
                    onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                    placeholder="VD: email@gmail.com"
                    className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 text-[16px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-[#111827]">
                    Mật khẩu *
                  </label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={regForm.password}
                      onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                      placeholder="Tối thiểu 6 ký tự"
                      className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] pl-3.5 pr-11 text-[16px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-label="Ẩn hoặc hiện mật khẩu"
                      className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center text-[#6B7280]"
                    >
                      {showPw ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="pressable mt-1 h-[48px] w-full cursor-pointer rounded-2xl bg-[var(--action-primary)] text-[15px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)] disabled:opacity-60"
                >
                  {authBusy ? 'Đang tạo tài khoản...' : 'Hoàn tất đăng ký xe'}
                </button>
              </form>
            )}

            {authTab === 'login' && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center gap-3 text-[11.5px] text-[#9CA3AF]">
                  <span className="h-px flex-1 bg-[#E5E7EB]" />
                  <span>hoặc</span>
                  <span className="h-px flex-1 bg-[#E5E7EB]" />
                </div>
                <button
                  type="button"
                  onClick={() => goView('guest')}
                  className="pressable flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl bg-[#F5F6F8] p-3.5 text-left hover:bg-[#ECEEF2]"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-xs">
                      <QrCode className="h-5 w-5 text-[#111827]" />
                    </span>
                    <div>
                      <div className="text-[13.5px] font-semibold text-[#111827]">Khách vãng lai?</div>
                      <div className="text-[12px] text-[#6B7280]">
                        Quét QR hoặc nhập mã vé giấy
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4.5 w-4.5 text-[#6B7280]" />
                </button>
              </div>
            )}
          </div>
          ) : (
          <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-white p-5 shadow-[0_8px_28px_-12px_rgba(24,32,44,0.08)]">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#18202C] text-[#FBD449]">
                {authRole === 'admin' ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : (
                  <Monitor className="h-5 w-5" />
                )}
              </span>
              <div>
                <h1 className="text-[19px] font-bold leading-tight tracking-tight text-[#111827]">
                  {authRole === 'admin' ? 'Đăng nhập Quản lý bãi xe' : 'Đăng nhập Nhân viên vận hành'}
                </h1>
                <p className="mt-0.5 text-[12.5px] text-[#6B7280]">
                  {authRole === 'admin'
                    ? 'Quản trị cấu hình biểu phí, bảo trì, doanh thu và nhật ký hệ thống'
                    : 'Điều phối cổng vào/ra, giám sát sơ đồ 40 ô và xử lý sự cố tại bãi'}
                </p>
              </div>
            </div>

            <form onSubmit={handleInternalLogin} className="space-y-3.5">
              <div>
                <label
                  htmlFor="internal-login-user"
                  className="mb-1.5 block text-[12.5px] font-semibold text-[#111827]"
                >
                  Tên đăng nhập nội bộ
                </label>
                <input
                  id="internal-login-user"
                  type="text"
                  required
                  value={internalUser}
                  onChange={(e) => setInternalUser(e.target.value)}
                  autoCorrect="off"
                  autoCapitalize="none"
                  className="h-12 w-full rounded-[14px] border-[1.5px] border-[#18202C] bg-white px-4 font-mono-code text-[15px] font-medium text-[#111827] outline-none"
                  placeholder={authRole === 'admin' ? 'VD: ql01' : 'VD: nv02'}
                />
              </div>

              <div>
                <label
                  htmlFor="internal-login-pw"
                  className="mb-1.5 block text-[12.5px] font-semibold text-[#111827]"
                >
                  Mật khẩu
                </label>
                <div className="relative">
                  <input
                    id="internal-login-pw"
                    type={showPw ? 'text' : 'password'}
                    required
                    value={internalPw}
                    onChange={(e) => setInternalPw(e.target.value)}
                    placeholder="Nhập mật khẩu tài khoản nội bộ"
                    className="h-12 w-full rounded-[14px] border border-[#E5E7EB] bg-[#F5F6F8] pl-4 pr-12 text-[16px] font-medium text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#6B7280] hover:text-[#111827]"
                    aria-label="Ẩn hoặc hiện mật khẩu"
                  >
                    {showPw ? <Eye className="h-4.5 w-4.5" /> : <EyeOff className="h-4.5 w-4.5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={authBusy}
                className="pressable h-[50px] w-full cursor-pointer rounded-2xl bg-[#18202C] text-[15px] font-semibold text-[#FBD449] hover:bg-[#212936] disabled:opacity-60"
              >
                {authBusy
                  ? 'Đang xác thực...'
                  : authRole === 'admin'
                    ? 'Đăng nhập Cổng Quản lý'
                    : 'Đăng nhập Cổng Nhân viên'}
              </button>

              <p className="text-center text-[12px] leading-relaxed text-[#6B7280]">
                Phiên đăng nhập nội bộ tách biệt với Khách hàng — bạn có thể mở song song trên tab trình duyệt riêng để theo dõi thời gian thực.
              </p>
            </form>
          </div>
          )}
        </div>
      )}

      {/* ===================================================================
          M10A → M10 → M10B → M10C · KHÁCH VÃNG LAI (CHỈ XEM + HỖ TRỢ)
         =================================================================== */}
      {view === 'guest' && (
        <GuestFlowViews
          viewportFixed={!embedded}
          embedded={embedded}
          demoMode={demoMode}
          initialCode={useRouting ? urlParams.get('code') ?? '' : ''}
          autoOpenScan={useRouting ? urlParams.get('scan') === '1' : false}
          onExitToLogin={() => goView(accountId ? 'home' : 'auth')}
          liveVersion={liveVersion}
          quickTicketCodes={guestTicketQuickList}
          onActionDone={onActionDone}
        />
      )}

      {/* ===================================================================
          M02 · TỔNG QUAN (DESKTOP 2 CỘT RỘNG / MOBILE & SPLIT 1 CỘT GỌN)
         =================================================================== */}
      {view === 'home' && overview && (
        <div
          className={
            embedded
              ? 'phone-scroll h-full space-y-3.5 overflow-y-auto px-4 pt-3 pb-5'
              : 'space-y-5'
          }
        >
          {!dashboard ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-white p-6 text-center text-[14px] font-semibold text-[#111827]">
              Đang tải dữ liệu tài khoản...
            </div>
          ) : (
            <div className={embedded ? 'space-y-3.5' : 'grid gap-5 lg:grid-cols-[1.2fr_0.8fr] lg:items-start'}>
              <div className="space-y-4">
                {/* 1. Chào + chip biển số mặc định + số lượng xe */}
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-white p-5">
                  <div className="text-[13px] font-medium text-[#6B7280]">
                    Xin chào, <strong className="font-semibold text-[#111827]">{dashboard.account.HoTen}</strong>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    {defaultVehicle ? (
                      <LicensePlatePill plate={defaultVehicle.BienSoXe} size="sm" />
                    ) : (
                      <span className="text-[13px] font-semibold text-[#111827]">Chưa có xe mặc định</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAccTab('vehicles');
                        goView('account', 'tab=vehicles');
                      }}
                      className="btn-press inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full bg-[#F5F6F8] px-3 text-[12px] font-semibold text-[#374151] hover:bg-[#ECEEF2]"
                    >
                      <Car className="h-3.5 w-3.5 text-[#6B7280]" />
                      <span>{dashboard.vehicles.length} xe đã đăng ký</span>
                      <ChevronRight className="h-3.5 w-3.5 text-[#9CA3AF]" />
                    </button>
                  </div>
                </div>

                {/* 2. Lượt gửi đang hoạt động (nếu có) */}
                {dashboard.activeSessions.length > 0 && (
                  <div className="space-y-2">
                    <div className="px-0.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#6B7280]">
                      Lượt gửi đang hoạt động ({dashboard.activeSessions.length})
                    </div>
                    {dashboard.activeSessions.map((sess) => (
                      <button
                        key={sess.MaLuotGui}
                        type="button"
                        onClick={() => {
                          setActiveSessionId(sess.MaLuotGui);
                          goView('session');
                        }}
                        className="pressable flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl bg-[#18202C] px-4 py-3.5 text-left text-white hover:bg-[#212936]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-[#FBD449] px-2.5 font-mono-code text-[13px] font-bold text-[#111827]">
                            {sess.MaODo}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[13.5px] font-semibold text-white">
                              {sess.TrangThaiLuotGui === 'CHO_VAO_O' ? 'Chờ vào ô' : 'Đang đỗ'} ·{' '}
                              <span className="font-mono-code font-bold">{sess.BienSoXeThucTe}</span>
                            </div>
                            <div className="mt-0.5 font-mono-code text-[11.5px] font-normal text-[#9CA3AF]">
                              Tầng {sess.Tang} ·{' '}
                              {formatDurationHms(
                                computeElapsedSec(
                                  sess.GioVao,
                                  dashboard.now ?? overview.now,
                                  sess.fee.durationMinutes,
                                  liveTickSec
                                )
                              )}{' '}
                              · {sess.TrangThaiGoChan === 'GO_HA' ? 'Gờ: Hạ' : 'Gờ: Nâng'}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className="font-mono-code text-[14px] font-bold text-[#FBD449] tabular-nums">
                            {sess.fee.dueAmount === 0 ? 'Đã trả' : formatVnd(sess.fee.dueAmount)}
                          </span>
                          <ChevronRight className="h-4 w-4 text-[#FBD449]" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* 3. Bảng trạng thái tầng B1/B2 + CTA chính Chọn ô & Đặt chỗ */}
                <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-white">
                  <div className="flex items-center justify-between bg-[#18202C] px-4 py-3 text-white">
                    <div className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em]">
                      <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                      Chỗ trống trực tiếp
                    </div>
                    <span className="font-mono-code text-[12.5px] font-bold text-[#FBD449] tabular-nums">
                      {overview.capacity.available}/{overview.capacity.total} ô
                    </span>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-[var(--border-subtle)]">
                    {(
                      [
                        {
                          floor: 'B1' as const,
                          avail: overview.capacity.b1Available,
                          total: overview.capacity.b1Total,
                          hint: 'Khu A, B',
                        },
                        {
                          floor: 'B2' as const,
                          avail: overview.capacity.b2Available,
                          total: overview.capacity.b2Total,
                          hint: 'Khu A, B, C, D',
                        },
                      ] as const
                    ).map((f) => {
                      const used = Math.max(0, f.total - f.avail);
                      return (
                        <button
                          key={f.floor}
                          type="button"
                          onClick={() => {
                            setFloor(f.floor);
                            goView('map', `floor=${f.floor}`);
                          }}
                          className="group btn-press flex w-full cursor-pointer flex-col justify-between p-4 text-left hover:bg-[#FAFAFB]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="inline-flex h-6 items-center rounded-md bg-[#18202C] px-2 font-mono-code text-[11.5px] font-bold text-[#FBD449]">
                              Tầng {f.floor}
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 text-[#9CA3AF] group-hover:text-[#111827]" />
                          </div>
                          <div className="mt-2.5 flex items-baseline gap-1">
                            <span className="font-mono-code text-[30px] font-bold leading-none text-[#000000] tabular-nums">
                              {f.avail}
                            </span>
                            <span className="text-[12px] text-[#6B7280]">/{f.total} trống</span>
                          </div>
                          <div className="mt-2.5">
                            <FillBar label={f.hint} used={used} total={f.total} />
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="border-t border-[var(--border-subtle)] p-3.5">
                    <button
                      type="button"
                      onClick={() => goView('map')}
                      className="pressable flex h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
                    >
                      <span>Mở sơ đồ bãi xe &amp; Đặt chỗ</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                {/* 4. Biểu phí tóm tắt & nút Tra cứu vé giấy */}
                <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-white p-5">
                  <div className="text-[14px] font-bold text-[#111827]">Biểu phí &amp; quy định nhanh</div>
                  <div className="divide-y divide-[var(--border-subtle)] text-[13px]">
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-[#6B7280]">2 giờ đầu tiên</span>
                      <span className="font-mono-code font-bold text-[#111827] tabular-nums">
                        {formatVnd(overview.tariff?.PhiToiThieu ?? 30000)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-[#6B7280]">Giờ tiếp theo (làm tròn lên)</span>
                      <span className="font-mono-code font-bold text-[#111827] tabular-nums">
                        +{formatVnd(overview.tariffRules?.find((r) => r.CachTinh === 'THEO_GIO_LAM_TRON')?.DonGia ?? 15000)}/giờ
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-[#6B7280]">Trần tối đa 24 giờ</span>
                      <span className="font-mono-code font-bold text-[#111827] tabular-nums">
                        {formatVnd(overview.tariff?.PhiToiDaNgay ?? 180000)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-[#6B7280]">Giữ chỗ &amp; Quyền ra</span>
                      <span className="font-semibold text-[#15803D]">15 phút miễn phí</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => goView('guest')}
                  className="pressable flex w-full cursor-pointer items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-white p-4 text-left hover:bg-[#FAFAFB]"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F5F6F8] text-[#18202C]">
                      <Ticket className="h-4.5 w-4.5" />
                    </span>
                    <div>
                      <div className="text-[13.5px] font-semibold text-[#111827]">
                        Tra cứu vé giấy khách vãng lai
                      </div>
                      <div className="text-[12px] text-[#6B7280]">
                        Quét mã QR hoặc nhập mã lượt gửi
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-[#6B7280]" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          M03 · SƠ ĐỒ MẶT BẰNG KIẾN TRÚC BÃI XE + ĐẶT CHỖ 2 CỘT DESKTOP
         =================================================================== */}
      {view === 'map' && overview && (
        <div className={embedded ? 'relative flex h-full flex-col bg-[#FAFAFB]' : 'space-y-5'}>
          {/* Header thông tin bãi xe trên Desktop (học bố cục thoáng rõ của ParkEase) */}
          {!embedded && (
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
              <div>
                <div className="font-mono-code text-[11.5px] font-bold uppercase tracking-[0.12em] text-[#6B7280]">
                  TTTM SMARKING · HẦM XE THÔNG MINH B1 &amp; B2
                </div>
                <h1 className="mt-1 text-[24px] font-extrabold tracking-tight text-[#111827] sm:text-[28px]">
                  Sơ đồ bãi đỗ xe trực tiếp
                </h1>
                <p className="mt-1 text-[13.5px] text-[#6B7280]">
                  Xem trạng thái cảm biến từng ô, lộ trình từ cổng vào và giữ chỗ trước 15 phút miễn phí.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-white px-3.5 py-1.5 font-mono-code text-[12px] font-bold text-[#111827] tabular-nums">
                  <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                  Còn {overview.capacity.available}/{overview.capacity.total} ô trống
                </span>
                <span className="rounded-full border border-[var(--border-subtle)] bg-white px-3.5 py-1.5 font-mono-code text-[12px] font-bold text-[#111827] tabular-nums">
                  {formatVnd(overview.tariff?.PhiToiThieu ?? 30000)} / 2h đầu
                </span>
                <span className="rounded-full bg-[#18202C] px-3.5 py-1.5 font-mono-code text-[12px] font-bold text-[#FBD449] tabular-nums">
                  Trần ngày {formatVnd(overview.tariff?.PhiToiDaNgay ?? 180000)}
                </span>
              </div>
            </div>
          )}

          {/* Bố cục chính: Desktop 2 cột (Trái: Sơ đồ + Bộ lọc | Phải: Panel đặt chỗ sticky) */}
          <div
            className={
              embedded
                ? 'flex min-h-0 flex-1 flex-col'
                : 'grid items-start gap-6 lg:grid-cols-[minmax(0,1.62fr)_400px] xl:grid-cols-[minmax(0,1.72fr)_420px]'
            }
          >
            {/* CỘT TRÁI: Bộ chọn tầng + Bộ lọc + Sơ đồ kiến trúc thực tế */}
            <div
              className={
                embedded
                  ? 'phone-scroll flex-1 space-y-3 overflow-y-auto px-3.5 py-3'
                  : 'min-w-0 space-y-3.5'
              }
            >
              {/* Thanh chọn tầng B1/B2 + Bộ lọc trạng thái & loại ô */}
              <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Chọn tầng B1 (X/20) / B2 (X/20) */}
                  <div className="relative grid w-full max-w-[380px] grid-cols-2 rounded-xl bg-[#F5F6F8] p-1">
                    <span
                      aria-hidden
                      className="seg-thumb absolute top-1 bottom-1 left-1 rounded-lg bg-[#18202C]"
                      style={{
                        width: 'calc((100% - 8px) / 2)',
                        transform: `translateX(${(floor === 'B1' ? 0 : 1) * 100}%)`,
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setFloor('B1');
                        if (selectedSlot && selectedSlot.Tang !== 'B1') setSelectedSlot(null);
                      }}
                      className={`btn-press relative z-10 min-h-[40px] cursor-pointer rounded-lg text-[13px] font-semibold tabular-nums transition-colors ${
                        floor === 'B1' ? 'text-[#FBD449]' : 'text-[#4B5563]'
                      }`}
                    >
                      Tầng B1 ({overview.capacity.b1Available}/{overview.capacity.b1Total} trống)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFloor('B2');
                        if (selectedSlot && selectedSlot.Tang !== 'B2') setSelectedSlot(null);
                      }}
                      className={`btn-press relative z-10 min-h-[40px] cursor-pointer rounded-lg text-[13px] font-semibold tabular-nums transition-colors ${
                        floor === 'B2' ? 'text-[#FBD449]' : 'text-[#4B5563]'
                      }`}
                    >
                      Tầng B2 ({overview.capacity.b2Available}/{overview.capacity.b2Total} trống)
                    </button>
                  </div>

                  {/* Tỷ lệ lấp đầy tầng đang xem */}
                  <div className="flex items-center gap-2 text-[12.5px] text-[#4B5563]">
                    <span>Lấp đầy Tầng {floor}:</span>
                    <span className="font-mono-code font-bold text-[#111827] tabular-nums">
                      {floorSlots.length > 0
                        ? Math.round(
                            ((floorSlots.length - floorStatusCounts.TRONG) / floorSlots.length) *
                              100
                          )
                        : 0}
                      %
                    </span>
                  </div>
                </div>

                {/* Bộ lọc trạng thái & loại ô (làm mờ ô không khớp ngay trên sơ đồ thực tế) */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <div className="phone-scroll flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {(
                      [
                        { id: 'ALL', label: 'Tất cả', dot: null },
                        { id: 'TRONG', label: 'Trống', dot: 'bg-[#22C55E]' },
                        { id: 'GIU_CHO', label: 'Giữ chỗ', dot: 'bg-[#F59E0B]' },
                        { id: 'DANG_DO', label: 'Đang đỗ', dot: 'bg-[#EF4444]' },
                        { id: 'BAO_TRI', label: 'Bảo trì', dot: 'bg-[#64748B]' },
                      ] as const
                    ).map((st) => {
                      const active = statusFilter === st.id;
                      const count = floorStatusCounts[st.id];
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setStatusFilter(st.id)}
                          className={`btn-press inline-flex min-h-[32px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold tabular-nums transition-colors ${
                            active
                              ? 'bg-[#18202C] text-white'
                              : 'border border-[var(--border-subtle)] bg-[#FAFAFB] text-[#374151] hover:bg-[#F3F4F6]'
                          }`}
                        >
                          {st.dot && <span className={`h-2 w-2 rounded-full ${st.dot}`} />}
                          <span>{st.label}</span>
                          <span
                            className={`font-mono-code text-[11px] font-medium ${
                              active ? 'text-[#FBD449]' : 'text-[#6B7280]'
                            }`}
                          >
                            ({count})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="phone-scroll flex items-center gap-1.5 overflow-x-auto">
                    {[
                      ['ALL', 'Mọi loại'],
                      ['GAN_THANG_MAY', 'Gần thang máy'],
                      ['XE_DIEN_EV', 'Xe điện EV'],
                      ['O_RONG', 'Ô rộng'],
                      ['TIEU_CHUAN', 'Tiêu chuẩn'],
                    ].map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSlotFilter(val)}
                        className={`btn-press min-h-[30px] shrink-0 cursor-pointer whitespace-nowrap rounded-full px-2.5 text-[11.5px] font-semibold transition-colors ${
                          slotFilter === val
                            ? 'bg-[var(--action-primary)] text-[#111827]'
                            : 'bg-[#F5F6F8] text-[#4B5563] hover:bg-[#ECEEF2]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {highlightedSlotIds && filteredSlots.length === 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-[#FEF9E7] px-3.5 py-2 text-[12.5px] text-[#92400E]">
                    <span>Không có ô nào trên Tầng {floor} khớp bộ lọc hiện tại.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setStatusFilter('ALL');
                        setSlotFilter('ALL');
                      }}
                      className="btn-press cursor-pointer rounded-lg bg-[#18202C] px-3 py-1 text-[12px] font-semibold text-[#FBD449]"
                    >
                      Bỏ lọc
                    </button>
                  </div>
                )}
              </div>

              {/* SƠ ĐỒ KIẾN TRÚC TẦNG HẦM THỰC TẾ + ĐƯỜNG DẪN HƯỚNG */}
              <ParkingFloorplanMap
                floor={floor}
                slots={overview.slots}
                selectedSlotId={selectedSlot?.MaODo ?? null}
                onSelectSlot={(slot) => setSelectedSlot(slot)}
                onChangeFloor={(next) => {
                  setFloor(next);
                  setSelectedSlot(null);
                }}
                mode="customer"
                ownPlates={ownPlates}
                highlightedSlotIds={highlightedSlotIds}
                compact={embedded}
              />
            </div>

            {/* CỘT PHẢI (DESKTOP >= 1024px): Panel đặt chỗ cố định bên cạnh sơ đồ */}
            {!embedded && (
              <aside className="hidden lg:sticky lg:top-[80px] lg:block">
                <SlotBookingPanel
                  variant="sidebar"
                  slot={selectedSlot}
                  overview={overview}
                  isLoggedIn={Boolean(accountId && dashboard)}
                  vehicles={dashboard?.vehicles ?? []}
                  selectedVehicleId={bookVehicleId || defaultVehicle?.MaPhuongTien || ''}
                  onSelectVehicle={setBookVehicleId}
                  arrivalDate={arrivalDate}
                  arrivalTime={arrivalTime}
                  onChangeArrivalDate={(v) => {
                    arrivalTouchedRef.current = true;
                    setArrivalDate(v);
                  }}
                  onChangeArrivalTime={(v) => {
                    arrivalTouchedRef.current = true;
                    setArrivalTime(v);
                  }}
                  onApplyQuickDelay={applyQuickArrivalDelay}
                  durationHours={durationHours}
                  onChangeDurationHours={setDurationHours}
                  busy={bookBusy}
                  onConfirm={handleConfirmBooking}
                  onRequireLogin={handleRequireLoginFromMap}
                  ownSession={selectedSlotOwnSession}
                  ownReservation={selectedSlotOwnReservation}
                  onOpenOwnSession={(maLuotGui) => {
                    setSelectedSlot(null);
                    setActiveSessionId(maLuotGui);
                    goView('session');
                  }}
                  onOpenOwnReservation={() => {
                    setSelectedSlot(null);
                    setAccTab('reservations');
                    goView('account', 'tab=reservations');
                  }}
                  nearestAvailableSlot={selectedSlotNearestAvail}
                  onPickNearestAvailable={(nextSlot) => {
                    setFloor(nextSlot.Tang === 'B2' ? 'B2' : 'B1');
                    setStatusFilter('ALL');
                    setSlotFilter('ALL');
                    setSelectedSlot(nextSlot);
                  }}
                  onClose={selectedSlot ? () => setSelectedSlot(null) : undefined}
                />
              </aside>
            )}
          </div>

          {/* M04 · BOTTOM SHEET CHI TIẾT Ô (CHỈ MỞ TRÊN MOBILE < 1024px HOẶC EMBEDDED /split — KHÔNG PORTAL TRÙNG TRÊN DESKTOP) */}
          {(embedded || !isDesktopViewport) && (
            <Sheet
              open={Boolean(selectedSlot)}
              onClose={() => setSelectedSlot(null)}
              wide={false}
              viewportFixed={!embedded}
              className={sheetAlignClass}
            >
              {heldSlot && (
                <SlotBookingPanel
                  variant="sheet"
                  slot={heldSlot}
                  overview={overview}
                  isLoggedIn={Boolean(accountId && dashboard)}
                  vehicles={dashboard?.vehicles ?? []}
                  selectedVehicleId={bookVehicleId || defaultVehicle?.MaPhuongTien || ''}
                  onSelectVehicle={setBookVehicleId}
                  arrivalDate={arrivalDate}
                  arrivalTime={arrivalTime}
                  onChangeArrivalDate={(v) => {
                    arrivalTouchedRef.current = true;
                    setArrivalDate(v);
                  }}
                  onChangeArrivalTime={(v) => {
                    arrivalTouchedRef.current = true;
                    setArrivalTime(v);
                  }}
                  onApplyQuickDelay={applyQuickArrivalDelay}
                  durationHours={durationHours}
                  onChangeDurationHours={setDurationHours}
                  busy={bookBusy}
                  onConfirm={handleConfirmBooking}
                  onRequireLogin={handleRequireLoginFromMap}
                  ownSession={heldSlotOwnSession}
                  ownReservation={heldSlotOwnReservation}
                  onOpenOwnSession={(maLuotGui) => {
                    setSelectedSlot(null);
                    setActiveSessionId(maLuotGui);
                    goView('session');
                  }}
                  onOpenOwnReservation={() => {
                    setSelectedSlot(null);
                    setAccTab('reservations');
                    goView('account', 'tab=reservations');
                  }}
                  nearestAvailableSlot={heldSlotNearestAvail}
                  onPickNearestAvailable={(nextSlot) => {
                    setFloor(nextSlot.Tang === 'B2' ? 'B2' : 'B1');
                    setStatusFilter('ALL');
                    setSlotFilter('ALL');
                    setSelectedSlot(nextSlot);
                  }}
                  onClose={() => setSelectedSlot(null)}
                />
              )}
            </Sheet>
          )}
        </div>
      )}

      {/* ===================================================================
          M05 · LƯỢT GỬI ĐANG ĐỖ (1 CỘT MOBILE-FIRST + BÁO SỰ CỐ TẠI Ô)
         =================================================================== */}
      {view === 'session' && (
        <div
          className={
            embedded
              ? 'phone-scroll flex h-full flex-col gap-3.5 overflow-y-auto px-4 pt-3 pb-5'
              : 'space-y-4'
          }
        >
          {!accountId || !dashboard ? (
            <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-white p-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F6F8] text-[#18202C]">
                <LogIn className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-[17px] font-bold text-[#111827]">
                  Đăng nhập để xem lượt gửi xe
                </h2>
                <p className="mt-1 text-[13px] text-[#6B7280]">
                  Theo dõi thời gian đỗ, thanh toán VietQR hoặc báo sự cố trực tiếp tại ô đỗ.
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => goView('auth')}
                  className="btn-press h-12 w-full cursor-pointer rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827]"
                >
                  Đăng nhập ngay
                </button>
                <button
                  type="button"
                  onClick={() => goView('guest')}
                  className="btn-press h-11 w-full cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-white text-[13.5px] font-semibold text-[#111827]"
                >
                  Tra cứu vé giấy
                </button>
              </div>
            </div>
          ) : !selectedSession ? (
            <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-white p-6 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5F6F8] text-[#18202C]">
                <Car className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-[17px] font-bold text-[#111827]">
                  Chưa có lượt gửi nào đang hoạt động
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-[#6B7280]">
                  Đặt trước ô đỗ trên sơ đồ B1/B2 hoặc lái xe qua Cổng vào Làn 1 để hệ thống tự động liên kết lượt gửi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => goView('map')}
                className="btn-press inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827]"
              >
                <span>Xem sơ đồ &amp; Đặt chỗ</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <>
              {/* Bộ chuyển nhiều xe đang gửi */}
              {dashboard.activeSessions.length > 1 && (
                <div className="phone-scroll flex items-center gap-1.5 overflow-x-auto">
                  {dashboard.activeSessions.map((s) => (
                    <button
                      key={s.MaLuotGui}
                      type="button"
                      onClick={() => setActiveSessionId(s.MaLuotGui)}
                      className={`btn-press shrink-0 cursor-pointer rounded-full px-3 py-1.5 font-mono-code text-[12px] font-bold ${
                        s.MaLuotGui === selectedSession.MaLuotGui
                          ? 'bg-[#18202C] text-[#FBD449]'
                          : 'border border-[var(--border-subtle)] bg-white text-[#4B5563]'
                      }`}
                    >
                      {s.BienSoXeThucTe} · {s.MaODo}
                    </button>
                  ))}
                </div>
              )}

              {/* Thẻ thời gian & Gờ chắn */}
              <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-white p-4">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <div className="min-w-0">
                    <LicensePlatePill plate={selectedSession.BienSoXeThucTe} size="sm" />
                    <div className="mt-1 truncate font-mono-code text-[11.5px] font-normal text-[#6B7280]">
                      {selectedSession.MaLuotGui}
                    </div>
                  </div>
                  <StatusBadge
                    tone={selectedSession.TrangThaiGoChan === 'GO_HA' ? 'available' : 'warning'}
                  >
                    {selectedSession.TrangThaiGoChan === 'GO_HA' ? 'Gờ: Hạ' : 'Gờ: Nâng'}
                  </StatusBadge>
                </div>

                {/* Vòng tiến trình thời gian gửi xe (đếm xuôi từng giây HH:MM:SS) */}
                {(() => {
                  const elapsedSec = computeElapsedSec(
                    selectedSession.GioVao,
                    dashboard.now ?? overview?.now,
                    selectedSession.fee.durationMinutes,
                    liveTickSec
                  );
                  return (
                    <div className="relative mx-auto flex h-[196px] w-[196px] items-center justify-center">
                      <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 220 220">
                        <circle
                          cx="110"
                          cy="110"
                          r="96"
                          stroke="#ECEEF2"
                          strokeWidth="10"
                          fill="none"
                        />
                        <circle
                          cx="110"
                          cy="110"
                          r="96"
                          stroke="#22C55E"
                          strokeWidth="10"
                          strokeLinecap="round"
                          fill="none"
                          strokeDasharray={2 * Math.PI * 96}
                          strokeDashoffset={
                            2 *
                            Math.PI *
                            96 *
                            (1 -
                              Math.min(
                                0.92,
                                Math.max(0.16, elapsedSec / 60 / 180)
                              ))
                          }
                        />
                      </svg>
                      <div className="flex flex-col items-center text-center">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6B7280]">
                          Thời gian đỗ
                        </span>
                        <div className="mt-1 font-mono-code text-[25px] font-bold leading-none text-[#000000] tabular-nums">
                          {formatDurationHms(elapsedSec)}
                        </div>
                        <div className="mt-1 text-[11.5px] text-[#6B7280]">
                          Giờ vào {formatTimeHm(selectedSession.GioVao)}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Vị trí ô nền tối kiến trúc */}
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#18202C] p-4 text-white">
                  <div>
                    <div className="text-[11.5px] text-[#9CA3AF]">Vị trí xe của bạn</div>
                    <div className="mt-0.5 font-mono-code text-[24px] font-bold leading-tight text-[#FBD449]">
                      {selectedSession.MaODo}
                    </div>
                    <div className="mt-0.5 text-[12px] text-[#D1D5DB]">
                      Tầng {selectedSession.Tang} · {selectedSession.KhuVuc} ·{' '}
                      {slotTypeLabel(selectedSession.LoaiODo)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-[#9CA3AF]">Trạng thái</div>
                    <div className="mt-0.5 text-[12.5px] font-semibold text-white">
                      {viLabel(selectedSession.TrangThaiLuotGui)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Chi tiết phí & Hành động */}
              <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-4">
                <div className="text-[13px] font-bold text-[#111827]">Chi tiết phí tạm tính</div>

                {selectedSession.prepaidPackage && (
                  selectedSession.prepaidPackage.isPrepaidComplete && selectedSession.exitPassValid ? (
                    <div className="rounded-xl border border-[#86EFAC] bg-[#F0FDF4] px-3.5 py-2.5 text-[12px] text-[#166534]">
                      <div className="font-bold">
                        Đã thanh toán trọn gói {selectedSession.prepaidPackage.durationHours} giờ đặt trước
                      </div>
                      <div className="mt-0.5 text-[#15803D]">
                        Bạn có quyền đỗ đến{' '}
                        <strong className="font-mono-code font-bold">
                          {formatTimeHm(selectedSession.prepaidPackage.parkUntil)}
                        </strong>{' '}
                        (+15 phút ra cổng miễn phí trước{' '}
                        <strong className="font-mono-code font-bold">
                          {formatTimeHm(selectedSession.prepaidPackage.exitDeadline)}
                        </strong>
                        ).
                      </div>
                    </div>
                  ) : !selectedSession.prepaidPackage.isPrepaidComplete ? (
                    <div className="rounded-xl border border-[#FBD449] bg-[#FEF9E7] px-3.5 py-2.5 text-[12px] text-[#92400E]">
                      <div className="font-bold">
                        Đặt trước gói {selectedSession.prepaidPackage.durationHours} giờ (
                        {formatVnd(selectedSession.prepaidPackage.totalFee)})
                      </div>
                      <div className="mt-0.5">
                        Bạn có thể thanh toán trọn gói {selectedSession.prepaidPackage.durationHours} giờ để yên tâm đỗ hết giờ (đến{' '}
                        <strong className="font-mono-code font-bold text-[#111827]">
                          {formatTimeHm(selectedSession.prepaidPackage.parkUntil)}
                        </strong>
                        ) rồi mới lấy xe ra bãi.
                      </div>
                    </div>
                  ) : null
                )}

                <div className="space-y-2 text-[13px]">
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">Khối giờ đầu</span>
                    <span className="font-mono-code font-medium text-[#111827] tabular-nums">
                      {formatVnd(selectedSession.fee.baseFee)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">
                      Giờ phát sinh ({selectedSession.fee.extraHours} giờ)
                    </span>
                    <span className="font-mono-code font-medium text-[#111827] tabular-nums">
                      {formatVnd(selectedSession.fee.extraFee)}
                    </span>
                  </div>
                  {selectedSession.fee.baseFee + selectedSession.fee.extraFee >
                    selectedSession.fee.totalFee && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>Áp dụng trần tối đa ({formatVnd(selectedSession.fee.maxDailyFee)}/24h)</span>
                      <span className="font-mono-code font-medium tabular-nums">
                        -
                        {formatVnd(
                          selectedSession.fee.baseFee +
                            selectedSession.fee.extraFee -
                            selectedSession.fee.totalFee
                        )}
                      </span>
                    </div>
                  )}
                  {selectedSession.fee.paidAmount > 0 && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>Đã thanh toán</span>
                      <span className="font-mono-code font-medium tabular-nums">
                        -{formatVnd(selectedSession.fee.paidAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between border-t border-[var(--border-subtle)] pt-2.5">
                    <span className="font-semibold text-[#111827]">
                      {selectedSession.fee.dueAmount === 0 ? 'Trạng thái phí' : 'Cần thanh toán'}
                    </span>
                    <span className="font-mono-code text-[22px] font-bold text-[#000000] tabular-nums">
                      {selectedSession.fee.dueAmount === 0
                        ? '0 đ'
                        : formatVnd(selectedSession.fee.dueAmount)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  {selectedSession.fee.dueAmount === 0 && selectedSession.exitPassValid ? (
                    <button
                      type="button"
                      onClick={() => openExitPassForSession(selectedSession)}
                      className="pressable h-[50px] w-full cursor-pointer rounded-xl bg-[#22C55E] text-[14.5px] font-semibold text-white hover:bg-[#16A34A]"
                    >
                      Xem Vé điện tử &amp; Quyền ra (
                      {formatCountdownSec(
                        Math.max(0, selectedSession.exitPassRemainingSec - liveTickSec)
                      )}
                      )
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => goView('payMethod')}
                      className="pressable h-[50px] w-full cursor-pointer rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
                    >
                      Thanh toán ngay ({formatVnd(selectedSession.fee.dueAmount)})
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowSupportSheet(true)}
                    className="btn-press flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-white text-[13.5px] font-semibold text-[#374151] hover:bg-[#F5F6F8]"
                  >
                    <HelpCircle className="h-4 w-4 text-[#B45309]" />
                    <span>Báo sự cố tại ô {selectedSession.MaODo}</span>
                  </button>
                </div>
              </div>

              <CustomerSupportSheet
                open={showSupportSheet}
                onClose={() => setShowSupportSheet(false)}
                accountId={accountId}
                session={selectedSession}
                viewportFixed={!embedded}
                onActionDone={onActionDone}
                onNotify={showNotice}
              />
            </>
          )}
        </div>
      )}

      {/* ===================================================================
          M06 · CHỌN PHƯƠNG THỨC THANH TOÁN
         =================================================================== */}
      {view === 'payMethod' && (
        <div
          className={
            embedded
              ? 'phone-scroll flex h-full flex-col justify-between gap-4 overflow-y-auto px-4 pt-3 pb-5'
              : 'space-y-4'
          }
        >
          {!selectedSession ? (
            <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-6 text-center">
              <div className="text-[15px] font-semibold text-[#111827]">
                Không tìm thấy lượt gửi cần thanh toán
              </div>
              <button
                type="button"
                onClick={() => goView('session')}
                className="btn-press cursor-pointer rounded-xl bg-[var(--action-primary)] px-5 py-2.5 text-[14px] font-semibold text-[#111827]"
              >
                Quay lại lượt gửi
              </button>
            </div>
          ) : (
            <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-white p-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => goView('session')}
                  className="pressable flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-white"
                  aria-label="Quay lại lượt gửi"
                >
                  <ChevronLeft className="h-5 w-5 text-[#111827]" />
                </button>
                <h1 className="text-[16.5px] font-bold text-[#111827]">Phương thức thanh toán</h1>
                <span className="w-10" />
              </div>

              {(() => {
                const effectivePayAmount =
                  hasPrepaidPackageOption && payPlan === 'BOOKED_PACKAGE'
                    ? selectedSession.prepaidPackage!.dueAmount
                    : selectedSession.fee.dueAmount;
                return (
                  <>
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#FAFAFB] p-4 text-center">
                      <div className="text-[12px] text-[#6B7280]">
                        {hasPrepaidPackageOption && payPlan === 'BOOKED_PACKAGE'
                          ? `Tổng phí trọn gói ${selectedSession.prepaidPackage!.durationHours} giờ đặt trước`
                          : 'Tổng phí cần thanh toán'}
                      </div>
                      <div className="mt-1 font-mono-code text-[32px] font-bold leading-tight text-[#000000] tabular-nums">
                        {formatVnd(effectivePayAmount)}
                      </div>
                      <div className="mt-1 font-mono-code text-[11.5px] font-normal text-[#6B7280]">
                        {selectedSession.BienSoXeThucTe} · Ô {selectedSession.MaODo} ·{' '}
                        {hasPrepaidPackageOption && payPlan === 'BOOKED_PACKAGE'
                          ? `Đỗ đến ${formatTimeHm(selectedSession.prepaidPackage!.parkUntil)} (+15p ra cổng)`
                          : selectedSession.durationText}
                      </div>
                    </div>

                    {hasPrepaidPackageOption && selectedSession.prepaidPackage && (
                      <div className="space-y-2">
                        <div className="text-[12px] font-bold uppercase tracking-[0.06em] text-[#6B7280]">
                          Chọn gói thanh toán
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => setPayPlan('BOOKED_PACKAGE')}
                            className={`pressable cursor-pointer rounded-2xl p-3 text-left transition-colors ${
                              payPlan === 'BOOKED_PACKAGE'
                                ? 'border-[1.5px] border-[#18202C] bg-[#FEF9E7]'
                                : 'border border-[#E5E7EB] bg-white hover:bg-[#FAFAFB]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[13px] font-bold text-[#111827]">
                                Trọn gói {selectedSession.prepaidPackage.durationHours} giờ
                              </span>
                              <span className="rounded-md bg-[#FBD449] px-1.5 py-0.5 text-[10px] font-bold text-[#111827]">
                                Khuyên dùng
                              </span>
                            </div>
                            <div className="mt-1 font-mono-code text-[16px] font-bold text-[#111827] tabular-nums">
                              {formatVnd(selectedSession.prepaidPackage.dueAmount)}
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-[#4B5563]">
                              Đỗ đến {formatTimeHm(selectedSession.prepaidPackage.parkUntil)} + 15 phút ra cổng
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setPayPlan('ACTUAL')}
                            className={`pressable cursor-pointer rounded-2xl p-3 text-left transition-colors ${
                              payPlan === 'ACTUAL'
                                ? 'border-[1.5px] border-[#18202C] bg-[#FEF9E7]'
                                : 'border border-[#E5E7EB] bg-white hover:bg-[#FAFAFB]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[13px] font-bold text-[#111827]">
                                Thanh toán để ra ngay
                              </span>
                            </div>
                            <div className="mt-1 font-mono-code text-[16px] font-bold text-[#111827] tabular-nums">
                              {formatVnd(selectedSession.fee.dueAmount)}
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-[#4B5563]">
                              Tính theo thời gian đã đỗ · Ra bãi trong 15 phút
                            </div>
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              <div className="space-y-2">
                {[
                  {
                    id: 'VIETQR' as const,
                    icon: QrCode,
                    title: 'VietQR Ngân hàng',
                    tag: 'Khuyên dùng',
                    sub: 'Quét mã nhanh · Miễn phí giao dịch',
                  },
                  {
                    id: 'VI_DIEN_TU' as const,
                    icon: Wallet,
                    title: 'Ví MoMo / ZaloPay',
                    sub: 'Thanh toán một chạm qua ví điện tử',
                  },
                  {
                    id: 'THE_NGAN_HANG' as const,
                    icon: CreditCard,
                    title: 'Thẻ nội địa / Visa / Mastercard',
                    sub: 'Cổng thanh toán mã hóa an toàn',
                  },
                  {
                    id: 'KIOSK' as const,
                    icon: Building2,
                    title: 'Thanh toán tại Kiosk / Quầy',
                    sub: 'Tiền mặt hoặc QR tại tầng hầm B1/B2',
                  },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = payMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPayMethod(m.id)}
                      className={`pressable flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-2xl p-3 text-left ${
                        active
                          ? 'border-[1.5px] border-[#FBD449] bg-[#FEF9E7]'
                          : 'border border-transparent bg-[#F5F6F8]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white">
                          <Icon className="h-5 w-5 text-[#111827]" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold text-[#111827]">
                              {m.title}
                            </span>
                            {m.tag && (
                              <span className="shrink-0 rounded-md bg-[#FBD449] px-1.5 py-0.5 text-[10px] font-semibold text-[#111827]">
                                {m.tag}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-[11.5px] text-[#6B7280]">{m.sub}</div>
                        </div>
                      </div>
                      <span
                        className={`h-4.5 w-4.5 shrink-0 rounded-full ${
                          active
                            ? 'bg-[#111827] ring-4 ring-[#FBD449]/70'
                            : 'border-[1.5px] border-[#9CA3AF]'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={payBusy}
                onClick={handleCreatePaymentReq}
                className="pressable h-[50px] w-full cursor-pointer rounded-2xl bg-[var(--action-primary)] text-[15px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)] disabled:opacity-60"
              >
                {payBusy ? 'Đang tạo mã...' : 'Tiếp tục thanh toán'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          M07 · THANH TOÁN VIETQR (COUNTDOWN 05:00)
         =================================================================== */}
      {view === 'payQr' && (
        <div
          className={
            embedded
              ? 'phone-scroll flex h-full flex-col gap-3 overflow-y-auto px-4 pt-3 pb-5'
              : 'space-y-4'
          }
        >
          {!paymentReq || !selectedSession ? (
            <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-6 text-center">
              <div className="text-[14.5px] font-semibold text-[#111827]">
                Phiên thanh toán VietQR đã đóng hoặc chưa được tạo
              </div>
              <button
                type="button"
                onClick={() => goView('payMethod')}
                className="btn-press cursor-pointer rounded-xl bg-[var(--action-primary)] px-5 py-2.5 text-[14px] font-semibold text-[#111827]"
              >
                Chọn phương thức thanh toán
              </button>
            </div>
          ) : (
            <div className="space-y-3.5 rounded-2xl border border-[var(--border-subtle)] bg-white p-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => goView('payMethod')}
                  className="pressable flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-white"
                  aria-label="Quay lại chọn phương thức"
                >
                  <ChevronLeft className="h-5 w-5 text-[#111827]" />
                </button>
                <h1 className="text-[16.5px] font-bold text-[#111827]">Thanh toán VietQR</h1>
                <button
                  type="button"
                  onClick={() => goView('session')}
                  aria-label="Đóng màn hình VietQR"
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-[#F5F6F8]"
                >
                  <X className="h-4.5 w-4.5 text-[#111827]" />
                </button>
              </div>

              <div className="flex justify-center">
                <StatusBadge tone={paymentReq.expiresLeft > 0 ? 'warning' : 'occupied'}>
                  {paymentReq.expiresLeft > 0
                    ? `Còn hiệu lực ${formatCountdownSec(paymentReq.expiresLeft)}`
                    : 'Mã QR đã hết hạn'}
                </StatusBadge>
              </div>

              <div className="flex flex-col items-center gap-3 rounded-[20px] border border-[var(--border-subtle)] bg-[#FAFAFB] p-4">
                <VietQrMatrix seedText={paymentReq.MaYeuCau} size={196} />
                <div className="font-mono-code text-[26px] font-bold leading-none text-[#000000] tabular-nums">
                  {formatVnd(paymentReq.SoTienYeuCau)}
                </div>
                <div className="w-full space-y-1.5 border-t border-[#E5E7EB] pt-2.5 text-[12px]">
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">Mã yêu cầu</span>
                    <span className="font-mono-code font-bold text-[#111827]">
                      {paymentReq.MaYeuCau}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">Lượt gửi</span>
                    <span className="font-mono-code font-medium text-[#111827]">
                      {selectedSession.MaLuotGui} · {selectedSession.BienSoXeThucTe}
                    </span>
                  </div>
                  {paymentReq.payMode === 'BOOKED_PACKAGE' && paymentReq.bookedDurationHours && (
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Gói thanh toán</span>
                      <span className="font-semibold text-[#15803D]">
                        Trọn gói {paymentReq.bookedDurationHours} giờ (+15p ra cổng)
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={payBusy || paymentReq.expiresLeft === 0}
                  onClick={handleConfirmPayment}
                  className="pressable h-[50px] w-full cursor-pointer rounded-2xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)] disabled:opacity-50"
                >
                  {payBusy ? 'Đang kiểm tra với ngân hàng...' : 'Kiểm tra giao dịch'}
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCreatePaymentReq}
                    className="pressable flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white text-[13px] font-semibold text-[#111827]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Tạo mã mới
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelPaymentReq}
                    className="pressable h-11 cursor-pointer rounded-xl border border-[#FEE2E2] bg-[#FEE2E2]/50 text-[13px] font-semibold text-[#B91C1C]"
                  >
                    Hủy yêu cầu
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          M08 · VÉ ĐIỆN TỬ & QUYỀN RA BÃI 15 PHÚT
         =================================================================== */}
      {view === 'ticket' && (
        <div
          className={
            embedded
              ? 'phone-scroll flex h-full flex-col gap-3 overflow-y-auto px-4 pt-3 pb-5'
              : 'space-y-4'
          }
        >
          {!effectivePaidResult ? (
            <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-6 text-center">
              <div className="text-[14.5px] font-semibold text-[#111827]">
                Chưa có vé điện tử đang hiệu lực
              </div>
              <button
                type="button"
                onClick={() => goView('home')}
                className="btn-press cursor-pointer rounded-xl bg-[var(--action-primary)] px-5 py-2.5 text-[14px] font-semibold text-[#111827]"
              >
                Về tổng quan
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => goView('home')}
                  className="pressable flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-white"
                  aria-label="Về tổng quan"
                >
                  <ChevronLeft className="h-5 w-5 text-[#111827]" />
                </button>
                <h1 className="text-[16.5px] font-bold text-[#111827]">Vé điện tử &amp; Quyền ra</h1>
                <span className="w-10" />
              </div>

              <div className="flex flex-col items-center gap-2 pt-0.5">
                <span className="flex h-13 w-13 items-center justify-center rounded-full bg-[#DCFCE7]">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#22C55E]">
                    <Check className="h-5 w-5 stroke-[2.8] text-white" />
                  </span>
                </span>
                <div className="text-[18px] font-bold text-[#111827]">
                  Đã thanh toán ·{' '}
                  <span className="font-mono-code font-bold tabular-nums">
                    {formatVnd(effectivePaidResult.transaction.SoTien)}
                  </span>
                </div>
              </div>

              {(() => {
                const liveTicketLeft = Math.max(
                  0,
                  (effectivePaidResult.session.exitPassRemainingSec || 900) - liveTickSec
                );
                const pkg = effectivePaidResult.session.prepaidPackage;
                const isPkgBanner = Boolean(pkg?.isPrepaidComplete && liveTicketLeft > 900);
                return (
                  <div className="flex items-center justify-between rounded-2xl border border-[#86EFAC] bg-[#DCFCE7] px-4 py-3">
                    <div>
                      <div className="text-[12.5px] font-bold text-[#15803D]">
                        {isPkgBanner && pkg
                          ? `Đã thanh toán gói ${pkg.durationHours} giờ`
                          : 'Quyền ra bãi còn hiệu lực'}
                      </div>
                      <div className="text-[11.5px] text-[#15803D]/90">
                        {isPkgBanner && pkg
                          ? `Đỗ đến ${formatTimeHm(pkg.parkUntil)} · Ra Làn 1 trước ${formatTimeHm(pkg.exitDeadline)}`
                          : 'Làn 1 tự động · Không cần quét QR'}
                      </div>
                    </div>
                    <span className="font-mono-code text-[20px] font-bold text-[#15803D] tabular-nums">
                      {formatCountdownSec(liveTicketLeft)}
                    </span>
                  </div>
                );
              })()}

              <div className="space-y-3.5 rounded-[22px] border border-[var(--border-subtle)] bg-white p-4">
                <div className="flex items-center justify-between">
                  <LicensePlatePill plate={effectivePaidResult.session.BienSoXeThucTe} size="sm" />
                  <div className="text-right">
                    <div className="font-mono-code text-[15px] font-bold text-[#111827]">
                      Ô {effectivePaidResult.session.MaODo}
                    </div>
                    <div className="text-[11.5px] text-[#6B7280]">
                      Tầng {effectivePaidResult.session.Tang} · {effectivePaidResult.session.KhuVuc}
                    </div>
                  </div>
                </div>

                <div className="border-t-2 border-dashed border-[#E5E7EB]" />

                <div className="space-y-2.5 pl-1">
                  <div className="flex items-start gap-2.5">
                    <div className="flex flex-col items-center pt-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E]" />
                      <span className="my-0.5 h-6 w-[2px] bg-[#22C55E]/40" />
                    </div>
                    <div>
                      <div className="text-[12.5px] font-semibold text-[#111827]">
                        <span className="font-mono-code mr-1.5 font-medium">
                          {formatTimeHm(effectivePaidResult.session.GioVao)}
                        </span>
                        Giờ vào bãi
                      </div>
                      <div className="font-mono-code text-[11px] font-normal text-[#6B7280]">
                        Cổng vào Làn 1 · {effectivePaidResult.session.MaLuotGui}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <div className="flex flex-col items-center pt-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E]" />
                      <span className="my-0.5 h-6 w-[2px] bg-[#E5E7EB]" />
                    </div>
                    <div>
                      <div className="text-[12.5px] font-semibold text-[#111827]">
                        <span className="font-mono-code mr-1.5 font-medium">
                          {formatTimeHm(effectivePaidResult.transaction.ThoiDiemThanhToan)}
                        </span>
                        Thanh toán thành công
                      </div>
                      <div className="font-mono-code text-[11px] font-normal text-[#6B7280]">
                        {effectivePaidResult.transaction.MaGiaoDich}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <div className="pt-1">
                      <span className="block h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                    </div>
                    <div>
                      <div className="text-[12.5px] font-semibold text-[#111827]">
                        <span className="font-mono-code mr-1.5 font-medium">
                          {formatTimeHm(effectivePaidResult.exitPass.ThoiDiemHetHan)}
                        </span>
                        Hạn ra bãi miễn phí
                      </div>
                      <div className="font-mono-code text-[11px] font-normal text-[#6B7280]">
                        Mã quyền ra: {effectivePaidResult.exitPass.MaQuyenRa}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => goView('home')}
                className="pressable h-[48px] w-full cursor-pointer rounded-2xl border border-[#E5E7EB] bg-white text-[14.5px] font-semibold text-[#111827]"
              >
                Về trang tổng quan
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          M09 · TÀI KHOẢN (4 TAB — ĐA XE, KHÔNG TRÙNG LẶP)
         =================================================================== */}
      {view === 'account' && (
        <div className={embedded ? 'relative flex h-full flex-col bg-[#FAFAFB]' : 'space-y-4'}>
          {!accountId || !dashboard ? (
            <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-white p-6 text-center">
              <div className="text-[16px] font-bold text-[#111827]">
                Đăng nhập để quản lý tài khoản &amp; phương tiện
              </div>
              <button
                type="button"
                onClick={() => goView('auth')}
                className="btn-press h-12 w-full cursor-pointer rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827]"
              >
                Đăng nhập
              </button>
            </div>
          ) : (
            <>
              {/* Header tài khoản + 4 Tab */}
              <div
                className={
                  embedded
                    ? 'space-y-2.5 border-b border-[var(--border-subtle)] bg-white px-4 pt-3 pb-3'
                    : 'space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-4'
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h1 className="truncate text-[18px] font-bold text-[#111827]">
                      {dashboard.account.HoTen}
                    </h1>
                    <p className="font-mono-code text-[12px] font-medium text-[#6B7280]">
                      {dashboard.account.SDT}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={logout}
                    title="Đăng xuất"
                    className="btn-press inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#18202C] px-3 text-[12px] font-semibold text-white"
                  >
                    <LogOut className="h-3.5 w-3.5 text-[#FBD449]" />
                    <span>Đăng xuất</span>
                  </button>
                </div>

                {/* 4-tab Switcher gọn trên 1 hàng / 2x2 dễ chạm */}
                <div className="grid grid-cols-4 gap-1 rounded-[13px] bg-[#F5F6F8] p-1">
                  {(
                    [
                      ['reservations', 'Đặt chỗ'],
                      ['vehicles', 'Phương tiện'],
                      ['profile', 'Hồ sơ'],
                      ['history', 'Lịch sử'],
                    ] as const
                  ).map(([k, lbl]) => {
                    const active = accTab === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setAccTab(k);
                          if (useRouting) {
                            window.history.replaceState({}, '', `/mobile/account?tab=${k}`);
                          }
                        }}
                        className={`btn-press min-h-[38px] cursor-pointer rounded-[9px] px-1 text-[11.5px] font-semibold transition-colors ${
                          active
                            ? 'border border-[#E5E7EB] bg-white text-[#111827] shadow-2xs'
                            : 'text-[#6B7280] hover:text-[#111827]'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={
                  embedded
                    ? 'phone-scroll flex-1 space-y-4 overflow-y-auto p-4'
                    : 'space-y-4'
                }
              >
                {/* TAB 1: ĐẶT CHỖ — ĐA XE, KHÔNG LẶP KHỐI "XE ĐÃ ĐĂNG KÝ" */}
                {accTab === 'reservations' && (
                  <div className="space-y-4">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-[12.5px] font-bold uppercase tracking-[0.06em] text-[#6B7280]">
                          Đang giữ chỗ ({activeReservations.length})
                        </span>
                      </div>

                      {activeReservations.length > 0 ? (
                        <>
                          {activeReservations.map((resv) => {
                            const leftSec = Math.max(
                              0,
                              computeReservationRemainingSec(resv, dashboard.now) - liveTickSec
                            );
                            const urgent = leftSec > 0 && leftSec < 180;
                            return (
                              <div
                                key={resv.MaDatCho}
                                className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-4"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <div className="font-mono-code text-[17px] font-bold text-[#111827]">
                                      Ô {resv.MaODo} · Tầng {resv.Tang}
                                    </div>
                                    <div className="mt-0.5 text-[12px] text-[#6B7280]">
                                      {resv.KhuVuc} ·{' '}
                                      <span className="font-mono-code font-normal">
                                        {resv.MaDatCho}
                                      </span>
                                    </div>
                                  </div>
                                  <span
                                    className={`rounded-lg px-2.5 py-1 font-mono-code text-[13.5px] font-bold tabular-nums ${
                                      urgent
                                        ? 'bg-[#FEE2E2] text-[#B91C1C]'
                                        : 'bg-[#FEF9E7] text-[#B45309]'
                                    }`}
                                  >
                                    {formatCountdownSec(leftSec)}
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  <LicensePlatePill plate={resv.BienSoXe} size="sm" />
                                  <span className="text-[12px] font-medium text-[#6B7280]">
                                    Hạn vào{' '}
                                    <strong className="font-mono-code font-bold text-[#111827]">
                                      {formatTimeHm(resv.ThoiDiemHetHan)}
                                    </strong>
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAFAFB] px-3 py-2 text-[11.5px] text-[#4B5563]">
                                  <span>
                                    Dự kiến đến:{' '}
                                    <strong className="font-mono-code font-semibold text-[#111827]">
                                      {formatDateTimeVi(resv.GioDuKienDen)}
                                    </strong>
                                  </span>
                                  <span className="rounded-md bg-[#FEF9E7] px-2 py-0.5 font-semibold text-[#92400E]">
                                    Gói dự kiến {resv.ThoiLuongDuKienGio ?? 2} giờ
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                                  <span className="text-[11.5px] text-[#6B7280]">
                                    Đến sớm cổng sẽ tự kích hoạt hoặc xếp ô trống thay thế
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setCancelTarget(resv)}
                                    className="pressable shrink-0 cursor-pointer rounded-xl bg-[#EF4444] px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-[#DC2626]"
                                  >
                                    Hủy đặt chỗ
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          {/* Nếu còn ít nhất 1 xe rảnh → cho phép đặt thêm chỗ cho xe khác */}
                          {freeVehiclesForBooking.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setBookVehicleId(freeVehiclesForBooking[0].MaPhuongTien);
                                goView('map');
                              }}
                              className="btn-press flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#18202C]/40 bg-white text-[13px] font-semibold text-[#111827] hover:bg-[#F5F6F8]"
                            >
                              <Plus className="h-4 w-4" />
                              <span>Đặt thêm chỗ cho xe khác</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-5 text-center">
                          <div className="text-[14.5px] font-bold text-[#111827]">
                            Chưa có lịch đặt chỗ sắp tới
                          </div>
                          <p className="text-[12.5px] text-[#6B7280]">
                            Chọn ô trống trên sơ đồ B1/B2 để giữ chỗ miễn phí trong 15 phút.
                          </p>
                          <button
                            type="button"
                            onClick={() => goView('map')}
                            className="pressable cursor-pointer rounded-xl bg-[var(--action-primary)] px-5 py-2.5 text-[13.5px] font-semibold text-[#111827]"
                          >
                            Đặt chỗ ngay
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 2: PHƯƠNG TIỆN (NƠI QUẢN LÝ PHƯƠNG TIỆN DUY NHẤT) */}
                {accTab === 'vehicles' && (
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-[15px] font-bold text-[#111827]">
                          Phương tiện ({dashboard.vehicles.length})
                        </h2>
                        <p className="text-[11.5px] text-[#6B7280]">
                          Tự nhận diện qua camera cổng vào Làn 1
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAddVehicle(true)}
                        className="pressable inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-[var(--action-primary)] px-3.5 text-[12.5px] font-semibold text-[#111827]"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Thêm xe</span>
                      </button>
                    </div>

                    <div className="space-y-3">
                      {dashboard.vehicles.map((v) => {
                        const activeSess = dashboard.activeSessions.find(
                          (s) => s.BienSoXeThucTe.toUpperCase() === v.BienSoXe.toUpperCase()
                        );
                        const resv = activeReservations.find(
                          (r) => r.MaPhuongTien === v.MaPhuongTien
                        );
                        const onlyOneVehicle = dashboard.vehicles.length <= 1;
                        const cannotDisable =
                          onlyOneVehicle || Boolean(activeSess) || Boolean(resv);

                        return (
                          <div
                            key={v.MaPhuongTien}
                            className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-white p-4"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <LicensePlatePill plate={v.BienSoXe} size="sm" />
                              {activeSess ? (
                                <StatusBadge tone="occupied">Đang đỗ</StatusBadge>
                              ) : resv ? (
                                <StatusBadge tone="reserved">Giữ ô {resv.MaODo}</StatusBadge>
                              ) : v.TrangThaiPhuongTien === 'MAC_DINH' ? (
                                <StatusBadge tone="available">Mặc định</StatusBadge>
                              ) : (
                                <StatusBadge tone="maintenance">Sẵn sàng</StatusBadge>
                              )}
                            </div>

                            <div className="font-mono-code text-[12px] font-normal text-[#6B7280]">
                              Số GCNĐK: {v.SoGiayDangKiXe}
                            </div>

                            {activeSess && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveSessionId(activeSess.MaLuotGui);
                                  goView('session');
                                }}
                                className="pressable flex w-full cursor-pointer items-center justify-between rounded-xl bg-[#18202C] px-3.5 py-2.5 text-[12px]"
                              >
                                <span className="font-semibold text-white">
                                  Đang đỗ tại Ô {activeSess.MaODo} · Gờ: Hạ
                                </span>
                                <span className="font-mono-code font-bold text-[#FBD449]">
                                  {formatVnd(activeSess.fee.dueAmount)} ›
                                </span>
                              </button>
                            )}

                            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                              {v.TrangThaiPhuongTien !== 'MAC_DINH' ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(
                                      `/api/customer/${encodeURIComponent(
                                        dashboard.account.MaTK
                                      )}/vehicles/${encodeURIComponent(v.MaPhuongTien)}/default`,
                                      { method: 'POST' }
                                    );
                                    await loadDashboard(dashboard.account.MaTK);
                                    showNotice('ok', `Đã đặt ${v.BienSoXe} làm xe mặc định.`);
                                  }}
                                  className="btn-press min-h-[36px] cursor-pointer rounded-lg bg-[#F5F6F8] px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#ECEEF2]"
                                >
                                  Đặt mặc định
                                </button>
                              ) : (
                                <span className="text-[11.5px] text-[#6B7280]">
                                  Chọn sẵn khi đặt chỗ
                                </span>
                              )}

                              <button
                                type="button"
                                disabled={cannotDisable}
                                title={
                                  onlyOneVehicle
                                    ? 'Tài khoản cần giữ ít nhất 1 phương tiện đang hoạt động'
                                    : activeSess || resv
                                      ? 'Không thể ngừng dùng xe đang gửi hoặc đang giữ chỗ'
                                      : `Ngừng sử dụng xe ${v.BienSoXe}`
                                }
                                onClick={() => setRemoveVehicleTarget(v)}
                                className="btn-press inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#FEE2E2] bg-white px-3 text-[12px] font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]/50 disabled:cursor-not-allowed disabled:border-[#E5E7EB] disabled:text-[#9CA3AF]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Ngừng dùng</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* TAB 3: HỒ SƠ & BẢO MẬT */}
                {accTab === 'profile' && (
                  <AccountProfilePanel
                    account={dashboard.account}
                    onUpdated={async () => {
                      await loadDashboard(dashboard.account.MaTK);
                      onActionDone();
                    }}
                    onNotify={showNotice}
                  />
                )}

                {/* TAB 4: LỊCH SỬ GỬI XE */}
                {accTab === 'history' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['ALL', 'Tất cả'],
                          ['DONE', 'Hoàn tất'],
                          ['CANCELLED', 'Đã hủy / Hết hạn'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setHistFilter(k)}
                          className={`btn-press min-h-[34px] cursor-pointer rounded-full px-3 text-[12px] font-semibold ${
                            histFilter === k
                              ? 'bg-[#18202C] text-white'
                              : 'border border-[var(--border-subtle)] bg-white text-[#6B7280]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2.5">
                      {histFilter !== 'CANCELLED' &&
                        dashboard.historySessions.map((hs) => (
                          <div
                            key={hs.MaLuotGui}
                            className="space-y-1.5 rounded-2xl border border-[var(--border-subtle)] bg-white p-3.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-code text-[11px] font-normal text-[#6B7280]">
                                {formatTimeHm(hs.GioVao)} – {formatTimeHm(hs.GioRa)} ·{' '}
                                {hs.MaLuotGui}
                              </span>
                              <StatusBadge tone="paid">Hoàn tất</StatusBadge>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[13.5px] font-semibold text-[#111827]">
                                <span className="font-mono-code font-bold">
                                  {hs.BienSoXeThucTe}
                                </span>{' '}
                                · Ô {hs.MaODo}
                              </span>
                              <span className="font-mono-code text-[14.5px] font-bold text-[#111827] tabular-nums">
                                {formatVnd(hs.fee.paidAmount || hs.fee.totalFee)}
                              </span>
                            </div>
                            <div className="text-[11.5px] text-[#6B7280]">
                              Thời lượng {hs.durationText} ·{' '}
                              {viLabel(hs.lastTx?.PhuongThucThanhToan ?? 'VIETQR_WEB')}
                            </div>
                          </div>
                        ))}

                      {histFilter !== 'DONE' &&
                        dashboard.reservations
                          .filter(
                            (r) =>
                              r.TrangThaiDatCho === 'DA_HUY' || r.TrangThaiDatCho === 'HET_HAN'
                          )
                          .map((r) => (
                            <div
                              key={r.MaDatCho}
                              className="space-y-1.5 rounded-2xl border border-[var(--border-subtle)] bg-white p-3.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono-code text-[11px] font-normal text-[#6B7280]">
                                  {r.MaDatCho}
                                </span>
                                <StatusBadge tone="warning">
                                  {r.TrangThaiDatCho === 'HET_HAN'
                                    ? 'Quá hạn giữ 15 phút'
                                    : 'Đã hủy'}
                                </StatusBadge>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-[13.5px] font-semibold text-[#111827]">
                                  <span className="font-mono-code font-bold">{r.BienSoXe}</span> · Ô{' '}
                                  {r.MaODo}
                                </span>
                                <span className="font-mono-code text-[13.5px] font-medium text-[#6B7280]">
                                  0 đ
                                </span>
                              </div>
                            </div>
                          ))}
                    </div>
                  </div>
                )}
              </div>

              {/* M09A · SHEET XÁC NHẬN HỦY ĐẶT CHỖ */}
              <Sheet
                open={Boolean(cancelTarget)}
                onClose={() => setCancelTarget(null)}
                wide={false}
                viewportFixed={!embedded}
                className={sheetAlignClass}
              >
                {heldCancel && (
                  <div className="space-y-3.5 px-5 pt-3 pb-5">
                    <div className="mx-auto h-1 w-10 rounded-full bg-[#D1D5DB]" />
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FEE2E2]">
                          <AlertTriangle className="h-5 w-5 text-[#B91C1C]" />
                        </span>
                        <h3 className="text-[18px] font-bold text-[#111827]">Hủy lịch đặt chỗ?</h3>
                      </div>
                      <button
                        type="button"
                        aria-label="Đóng hộp thoại hủy đặt chỗ"
                        onClick={() => setCancelTarget(null)}
                        className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#F5F6F8]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="space-y-1.5 rounded-2xl bg-[#F5F6F8] p-3.5 text-[12.5px]">
                      <div className="flex justify-between font-semibold text-[#111827]">
                        <span>
                          Ô {heldCancel.MaODo} · Tầng {heldCancel.Tang}
                        </span>
                        <StatusBadge tone="reserved">Giữ chỗ</StatusBadge>
                      </div>
                      <div className="flex justify-between text-[#6B7280]">
                        <span>Mã đặt chỗ</span>
                        <span className="font-mono-code font-bold text-[#111827]">
                          {heldCancel.MaDatCho}
                        </span>
                      </div>
                      <div className="flex justify-between text-[#6B7280]">
                        <span>Xe &amp; hạn vào</span>
                        <span className="font-mono-code font-medium text-[#111827]">
                          {heldCancel.BienSoXe} · {formatTimeHm(heldCancel.ThoiDiemHetHan)}
                        </span>
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#FEF3C7] p-3 text-[12px] font-medium text-[#B45309]">
                      Ô {heldCancel.MaODo} sẽ được giải phóng ngay lập tức và không thu phí hủy.
                    </div>
                    <button
                      type="button"
                      onClick={handleCancelReservation}
                      className="pressable h-[48px] w-full cursor-pointer rounded-2xl bg-[#EF4444] text-[14.5px] font-semibold text-white"
                    >
                      Xác nhận hủy đặt chỗ
                    </button>
                    <button
                      type="button"
                      onClick={() => setCancelTarget(null)}
                      className="h-[44px] w-full cursor-pointer rounded-2xl border border-[#E5E7EB] text-[14px] font-semibold text-[#111827]"
                    >
                      Giữ nguyên lịch đặt
                    </button>
                  </div>
                )}
              </Sheet>

              {/* SHEET XÁC NHẬN NGỪNG DÙNG PHƯƠNG TIỆN */}
              <Sheet
                open={Boolean(removeVehicleTarget)}
                onClose={() => setRemoveVehicleTarget(null)}
                wide={false}
                viewportFixed={!embedded}
                className={sheetAlignClass}
              >
                {heldRemoveVeh && (
                  <div className="space-y-3.5 px-5 pt-3 pb-5">
                    <div className="mx-auto h-1 w-10 rounded-full bg-[#D1D5DB]" />
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FEE2E2]">
                          <Trash2 className="h-5 w-5 text-[#B91C1C]" />
                        </span>
                        <h3 className="text-[18px] font-bold text-[#111827]">
                          Ngừng dùng phương tiện?
                        </h3>
                      </div>
                      <button
                        type="button"
                        aria-label="Đóng hộp thoại ngừng dùng xe"
                        onClick={() => setRemoveVehicleTarget(null)}
                        className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#F5F6F8]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="space-y-2 rounded-2xl bg-[#F5F6F8] p-4">
                      <div className="flex items-center justify-between">
                        <LicensePlatePill plate={heldRemoveVeh.BienSoXe} size="sm" />
                        <span className="font-mono-code text-[12px] font-normal text-[#6B7280]">
                          GCNĐK: {heldRemoveVeh.SoGiayDangKiXe}
                        </span>
                      </div>
                      <p className="text-[12.5px] leading-relaxed text-[#4B5563]">
                        Xe{' '}
                        <strong className="font-mono-code font-bold text-[#111827]">
                          {heldRemoveVeh.BienSoXe}
                        </strong>{' '}
                        sẽ không còn xuất hiện trong danh sách chọn xe khi đặt chỗ. Lịch sử gửi xe cũ vẫn được lưu trữ nguyên vẹn.
                      </p>
                    </div>
                    <div className="flex gap-2.5">
                      <button
                        type="button"
                        onClick={() => setRemoveVehicleTarget(null)}
                        className="h-12 flex-1 cursor-pointer rounded-xl border border-[#E5E7EB] text-[14px] font-semibold text-[#111827]"
                      >
                        Giữ lại
                      </button>
                      <button
                        type="button"
                        disabled={removeBusy}
                        onClick={handleRemoveVehicle}
                        className="pressable h-12 flex-1 cursor-pointer rounded-xl bg-[#EF4444] text-[14px] font-semibold text-white hover:bg-[#DC2626] disabled:opacity-60"
                      >
                        {removeBusy ? 'Đang xử lý...' : 'Xác nhận ngừng dùng'}
                      </button>
                    </div>
                  </div>
                )}
              </Sheet>

              {/* M09B · SHEET THÊM PHƯƠNG TIỆN MỚI */}
              <Sheet
                open={showAddVehicle}
                onClose={() => setShowAddVehicle(false)}
                wide={false}
                viewportFixed={!embedded}
                className={sheetAlignClass}
              >
                <form
                  onSubmit={handleAddVehicle}
                  className="max-h-[85dvh] space-y-3 overflow-y-auto overscroll-contain px-5 pt-3 pb-5"
                >
                  <div className="mx-auto h-1 w-10 rounded-full bg-[#D1D5DB]" />
                  <div className="flex items-center justify-between">
                    <h3 className="text-[18px] font-bold text-[#111827]">Thêm phương tiện mới</h3>
                    <button
                      type="button"
                      aria-label="Đóng biểu mẫu thêm phương tiện"
                      onClick={() => setShowAddVehicle(false)}
                      className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#F5F6F8]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="text-[12.5px] text-[#6B7280]">
                    Nhập đúng biển số và số Giấy chứng nhận đăng ký xe (GCNĐK) để hệ thống tự nhận diện tại cổng.
                  </p>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-[#111827]">
                      Biển số xe *
                    </label>
                    <input
                      type="text"
                      required
                      value={newVeh.bienSoXe}
                      onChange={(e) => setNewVeh({ ...newVeh, bienSoXe: e.target.value })}
                      placeholder="VD: 51K-618.92"
                      className="h-11 w-full rounded-xl border-[1.5px] border-[#18202C] bg-white px-3.5 font-mono-code text-[16px] font-bold outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-[#111827]">
                      Số Giấy chứng nhận đăng ký xe (GCNĐK) *
                    </label>
                    <input
                      type="text"
                      required
                      value={newVeh.soGiayDangKiXe}
                      onChange={(e) => setNewVeh({ ...newVeh, soGiayDangKiXe: e.target.value })}
                      placeholder="VD: 0629148"
                      className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 font-mono-code text-[16px] font-medium outline-none focus:border-[#18202C] focus:bg-white"
                    />
                  </div>
                  <label className="flex cursor-pointer items-center justify-between rounded-xl bg-[#F5F6F8] p-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[#111827]">
                        Đặt làm xe mặc định
                      </div>
                      <div className="text-[11.5px] text-[#6B7280]">
                        Tự chọn sẵn khi đặt trước ô đỗ
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={newVeh.setDefault}
                      onChange={(e) => setNewVeh({ ...newVeh, setDefault: e.target.checked })}
                      className="h-5 w-5 accent-[#22C55E]"
                    />
                  </label>
                  <button
                    type="submit"
                    className="pressable h-[48px] w-full cursor-pointer rounded-2xl bg-[var(--action-primary)] text-[15px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
                  >
                    Lưu phương tiện
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddVehicle(false)}
                    className="h-[42px] w-full cursor-pointer rounded-2xl border border-[#E5E7EB] text-[13.5px] font-semibold text-[#111827]"
                  >
                    Hủy bỏ
                  </button>
                </form>
              </Sheet>
            </>
          )}
        </div>
      )}
    </>
  );

  // =========================================================================
  // CHẾ ĐỘ EMBEDDED (/split): GIỮ KHUNG GỌN TƯƠNG THÍCH TỐT KHÔNG BỊ VỠ
  // =========================================================================
  if (embedded) {
    return (
      <div
        className="relative flex h-[812px] w-[375px] shrink-0 flex-col overflow-hidden rounded-[28px] border border-[#E5E7EB] bg-[#FAFAFB] select-none tabular-nums overscroll-contain"
        style={{ boxShadow: 'var(--shadow-phone)' }}
      >
        {shownToast && (
          <div
            className={`pointer-events-none absolute right-3 left-3 z-[60] ${
              toast ? 'toast-in' : 'toast-out'
            } ${showBottomTab ? 'bottom-[78px]' : 'bottom-5'}`}
          >
            <div
              className={`flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-[12px] font-semibold ${
                shownToast.type === 'ok'
                  ? 'bg-[#18202C] text-white'
                  : 'border border-[#EF4444]/30 bg-[#FEE2E2] text-[#B91C1C]'
              }`}
            >
              {shownToast.type === 'ok' ? (
                <Check className="h-4 w-4 shrink-0 text-[#4ADE80]" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#EF4444]" />
              )}
              <span className="leading-snug">{shownToast.msg}</span>
            </div>
          </div>
        )}

        {accountId && dashboard && view !== 'auth' && view !== 'guest' && (
          <LiveCountdownBanner
            compact
            activeReservations={activeReservations}
            exitPassSessions={exitPassSessions}
            serverNow={dashboard.now}
            liveVersion={liveVersion}
            onOpenReservation={() => {
              setAccTab('reservations');
              goView('account');
            }}
            onOpenExitPass={openExitPassForSession}
          />
        )}

        <div className="relative min-h-0 flex-1 overflow-hidden">{mainContent}</div>

        {showBottomTab && (
          <div className="z-20 shrink-0 border-t border-[#E5E7EB] bg-white px-2.5 py-1.5">
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  ['home', 'Tổng quan', Home],
                  ['map', 'Sơ đồ', MapIcon],
                  ['session', 'Lượt gửi', Clock],
                  ['account', 'Tài khoản', User],
                ] as const
              ).map(([k, lbl, Icon]) => {
                const active = view === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => goView(k)}
                    className={`btn-press flex min-h-[48px] cursor-pointer flex-col items-center justify-center rounded-xl transition-colors ${
                      active ? 'bg-[#FEF9E7] text-[#111827]' : 'text-[#6B7280]'
                    }`}
                  >
                    <Icon className={`h-4.5 w-4.5 ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                    <span className={`mt-0.5 text-[10.5px] ${active ? 'font-semibold' : 'font-medium'}`}>
                      {lbl}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // CHẾ ĐỘ WEB DESKTOP RESPONSIVE CHO CỔNG KHÁCH HÀNG
  // - >= 1024px (Desktop): Full-width Top Navbar, Sơ đồ 2 cột rộng max-w-[1320px], ẩn Bottom Tab
  // - < 1024px (Mobile/Tablet): Tự động co gọn 1 cột với Bottom Tab Bar & Bottom Sheet
  // =========================================================================
  const desktopContainerWidth =
    view === 'map'
      ? 'max-w-[1340px]'
      : view === 'home'
        ? 'max-w-[1160px]'
        : view === 'account' || view === 'session'
          ? 'max-w-[920px]'
          : 'max-w-[540px]';

  const navTabs = [
    ['home', 'Tổng quan', Home],
    ['map', 'Sơ đồ bãi xe', MapIcon],
    ['session', 'Lượt gửi', Clock],
    ['account', 'Tài khoản', User],
  ] as const;

  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-[#FAFAFB] text-[var(--text-primary)] tabular-nums">
      {/* Top Navbar Full-Width chuẩn Web Desktop */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-white/95 backdrop-blur-sm pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-16 w-full max-w-[1340px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate?.('/')}
              className="btn-press flex shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap text-left"
            >
              <BrandBadge size="sm" />
              <div className="leading-tight">
                <div className="text-[15.5px] font-extrabold tracking-[0.04em] text-[#111827]">
                  SMARKING
                </div>
                <div className="hidden text-[11px] font-medium text-[#6B7280] sm:block">
                  Cổng Khách hàng · Đặt chỗ &amp; Sơ đồ
                </div>
              </div>
            </button>
          </div>

          {/* Điều hướng ngang trên Desktop (>= 1024px) */}
          <nav
            aria-label="Điều hướng cổng khách hàng"
            className="hidden items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[#F5F6F8] p-1 lg:flex"
          >
            {navTabs.map(([k, lbl, Icon]) => {
              const active =
                view === k ||
                (k === 'session' && ['payMethod', 'payQr', 'ticket'].includes(view));
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => goView(k)}
                  className={`btn-press inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[13.5px] font-semibold transition-colors ${
                    active
                      ? 'bg-[#18202C] text-white shadow-xs'
                      : 'text-[#4B5563] hover:bg-white/70 hover:text-[#111827]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-[#FBD449]' : 'text-[#6B7280]'}`}
                  />
                  <span>{lbl}</span>
                </button>
              );
            })}
          </nav>

          {/* Nút tiện ích bên phải */}
          <div className="flex shrink-0 items-center gap-2">
            {view !== 'guest' && (
              <button
                type="button"
                onClick={() => goView('guest')}
                className="btn-press inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-white px-3 text-[12.5px] font-semibold text-[#374151] hover:bg-[#F5F6F8]"
              >
                <Ticket className="h-3.5 w-3.5 shrink-0" />
                <span>Vé giấy</span>
              </button>
            )}

            {accountId && dashboard ? (
              <button
                type="button"
                onClick={() => goView('account')}
                className="btn-press inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-[#FAFAFB] px-3 hover:bg-[#F3F4F6]"
              >
                <span className="hidden text-[12.5px] font-medium text-[#4B5563] md:inline">
                  {dashboard.account.HoTen}
                </span>
                {defaultVehicle ? (
                  <span className="rounded bg-[#18202C] px-2 py-0.5 font-mono-code text-[12px] font-bold text-[#FBD449]">
                    {defaultVehicle.BienSoXe}
                  </span>
                ) : (
                  <User className="h-4 w-4 text-[#111827]" />
                )}
              </button>
            ) : view !== 'auth' ? (
              <button
                type="button"
                onClick={() => goView('auth')}
                className="btn-press inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--action-primary)] px-3.5 text-[13px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span>Đăng nhập</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Thanh đếm ngược từng giây ĐA XE ngay dưới Top Navbar */}
      {accountId && dashboard && view !== 'auth' && view !== 'guest' && (
        <div className="w-full border-b border-[var(--border-subtle)] bg-[#18202C]">
          <div className="mx-auto w-full max-w-[1340px]">
            <LiveCountdownBanner
              activeReservations={activeReservations}
              exitPassSessions={exitPassSessions}
              serverNow={dashboard.now}
              liveVersion={liveVersion}
              onOpenReservation={() => {
                setAccTab('reservations');
                goView('account', 'tab=reservations');
              }}
              onOpenExitPass={openExitPassForSession}
            />
          </div>
        </div>
      )}

      {/* Toast thông báo nổi */}
      {shownToast && (
        <div
          className={`pointer-events-none fixed left-1/2 z-[60] w-[calc(100%-32px)] max-w-[420px] -translate-x-1/2 lg:right-6 lg:left-auto lg:translate-x-0 ${
            toast ? 'toast-in' : 'toast-out'
          } ${showBottomTab ? 'bottom-[82px] lg:bottom-6' : 'bottom-6'}`}
        >
          <div
            className={`flex items-center gap-2 rounded-2xl px-4 py-3 text-[13px] font-semibold shadow-lg ${
              shownToast.type === 'ok'
                ? 'bg-[#18202C] text-white'
                : 'border border-[#EF4444]/30 bg-[#FEE2E2] text-[#B91C1C]'
            }`}
          >
            {shownToast.type === 'ok' ? (
              <Check className="h-4 w-4 shrink-0 text-[#4ADE80]" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#EF4444]" />
            )}
            <span className="leading-snug">{shownToast.msg}</span>
          </div>
        </div>
      )}

      {/* Vùng nội dung chính Responsive (mở rộng tự nhiên trên Web máy tính) */}
      <main
        className={`view-in mx-auto w-full flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-6 ${desktopContainerWidth} ${
          showBottomTab ? 'pb-24 lg:pb-12' : 'pb-10'
        }`}
      >
        {mainContent}
      </main>

      {/* Bottom Tab Bar CHỈ hiện trên Mobile / Tablet (< 1024px) */}
      {showBottomTab && (
        <nav
          aria-label="Thanh điều hướng ứng dụng"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-subtle)] bg-white/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div className="mx-auto grid max-w-[540px] grid-cols-4 gap-1 px-2 py-1.5">
            {navTabs.map(([k, lbl, Icon]) => {
              const active =
                view === k ||
                (k === 'session' && ['payMethod', 'payQr', 'ticket'].includes(view));
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => goView(k)}
                  className={`btn-press flex min-h-[48px] cursor-pointer flex-col items-center justify-center rounded-2xl transition-colors ${
                    active ? 'bg-[#FEF9E7] text-[#111827]' : 'text-[#6B7280]'
                  }`}
                >
                  <Icon className={`h-5 w-5 ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                  <span className={`mt-0.5 text-[11px] ${active ? 'font-semibold' : 'font-medium'}`}>
                    {lbl}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
