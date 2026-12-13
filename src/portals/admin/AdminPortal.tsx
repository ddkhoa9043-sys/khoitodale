import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Car,
  CheckCircle2,
  Database,
  Download,
  LogOut,
  Search,
  Tablet,
  Tag,
  Wrench,
} from 'lucide-react';
import { BrandBadge } from '../../components/DesignPrimitives';
import { AppShell, FillBar, PageHeader, Panel, StatusDot } from '../../components/Shell';
import type { DotTone, NavItem } from '../../components/Shell';
import type { OverviewData, SlotItem } from '../../hooks/useSmarkingLive';
import {
  apiRequest,
  formatDateTimeVi,
  formatTimeHm,
  formatVnd,
  humanizeLogText,
  slotTypeLabel,
  viLabel,
} from '../../lib/api';
import { downloadCsv } from '../../lib/csvExport';
import { AdminDeviceMonitor } from './components/AdminDeviceMonitor';
import { AdminTariffComparison } from './components/AdminTariffComparison';

type AdminTab = 'ql01' | 'ql02' | 'ql03' | 'ql04';
type SlotStatusFilter = 'ALL' | 'TRONG' | 'GIU_CHO' | 'DANG_DO' | 'BAO_TRI';

const TAB_TO_PATH: Record<AdminTab, string> = {
  ql01: '/admin/overview',
  ql02: '/admin/tariff',
  ql03: '/admin/maintenance',
  ql04: '/admin/reports',
};

function resolveAdminTab(pathname: string): AdminTab {
  const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/admin';
  if (clean === '/admin/tariff') return 'ql02';
  if (clean === '/admin/maintenance') return 'ql03';
  if (clean === '/admin/reports') return 'ql04';
  return 'ql01';
}

const NAV: NavItem[] = [
  { id: 'ql01', label: 'Ô đỗ & Thiết bị', icon: Car },
  { id: 'ql02', label: 'Biểu phí', icon: Tag },
  { id: 'ql03', label: 'Bảo trì', icon: Wrench },
  { id: 'ql04', label: 'Doanh thu & Nhật ký', icon: BarChart3 },
];

const TITLES: Record<AdminTab, { title: string; sub: string }> = {
  ql01: { title: 'Ô đỗ & Thiết bị', sub: 'Giám sát tình trạng 40 ô đỗ và 90 thiết bị toàn bãi theo thời gian thực.' },
  ql02: { title: 'Biểu phí', sub: 'Điều chỉnh đơn giá và đối chiếu phí dự kiến trước khi áp dụng.' },
  ql03: { title: 'Bảo trì', sub: 'Tạm đóng khu vực bảo trì và nghiệm thu đủ 4/4 hạng mục trước khi mở lại.' },
  ql04: { title: 'Doanh thu & Nhật ký', sub: 'Đối soát doanh thu theo kênh, tra cứu nhật ký hệ thống và xuất báo cáo CSV.' },
};

const inputCls =
  'h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-[14px] tabular-nums text-[#111827] outline-none focus:border-[#18202C]';
const selectCls =
  'h-9 rounded-lg border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#18202C]';
const thCls = 'px-3 py-2.5 text-[12px] font-medium text-[#6B7280]';
const tdCls = 'px-3 py-2.5';

function Stat({
  label,
  value,
  sub,
  alert = false,
}: {
  label: string;
  value: string;
  sub?: string;
  alert?: boolean;
}) {
  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
      <div className="text-[13px] text-[#6B7280]">{label}</div>
      <div
        className={`mt-1 text-[26px] font-semibold leading-tight tabular-nums ${
          alert ? 'text-[#B91C1C]' : 'text-[#111827]'
        }`}
      >
        {value}
      </div>
      {sub && <div className="mt-1 text-[12px] text-[#6B7280]">{sub}</div>}
    </div>
  );
}

const slotTone = (st: string): DotTone =>
  st === 'TRONG' ? 'ok' : st === 'GIU_CHO' ? 'wait' : st === 'DANG_DO' ? 'busy' : 'off';

function effectiveSlotStatus(slot: SlotItem): Exclude<SlotStatusFilter, 'ALL'> {
  if (slot.TrangThaiODo === 'BAO_TRI' || slot.ChoPhepCapPhat === 0) return 'BAO_TRI';
  return slot.TrangThaiODo;
}

type AuditLogRow = OverviewData['auditLogs'][number];

