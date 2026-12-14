import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';

export interface SlotItem {
  MaODo: string;
  Tang: string;
  KhuVuc: string;
  LoaiODo: string;
  TrangThaiODo: 'TRONG' | 'GIU_CHO' | 'DANG_DO' | 'BAO_TRI';
  ChoPhepCapPhat: number;
  GoChanId: string | null;
  TrangThaiGoChan: string;
  CamBienId: string | null;
  TrangThaiCamBien: string;
  activeSession: {
    MaLuotGui: string;
    BienSoXeThucTe: string;
    LoaiKhach: string;
    TrangThaiLuotGui: string;
    GioVao: string;
  } | null;
  activeReservation: {
    MaDatCho: string;
    GioDuKienDen: string;
    ThoiDiemHetHan: string;
    BienSoXe: string;
    HoTen: string;
  } | null;
}

export interface EnrichedSession {
  MaLuotGui: string;
  BienSoXeThucTe: string;
  BienSoChe: string;
  LoaiKhach: string;
  GioVao: string | null;
  GioRa: string | null;
  TrangThaiLuotGui: string;
  MaTK: string | null;
  MaPhuongTien: string | null;
  MaODo: string;
  MaDatCho: string | null;
  Tang: string;
  KhuVuc: string;
  LoaiODo: string;
  TrangThaiGoChan: string;
  durationText: string;
  over10MinWaiting: boolean;
  fee: {
    maBieuPhi: string;
    tenBieuPhi: string;
    durationMinutes: number;
    totalFee: number;
    paidAmount: number;
    dueAmount: number;
    baseFee: number;
    extraHours: number;
    extraFee: number;
    maxDailyFee: number;
  };
  exitPass: {
    MaQuyenRa: string;
    ThoiDiemBatDau: string;
    ThoiDiemHetHan: string;
    TrangThaiQuyen: string;
  } | null;
  exitPassValid: boolean;
  exitPassRemainingSec: number;
  bookedDurationHours?: number | null;
  prepaidPackage?: {
    durationHours: number;
    totalFee: number;
    dueAmount: number;
    parkUntil: string;
    exitDeadline: string;
    isPrepaidComplete: boolean;
  } | null;
  activeQr: {
    MaVeQR: string;
    MaQRBaoMat: string;
    TrangThaiVe: string;
  } | null;
}

export interface OverviewData {
  now: string;
  demoOffsetMinutes: number;
  capacity: {
    total: number;
    available: number;
    occupied: number;
    reserved: number;
    maintenance: number;
    openForAllocation: number;
    b1Total: number;
    b1Available: number;
    b2Total: number;
    b2Available: number;
    walkInRestricted: boolean;
  };
  slots: SlotItem[];
  gateDevices: Array<{
    MaThietBi: string;
    LoaiThietBi: string;
    TrangThaiThietBi: string;
    ViTriLapDat: string;
    LanPhanHoiCuoi: string;
  }>;
  allDevices: Array<{
    MaThietBi: string;
    LoaiThietBi: string;
    TrangThaiThietBi: string;
    ViTriLapDat: string;
    LanPhanHoiCuoi: string;
    MaODo: string | null;
  }>;
  activeSessions: EnrichedSession[];
  recentCompleted: EnrichedSession[];
  activeReservations: Array<{
    MaDatCho: string;
    MaODo: string;
    BienSoXe: string;
    HoTen: string;
    GioDuKienDen: string;
    ThoiDiemHetHan: string;
  }>;
  over10MinList: EnrichedSession[];
  incidents: Array<{
    MaSuCo: string;
    LoaiSuCo: string;
    MoTaSuCo: string;
    TrangThaiSuCo: string;
    ThoiDiemPhatHien: string;
    MaThietBi: string | null;
    MaODo: string | null;
    MaLuotGui: string | null;
  }>;
  openIncidentsCount: number;
  maintenanceOrders: Array<{
    MaBaoTri: string;
    LoaiBaoTri: string;
    NoiDungBaoTri: string;
    ThoiDiemDuKien: string;
    TrangThaiBaoTri: string;
    MaThietBi: string;
    MaNV: string;
    TenNV: string;
    ViTriLapDat: string;
  }>;
  tariff: {
    MaBieuPhi: string;
    TenBieuPhi: string;
    PhiToiThieu: number;
    PhiToiDaNgay: number;
  };
  tariffRules: Array<{
    MaQuyTac: string;
    TuPhut: number;
    DenPhut: number | null;
    DonGia: number;
    CachTinh: string;
  }>;
  auditLogs: Array<{
    MaNhatKi: string;
    LoaiSuKien: string;
    HanhDong: string;
    DoiTuongTacDong: string | null;
    MaDoiTuong: string | null;
    NoiDungChiTiet: string | null;
    ThoiDiemGhiNhan: string;
    KetQuaThaoTac: string;
    LoaiTacNhan: string;
    MaNV: string | null;
    MaTK: string | null;
  }>;
  revenue: {
    totalAmount: number;
    totalCount: number;
    web: { count: number; amount: number };
    kiosk: { count: number; amount: number };
    cash: { count: number; amount: number };
  };
}

export function useSmarkingLive(onEvent?: () => void) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest<OverviewData>('/api/overview');
      setOverview(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const es = new EventSource('/api/events');
    es.addEventListener('connected', () => setConnected(true));
    es.addEventListener('update', () => {
      refresh();
      onEvent?.();
    });
    es.onerror = () => setConnected(false);

    // Light safety refresh every 15s for ticking durations
    const timer = window.setInterval(() => {
      refresh();
    }, 15_000);

    return () => {
      es.close();
      window.clearInterval(timer);
    };
  }, [refresh, onEvent]);

  return { overview, loading, connected, refresh };
}
