import type { DatabaseSync } from 'node:sqlite';
import { getNow } from './db.ts';

export interface FeeBreakdown {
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
  cappedByDailyMax: boolean;
}

export function parseSqlDateTime(str: string | null | undefined): Date | null {
  if (!str) return null;
  const iso = str.includes('T') ? str : str.replace(' ', 'T');
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function calculateFeeWithTariffParams(
  durationMinutes: number,
  params: {
    baseFee: number;
    hourlyRate: number;
    maxDailyFee: number;
    firstBlockMinutes?: number;
    maBieuPhi?: string;
    tenBieuPhi?: string;
  }
): Omit<FeeBreakdown, 'paidAmount' | 'dueAmount'> {
  const mins = Math.max(1, Math.ceil(durationMinutes));
  const firstBlockMinutes = params.firstBlockMinutes ?? 120;
  const baseFee = Number(params.baseFee);
  const hourlyRate = Number(params.hourlyRate);
  const maxDailyFee = Number(params.maxDailyFee);
  const maBieuPhi = params.maBieuPhi ?? 'BP-TTTM-2026';
  const tenBieuPhi = params.tenBieuPhi ?? 'Biểu phí TTTM 2026';

  let extraHours = 0;
  let extraFee = 0;
  if (mins > firstBlockMinutes) {
    extraHours = Math.ceil((mins - firstBlockMinutes) / 60);
    extraFee = extraHours * hourlyRate;
  }

  // Multi-day cap: every 24h block capped at maxDailyFee
  const rawTotal = baseFee + extraFee;
  const days = Math.max(1, Math.ceil(mins / 1440));
  const cap = days * maxDailyFee;
  const cappedByDailyMax = rawTotal > cap;
  const totalFee = Math.min(rawTotal, cap);

  return {
    maBieuPhi,
    tenBieuPhi,
    durationMinutes: mins,
    totalFee,
    baseFee,
    extraHours,
    extraFee,
    maxDailyFee,
    cappedByDailyMax,
  };
}

export function calculateFeeForDuration(
  db: DatabaseSync,
  durationMinutes: number
): Omit<FeeBreakdown, 'paidAmount' | 'dueAmount'> {
  const tariff = db
    .prepare(
      `SELECT MaBieuPhi, TenBieuPhi, PhiToiThieu, PhiToiDaNgay
       FROM BIEU_PHI
       WHERE TrangThaiBieuPhi = 'DANG_AP_DUNG'
       ORDER BY ThoiDiemBatDau DESC LIMIT 1`
    )
    .get() as
    | {
        MaBieuPhi: string;
        TenBieuPhi: string;
        PhiToiThieu: number;
        PhiToiDaNgay: number;
      }
    | undefined;

  const maBieuPhi = tariff?.MaBieuPhi ?? 'BP-TTTM-2026';
  const tenBieuPhi = tariff?.TenBieuPhi ?? 'Biểu phí TTTM 2026';
  const phiToiThieu = Number(tariff?.PhiToiThieu ?? 30000);
  const maxDailyFee = Number(tariff?.PhiToiDaNgay ?? 180000);

  const rules = db
    .prepare(
      `SELECT TuPhut, DenPhut, DonGia, CachTinh
       FROM QUY_TAC_TINH_PHI
       WHERE MaBieuPhi = ?
       ORDER BY TuPhut ASC`
    )
    .all(maBieuPhi) as Array<{
    TuPhut: number;
    DenPhut: number | null;
    DonGia: number;
    CachTinh: string;
  }>;

  const blockRule = rules.find((r) => r.CachTinh === 'CO_DINH_KHOI');
  const hourlyRule = rules.find((r) => r.CachTinh === 'THEO_GIO_LAM_TRON');

  const firstBlockMinutes = blockRule?.DenPhut ?? 120;
  const baseFee = Number(blockRule?.DonGia ?? phiToiThieu);
  const hourlyRate = Number(hourlyRule?.DonGia ?? 15000);

  return calculateFeeWithTariffParams(durationMinutes, {
    baseFee,
    hourlyRate,
    maxDailyFee,
    firstBlockMinutes,
    maBieuPhi,
    tenBieuPhi,
  });
}

export function calculateSessionFee(
  db: DatabaseSync,
  maLuotGui: string,
  atDate: Date = getNow()
): FeeBreakdown {
  const session = db
    .prepare(`SELECT GioVao, GioRa, ThoiDiemTao FROM LUOT_GUI_XE WHERE MaLuotGui = ?`)
    .get(maLuotGui) as
    | { GioVao: string | null; GioRa: string | null; ThoiDiemTao: string }
    | undefined;

  const start = parseSqlDateTime(session?.GioVao ?? session?.ThoiDiemTao) ?? atDate;
  const end = parseSqlDateTime(session?.GioRa) ?? atDate;
  const diffMin = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));

  const calc = calculateFeeForDuration(db, diffMin);

  const paidRow = db
    .prepare(
      `SELECT COALESCE(SUM(SoTien), 0) AS Paid
       FROM GIAO_DICH_THANH_TOAN
       WHERE MaLuotGui = ? AND TrangThaiGiaoDich = 'THANH_CONG'`
    )
    .get(maLuotGui) as { Paid: number } | undefined;

  const paidAmount = Number(paidRow?.Paid ?? 0);
  const dueAmount = Math.max(0, calc.totalFee - paidAmount);

  return {
    ...calc,
    paidAmount,
    dueAmount,
  };
}

export function formatDurationVi(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hrs).padStart(2, '0')}g ${String(mins).padStart(2, '0')}p`;
}

export function formatTimerColon(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hrs).padStart(2, '0')} : ${String(mins).padStart(2, '0')}`;
}