export function AdminPortal({
  overview,
  onActionDone,
  embedded = false,
  pathname = '/admin',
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
  const [manager, setManager] = useState<{ MaNV: string; HoTen: string; VaiTro: string } | null>(() => {
    const saved = localStorage.getItem('smarking_admin');
    if (saved === 'LOGGED_OUT') return null;
    return saved ? JSON.parse(saved) : { MaNV: 'QL01', HoTen: 'Võ Bảo Ngọc', VaiTro: 'QUAN_LY' };
  });
  const [loginUser, setLoginUser] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [internalTab, setInternalTab] = useState<AdminTab>('ql01');
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  const useRouting = !embedded && Boolean(onNavigate);
  const tab: AdminTab = useRouting ? resolveAdminTab(pathname) : internalTab;

  const goTab = useCallback(
    (next: AdminTab) => {
      if (useRouting && onNavigate) {
        onNavigate(TAB_TO_PATH[next]);
      } else {
        setInternalTab(next);
      }
    },
    [useRouting, onNavigate]
  );

  // QL01: Bộ lọc danh mục 40 ô
  const [slotQuery, setSlotQuery] = useState('');
  const [floorFilter, setFloorFilter] = useState<'ALL' | 'B1' | 'B2'>('ALL');
  const [zoneFilter, setZoneFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<SlotStatusFilter>('ALL');

  // QL02: Biểu phí
  const [baseFee, setBaseFee] = useState(30000);
  const [hourlyFee, setHourlyFee] = useState(15000);
  const [maxDaily, setMaxDaily] = useState(180000);
  const [tariffBusy, setTariffBusy] = useState(false);

  // QL03: Bảo trì (chọn lệnh linh hoạt + checklist mặc định chưa tích + lý do đóng khu)
  const [closeTang, setCloseTang] = useState('B1');
  const [closeKhu, setCloseKhu] = useState('Khu B');
  const [closeReason, setCloseReason] = useState('');
  const [closeBusy, setCloseBusy] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [reopenChecks, setReopenChecks] = useState([false, false, false, false]);
  const [reopenBusy, setReopenBusy] = useState(false);

  // QL04: Doanh thu, Nhập bù (rỗng mặc định) & Nhật ký hệ thống kết nối API /api/admin/audit-logs
  const [bfPlate, setBfPlate] = useState('');
  const [bfAmount, setBfAmount] = useState('');
  const [bfBusy, setBfBusy] = useState(false);
  const [logEventFilter, setLogEventFilter] = useState('ALL');
  const [logActorFilter, setLogActorFilter] = useState('ALL');
  const [logQuery, setLogQuery] = useState('');
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const logsReqSeqRef = useRef(0);

  const notify = useCallback((ok: boolean, msg: string) => {
    setToast({ ok, msg });
    window.setTimeout(() => setToast((t) => (t?.msg === msg ? null : t)), 4000);
  }, []);

  useEffect(() => {
    if (overview?.tariff) {
      setBaseFee(Number(overview.tariff.PhiToiThieu));
      setMaxDaily(Number(overview.tariff.PhiToiDaNgay));
    }
    const extraRule = overview?.tariffRules?.find((r) => r.CachTinh === 'THEO_GIO_LAM_TRON');
    if (extraRule) {
      setHourlyFee(Number(extraRule.DonGia));
    } else if (overview?.tariffRules?.[1]) {
      setHourlyFee(Number(overview.tariffRules[1].DonGia));
    }
  }, [overview?.tariff?.PhiToiThieu, overview?.tariff?.PhiToiDaNgay, overview?.tariffRules]);

  // Danh sách Khu khả dụng theo tầng đang chọn đóng bảo trì (QL03)
  const availableCloseZones = useMemo(
    () =>
      Array.from(
        new Set((overview?.slots ?? []).filter((s) => s.Tang === closeTang).map((s) => s.KhuVuc))
      ).sort((a, b) => a.localeCompare(b, 'vi')),
    [overview?.slots, closeTang]
  );

  useEffect(() => {
    if (availableCloseZones.length > 0 && !availableCloseZones.includes(closeKhu)) {
      setCloseKhu(availableCloseZones[0]);
    }
  }, [availableCloseZones, closeKhu]);

  // Danh sách Khu động cho bộ lọc bảng 40 ô (QL01)
  const slotFilterZones = useMemo(() => {
    const pool =
      floorFilter === 'ALL'
        ? (overview?.slots ?? [])
        : (overview?.slots ?? []).filter((s) => s.Tang === floorFilter);
    return Array.from(new Set(pool.map((s) => s.KhuVuc))).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [overview?.slots, floorFilter]);

  useEffect(() => {
    if (zoneFilter !== 'ALL' && slotFilterZones.length > 0 && !slotFilterZones.includes(zoneFilter)) {
      setZoneFilter('ALL');
    }
  }, [slotFilterZones, zoneFilter]);

  // Lệnh bảo trì đang mở (QL03)
  const openMaint = useMemo(
    () => (overview?.maintenanceOrders ?? []).filter((m) => m.TrangThaiBaoTri !== 'HOAN_TAT'),
    [overview?.maintenanceOrders]
  );

  useEffect(() => {
    if (openMaint.length === 0) {
      setSelectedOrderId('');
      return;
    }
    const stillOpen = openMaint.some((m) => m.MaBaoTri === selectedOrderId);
    if (!stillOpen) {
      setSelectedOrderId(openMaint[0].MaBaoTri);
      setReopenChecks([false, false, false, false]);
    }
  }, [openMaint, selectedOrderId]);

  const targetReopenOrder = useMemo(
    () => openMaint.find((m) => m.MaBaoTri === selectedOrderId) ?? openMaint[0] ?? null,
    [openMaint, selectedOrderId]
  );

  // QL04: Tra cứu nhật ký trực tiếp từ GET /api/admin/audit-logs (debounce 250ms, limit 150)
  useEffect(() => {
    if (tab !== 'ql04' || !manager) return;
    const seq = ++logsReqSeqRef.current;
    setLogsLoading(true);
    const timer = window.setTimeout(async () => {
      const qs = new URLSearchParams();
      if (logEventFilter !== 'ALL') qs.set('event', logEventFilter);
      if (logActorFilter !== 'ALL') qs.set('actor', logActorFilter);
      if (logQuery.trim()) qs.set('q', logQuery.trim());
      qs.set('limit', '150');
      try {
        const res = await apiRequest<any>(`/api/admin/audit-logs?${qs.toString()}`);
        if (logsReqSeqRef.current !== seq) return;
        const rows: AuditLogRow[] = Array.isArray(res)
          ? res
          : Array.isArray(res?.logs)
            ? res.logs
            : Array.isArray(res?.items)
              ? res.items
              : [];
        setAuditLogs(rows);
      } catch {
        // Fallback êm về overview.auditLogs nếu endpoint chưa khả dụng
        if (logsReqSeqRef.current !== seq) return;
        const q = logQuery.trim().toLowerCase();
        const fallback = (overview?.auditLogs ?? []).filter((l) => {
          if (logEventFilter !== 'ALL' && l.LoaiSuKien !== logEventFilter) return false;
          if (logActorFilter !== 'ALL' && l.LoaiTacNhan !== logActorFilter) return false;
          if (!q) return true;
          return `${l.HanhDong} ${l.NoiDungChiTiet ?? ''} ${l.MaDoiTuong ?? ''} ${l.MaNV ?? ''} ${l.MaTK ?? ''}`
            .toLowerCase()
            .includes(q);
        });
        setAuditLogs(fallback);
      } finally {
        if (logsReqSeqRef.current === seq) setLogsLoading(false);
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [tab, manager, logEventFilter, logActorFilter, logQuery, overview?.now, overview?.auditLogs]);

  /* ======================= ĐĂNG NHẬP QUẢN LÝ ======================= */
  if (!manager) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAFAFB] p-4">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const res = await apiRequest<{ staff: any; simToken?: string }>('/api/staff/login', {
                method: 'POST',
                body: { tenDangNhap: loginUser, password: loginPw },
              });
              localStorage.setItem('smarking_admin', JSON.stringify(res.staff));
              if (res.simToken) localStorage.setItem('smarking_admin_token', res.simToken);
              setManager(res.staff);
            } catch (err: any) {
              notify(false, err?.message || 'Đăng nhập quản trị thất bại.');
            }
          }}
          className="view-in w-full max-w-sm space-y-4 rounded-xl border border-[#E5E7EB] bg-white p-7"
        >
          <div className="flex items-center gap-3">
            <BrandBadge size="md" />
            <div>
              <h1 className="text-[20px] font-semibold text-[#111827]">Đăng nhập quản lý</h1>
              <p className="text-[13px] text-[#6B7280]">Quản trị hệ thống bãi đỗ SMARKING</p>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[#6B7280]">Tên đăng nhập</label>
            <input
              required
              value={loginUser}
              onChange={(e) => setLoginUser(e.target.value)}
              placeholder="VD: ql01"
              className={`${inputCls} font-mono-code font-medium`}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[#6B7280]">Mật khẩu</label>
            <input
              required
              type="password"
              value={loginPw}
              onChange={(e) => setLoginPw(e.target.value)}
              placeholder="Nhập mật khẩu quản trị"
              className={inputCls}
            />
          </div>
          {demoMode && (
            <button
              type="button"
              onClick={() => {
                setLoginUser('ql01');
                setLoginPw('123456');
              }}
              className="btn-press w-full cursor-pointer rounded-lg border border-[#FBD449] bg-[#FEF9E7] px-3 py-2 text-[12.5px] font-semibold text-[#92400E]"
            >
              Điền nhanh quản trị (ql01 / 123456)
            </button>
          )}
          {toast && !toast.ok && <p className="text-[13px] text-[#B91C1C]">{toast.msg}</p>}
          <button
            type="submit"
            className="btn-press inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-lg bg-[#FBD449] px-4 text-[14px] font-semibold text-[#111827] hover:bg-[#F0C429]"
          >
            Đăng nhập quản trị
          </button>
        </form>
      </div>
    );
  }

  if (!overview) return null;

  const filteredSlots = overview.slots.filter((s) => {
    if (floorFilter !== 'ALL' && s.Tang !== floorFilter) return false;
    if (zoneFilter !== 'ALL' && s.KhuVuc !== zoneFilter) return false;
    if (statusFilter !== 'ALL' && effectiveSlotStatus(s) !== statusFilter) return false;
    const q = slotQuery.trim().toUpperCase();
    if (!q) return true;
    return (
      s.MaODo.toUpperCase().includes(q) ||
      s.KhuVuc.toUpperCase().includes(q) ||
      (s.activeSession?.BienSoXeThucTe ?? '').toUpperCase().includes(q) ||
      (s.activeReservation?.BienSoXe ?? '').toUpperCase().includes(q)
    );
  });

  const faultDevices = overview.allDevices.filter((d) =>
    ['KET_GIAY', 'LOI_TIN_HIEU', 'BAO_TRI', 'NGUNG_HOAT_DONG'].includes(d.TrangThaiThietBi)
  );

  const cap = overview.capacity;
  const rev = overview.revenue;
  const channels = [
    { label: 'Website/App', amount: rev.web.amount, count: rev.web.count, color: '#18202C' },
    { label: 'Kiosk', amount: rev.kiosk.amount, count: rev.kiosk.count, color: '#FBD449' },
    { label: 'Quầy tiền mặt', amount: rev.cash.amount, count: rev.cash.count, color: '#9CA3AF' },
  ];
  const channelTotal = channels.reduce((a, c) => a + Number(c.amount || 0), 0);

  const initials = manager.HoTen.split(' ')
    .slice(-2)
    .map((w) => w.charAt(0))
    .join('')
    .toUpperCase();

  const footer = (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent('smarking:open-sim-drawer'))}
        title="Mở Bảng 17 Bảng CSDL SQLite & Công cụ Giả lập (Quản lý)"
        className="btn-press inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 text-[12.5px] font-medium text-white/85 hover:bg-white/10 hover:text-white"
      >
        <Database className="h-4 w-4 shrink-0 text-[#FBD449]" strokeWidth={1.75} />
        {!embedded && <span className="hidden @3xl:inline">CSDL 17 bảng &amp; Giả lập</span>}
      </button>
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
      <div className={`flex flex-col items-center gap-2.5 pt-0.5 ${embedded ? '' : '@3xl:flex-row'}`}>
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FBD449] text-[11px] font-semibold text-[#111827]">
          {initials}
        </span>
        {!embedded && (
          <div className="hidden min-w-0 flex-1 @3xl:block">
            <div className="truncate text-[13px] font-medium leading-tight">{manager.HoTen}</div>
            <div className="truncate text-[12px] leading-tight text-white/55">
              Quản lý ca trực · {manager.MaNV}
            </div>
          </div>
        )}
        <button
          type="button"
          title="Đăng xuất"
          aria-label="Đăng xuất"
          onClick={() => {
            localStorage.setItem('smarking_admin', 'LOGGED_OUT');
            localStorage.removeItem('smarking_admin_token');
            setManager(null);
          }}
          className="btn-press flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );

  const head = TITLES[tab];

  function handleExportRevenueCsv() {
    const dateStamp = (overview?.now ?? '').slice(0, 10) || 'bao-cao';
    const rows: Array<Array<string | number>> = [
      ...channels.map((c) => {
        const pct = channelTotal > 0 ? ((Number(c.amount || 0) / channelTotal) * 100).toFixed(1) : '0.0';
        return [c.label, c.count, c.amount, `${pct}%`];
      }),
      ['TỔNG CỘNG', rev.totalCount, rev.totalAmount, '100.0%'],
    ];
    downloadCsv(
      `smarking-doanh-thu-${dateStamp}.csv`,
      ['Kênh thanh toán', 'Số giao dịch', 'Doanh thu (VND)', 'Tỷ trọng'],
      rows
    );
    notify(true, 'Đã xuất báo cáo doanh thu ra file CSV (mở trực tiếp trên Excel).');
  }

  function handleExportLogsCsv() {
    const dateStamp = (overview?.now ?? '').slice(0, 10) || 'nhat-ky';
    const rows = auditLogs.map((l) => [
      l.ThoiDiemGhiNhan,
      l.MaNhatKi,
      viLabel(l.LoaiSuKien),
      humanizeLogText(l.HanhDong),
      humanizeLogText(l.NoiDungChiTiet ?? ''),
      l.MaNV ?? l.MaTK ?? viLabel(l.LoaiTacNhan),
      viLabel(l.KetQuaThaoTac),
    ]);
    downloadCsv(
      `smarking-nhat-ky-${dateStamp}.csv`,
      ['Thời điểm', 'Mã nhật ký', 'Sự kiện', 'Hành động', 'Chi tiết', 'Tác nhân', 'Kết quả'],
      rows
    );
    notify(true, `Đã xuất ${auditLogs.length} dòng nhật ký hệ thống ra file CSV.`);
  }

  return (
    <AppShell
      brandRole="Quản lý"
      items={NAV}
      active={tab}
      onSelect={(id) => goTab(id as AdminTab)}
      footer={footer}
      embedded={embedded}
    >
      <PageHeader
        title={head.title}
        sub={head.sub}
        actions={
          <span className="text-[13px] tabular-nums text-[#6B7280]">
            {formatDateTimeVi(overview.now)}
          </span>
        }
      />

      {toast && (
        <div
          role="status"
          className={`mb-5 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-[13px] font-medium ${
            toast.ok
              ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
              : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
          }`}
        >
          {toast.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* ===================== QL01 · Ô ĐỖ & THIẾT BỊ ===================== */}
      {tab === 'ql01' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat
              label="Tổng ô đỗ toàn bãi"
              value={String(cap.total)}
              sub={`Tầng B1: ${cap.b1Total} · Tầng B2: ${cap.b2Total}`}
            />
            <Stat
              label="Đang mở cấp phát"
              value={String(cap.openForAllocation)}
              sub={`${cap.maintenance} ô tạm ngừng bảo trì`}
            />
            <Stat
              label="Thiết bị trực tuyến"
              value={`${overview.allDevices.length - faultDevices.length} / ${overview.allDevices.length}`}
              sub="Cảm biến, gờ chắn, nhận diện biển số, Kiosk"
            />
            <Stat
              label="Thiết bị lỗi / bảo trì"
              value={String(faultDevices.length)}
              sub="Đang chờ kiểm tra và nghiệm thu"
              alert={faultDevices.length > 0}
            />
          </div>

          <Panel title="Mức lấp đầy theo tầng">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <FillBar
                label={`Tầng B1 (${cap.b1Available}/${cap.b1Total} trống)`}
                used={cap.b1Total - cap.b1Available}
                total={cap.b1Total}
              />
              <FillBar
                label={`Tầng B2 (${cap.b2Available}/${cap.b2Total} trống)`}
                used={cap.b2Total - cap.b2Available}
                total={cap.b2Total}
              />
            </div>
          </Panel>

          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
            {/* Bảng 40 ô có tìm kiếm + lọc Tầng/Khu/Trạng thái + cột Biển số hiện tại */}
            <Panel
              title={`Danh mục ô đỗ (${overview.slots.length} ô)`}
              className="xl:col-span-7"
              flush
              action={
                <span className="text-[12px] tabular-nums text-[#6B7280]">
                  Đang hiện {filteredSlots.length}/{overview.slots.length} ô
                </span>
              }
            >
              <div className="space-y-2.5 border-b border-[#E5E7EB] px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[180px] flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                    <input
                      type="text"
                      value={slotQuery}
                      onChange={(e) => setSlotQuery(e.target.value)}
                      placeholder="Tìm mã ô hoặc biển số đang đỗ..."
                      className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] pl-8 pr-3 text-[13px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                    />
                  </div>
                  <select
                    value={floorFilter}
                    onChange={(e) => setFloorFilter(e.target.value as 'ALL' | 'B1' | 'B2')}
                    className={selectCls}
                    aria-label="Lọc theo tầng"
                  >
                    <option value="ALL">Tầng: Tất cả</option>
                    <option value="B1">Tầng B1 ({cap.b1Total})</option>
                    <option value="B2">Tầng B2 ({cap.b2Total})</option>
                  </select>
                  <select
                    value={zoneFilter}
                    onChange={(e) => setZoneFilter(e.target.value)}
                    className={selectCls}
                    aria-label="Lọc theo khu"
                  >
                    <option value="ALL">Khu: Tất cả</option>
                    {slotFilterZones.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['ALL', 'Tất cả'],
                      ['TRONG', 'Trống'],
                      ['GIU_CHO', 'Giữ chỗ'],
                      ['DANG_DO', 'Đang đỗ'],
                      ['BAO_TRI', 'Bảo trì'],
                    ] as const
                  ).map(([st, lbl]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`btn-press cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium ${
                        statusFilter === st
                          ? 'bg-[#18202C] text-white'
                          : 'border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#FAFAFB]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="thin-scroll max-h-[460px] overflow-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="sticky top-0 z-10 bg-[#FAFAFB] shadow-[0_1px_0_#E5E7EB]">
                    <tr className="border-b border-[#E5E7EB]">
                      <th className={thCls}>Mã ô</th>
                      <th className={thCls}>Tầng / Khu</th>
                      <th className={thCls}>Loại ô</th>
                      <th className={thCls}>Biển số hiện tại</th>
                      <th className={thCls}>Gờ chắn</th>
                      <th className={thCls}>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F1F3]">
                    {filteredSlots.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-[13px] text-[#6B7280]">
                          Không có ô nào phù hợp bộ lọc.
                        </td>
                      </tr>
                    ) : (
                      filteredSlots.map((s) => {
                        const activePlate =
                          s.activeSession?.BienSoXeThucTe ?? s.activeReservation?.BienSoXe ?? null;
                        return (
                          <tr key={s.MaODo} className="hover:bg-[#FAFAFB]">
                            <td className={`${tdCls} font-mono-code font-bold tabular-nums text-[#111827]`}>
                              {s.MaODo}
                            </td>
                            <td className={`${tdCls} whitespace-nowrap`}>
                              {s.Tang} · {s.KhuVuc}
                            </td>
                            <td className={`${tdCls} whitespace-nowrap text-[#4B5563]`}>
                              {slotTypeLabel(s.LoaiODo)}
                            </td>
                            <td className={`${tdCls} whitespace-nowrap`}>
                              {activePlate ? (
                                <span className="font-mono-code font-bold text-[#111827]">
                                  {activePlate}
                                </span>
                              ) : (
                                <span className="text-[#9CA3AF]">—</span>
                              )}
                            </td>
                            <td className={`${tdCls} whitespace-nowrap text-[#4B5563]`}>
                              {s.TrangThaiGoChan === 'BAO_TRI'
                                ? 'Khóa bảo trì'
                                : viLabel(s.TrangThaiGoChan)}
                            </td>
                            <td className={tdCls}>
                              <StatusDot tone={slotTone(s.TrangThaiODo)}>
                                {s.TrangThaiODo === 'TRONG' ||
                                s.TrangThaiODo === 'GIU_CHO' ||
                                s.TrangThaiODo === 'DANG_DO'
                                  ? viLabel(s.TrangThaiODo)
                                  : 'Ngừng cấp'}
                              </StatusDot>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>

            {/* Giám sát toàn bộ 90 thiết bị */}
            <AdminDeviceMonitor devices={overview.allDevices} className="xl:col-span-5" />
          </div>
        </div>
      )}

      {/* ===================== QL02 · BIỂU PHÍ ===================== */}
      {tab === 'ql02' && (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
          <Panel
            title={overview.tariff?.TenBieuPhi || 'Biểu phí trung tâm thương mại 2026'}
            className="xl:col-span-7"
            action={<StatusDot tone="ok">Đang áp dụng</StatusDot>}
          >
            <div className="space-y-5">
              <p className="text-[13px] text-[#6B7280]">
                Điều chỉnh đơn giá bên dưới và đối chiếu trực tiếp kết quả ở khung mô phỏng bên phải trước khi lưu áp dụng.
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {(
                  [
                    ['Phí 2 giờ đầu (đ)', baseFee, setBaseFee, 5000],
                    ['Mỗi giờ tiếp theo (đ)', hourlyFee, setHourlyFee, 5000],
                    ['Trần phí ngày (đ)', maxDaily, setMaxDaily, 10000],
                  ] as const
                ).map(([lbl, val, set, step]) => (
                  <label key={lbl} className="block space-y-1.5">
                    <span className="block text-[12px] font-medium text-[#6B7280]">{lbl}</span>
                    <input
                      type="number"
                      min={0}
                      step={step}
                      value={val}
                      onChange={(e) => set(Math.max(0, Number(e.target.value)))}
                      className={`${inputCls} !h-11 font-mono-code !text-[17px] font-bold`}
                    />
                  </label>
                ))}
              </div>

              <button
                type="button"
                disabled={tariffBusy}
                onClick={async () => {
                  setTariffBusy(true);
                  try {
                    await apiRequest('/api/admin/tariff', {
                      method: 'POST',
                      body: {
                        phiToiThieu: baseFee,
                        giaGioTiep: hourlyFee,
                        phiToiDaNgay: maxDaily,
                        maNV: manager.MaNV,
                      },
                    });
                    notify(true, 'Đã lưu & áp dụng cấu hình biểu phí mới.');
                    onActionDone();
                  } catch (e: any) {
                    notify(false, e?.message || 'Không thể lưu biểu phí.');
                  } finally {
                    setTariffBusy(false);
                  }
                }}
                className="btn-press h-11 cursor-pointer rounded-lg bg-[#FBD449] px-5 text-[14px] font-semibold text-[#111827] hover:bg-[#F0C429] disabled:opacity-50"
              >
                {tariffBusy ? 'Đang lưu biểu phí...' : 'Lưu & áp dụng biểu phí mới'}
              </button>

              <dl className="divide-y divide-[#F0F1F3] border-t border-[#E5E7EB]">
                {[
                  ['Thời gian giữ chỗ đặt trước', '15 phút'],
                  ['Hiệu lực quyền ra sau thanh toán', '15 phút'],
                  ['Cảnh báo xe chưa vào ô', '10 phút'],
                  ['Ngưỡng ưu tiên xe đặt trước', '≤ 2 ô trống'],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between py-2.5 text-[13px]">
                    <dt className="text-[#4B5563]">{k}</dt>
                    <dd className="font-medium tabular-nums text-[#111827]">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </Panel>

          {/* Đối chiếu Hiện hành vs Biểu phí mới */}
          <AdminTariffComparison
            baseFee={baseFee}
            hourlyFee={hourlyFee}
            maxDaily={maxDaily}
            currentTariffSignature={`${overview.tariff?.PhiToiThieu}-${overview.tariff?.PhiToiDaNgay}-${overview.tariffRules?.map((r) => r.DonGia).join(',')}`}
            className="xl:col-span-5"
          />
        </div>
      )}

      {/* ===================== QL03 · BẢO TRÌ ===================== */}
      {tab === 'ql03' && (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-7">
            <Panel
              title="Danh sách lệnh bảo trì"
              flush
              action={
                <span className="text-[13px] tabular-nums text-[#6B7280]">
                  {openMaint.length} lệnh đang mở · Bấm lệnh đang mở để nghiệm thu
                </span>
              }
            >
              <ul className="divide-y divide-[#F0F1F3]">
                {overview.maintenanceOrders.map((m) => {
                  const isOpen = m.TrangThaiBaoTri !== 'HOAN_TAT';
                  const isSelected = targetReopenOrder?.MaBaoTri === m.MaBaoTri;
                  return (
                    <li key={m.MaBaoTri}>
                      <button
                        type="button"
                        disabled={!isOpen}
                        onClick={() => {
                          if (!isOpen) return;
                          setSelectedOrderId(m.MaBaoTri);
                          setReopenChecks([false, false, false, false]);
                        }}
                        className={`flex w-full items-start justify-between gap-4 px-5 py-3 text-left text-[13px] transition-colors ${
                          isSelected
                            ? 'bg-[#FEF9E7]/80 ring-1 ring-inset ring-[#FBD449]'
                            : isOpen
                              ? 'cursor-pointer hover:bg-[#FAFAFB]'
                              : 'cursor-default opacity-80'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[#111827]">
                            <span className="mr-2 font-mono-code font-bold tabular-nums text-[#374151]">
                              {m.MaBaoTri}
                            </span>
                            {humanizeLogText(m.NoiDungBaoTri)}
                          </div>
                          <div className="mt-0.5 text-[12px] text-[#6B7280]">
                            Thiết bị: <span className="font-mono-code font-normal">{m.MaThietBi}</span> ·
                            Phụ trách: {m.TenNV}
                          </div>
                        </div>
                        <StatusDot
                          tone={isOpen ? 'wait' : 'ok'}
                          className="shrink-0 pt-0.5"
                        >
                          {isOpen ? 'Đang đóng' : 'Đã mở lại'}
                        </StatusDot>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Panel>

            <Panel title="Tạm đóng khu vực để bảo trì">
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#6B7280]">Tầng</label>
                    <select
                      value={closeTang}
                      onChange={(e) => setCloseTang(e.target.value)}
                      className={`${selectCls} !h-10 w-full`}
                    >
                      <option value="B1">Tầng B1</option>
                      <option value="B2">Tầng B2</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#6B7280]">Khu vực</label>
                    <select
                      value={closeKhu}
                      onChange={(e) => setCloseKhu(e.target.value)}
                      className={`${selectCls} !h-10 w-full`}
                    >
                      {(availableCloseZones.length ? availableCloseZones : ['Khu A', 'Khu B']).map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[#6B7280]">
                    Lý do / nội dung bảo trì (không bắt buộc)
                  </label>
                  <input
                    type="text"
                    value={closeReason}
                    onChange={(e) => setCloseReason(e.target.value)}
                    placeholder={`VD: Bảo dưỡng định kỳ gờ chắn & cảm biến ${closeKhu} Tầng ${closeTang}`}
                    className={inputCls}
                  />
                </div>

                <button
                  type="button"
                  disabled={closeBusy}
                  onClick={async () => {
                    setCloseBusy(true);
                    try {
                      const res = await apiRequest<{ maBaoTri: string; closedCount: number }>(
                        '/api/admin/maintenance/close-zone',
                        {
                          method: 'POST',
                          body: {
                            tang: closeTang,
                            khuVuc: closeKhu,
                            noiDung: closeReason.trim() || undefined,
                            maNV: manager.MaNV,
                          },
                        }
                      );
                      setCloseReason('');
                      setSelectedOrderId(res.maBaoTri);
                      setReopenChecks([false, false, false, false]);
                      notify(
                        true,
                        `Đã tạm đóng ${res.closedCount} ô trống thuộc ${closeKhu} Tầng ${closeTang} (${res.maBaoTri})!`
                      );
                      onActionDone();
                    } catch (e: any) {
                      notify(false, e?.message || 'Không thể tạm đóng khu vực.');
                    } finally {
                      setCloseBusy(false);
                    }
                  }}
                  className="btn-press h-10 cursor-pointer rounded-lg bg-[#18202C] px-5 text-[13.5px] font-medium text-white hover:bg-[#0F1620] disabled:opacity-50"
                >
                  {closeBusy ? 'Đang xử lý...' : 'Tạm ngừng cấp phát khu vực chọn'}
                </button>
              </div>
            </Panel>
          </div>

          <Panel
            title="Kiểm tra thiết bị trước khi mở lại"
            className="xl:col-span-5"
            action={
              targetReopenOrder ? (
                <span className="font-mono-code text-[13px] font-bold tabular-nums text-[#374151]">
                  {targetReopenOrder.MaBaoTri}
                </span>
              ) : undefined
            }
          >
            {targetReopenOrder ? (
              <div className="space-y-4">
                <div className="border-l-2 border-[#FBD449] pl-3">
                  <div className="text-[14px] font-medium text-[#111827]">
                    {humanizeLogText(targetReopenOrder.NoiDungBaoTri)}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#6B7280]">
                    Phụ trách: {targetReopenOrder.TenNV} · Thiết bị:{' '}
                    <span className="font-mono-code font-normal">{targetReopenOrder.MaThietBi}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-medium text-[#4B5563]">
                    Tiến độ nghiệm thu:{' '}
                    <strong className="tabular-nums text-[#111827]">
                      {reopenChecks.filter(Boolean).length}/4
                    </strong>
                  </span>
                  {demoMode && !reopenChecks.every(Boolean) && (
                    <button
                      type="button"
                      onClick={() => setReopenChecks([true, true, true, true])}
                      className="cursor-pointer font-semibold text-[#B45309] hover:underline"
                    >
                      Tích nhanh 4/4 (Demo)
                    </button>
                  )}
                </div>

                <div className="divide-y divide-[#F0F1F3] rounded-lg border border-[#E5E7EB]">
                  {[
                    'Kiểm tra nâng/hạ gờ chắn tự động tại toàn bộ ô đạt 100%',
                    'Kiểm tra cảm biến phát hiện xe & phản hồi tín hiệu < 500ms',
                    'Kiểm tra đèn chỉ dẫn & mặt sàn không có vật cản',
                    'Quản lý ca trực ký duyệt mở lại quyền cấp phát (bắt buộc)',
                  ].map((txt, idx) => (
                    <label
                      key={idx}
                      className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 text-[13px] ${
                        reopenChecks[idx]
                          ? 'text-[#374151]'
                          : 'bg-[#FFFBEB] font-medium text-[#111827]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={reopenChecks[idx]}
                        onChange={(e) =>
                          setReopenChecks((p) =>
                            p.map((v, i) => (i === idx ? e.target.checked : v))
                          )
                        }
                        className="h-4 w-4 accent-[#18202C]"
                      />
                      <span>{txt}</span>
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={reopenBusy || !reopenChecks.every(Boolean)}
                  onClick={async () => {
                    setReopenBusy(true);
                    try {
                      await apiRequest(`/api/admin/maintenance/${targetReopenOrder.MaBaoTri}/reopen`, {
                        method: 'POST',
                        body: {
                          checklistCompleted: reopenChecks.every(Boolean),
                          maNV: manager.MaNV,
                        },
                      });
                      setReopenChecks([false, false, false, false]);
                      notify(
                        true,
                        `Đã nghiệm thu 4/4 hạng mục và mở lại khu vực ${targetReopenOrder.MaBaoTri}!`
                      );
                      onActionDone();
                    } catch (e: any) {
                      notify(false, e?.message || 'Không thể mở lại khu vực.');
                    } finally {
                      setReopenBusy(false);
                    }
                  }}
                  className="btn-press h-11 w-full cursor-pointer rounded-lg bg-[#FBD449] text-[14px] font-semibold text-[#111827] hover:bg-[#F0C429] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {reopenBusy ? 'Đang mở lại khu vực...' : 'Xác nhận đủ 4/4 & mở lại khu vực'}
                </button>
              </div>
            ) : (
              <div className="py-6 text-center text-[13px] font-medium text-[#166534]">
                Toàn bộ lệnh bảo trì đã hoàn tất nghiệm thu.
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* ===================== QL04 · DOANH THU & NHẬT KÝ ===================== */}
      {tab === 'ql04' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-5">
            <div>
              <div className="text-[13px] text-[#6B7280]">Tổng doanh thu ghi nhận</div>
              <div className="mt-1 font-mono-code text-[30px] font-bold leading-tight tabular-nums text-[#111827]">
                {formatVnd(rev.totalAmount)}
              </div>
              <div className="mt-1 text-[12px] text-[#6B7280]">{rev.totalCount} giao dịch thành công</div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportRevenueCsv}
                className="btn-press inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-4 text-[13px] font-semibold text-[#111827] hover:bg-[#FAFAFB]"
              >
                <Download className="h-4 w-4 text-[#18202C]" />
                <span>Xuất CSV Doanh thu</span>
              </button>
              <button
                type="button"
                onClick={handleExportLogsCsv}
                className="btn-press inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#18202C] px-4 text-[13px] font-semibold text-white hover:bg-[#232D3C]"
              >
                <Download className="h-4 w-4 text-[#FBD449]" />
                <span>Xuất CSV Nhật ký</span>
              </button>
            </div>
          </div>

          <Panel title="Cơ cấu doanh thu theo kênh">
            {channelTotal <= 0 ? (
              <div className="py-4 text-[13px] text-[#6B7280]">Chưa có doanh thu trong ca này.</div>
            ) : null}
            <ul className="space-y-4">
              {channels.map((c) => {
                const pct = channelTotal > 0 ? (Number(c.amount || 0) / channelTotal) * 100 : 0;
                return (
                  <li key={c.label}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[13px]">
                      <span className="font-medium text-[#111827]">{c.label}</span>
                      <span className="tabular-nums text-[#6B7280]">
                        <span className="font-mono-code font-bold text-[#111827]">
                          {formatVnd(c.amount)}
                        </span>{' '}
                        · {c.count} lượt · {pct.toFixed(1).replace('.', ',')}%
                      </span>
                    </div>
                    <div
                      className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#ECEEF2]"
                      role="img"
                      aria-label={`${c.label} chiếm ${pct.toFixed(1)}% doanh thu`}
                    >
                      <div
                        className="bar-fill h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: c.color }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel title="Nhập bù sau mất điện / mất kết nối">
            <div className="space-y-3">
              <p className="text-[13px] text-[#6B7280]">
                Nhập bản ghi thu hộ ngoại tuyến để đối soát trùng lặp và cộng thẳng vào doanh thu ca.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  value={bfPlate}
                  onChange={(e) => setBfPlate(e.target.value.toUpperCase())}
                  placeholder="Biển số xe (VD: 51G-712.04)"
                  className={`${inputCls} font-mono-code font-medium`}
                />
                <input
                  type="number"
                  min={1000}
                  step={5000}
                  value={bfAmount}
                  onChange={(e) => setBfAmount(e.target.value)}
                  placeholder="Số tiền đã thu (VD: 30000)"
                  className={`${inputCls} font-mono-code font-medium`}
                />
                <button
                  type="button"
                  disabled={bfBusy}
                  onClick={async () => {
                    const plate = bfPlate.trim();
                    const amount = Number(bfAmount);
                    if (!plate || !Number.isFinite(amount) || amount <= 0) {
                      notify(false, 'Vui lòng nhập biển số xe và số tiền đã thu hợp lệ (> 0 đ).');
                      return;
                    }
                    setBfBusy(true);
                    try {
                      const res = await apiRequest<{ maLuotGui: string }>(
                        '/api/admin/offline-backfill',
                        {
                          method: 'POST',
                          body: { bienSoXe: plate, soTien: amount, maNV: manager.MaNV },
                        }
                      );
                      setBfPlate('');
                      setBfAmount('');
                      notify(
                        true,
                        `Đã đối soát & ghi sổ lượt nhập bù ${res.maLuotGui} (${formatVnd(amount)})!`
                      );
                      onActionDone();
                    } catch (e: any) {
                      notify(false, e?.message || 'Không thể duyệt đồng bộ lượt nhập bù.');
                    } finally {
                      setBfBusy(false);
                    }
                  }}
                  className="btn-press h-10 cursor-pointer rounded-lg bg-[#FBD449] text-[14px] font-semibold text-[#111827] hover:bg-[#F0C429] disabled:opacity-50"
                >
                  {bfBusy ? 'Đang đồng bộ...' : 'Duyệt đồng bộ ngay'}
                </button>
              </div>
            </div>
          </Panel>

          <Panel
            title={`Nhật ký hệ thống (${auditLogs.length} dòng)`}
            flush
            action={
              <span className="text-[12px] text-[#6B7280]">
                {logsLoading ? 'Đang tra cứu...' : 'Tối đa 150 dòng mới nhất'}
              </span>
            }
          >
            {/* Bộ lọc từ khóa + sự kiện + tác nhân kết nối GET /api/admin/audit-logs */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E7EB] px-4 py-3">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={logQuery}
                  onChange={(e) => setLogQuery(e.target.value)}
                  placeholder="Tìm kiếm từ khóa, biển số, mã lượt, mã ô..."
                  className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] pl-8 pr-3 text-[13px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                />
              </div>
              <select
                value={logEventFilter}
                onChange={(e) => setLogEventFilter(e.target.value)}
                className={selectCls}
                aria-label="Lọc theo loại sự kiện"
              >
                <option value="ALL">Sự kiện: Tất cả</option>
                <option value="DAT_CHO">Đặt / Hủy chỗ</option>
                <option value="CONG_VAO">Cổng vào</option>
                <option value="THANH_TOAN">Thanh toán</option>
                <option value="CONG_RA">Cổng ra Làn 1</option>
                <option value="THU_NGAN_LAN2">Thu ngân Làn 2</option>
                <option value="DOI_O">Đổi ô</option>
                <option value="CAP_LAI_VE">Cấp lại vé QR</option>
                <option value="SU_CO">Sự cố / Hỗ trợ</option>
                <option value="THIET_BI">Thiết bị</option>
                <option value="BAO_TRI">Bảo trì</option>
                <option value="BIEU_PHI">Biểu phí</option>
                <option value="NHAP_BU">Nhập bù</option>
              </select>
              <select
                value={logActorFilter}
                onChange={(e) => setLogActorFilter(e.target.value)}
                className={selectCls}
                aria-label="Lọc theo tác nhân"
              >
                <option value="ALL">Tác nhân: Tất cả</option>
                <option value="KHACH_HANG">Khách hàng</option>
                <option value="KHACH_VANG_LAI">Khách vãng lai</option>
                <option value="KIOSK">Kiosk</option>
                <option value="NHAN_VIEN">Nhân viên</option>
                <option value="QUAN_LY">Quản lý</option>
                <option value="HE_THONG">Hệ thống</option>
              </select>
            </div>

            <div className="thin-scroll max-h-[420px] overflow-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="sticky top-0 z-10 bg-[#FAFAFB] shadow-[0_1px_0_#E5E7EB]">
                  <tr className="border-b border-[#E5E7EB]">
                    <th className={thCls}>Giờ</th>
                    <th className={thCls}>Sự kiện</th>
                    <th className={thCls}>Hành động &amp; chi tiết</th>
                    <th className={thCls}>Tác nhân</th>
                    <th className={thCls}>Kết quả</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F1F3]">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-[13px] text-[#6B7280]">
                        {logsLoading ? 'Đang tải nhật ký...' : 'Không có bản ghi nhật ký phù hợp bộ lọc.'}
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((l) => (
                      <tr key={l.MaNhatKi} className="hover:bg-[#FAFAFB]">
                        <td className={`${tdCls} whitespace-nowrap font-mono-code font-normal tabular-nums text-[#6B7280]`}>
                          {formatTimeHm(l.ThoiDiemGhiNhan)}
                        </td>
                        <td className={`${tdCls} whitespace-nowrap font-medium text-[#111827]`}>
                          {viLabel(l.LoaiSuKien)}
                        </td>
                        <td className={`${tdCls} text-[#374151]`}>
                          <div className="font-medium text-[#111827]">
                            {humanizeLogText(l.HanhDong)}
                          </div>
                          {l.NoiDungChiTiet && (
                            <div className="text-[12px] text-[#6B7280]">
                              {humanizeLogText(l.NoiDungChiTiet)}
                            </div>
                          )}
                        </td>
                        <td className={`${tdCls} whitespace-nowrap`}>
                          {l.MaNV ?? l.MaTK ?? viLabel(l.LoaiTacNhan)}
                        </td>
                        <td className={tdCls}>
                          <StatusDot tone={l.KetQuaThaoTac === 'THAT_BAI' ? 'alert' : 'ok'}>
                            {viLabel(l.KetQuaThaoTac)}
                          </StatusDot>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}
    </AppShell>
  );
}
