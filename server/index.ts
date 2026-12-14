import express from 'express';
import type { Request, Response } from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import {
  ALL_17_TABLES,
  advanceDemoMinutes,
  getDb,
  getDemoOffsetMinutes,
  getNow,
  hashPassword,
  makeId,
  maskLicensePlate,
  toSqlDate,
  toSqlDateTime,
  writeAuditLog,
} from './db.ts';
import {
  calculateFeeForDuration,
  calculateFeeWithTariffParams,
  calculateSessionFee,
  formatDurationVi,
  parseSqlDateTime,
} from './feeEngine.ts';
import { ensureExpanded40Slots, seedDemoData } from './seed.ts';

function normalizePlate(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

// Auto-sweep expired reservations (>15m), expired payment requests (>5m), expired exit passes (>15m)
export function sweepTimeRules(db: DatabaseSync): void {
  const nowStr = toSqlDateTime();

  // 1. Expire overdue reservations (FR-05, Bước 1)
  const expiredRes = db
    .prepare(
      `SELECT MaDatCho, MaODo, MaTK FROM DAT_CHO
       WHERE TrangThaiDatCho = 'GIU_CHO' AND ThoiDiemHetHan <= ?`
    )
    .all(nowStr) as Array<{ MaDatCho: string; MaODo: string; MaTK: string }>;

  for (const r of expiredRes) {
    db.prepare(`UPDATE DAT_CHO SET TrangThaiDatCho = 'HET_HAN', ThoiDiemHuy = ? WHERE MaDatCho = ?`).run(
      nowStr,
      r.MaDatCho
    );
    const activeSessionOnBay = db
      .prepare(
        `SELECT MaLuotGui FROM LUOT_GUI_XE
         WHERE MaODo = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN') LIMIT 1`
      )
      .get(r.MaODo);
    if (!activeSessionOnBay) {
      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'TRONG' WHERE MaODo = ? AND TrangThaiODo = 'GIU_CHO'`).run(r.MaODo);
      db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_NANG', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
        nowStr,
        r.MaODo
      );
    }
    writeAuditLog(db, {
      loaiSuKien: 'DAT_CHO',
      hanhDong: 'Tự hủy đặt chỗ quá 15 phút',
      doiTuongTacDong: 'DAT_CHO',
      maDoiTuong: r.MaDatCho,
      noiDungChiTiet: `Quá hạn nhận ô ${r.MaODo} sau 15 phút; hệ thống tự hủy và giải phóng ô về Trống.`,
      loaiTacNhan: 'HE_THONG',
      maTK: r.MaTK,
    });
  }

  // 2. Expire pending payment requests (FR-35)
  db.prepare(
    `UPDATE YEU_CAU_THANH_TOAN
     SET TrangThaiYeuCau = 'HET_HAN'
     WHERE TrangThaiYeuCau = 'CHO_THANH_TOAN' AND ThoiDiemHetHan IS NOT NULL AND ThoiDiemHetHan <= ?`
  ).run(nowStr);

  // 3. Expire 15-minute exit passes (FR-42)
  db.prepare(
    `UPDATE QUYEN_RA
     SET TrangThaiQuyen = 'HET_HAN'
     WHERE TrangThaiQuyen = 'HIEU_LUC' AND ThoiDiemHetHan <= ?`
  ).run(nowStr);
}

export function createApp(customDb?: DatabaseSync) {
  const db = customDb ?? getDb();
  const countRow = db.prepare(`SELECT COUNT(*) AS c FROM O_DO_XE`).get() as { c: number };
  if (countRow.c === 0) {
    seedDemoData(db);
  } else {
    ensureExpanded40Slots(db);
  }

  const app = express();
  app.use(cors());
  app.use(express.json());

  // Live SSE clients for instant multi-portal synchronization
  const sseClients = new Set<Response>();
  // In-memory authenticated manager tokens for /api/sim/* protection in production
  const managerTokens = new Set<string>();
  function broadcast(event: string, payload: Record<string, unknown> = {}) {
    const msg = `event: update\ndata: ${JSON.stringify({ event, at: toSqlDateTime(), ...payload })}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(msg);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function enrichSession(row: Record<string, any>) {
    const maLuotGui = String(row.MaLuotGui);
    const fee = calculateSessionFee(db, maLuotGui);
    const exitPass = db
      .prepare(
        `SELECT * FROM QUYEN_RA WHERE MaLuotGui = ? ORDER BY ThoiDiemBatDau DESC LIMIT 1`
      )
      .get(maLuotGui) as Record<string, any> | undefined;
    const activeQr = db
      .prepare(
        `SELECT * FROM VE_QR WHERE MaLuotGui = ? AND TrangThaiVe = 'HIEU_LUC' ORDER BY ThoiDiemPhatHanh DESC LIMIT 1`
      )
      .get(maLuotGui) as Record<string, any> | undefined;
    const slot = db
      .prepare(`SELECT * FROM O_DO_XE WHERE MaODo = ?`)
      .get(String(row.MaODo)) as Record<string, any> | undefined;
    const barrier = db
      .prepare(`SELECT TrangThaiThietBi FROM THIET_BI WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN' LIMIT 1`)
      .get(String(row.MaODo)) as { TrangThaiThietBi: string } | undefined;

    let exitPassRemainingSec = 0;
    let exitPassValid = false;
    if (exitPass && exitPass.TrangThaiQuyen === 'HIEU_LUC') {
      const exp = parseSqlDateTime(String(exitPass.ThoiDiemHetHan));
      if (exp) {
        const diffSec = Math.floor((exp.getTime() - getNow().getTime()) / 1000);
        if (diffSec > 0) {
          exitPassRemainingSec = diffSec;
          exitPassValid = true;
        }
      }
    }

    const bookedRes = row.MaDatCho
      ? (db
          .prepare(`SELECT ThoiLuongDuKienGio FROM DAT_CHO WHERE MaDatCho = ?`)
          .get(String(row.MaDatCho)) as { ThoiLuongDuKienGio: number | null } | undefined)
      : undefined;
    const bookedDurationHours =
      bookedRes?.ThoiLuongDuKienGio && Number(bookedRes.ThoiLuongDuKienGio) > 0
        ? Number(bookedRes.ThoiLuongDuKienGio)
        : null;

    let prepaidPackage: {
      durationHours: number;
      totalFee: number;
      dueAmount: number;
      parkUntil: string;
      exitDeadline: string;
      isPrepaidComplete: boolean;
    } | null = null;

    if (bookedDurationHours !== null) {
      const startDate = parseSqlDateTime(String(row.GioVao ?? row.ThoiDiemTao)) ?? getNow();
      const parkUntilDate = new Date(startDate.getTime() + bookedDurationHours * 3600_000);
      const exitDeadlineDate = new Date(parkUntilDate.getTime() + 15 * 60_000);
      const pkgCalc = calculateFeeForDuration(db, bookedDurationHours * 60);
      const pkgTotal = Math.max(pkgCalc.totalFee, fee.totalFee);
      const pkgDue = Math.max(0, pkgTotal - fee.paidAmount);
      prepaidPackage = {
        durationHours: bookedDurationHours,
        totalFee: pkgTotal,
        dueAmount: pkgDue,
        parkUntil: toSqlDateTime(parkUntilDate),
        exitDeadline: toSqlDateTime(exitDeadlineDate),
        isPrepaidComplete: fee.paidAmount >= pkgCalc.totalFee,
      };
    }

    // Nếu đã trả trọn gói đặt trước (VD 6 giờ) và vẫn đang trong hạn quyền ra (gói 6 giờ + 15p ân hạn),
    // không tính phát sinh giờ mới trong khoảng 15 phút ân hạn ra cổng.
    const effectiveFee =
      exitPassValid && prepaidPackage?.isPrepaidComplete
        ? { ...fee, dueAmount: 0 }
        : fee;

    const over10MinWaiting =
      row.TrangThaiLuotGui === 'CHO_VAO_O' && effectiveFee.durationMinutes >= 10;

    return {
      MaLuotGui: maLuotGui,
      BienSoXeThucTe: String(row.BienSoXeThucTe ?? ''),
      LoaiKhach: String(row.LoaiKhach ?? 'VANG_LAI'),
      GioVao: (row.GioVao ?? null) as string | null,
      GioRa: (row.GioRa ?? null) as string | null,
      TrangThaiLuotGui: String(row.TrangThaiLuotGui ?? ''),
      ThoiDiemTao: String(row.ThoiDiemTao ?? ''),
      MaTK: (row.MaTK ?? null) as string | null,
      MaPhuongTien: (row.MaPhuongTien ?? null) as string | null,
      MaODo: String(row.MaODo ?? ''),
      MaDatCho: (row.MaDatCho ?? null) as string | null,
      BienSoChe: maskLicensePlate(String(row.BienSoXeThucTe)),
      Tang: String(slot?.Tang ?? 'B1'),
      KhuVuc: String(slot?.KhuVuc ?? 'Khu A'),
      LoaiODo: String(slot?.LoaiODo ?? 'TIEU_CHUAN'),
      TrangThaiGoChan: barrier?.TrangThaiThietBi ?? 'GO_HA',
      fee: effectiveFee,
      durationText: formatDurationVi(effectiveFee.durationMinutes),
      bookedDurationHours,
      prepaidPackage,
      exitPass: exitPass ?? null,
      exitPassValid,
      exitPassRemainingSec,
      activeQr: activeQr ?? null,
      over10MinWaiting,
    };
  }

  function pickAutoSlot(): { MaODo: string; Tang: string; KhuVuc: string } | undefined {
    return db
      .prepare(
        `SELECT o.MaODo, o.Tang, o.KhuVuc
         FROM O_DO_XE o
         WHERE o.TrangThaiODo = 'TRONG'
           AND o.ChoPhepCapPhat = 1
           AND NOT EXISTS (
             SELECT 1 FROM THIET_BI t
             WHERE t.MaODo = o.MaODo AND t.TrangThaiThietBi IN ('LOI_TIN_HIEU', 'BAO_TRI', 'KET_GIAY')
           )
         ORDER BY o.Tang ASC, o.MaODo ASC
         LIMIT 1`
      )
      .get() as { MaODo: string; Tang: string; KhuVuc: string } | undefined;
  }

  function pickReplacementSlot(
    preferredTang: string,
    preferredLoai: string
  ): { MaODo: string; Tang: string; KhuVuc: string } | undefined {
    return db
      .prepare(
        `SELECT o.MaODo, o.Tang, o.KhuVuc
         FROM O_DO_XE o
         WHERE o.TrangThaiODo = 'TRONG'
           AND o.ChoPhepCapPhat = 1
           AND NOT EXISTS (
             SELECT 1 FROM THIET_BI t
             WHERE t.MaODo = o.MaODo AND t.TrangThaiThietBi IN ('LOI_TIN_HIEU', 'BAO_TRI', 'KET_GIAY')
           )
         ORDER BY
           CASE
             WHEN o.Tang = ? AND o.LoaiODo = ? THEN 0
             WHEN o.Tang = ? THEN 1
             ELSE 2
           END,
           o.Tang ASC,
           o.MaODo ASC
         LIMIT 1`
      )
      .get(preferredTang, preferredLoai, preferredTang) as
      | { MaODo: string; Tang: string; KhuVuc: string }
      | undefined;
  }

  function pickWorkingPrinter(): { MaThietBi: string; isBackup: boolean } | null {
    const primary = db
      .prepare(`SELECT MaThietBi, TrangThaiThietBi FROM THIET_BI WHERE MaThietBi = 'TB-PR-01'`)
      .get() as { MaThietBi: string; TrangThaiThietBi: string } | undefined;
    if (primary && primary.TrangThaiThietBi === 'HOAT_DONG') {
      return { MaThietBi: primary.MaThietBi, isBackup: false };
    }
    const backup = db
      .prepare(`SELECT MaThietBi, TrangThaiThietBi FROM THIET_BI WHERE MaThietBi = 'TB-PR-02'`)
      .get() as { MaThietBi: string; TrangThaiThietBi: string } | undefined;
    if (backup && backup.TrangThaiThietBi === 'HOAT_DONG') {
      return { MaThietBi: backup.MaThietBi, isBackup: true };
    }
    return null;
  }

  // =========================================================================
  // HEALTH & SSE
  // =========================================================================
  app.get('/api/health', (_req, res) => {
    const countRow = db.prepare(`SELECT COUNT(*) AS total FROM O_DO_XE`).get() as { total: number };
    res.json({
      ok: true,
      now: toSqlDateTime(),
      demoOffsetMinutes: getDemoOffsetMinutes(),
      totalSlots: countRow.total,
      production: process.env.NODE_ENV === 'production',
    });
  });

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ now: toSqlDateTime() })}\n\n`);
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  // =========================================================================
  // OVERVIEW SNAPSHOT (Dynamic 100% SQLite queries for all 4 portals)
  // =========================================================================
  app.get('/api/overview', (_req, res) => {
    sweepTimeRules(db);

    const slotsRaw = db
      .prepare(`SELECT * FROM O_DO_XE ORDER BY Tang ASC, MaODo ASC`)
      .all() as Array<{
        MaODo: string;
        Tang: string;
        KhuVuc: string;
        LoaiODo: string;
        TrangThaiODo: string;
        ChoPhepCapPhat: number;
      }>;

    const slots = slotsRaw.map((s) => {
      const maO = String(s.MaODo);
      const go = db
        .prepare(`SELECT MaThietBi, TrangThaiThietBi FROM THIET_BI WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN' LIMIT 1`)
        .get(maO) as { MaThietBi: string; TrangThaiThietBi: string } | undefined;
      const cb = db
        .prepare(`SELECT MaThietBi, TrangThaiThietBi FROM THIET_BI WHERE MaODo = ? AND LoaiThietBi = 'CAM_BIEN_O' LIMIT 1`)
        .get(maO) as { MaThietBi: string; TrangThaiThietBi: string } | undefined;
      const sess = db
        .prepare(
          `SELECT MaLuotGui, BienSoXeThucTe, LoaiKhach, TrangThaiLuotGui, GioVao
           FROM LUOT_GUI_XE
           WHERE MaODo = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
           ORDER BY ThoiDiemTao DESC LIMIT 1`
        )
        .get(maO) as Record<string, unknown> | undefined;
      const resv = db
        .prepare(
          `SELECT d.MaDatCho, d.GioDuKienDen, d.ThoiDiemHetHan, p.BienSoXe, t.HoTen
           FROM DAT_CHO d
           JOIN PHUONG_TIEN_DANG_KI p ON p.MaPhuongTien = d.MaPhuongTien
           JOIN TAI_KHOAN t ON t.MaTK = d.MaTK
           WHERE d.MaODo = ? AND d.TrangThaiDatCho = 'GIU_CHO'
           ORDER BY d.ThoiDiemTao DESC LIMIT 1`
        )
        .get(maO) as Record<string, unknown> | undefined;

      return {
        ...s,
        GoChanId: go?.MaThietBi ?? null,
        TrangThaiGoChan: go?.TrangThaiThietBi ?? 'GO_NANG',
        CamBienId: cb?.MaThietBi ?? null,
        TrangThaiCamBien: cb?.TrangThaiThietBi ?? 'HOAT_DONG',
        activeSession: sess ?? null,
        activeReservation: resv ?? null,
      };
    });

    const totalSlots = slots.length;
    const availableSlots = slots.filter((s) => s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1).length;
    const occupiedSlots = slots.filter((s) => s.TrangThaiODo === 'DANG_DO').length;
    const reservedSlots = slots.filter((s) => s.TrangThaiODo === 'GIU_CHO').length;
    const maintenanceSlots = slots.filter((s) => s.TrangThaiODo === 'BAO_TRI' || s.ChoPhepCapPhat === 0).length;

    const b1Slots = slots.filter((s) => s.Tang === 'B1');
    const b2Slots = slots.filter((s) => s.Tang === 'B2');

    const activeSessionsRaw = db
      .prepare(
        `SELECT * FROM LUOT_GUI_XE
         WHERE TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
         ORDER BY ThoiDiemTao DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const activeSessions = activeSessionsRaw.map(enrichSession);

    const recentCompleted = (
      db
        .prepare(
          `SELECT * FROM LUOT_GUI_XE
           WHERE TrangThaiLuotGui = 'HOAN_TAT'
           ORDER BY GioRa DESC LIMIT 8`
        )
        .all() as Array<Record<string, unknown>>
    ).map(enrichSession);

    const gateDevices = db
      .prepare(`SELECT * FROM THIET_BI WHERE MaODo IS NULL ORDER BY MaThietBi ASC`)
      .all();

    const allDevices = db
      .prepare(`SELECT * FROM THIET_BI ORDER BY CASE WHEN TrangThaiThietBi IN ('KET_GIAY','LOI_TIN_HIEU','BAO_TRI') THEN 0 ELSE 1 END, MaThietBi ASC`)
      .all();

    const incidents = db
      .prepare(`SELECT * FROM SU_CO ORDER BY CASE WHEN TrangThaiSuCo = 'CHO_XAC_MINH' THEN 0 ELSE 1 END, ThoiDiemPhatHien DESC`)
      .all();

    const maintenanceOrders = db
      .prepare(
        `SELECT b.*, n.HoTen AS TenNV, t.ViTriLapDat
         FROM BAO_TRI b
         JOIN NHAN_VIEN n ON n.MaNV = b.MaNV
         JOIN THIET_BI t ON t.MaThietBi = b.MaThietBi
         ORDER BY CASE WHEN b.TrangThaiBaoTri = 'HOAN_TAT' THEN 1 ELSE 0 END, b.ThoiDiemDuKien DESC`
      )
      .all();

    const tariff = db
      .prepare(`SELECT * FROM BIEU_PHI WHERE TrangThaiBieuPhi = 'DANG_AP_DUNG' LIMIT 1`)
      .get();
    const tariffRules = db
      .prepare(`SELECT * FROM QUY_TAC_TINH_PHI WHERE MaBieuPhi = ? ORDER BY TuPhut ASC`)
      .all((tariff as { MaBieuPhi?: string } | undefined)?.MaBieuPhi ?? 'BP-TTTM-2026');

    const auditLogs = db
      .prepare(`SELECT * FROM NHAT_KI_HE_THONG ORDER BY ThoiDiemGhiNhan DESC LIMIT 40`)
      .all();

    const revenueRows = db
      .prepare(
        `SELECT PhuongThucThanhToan, COUNT(*) AS SoLuot, COALESCE(SUM(SoTien), 0) AS TongTien
         FROM GIAO_DICH_THANH_TOAN
         WHERE TrangThaiGiaoDich = 'THANH_CONG'
         GROUP BY PhuongThucThanhToan`
      )
      .all() as Array<{ PhuongThucThanhToan: string; SoLuot: number; TongTien: number }>;

    const revWeb = revenueRows
      .filter((r) => r.PhuongThucThanhToan === 'VIETQR_WEB' || r.PhuongThucThanhToan === 'VI_DIEN_TU')
      .reduce((acc, r) => ({ count: acc.count + r.SoLuot, amount: acc.amount + Number(r.TongTien) }), { count: 0, amount: 0 });
    const revKiosk = revenueRows
      .filter((r) => r.PhuongThucThanhToan === 'VIETQR_KIOSK')
      .reduce((acc, r) => ({ count: acc.count + r.SoLuot, amount: acc.amount + Number(r.TongTien) }), { count: 0, amount: 0 });
    const revCash = revenueRows
      .filter((r) => r.PhuongThucThanhToan === 'TIEN_MAT_QUAY' || r.PhuongThucThanhToan === 'TIEN_MAT_DU_PHONG')
      .reduce((acc, r) => ({ count: acc.count + r.SoLuot, amount: acc.amount + Number(r.TongTien) }), { count: 0, amount: 0 });

    const activeReservations = db
      .prepare(
        `SELECT d.*, p.BienSoXe, t.HoTen
         FROM DAT_CHO d
         JOIN PHUONG_TIEN_DANG_KI p ON p.MaPhuongTien = d.MaPhuongTien
         JOIN TAI_KHOAN t ON t.MaTK = d.MaTK
         WHERE d.TrangThaiDatCho = 'GIU_CHO'
         ORDER BY d.GioDuKienDen ASC`
      )
      .all();

    const over10MinList = activeSessions.filter((s) => s.over10MinWaiting);
    const openIncidentsCount = (incidents as Array<{ TrangThaiSuCo: string }>).filter((i) => i.TrangThaiSuCo !== 'DA_XU_LI').length;

    res.json({
      now: toSqlDateTime(),
      demoOffsetMinutes: getDemoOffsetMinutes(),
      capacity: {
        total: totalSlots,
        available: availableSlots,
        occupied: occupiedSlots,
        reserved: reservedSlots,
        maintenance: maintenanceSlots,
        openForAllocation: totalSlots - maintenanceSlots,
        b1Total: b1Slots.length,
        b1Available: b1Slots.filter((s) => s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1).length,
        b2Total: b2Slots.length,
        b2Available: b2Slots.filter((s) => s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1).length,
        walkInRestricted: availableSlots <= 2,
      },
      slots,
      gateDevices,
      allDevices,
      activeSessions,
      recentCompleted,
      activeReservations,
      over10MinList,
      incidents,
      openIncidentsCount,
      maintenanceOrders,
      tariff,
      tariffRules,
      auditLogs,
      revenue: {
        totalAmount: revWeb.amount + revKiosk.amount + revCash.amount,
        totalCount: revWeb.count + revKiosk.count + revCash.count,
        web: revWeb,
        kiosk: revKiosk,
        cash: revCash,
      },
    });
  });

  // =========================================================================
  // AUTH — CUSTOMER & STAFF
  // =========================================================================
  app.post('/api/auth/login', (req, res) => {
    const identifier = String(req.body.identifier ?? '').trim();
    const password = String(req.body.password ?? '');
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ biển số/SĐT và mật khẩu.' });
    }
    const cleanPhone = identifier.replace(/\s+/g, '');
    const cleanPlate = normalizePlate(identifier);

    const acc = db
      .prepare(
        `SELECT DISTINCT t.*
         FROM TAI_KHOAN t
         LEFT JOIN PHUONG_TIEN_DANG_KI p ON p.MaTK = t.MaTK
         WHERE t.SDT = ? OR UPPER(p.BienSoXe) = ?
         LIMIT 1`
      )
      .get(cleanPhone, cleanPlate) as Record<string, unknown> | undefined;

    if (!acc || acc.MatKhauBam !== hashPassword(password)) {
      return res.status(401).json({ error: 'Thông tin đăng nhập hoặc mật khẩu chưa chính xác.' });
    }
    const { MatKhauBam: _removed, ...safeAcc } = acc;
    res.json({ account: safeAcc });
  });

  app.post('/api/auth/register', (req, res) => {
    const hoTen = String(req.body.hoTen ?? '').trim();
    const sdt = String(req.body.sdt ?? '').trim().replace(/\s+/g, '');
    const email = String(req.body.email ?? '').trim() || null;
    const bienSoXe = normalizePlate(String(req.body.bienSoXe ?? ''));
    const soGiayDangKiXe = String(req.body.soGiayDangKiXe ?? '').trim();
    const password = String(req.body.password ?? '');

    if (!hoTen || !sdt || !bienSoXe || !soGiayDangKiXe || password.length < 6) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ Họ tên, SĐT, Biển số xe, Số GCNĐK xe và mật khẩu (tối thiểu 6 ký tự).' });
    }

    const dupPhone = db.prepare(`SELECT MaTK FROM TAI_KHOAN WHERE SDT = ?`).get(sdt);
    if (dupPhone) {
      return res.status(409).json({ error: 'Số điện thoại này đã được đăng ký tài khoản SMARKING.' });
    }
    const dupPlate = db.prepare(`SELECT MaPhuongTien FROM PHUONG_TIEN_DANG_KI WHERE UPPER(BienSoXe) = ?`).get(bienSoXe);
    if (dupPlate) {
      return res.status(409).json({ error: `Biển số ${bienSoXe} đã được liên kết với một tài khoản khác (mỗi biển số chỉ gắn 1 tài khoản hợp lệ).` });
    }

    const maTK = makeId('TK');
    const maPT = makeId('PT');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO TAI_KHOAN (MaTK, HoTen, SDT, Email, TrangThaiTK, NgayTao, MatKhauBam)
         VALUES (?, ?, ?, ?, 'HOAT_DONG', ?, ?)`
      ).run(maTK, hoTen, sdt, email, toSqlDate(), hashPassword(password));

      db.prepare(
        `INSERT INTO PHUONG_TIEN_DANG_KI (MaPhuongTien, BienSoXe, SoGiayDangKiXe, TrangThaiPhuongTien, MaTK)
         VALUES (?, ?, ?, 'MAC_DINH', ?)`
      ).run(maPT, bienSoXe, soGiayDangKiXe, maTK);

      writeAuditLog(db, {
        loaiSuKien: 'TAI_KHOAN',
        hanhDong: 'Đăng ký tài khoản & liên kết xe',
        doiTuongTacDong: 'TAI_KHOAN',
        maDoiTuong: maTK,
        noiDungChiTiet: `Khách ${hoTen} đăng ký biển số ${bienSoXe} (GCNĐK: ${soGiayDangKiXe}).`,
        loaiTacNhan: 'KHACH_HANG',
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('register', { maTK, bienSoXe });
    res.status(201).json({
      account: { MaTK: maTK, HoTen: hoTen, SDT: sdt, Email: email, TrangThaiTK: 'HOAT_DONG' },
    });
  });

  app.post('/api/staff/login', (req, res) => {
    const tenDangNhap = String(req.body.tenDangNhap ?? '').trim().toLowerCase();
    const password = String(req.body.password ?? '');
    const staff = db
      .prepare(`SELECT * FROM NHAN_VIEN WHERE LOWER(TenDangNhap) = ? LIMIT 1`)
      .get(tenDangNhap) as Record<string, unknown> | undefined;
    if (!staff || staff.MatKhauBam !== hashPassword(password)) {
      return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu nhân viên.' });
    }
    const { MatKhauBam: _removed, ...safeStaff } = staff;
    let simToken: string | undefined;
    if (safeStaff.VaiTro === 'QUAN_LY') {
      simToken = crypto.randomBytes(24).toString('hex');
      managerTokens.add(simToken);
    }
    res.json({ staff: safeStaff, ...(simToken ? { simToken } : {}) });
  });

  // =========================================================================
  // CUSTOMER FEE ESTIMATE, DASHBOARD, PROFILE, VEHICLES, SUPPORT & RESERVATIONS
  // =========================================================================
  app.post('/api/fees/estimate', (req, res) => {
    const raw = req.body?.durationMinutes;
    let mins: number;
    if (raw === undefined || raw === null) {
      mins = 120;
    } else {
      const parsed = Number(raw);
      if (
        typeof raw === 'boolean' ||
        (typeof raw === 'string' && raw.trim() === '') ||
        !Number.isFinite(parsed) ||
        parsed <= 0
      ) {
        return res.status(400).json({ error: 'Thời lượng gửi dự kiến phải là số phút dương hợp lệ.' });
      }
      mins = Math.min(10080, Math.max(1, Math.ceil(parsed)));
    }
    res.json(calculateFeeForDuration(db, mins));
  });

  app.get('/api/customer/:maTK/dashboard', (req, res) => {
    sweepTimeRules(db);
    const { maTK } = req.params;
    const account = db
      .prepare(`SELECT MaTK, HoTen, SDT, Email, TrangThaiTK, NgayTao FROM TAI_KHOAN WHERE MaTK = ?`)
      .get(maTK);
    if (!account) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });

    const vehicles = db
      .prepare(
        `SELECT * FROM PHUONG_TIEN_DANG_KI
         WHERE MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'
         ORDER BY CASE WHEN TrangThaiPhuongTien = 'MAC_DINH' THEN 0 ELSE 1 END, MaPhuongTien ASC`
      )
      .all(maTK);

    const nowMs = getNow().getTime();
    const reservations = (
      db
        .prepare(
          `SELECT d.*, p.BienSoXe, o.Tang, o.KhuVuc, o.LoaiODo
           FROM DAT_CHO d
           JOIN PHUONG_TIEN_DANG_KI p ON p.MaPhuongTien = d.MaPhuongTien
           JOIN O_DO_XE o ON o.MaODo = d.MaODo
           WHERE d.MaTK = ?
           ORDER BY d.ThoiDiemTao DESC`
        )
        .all(maTK) as Array<Record<string, unknown>>
    ).map((r) => ({
      ...r,
      remainingSec:
        r.TrangThaiDatCho === 'GIU_CHO'
          ? Math.max(
              0,
              Math.floor(((parseSqlDateTime(String(r.ThoiDiemHetHan ?? ''))?.getTime() ?? nowMs) - nowMs) / 1000)
            )
          : 0,
    }));

    const activeSessions = (
      db
        .prepare(
          `SELECT * FROM LUOT_GUI_XE
           WHERE MaTK = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
           ORDER BY ThoiDiemTao DESC`
        )
        .all(maTK) as Array<Record<string, unknown>>
    ).map(enrichSession);

    const historySessions = (
      db
        .prepare(
          `SELECT * FROM LUOT_GUI_XE
           WHERE MaTK = ? AND TrangThaiLuotGui IN ('HOAN_TAT', 'DA_HUY_DOI_O')
           ORDER BY ThoiDiemTao DESC LIMIT 20`
        )
        .all(maTK) as Array<Record<string, unknown>>
    ).map((s) => {
      const enriched = enrichSession(s);
      const tx = db
        .prepare(`SELECT PhuongThucThanhToan, MaGiaoDich FROM GIAO_DICH_THANH_TOAN WHERE MaLuotGui = ? AND TrangThaiGiaoDich = 'THANH_CONG' ORDER BY ThoiDiemThanhToan DESC LIMIT 1`)
        .get(String(s.MaLuotGui)) as { PhuongThucThanhToan?: string; MaGiaoDich?: string } | undefined;
      return { ...enriched, lastTx: tx ?? null };
    });

    res.json({
      now: toSqlDateTime(),
      account,
      vehicles,
      reservations,
      activeSessions,
      historySessions,
    });
  });

  app.patch('/api/customer/:maTK/profile', (req, res) => {
    const { maTK } = req.params;
    const existing = db
      .prepare(`SELECT MaTK, HoTen, SDT, Email, NgayTao FROM TAI_KHOAN WHERE MaTK = ?`)
      .get(maTK) as { MaTK: string; HoTen: string; SDT: string; Email: string | null; NgayTao: string } | undefined;
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });

    const hoTen = String(req.body?.hoTen ?? '').trim();
    if (hoTen.length < 2) {
      return res.status(400).json({ error: 'Họ và tên cần tối thiểu 2 ký tự.' });
    }

    const rawEmail = req.body?.email;
    let nextEmail: string | null = existing.Email;
    if (rawEmail !== undefined) {
      const trimmedEmail = rawEmail === null ? '' : String(rawEmail).trim();
      if (trimmedEmail.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        return res.status(400).json({ error: 'Địa chỉ email không đúng định dạng.' });
      }
      nextEmail = trimmedEmail.length > 0 ? trimmedEmail : null;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE TAI_KHOAN SET HoTen = ?, Email = ? WHERE MaTK = ?`).run(hoTen, nextEmail, maTK);
      writeAuditLog(db, {
        loaiSuKien: 'TAI_KHOAN',
        hanhDong: 'Cập nhật hồ sơ khách hàng',
        doiTuongTacDong: 'TAI_KHOAN',
        maDoiTuong: maTK,
        noiDungChiTiet: `Cập nhật thông tin tài khoản ${maTK}: Họ tên "${hoTen}"${nextEmail ? `, Email "${nextEmail}"` : ', xóa email'}.`,
        loaiTacNhan: 'KHACH_HANG',
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updated = db
      .prepare(`SELECT MaTK, HoTen, SDT, Email, NgayTao FROM TAI_KHOAN WHERE MaTK = ?`)
      .get(maTK);
    broadcast('profile_updated', { maTK });
    res.json({ ok: true, account: updated });
  });

  app.post('/api/customer/:maTK/password', (req, res) => {
    const { maTK } = req.params;
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');

    const acc = db
      .prepare(`SELECT MaTK, HoTen, MatKhauBam FROM TAI_KHOAN WHERE MaTK = ?`)
      .get(maTK) as { MaTK: string; HoTen: string; MatKhauBam: string } | undefined;
    if (!acc) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });

    if (hashPassword(currentPassword) !== acc.MatKhauBam) {
      return res.status(400).json({ error: 'Mật khẩu hiện tại không chính xác.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Mật khẩu mới cần tối thiểu 6 ký tự.' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE TAI_KHOAN SET MatKhauBam = ? WHERE MaTK = ?`).run(hashPassword(newPassword), maTK);
      writeAuditLog(db, {
        loaiSuKien: 'TAI_KHOAN',
        hanhDong: 'Đổi mật khẩu tài khoản',
        doiTuongTacDong: 'TAI_KHOAN',
        maDoiTuong: maTK,
        noiDungChiTiet: `Khách hàng ${acc.HoTen} (${maTK}) đã thay đổi mật khẩu đăng nhập.`,
        loaiTacNhan: 'KHACH_HANG',
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('password_changed', { maTK });
    res.json({ ok: true });
  });

  app.post('/api/customer/:maTK/vehicles', (req, res) => {
    const { maTK } = req.params;
    const bienSoXe = normalizePlate(String(req.body.bienSoXe ?? ''));
    const soGiayDangKiXe = String(req.body.soGiayDangKiXe ?? '').trim();
    const setDefault = Boolean(req.body.setDefault);

    if (!bienSoXe || !soGiayDangKiXe) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ Biển số xe và Số GCNĐK xe.' });
    }
    const acc = db.prepare(`SELECT MaTK FROM TAI_KHOAN WHERE MaTK = ?`).get(maTK);
    if (!acc) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });

    const existing = db
      .prepare(`SELECT MaPhuongTien, MaTK, TrangThaiPhuongTien FROM PHUONG_TIEN_DANG_KI WHERE UPPER(BienSoXe) = ?`)
      .get(bienSoXe) as { MaPhuongTien: string; MaTK: string; TrangThaiPhuongTien: string } | undefined;

    if (existing) {
      if (existing.MaTK === maTK && existing.TrangThaiPhuongTien === 'NGUNG_DUNG') {
        const nextStatus = setDefault ? 'MAC_DINH' : 'HOAT_DONG';
        db.exec('BEGIN IMMEDIATE');
        try {
          if (setDefault) {
            db.prepare(
              `UPDATE PHUONG_TIEN_DANG_KI SET TrangThaiPhuongTien = 'HOAT_DONG'
               WHERE MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'`
            ).run(maTK);
          }
          db.prepare(
            `UPDATE PHUONG_TIEN_DANG_KI SET SoGiayDangKiXe = ?, TrangThaiPhuongTien = ?
             WHERE MaPhuongTien = ? AND MaTK = ?`
          ).run(soGiayDangKiXe, nextStatus, existing.MaPhuongTien, maTK);

          writeAuditLog(db, {
            loaiSuKien: 'PHUONG_TIEN',
            hanhDong: 'Kích hoạt lại phương tiện đã gỡ',
            doiTuongTacDong: 'PHUONG_TIEN_DANG_KI',
            maDoiTuong: existing.MaPhuongTien,
            noiDungChiTiet: `Kích hoạt lại biển số ${bienSoXe} (GCNĐK: ${soGiayDangKiXe}) vào tài khoản ${maTK}.`,
            loaiTacNhan: 'KHACH_HANG',
            maTK,
          });
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        broadcast('vehicle_added', { maTK, bienSoXe });
        return res.status(201).json({ MaPhuongTien: existing.MaPhuongTien, BienSoXe: bienSoXe });
      }
      return res.status(409).json({ error: `Biển số ${bienSoXe} đã tồn tại trong hệ thống.` });
    }

    const maPT = makeId('PT');
    db.exec('BEGIN IMMEDIATE');
    try {
      if (setDefault) {
        db.prepare(
          `UPDATE PHUONG_TIEN_DANG_KI SET TrangThaiPhuongTien = 'HOAT_DONG'
           WHERE MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'`
        ).run(maTK);
      }
      db.prepare(
        `INSERT INTO PHUONG_TIEN_DANG_KI (MaPhuongTien, BienSoXe, SoGiayDangKiXe, TrangThaiPhuongTien, MaTK)
         VALUES (?, ?, ?, ?, ?)`
      ).run(maPT, bienSoXe, soGiayDangKiXe, setDefault ? 'MAC_DINH' : 'HOAT_DONG', maTK);

      writeAuditLog(db, {
        loaiSuKien: 'PHUONG_TIEN',
        hanhDong: 'Thêm phương tiện mới',
        doiTuongTacDong: 'PHUONG_TIEN_DANG_KI',
        maDoiTuong: maPT,
        noiDungChiTiet: `Liên kết biển số ${bienSoXe} (GCNĐK: ${soGiayDangKiXe}) vào tài khoản ${maTK}.`,
        loaiTacNhan: 'KHACH_HANG',
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('vehicle_added', { maTK, bienSoXe });
    res.status(201).json({ MaPhuongTien: maPT, BienSoXe: bienSoXe });
  });

  app.post('/api/customer/:maTK/vehicles/:maPT/default', (req, res) => {
    const { maTK, maPT } = req.params;
    const veh = db
      .prepare(
        `SELECT MaPhuongTien, BienSoXe FROM PHUONG_TIEN_DANG_KI
         WHERE MaPhuongTien = ? AND MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'`
      )
      .get(maPT, maTK) as { MaPhuongTien: string; BienSoXe: string } | undefined;
    if (!veh) {
      return res.status(404).json({ error: 'Không tìm thấy phương tiện đang hoạt động thuộc tài khoản.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE PHUONG_TIEN_DANG_KI SET TrangThaiPhuongTien = 'HOAT_DONG'
         WHERE MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'`
      ).run(maTK);
      db.prepare(
        `UPDATE PHUONG_TIEN_DANG_KI SET TrangThaiPhuongTien = 'MAC_DINH'
         WHERE MaTK = ? AND MaPhuongTien = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'`
      ).run(maTK, maPT);
      writeAuditLog(db, {
        loaiSuKien: 'PHUONG_TIEN',
        hanhDong: 'Đặt phương tiện mặc định',
        doiTuongTacDong: 'PHUONG_TIEN_DANG_KI',
        maDoiTuong: maPT,
        noiDungChiTiet: `Đặt phương tiện ${veh.BienSoXe} (${maPT}) làm xe mặc định cho tài khoản ${maTK}.`,
        loaiTacNhan: 'KHACH_HANG',
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    broadcast('vehicle_default', { maTK, maPT });
    res.json({ ok: true });
  });

  app.delete('/api/customer/:maTK/vehicles/:maPT', (req, res) => {
    sweepTimeRules(db);
    const { maTK, maPT } = req.params;

    const veh = db
      .prepare(
        `SELECT MaPhuongTien, BienSoXe, TrangThaiPhuongTien
         FROM PHUONG_TIEN_DANG_KI
         WHERE MaPhuongTien = ? AND MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'`
      )
      .get(maPT, maTK) as { MaPhuongTien: string; BienSoXe: string; TrangThaiPhuongTien: string } | undefined;
    if (!veh) {
      return res.status(404).json({ error: 'Không tìm thấy phương tiện đang hoạt động thuộc tài khoản.' });
    }

    const activeCountRow = db
      .prepare(
        `SELECT COUNT(*) AS c FROM PHUONG_TIEN_DANG_KI
         WHERE MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'`
      )
      .get(maTK) as { c: number };
    if (activeCountRow.c <= 1) {
      return res.status(409).json({ error: 'Tài khoản cần giữ lại ít nhất 1 phương tiện đang hoạt động.' });
    }

    const activeRes = db
      .prepare(`SELECT MaDatCho FROM DAT_CHO WHERE MaPhuongTien = ? AND TrangThaiDatCho = 'GIU_CHO' LIMIT 1`)
      .get(maPT);
    if (activeRes) {
      return res.status(409).json({ error: 'Không thể gỡ xe đang có đặt chỗ giữ ô. Vui lòng hủy đặt chỗ trước.' });
    }

    const activeSess = db
      .prepare(
        `SELECT MaLuotGui FROM LUOT_GUI_XE
         WHERE (MaPhuongTien = ? OR UPPER(BienSoXeThucTe) = ?)
           AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
         LIMIT 1`
      )
      .get(maPT, normalizePlate(veh.BienSoXe));
    if (activeSess) {
      return res.status(409).json({ error: 'Không thể gỡ phương tiện đang trong lượt gửi tại bãi.' });
    }

    let promotedDefaultId: string | null = null;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE PHUONG_TIEN_DANG_KI SET TrangThaiPhuongTien = 'NGUNG_DUNG'
         WHERE MaPhuongTien = ? AND MaTK = ?`
      ).run(maPT, maTK);

      if (veh.TrangThaiPhuongTien === 'MAC_DINH') {
        const nextDefault = db
          .prepare(
            `SELECT MaPhuongTien FROM PHUONG_TIEN_DANG_KI
             WHERE MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'
             ORDER BY MaPhuongTien ASC LIMIT 1`
          )
          .get(maTK) as { MaPhuongTien: string } | undefined;
        if (nextDefault) {
          promotedDefaultId = nextDefault.MaPhuongTien;
          db.prepare(`UPDATE PHUONG_TIEN_DANG_KI SET TrangThaiPhuongTien = 'MAC_DINH' WHERE MaPhuongTien = ?`).run(
            nextDefault.MaPhuongTien
          );
        }
      }

      writeAuditLog(db, {
        loaiSuKien: 'PHUONG_TIEN',
        hanhDong: 'Gỡ liên kết phương tiện',
        doiTuongTacDong: 'PHUONG_TIEN_DANG_KI',
        maDoiTuong: maPT,
        noiDungChiTiet: `Ngừng sử dụng xe ${veh.BienSoXe} (${maPT}) của tài khoản ${maTK}.${promotedDefaultId ? ` Tự động chuyển xe mặc định sang ${promotedDefaultId}.` : ''}`,
        loaiTacNhan: 'KHACH_HANG',
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('vehicle_removed', { maTK, maPT });
    res.json({ ok: true, maPhuongTien: maPT });
  });

  app.post('/api/customer/support', (req, res) => {
    sweepTimeRules(db);
    const maTK = String(req.body?.maTK ?? '').trim();
    const maLuotGui = String(req.body?.maLuotGui ?? '').trim();
    const allowedTypes = ['O_BI_CHIEM', 'THIET_BI', 'HO_TRO_KHACH'] as const;
    const rawLoai =
      req.body?.loaiSuCo === undefined || req.body?.loaiSuCo === null || String(req.body.loaiSuCo).trim() === ''
        ? 'HO_TRO_KHACH'
        : String(req.body.loaiSuCo).trim();
    if (!(allowedTypes as readonly string[]).includes(rawLoai)) {
      return res.status(400).json({ error: 'Loại yêu cầu hỗ trợ không hợp lệ.' });
    }
    const loaiSuCo = rawLoai;
    const moTa = String(req.body?.moTa ?? '').trim();

    const sess = db
      .prepare(
        `SELECT MaLuotGui, MaODo, TrangThaiLuotGui, BienSoXeThucTe
         FROM LUOT_GUI_XE
         WHERE MaLuotGui = ? AND MaTK = ?`
      )
      .get(maLuotGui, maTK) as
      | { MaLuotGui: string; MaODo: string; TrangThaiLuotGui: string; BienSoXeThucTe: string }
      | undefined;
    if (!sess) {
      return res.status(404).json({ error: 'Không tìm thấy lượt gửi thuộc tài khoản của bạn.' });
    }
    if (!['CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN'].includes(sess.TrangThaiLuotGui)) {
      return res.status(409).json({ error: 'Chỉ có thể gửi yêu cầu hỗ trợ cho lượt gửi đang hoạt động.' });
    }

    const maSuCo = makeId('SC');
    const nowStr = toSqlDateTime();
    const finalMoTa = moTa || `Khách hàng (${sess.BienSoXeThucTe}) yêu cầu nhân viên hỗ trợ tại ô ${sess.MaODo}.`;

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO SU_CO (MaSuCo, LoaiSuCo, MoTaSuCo, TrangThaiSuCo, ThoiDiemPhatHien, ThoiDiemXuLi, MaNV, MaThietBi, MaODo, MaLuotGui)
         VALUES (?, ?, ?, 'CHO_XAC_MINH', ?, NULL, NULL, NULL, ?, ?)`
      ).run(maSuCo, loaiSuCo, finalMoTa, nowStr, sess.MaODo, sess.MaLuotGui);

      writeAuditLog(db, {
        loaiSuKien: 'SU_CO',
        hanhDong: 'Khách hàng gửi yêu cầu hỗ trợ',
        doiTuongTacDong: 'SU_CO',
        maDoiTuong: maSuCo,
        noiDungChiTiet: `Khách hàng (${sess.BienSoXeThucTe}) gửi yêu cầu hỗ trợ tại ô ${sess.MaODo} (${sess.MaLuotGui}): ${finalMoTa}`,
        loaiTacNhan: 'KHACH_HANG',
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('customer_support', { maSuCo, maODo: sess.MaODo, maLuotGui: sess.MaLuotGui });
    res.status(201).json({
      MaSuCo: maSuCo,
      MaODo: sess.MaODo,
      MaLuotGui: sess.MaLuotGui,
    });
  });

  // Create reservation (FR-05, FR-08, NFR-17)
  app.post('/api/reservations', (req, res) => {
    sweepTimeRules(db);
    const maTK = String(req.body.maTK ?? '');
    const maPhuongTien = String(req.body.maPhuongTien ?? '');
    const maODo = String(req.body.maODo ?? '');
    const arrivalDelayMins = Number(req.body.arrivalDelayMins ?? 10);
    const rawExpectedArrival =
      typeof req.body.expectedArrival === 'string' ? req.body.expectedArrival.trim() : '';
    const rawDurationHours = req.body.expectedDurationHours;
    const expectedDurationHours =
      rawDurationHours === undefined || rawDurationHours === null || rawDurationHours === ''
        ? 2
        : Number(rawDurationHours);

    if (
      !Number.isFinite(expectedDurationHours) ||
      expectedDurationHours < 1 ||
      expectedDurationHours > 24
    ) {
      return res.status(400).json({
        error: 'Thời lượng gửi dự kiến phải nằm trong khoảng từ 1 đến 24 giờ.',
      });
    }

    const veh = db
      .prepare(
        `SELECT * FROM PHUONG_TIEN_DANG_KI
         WHERE MaPhuongTien = ? AND MaTK = ? AND TrangThaiPhuongTien != 'NGUNG_DUNG'`
      )
      .get(maPhuongTien, maTK) as { BienSoXe: string } | undefined;
    if (!veh) return res.status(404).json({ error: 'Không tìm thấy phương tiện thuộc tài khoản.' });

    const slot = db.prepare(`SELECT * FROM O_DO_XE WHERE MaODo = ?`).get(maODo) as
      | { TrangThaiODo: string; ChoPhepCapPhat: number }
      | undefined;
    if (!slot || slot.TrangThaiODo !== 'TRONG' || slot.ChoPhepCapPhat !== 1) {
      return res.status(409).json({ error: `Ô ${maODo} hiện không còn trống hoặc đang ngừng cấp phát.` });
    }

    // Check overlapping reservation or active session for this vehicle (FR-08)
    const dupRes = db
      .prepare(`SELECT MaDatCho, MaODo FROM DAT_CHO WHERE MaPhuongTien = ? AND TrangThaiDatCho = 'GIU_CHO'`)
      .get(maPhuongTien) as { MaDatCho: string; MaODo: string } | undefined;
    if (dupRes) {
      return res.status(409).json({
        error: `Xe ${veh.BienSoXe} đang giữ chỗ tại ô ${dupRes.MaODo} (${dupRes.MaDatCho}). Theo quy định, vui lòng hủy đặt chỗ cũ trước khi chọn ô mới.`,
      });
    }

    const activeSess = db
      .prepare(
        `SELECT MaLuotGui, MaODo FROM LUOT_GUI_XE
         WHERE UPPER(BienSoXeThucTe) = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')`
      )
      .get(normalizePlate(veh.BienSoXe)) as { MaLuotGui: string; MaODo: string } | undefined;
    if (activeSess) {
      return res.status(409).json({
        error: `Xe ${veh.BienSoXe} hiện đang gửi tại ô ${activeSess.MaODo} (${activeSess.MaLuotGui}), không thể đặt thêm chỗ mới.`,
      });
    }

    const now = getNow();
    let expectedArrival: Date;
    if (rawExpectedArrival) {
      const parsed = parseSqlDateTime(
        rawExpectedArrival.length === 16 ? `${rawExpectedArrival}:00` : rawExpectedArrival
      );
      if (!parsed) {
        return res.status(400).json({ error: 'Ngày giờ dự kiến đến không hợp lệ.' });
      }
      const minAllowed = now.getTime() - 5 * 60_000;
      const maxAllowed = now.getTime() + 30 * 24 * 60 * 60_000;
      if (parsed.getTime() < minAllowed) {
        return res.status(400).json({
          error: 'Thời điểm dự kiến đến không được nằm trong quá khứ.',
        });
      }
      if (parsed.getTime() > maxAllowed) {
        return res.status(400).json({
          error: 'Chỉ hỗ trợ đặt chỗ trước tối đa 30 ngày.',
        });
      }
      expectedArrival = parsed;
    } else {
      expectedArrival = new Date(now.getTime() + Math.max(0, arrivalDelayMins) * 60_000);
    }

    const expiresAt = new Date(expectedArrival.getTime() + 15 * 60_000);
    const estimatedFee = calculateFeeForDuration(db, Math.round(expectedDurationHours * 60));
    const maDatCho = makeId('DC');

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO DAT_CHO (MaDatCho, GioDuKienDen, ThoiDiemHetHan, ThoiLuongDuKienGio, TrangThaiDatCho, ThoiDiemTao, ThoiDiemHuy, MaTK, MaPhuongTien, MaODo)
         VALUES (?, ?, ?, ?, 'GIU_CHO', ?, NULL, ?, ?, ?)`
      ).run(
        maDatCho,
        toSqlDateTime(expectedArrival),
        toSqlDateTime(expiresAt),
        Math.round(expectedDurationHours),
        toSqlDateTime(now),
        maTK,
        maPhuongTien,
        maODo
      );

      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'GIU_CHO' WHERE MaODo = ?`).run(maODo);
      // Gờ chắn tiếp tục ở trạng thái GO_NANG để giữ chỗ (Bước 1)
      db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_NANG', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
        toSqlDateTime(now),
        maODo
      );

      writeAuditLog(db, {
        loaiSuKien: 'DAT_CHO',
        hanhDong: 'Đặt trước ô đỗ',
        doiTuongTacDong: 'DAT_CHO',
        maDoiTuong: maDatCho,
        noiDungChiTiet: `Xe ${veh.BienSoXe} đặt giữ ô ${maODo} (dự kiến gửi ${expectedDurationHours} giờ · tạm tính ${estimatedFee.totalFee.toLocaleString('vi-VN')} đ); gờ chắn nâng giữ chỗ đến ${toSqlDateTime(expiresAt)}.`,
        loaiTacNhan: 'KHACH_HANG',
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('reservation_created', { maDatCho, maODo, bienSoXe: veh.BienSoXe });
    res.status(201).json({
      MaDatCho: maDatCho,
      MaODo: maODo,
      BienSoXe: veh.BienSoXe,
      GioDuKienDen: toSqlDateTime(expectedArrival),
      ThoiDiemHetHan: toSqlDateTime(expiresAt),
      expectedDurationHours,
      estimatedFee,
    });
  });

  // Cancel reservation (FR-09, FR-10)
  app.post('/api/reservations/:maDatCho/cancel', (req, res) => {
    const { maDatCho } = req.params;
    const row = db.prepare(`SELECT * FROM DAT_CHO WHERE MaDatCho = ?`).get(maDatCho) as
      | { MaDatCho: string; MaODo: string; MaTK: string; TrangThaiDatCho: string }
      | undefined;
    if (!row) return res.status(404).json({ error: 'Không tìm thấy mã đặt chỗ.' });
    if (row.TrangThaiDatCho !== 'GIU_CHO') {
      return res.status(400).json({ error: 'Chỉ có thể hủy lịch đặt đang ở trạng thái Giữ chỗ.' });
    }

    const nowStr = toSqlDateTime();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE DAT_CHO SET TrangThaiDatCho = 'DA_HUY', ThoiDiemHuy = ? WHERE MaDatCho = ?`).run(nowStr, maDatCho);
      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'TRONG' WHERE MaODo = ? AND TrangThaiODo = 'GIU_CHO'`).run(row.MaODo);
      writeAuditLog(db, {
        loaiSuKien: 'DAT_CHO',
        hanhDong: 'Khách chủ động hủy đặt chỗ',
        doiTuongTacDong: 'DAT_CHO',
        maDoiTuong: maDatCho,
        noiDungChiTiet: `Hủy mã đặt chỗ ${maDatCho} và giải phóng ô ${row.MaODo} về trạng thái Trống.`,
        loaiTacNhan: 'KHACH_HANG',
        maTK: row.MaTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('reservation_cancelled', { maDatCho, maODo: row.MaODo });
    res.json({ ok: true, MaDatCho: maDatCho, MaODo: row.MaODo, ThoiDiemHuy: nowStr });
  });

  // =========================================================================
  // GUEST QR READ-ONLY LOOKUP & ON-SITE SUPPORT (M10A, M10, M10B, M10C)
  // =========================================================================
  app.get('/api/guest/ticket/:code', (req, res) => {
    sweepTimeRules(db);
    const code = String(req.params.code ?? '').trim();

    // Check if code matches a revoked QR first!
    const qrRow = db
      .prepare(`SELECT * FROM VE_QR WHERE UPPER(MaVeQR) = UPPER(?) OR UPPER(MaQRBaoMat) = UPPER(?) LIMIT 1`)
      .get(code, code) as { MaVeQR: string; TrangThaiVe: string; MaLuotGui: string } | undefined;

    if (qrRow && qrRow.TrangThaiVe === 'VO_HIEU') {
      return res.status(410).json({
        error: `Vé QR ${qrRow.MaVeQR} đã bị vô hiệu hóa sau khi cấp lại vé mới. Vui lòng quét vé mới nhất hoặc liên hệ nhân viên.`,
      });
    }

    const maLuotGui = qrRow?.MaLuotGui ?? code.toUpperCase();
    const session = db
      .prepare(`SELECT * FROM LUOT_GUI_XE WHERE UPPER(MaLuotGui) = UPPER(?) LIMIT 1`)
      .get(maLuotGui) as Record<string, unknown> | undefined;

    if (!session) {
      return res.status(404).json({ error: `Không tìm thấy lượt gửi với mã "${code}". Vui lòng kiểm tra lại vé giấy.` });
    }

    const enriched = enrichSession(session);
    // Strict read-only guest view (FR-27): hide raw unmasked plate & owner PII
    res.json({
      readOnly: true,
      MaLuotGui: enriched.MaLuotGui,
      BienSoChe: enriched.BienSoChe,
      MaODo: enriched.MaODo,
      Tang: enriched.Tang,
      KhuVuc: enriched.KhuVuc,
      TrangThaiGoChan: enriched.TrangThaiGoChan,
      TrangThaiLuotGui: enriched.TrangThaiLuotGui,
      GioVao: enriched.GioVao,
      fee: enriched.fee,
      durationText: enriched.durationText,
      exitPass: enriched.exitPass,
      exitPassValid: enriched.exitPassValid,
      exitPassRemainingSec: enriched.exitPassRemainingSec,
      activeQr: enriched.activeQr,
    });
  });

  app.post('/api/guest/support', (req, res) => {
    const maLuotGui = String(req.body.maLuotGui ?? '').trim();
    const loaiSuCo = String(req.body.loaiSuCo ?? 'HO_TRO_KHACH').trim();
    const moTa = String(req.body.moTa ?? '').trim();

    const sess = db.prepare(`SELECT MaLuotGui, MaODo FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(maLuotGui) as
      | { MaLuotGui: string; MaODo: string }
      | undefined;

    const maSuCo = makeId('SC');
    const nowStr = toSqlDateTime();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO SU_CO (MaSuCo, LoaiSuCo, MoTaSuCo, TrangThaiSuCo, ThoiDiemPhatHien, ThoiDiemXuLi, MaNV, MaThietBi, MaODo, MaLuotGui)
         VALUES (?, ?, ?, 'CHO_XAC_MINH', ?, NULL, NULL, NULL, ?, ?)`
      ).run(
        maSuCo,
        loaiSuCo,
        moTa || 'Khách yêu cầu nhân viên kiểm tra trực tiếp tại vị trí đỗ.',
        nowStr,
        sess?.MaODo ?? null,
        sess?.MaLuotGui ?? null
      );

      writeAuditLog(db, {
        loaiSuKien: 'SU_CO',
        hanhDong: 'Khách gửi yêu cầu hỗ trợ tại bãi',
        doiTuongTacDong: 'SU_CO',
        maDoiTuong: maSuCo,
        noiDungChiTiet: `Yêu cầu hỗ trợ tại ô ${sess?.MaODo ?? 'không rõ'} (${maLuotGui}): ${moTa}`,
        loaiTacNhan: 'KHACH_VANG_LAI',
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('support_requested', { maSuCo, maODo: sess?.MaODo });
    res.status(201).json({
      MaSuCo: maSuCo,
      MaODo: sess?.MaODo ?? null,
      MaLuotGui: sess?.MaLuotGui ?? maLuotGui,
      TrangThaiSuCo: 'CHO_XAC_MINH',
      ThoiDiemPhatHien: nowStr,
    });
  });

  // =========================================================================
  // KIOSK LOOKUP & UNIFIED PAYMENT ENGINE (FR-32..39, NFR-14, NFR-15)
  // =========================================================================
  app.get('/api/kiosk/session/:code', (req, res) => {
    sweepTimeRules(db);
    const rawCode = String(req.params.code ?? '').trim();
    const cleaned = rawCode.toUpperCase();

    // Check QR first (enforce revoked QR check!)
    const qrRow = db
      .prepare(`SELECT * FROM VE_QR WHERE UPPER(MaVeQR) = ? OR UPPER(MaQRBaoMat) = ? LIMIT 1`)
      .get(cleaned, cleaned) as { MaVeQR: string; TrangThaiVe: string; MaLuotGui: string } | undefined;

    if (qrRow && qrRow.TrangThaiVe === 'VO_HIEU') {
      return res.status(410).json({
        error: `Vé QR ${qrRow.MaVeQR} đã bị vô hiệu hóa. Vui lòng dùng vé QR cấp lại hoặc đến Quầy hỗ trợ.`,
      });
    }

    const candidates = [qrRow?.MaLuotGui, cleaned, cleaned.startsWith('PS-') ? cleaned : `PS-${cleaned}`].filter(Boolean) as string[];
    let session: Record<string, unknown> | undefined;
    for (const c of candidates) {
      session = db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE UPPER(MaLuotGui) = ? LIMIT 1`).get(c) as
        | Record<string, unknown>
        | undefined;
      if (session) break;
    }

    if (!session) {
      return res.status(404).json({
        error: `Không tìm thấy mã lượt gửi "${rawCode}". Vui lòng kiểm tra lại mã trên vé giấy hoặc liên hệ Quầy Hỗ trợ tầng B1/B2.`,
      });
    }
    if (session.TrangThaiLuotGui === 'HOAN_TAT' || session.TrangThaiLuotGui === 'DA_HUY_DOI_O') {
      return res.status(400).json({
        error: `Lượt gửi ${session.MaLuotGui} đã kết thúc hoặc đã được đổi sang ô khác (${session.TrangThaiLuotGui}).`,
      });
    }

    const enriched = enrichSession(session);
    // NFR-14: Masked plate + ZERO owner PII on public Kiosk!
    res.json({
      MaLuotGui: enriched.MaLuotGui,
      BienSoChe: enriched.BienSoChe,
      MaODo: enriched.MaODo,
      Tang: enriched.Tang,
      KhuVuc: enriched.KhuVuc,
      GioVao: enriched.GioVao,
      TrangThaiLuotGui: enriched.TrangThaiLuotGui,
      fee: enriched.fee,
      durationText: enriched.durationText,
      exitPass: enriched.exitPass,
      exitPassValid: enriched.exitPassValid,
      exitPassRemainingSec: enriched.exitPassRemainingSec,
    });
  });

  // Create Payment Request (FR-35)
  app.post('/api/payments/request', (req, res) => {
    sweepTimeRules(db);
    const maLuotGui = String(req.body.maLuotGui ?? '').trim();
    const phuongThuc = String(req.body.phuongThuc ?? 'VIETQR').trim();
    const requestedPayMode = String(req.body.payMode ?? 'ACTUAL').trim().toUpperCase();

    const sess = db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(maLuotGui) as
      | Record<string, unknown>
      | undefined;
    if (!sess) return res.status(404).json({ error: 'Không tìm thấy lượt gửi.' });
    if (sess.TrangThaiLuotGui === 'HOAN_TAT') {
      return res.status(400).json({ error: 'Lượt gửi này đã hoàn tất.' });
    }

    const fee = calculateSessionFee(db, maLuotGui);
    let amount = fee.dueAmount;
    let appliedPayMode: 'ACTUAL' | 'BOOKED_PACKAGE' = 'ACTUAL';
    let bookedDurationHours: number | null = null;

    if (requestedPayMode === 'BOOKED_PACKAGE' && sess.MaDatCho) {
      const bookedRow = db
        .prepare(`SELECT ThoiLuongDuKienGio FROM DAT_CHO WHERE MaDatCho = ?`)
        .get(String(sess.MaDatCho)) as { ThoiLuongDuKienGio: number | null } | undefined;
      const hrs = Number(bookedRow?.ThoiLuongDuKienGio ?? 0);
      if (hrs >= 1) {
        const pkgCalc = calculateFeeForDuration(db, hrs * 60);
        const targetTotal = Math.max(pkgCalc.totalFee, fee.totalFee);
        amount = Math.max(0, targetTotal - fee.paidAmount);
        appliedPayMode = 'BOOKED_PACKAGE';
        bookedDurationHours = hrs;
      }
    }

    const now = getNow();
    const expires = new Date(now.getTime() + 5 * 60_000);
    const maYeuCau = makeId('YC');

    db.exec('BEGIN IMMEDIATE');
    try {
      // Expire older pending requests for same session so only 1 active QR exists
      db.prepare(
        `UPDATE YEU_CAU_THANH_TOAN SET TrangThaiYeuCau = 'DA_HUY' WHERE MaLuotGui = ? AND TrangThaiYeuCau = 'CHO_THANH_TOAN'`
      ).run(maLuotGui);

      db.prepare(
        `INSERT INTO YEU_CAU_THANH_TOAN (MaYeuCau, SoTienYeuCau, PhuongThuc, ThoiDiemTao, ThoiDiemHetHan, TrangThaiYeuCau, MaLuotGui, MaBieuPhi)
         VALUES (?, ?, ?, ?, ?, 'CHO_THANH_TOAN', ?, ?)`
      ).run(maYeuCau, amount, phuongThuc, toSqlDateTime(now), toSqlDateTime(expires), maLuotGui, fee.maBieuPhi);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.status(201).json({
      MaYeuCau: maYeuCau,
      MaLuotGui: maLuotGui,
      SoTienYeuCau: amount,
      PhuongThuc: phuongThuc,
      ThoiDiemTao: toSqlDateTime(now),
      ThoiDiemHetHan: toSqlDateTime(expires),
      expiresInSeconds: 300,
      payMode: appliedPayMode,
      bookedDurationHours,
      fee,
    });
  });

  // Cancel pending payment request WITHOUT affecting Parking Session (FR-36)
  app.post('/api/payments/:maYeuCau/cancel', (req, res) => {
    const { maYeuCau } = req.params;
    const row = db.prepare(`SELECT * FROM YEU_CAU_THANH_TOAN WHERE MaYeuCau = ?`).get(maYeuCau) as
      | { MaYeuCau: string; MaLuotGui: string; TrangThaiYeuCau: string }
      | undefined;
    if (!row) return res.status(404).json({ error: 'Không tìm thấy yêu cầu thanh toán.' });
    if (row.TrangThaiYeuCau === 'THANH_CONG') {
      return res.status(409).json({ error: 'Yêu cầu thanh toán này đã được xác nhận thành công, không thể hủy.' });
    }
    db.prepare(`UPDATE YEU_CAU_THANH_TOAN SET TrangThaiYeuCau = 'DA_HUY' WHERE MaYeuCau = ?`).run(maYeuCau);
    writeAuditLog(db, {
      loaiSuKien: 'THANH_TOAN',
      hanhDong: 'Hủy yêu cầu thanh toán chờ',
      doiTuongTacDong: 'YEU_CAU_THANH_TOAN',
      maDoiTuong: maYeuCau,
      noiDungChiTiet: `Hủy yêu cầu thanh toán ${maYeuCau}; giữ nguyên trạng thái lượt gửi ${row.MaLuotGui}.`,
      loaiTacNhan: 'KIOSK',
    });
    broadcast('payment_request_cancelled', { maYeuCau });
    res.json({ ok: true, MaYeuCau: maYeuCau, MaLuotGui: row.MaLuotGui });
  });

  // Confirm payment (idempotent NFR-15 + grant 15-min QUYEN_RA FR-37)
  app.post('/api/payments/:maYeuCau/confirm', (req, res) => {
    sweepTimeRules(db);
    const { maYeuCau } = req.params;
    const channel = String(req.body.channel ?? 'WEB').toUpperCase(); // WEB | KIOSK

    const reqRow = db.prepare(`SELECT * FROM YEU_CAU_THANH_TOAN WHERE MaYeuCau = ?`).get(maYeuCau) as
      | {
          MaYeuCau: string;
          SoTienYeuCau: number;
          PhuongThuc: string;
          TrangThaiYeuCau: string;
          MaLuotGui: string;
        }
      | undefined;
    if (!reqRow) return res.status(404).json({ error: 'Không tìm thấy yêu cầu thanh toán.' });

    // Idempotency check (NFR-15): if already paid, return existing transaction + exit pass!
    if (reqRow.TrangThaiYeuCau === 'THANH_CONG') {
      const existingTx = db.prepare(`SELECT * FROM GIAO_DICH_THANH_TOAN WHERE MaYeuCau = ? LIMIT 1`).get(maYeuCau);
      const existingPass = db
        .prepare(`SELECT * FROM QUYEN_RA WHERE MaLuotGui = ? ORDER BY ThoiDiemBatDau DESC LIMIT 1`)
        .get(reqRow.MaLuotGui);
      return res.json({
        idempotentReplay: true,
        transaction: existingTx,
        exitPass: existingPass,
      });
    }
    if (reqRow.TrangThaiYeuCau === 'DA_HUY' || reqRow.TrangThaiYeuCau === 'HET_HAN') {
      return res.status(400).json({ error: 'Mã QR thanh toán đã hủy hoặc hết hạn. Vui lòng tạo mã QR mới.' });
    }

    const sess = db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(reqRow.MaLuotGui) as
      | {
          MaLuotGui: string;
          MaTK: string | null;
          BienSoXeThucTe: string;
          MaODo: string;
          MaDatCho: string | null;
          GioVao: string | null;
          ThoiDiemTao: string;
        }
      | undefined;
    if (!sess) return res.status(404).json({ error: 'Không tìm thấy lượt gửi.' });

    const now = getNow();
    const nowStr = toSqlDateTime(now);
    const maGiaoDich = makeId('GD');
    const bankRef = `VCB-${String(Date.now()).slice(-8)}${Math.floor(10 + Math.random() * 89)}`;
    const maQuyenRa = makeId('QRA');
    const methodCol =
      reqRow.PhuongThuc === 'VI_DIEN_TU'
        ? 'VI_DIEN_TU'
        : channel === 'KIOSK'
          ? 'VIETQR_KIOSK'
          : 'VIETQR_WEB';

    // Tính thời hạn quyền ra:
    // - Khách vãng lai / Kiosk / không đặt gói: now + 15 phút
    // - Khách đặt trước đã trả đủ trọn gói thời lượng (VD 6 giờ): max(now + 15 phút, GioVao + gói giờ + 15 phút ra cổng)
    let exitExpiryDate = new Date(now.getTime() + 15 * 60_000);
    let grantedPackageHours: number | null = null;
    if (sess.MaDatCho) {
      const bookedRow = db
        .prepare(`SELECT ThoiLuongDuKienGio FROM DAT_CHO WHERE MaDatCho = ?`)
        .get(sess.MaDatCho) as { ThoiLuongDuKienGio: number | null } | undefined;
      const bookedHours = Number(bookedRow?.ThoiLuongDuKienGio ?? 0);
      if (bookedHours >= 1) {
        const priorPaidRow = db
          .prepare(
            `SELECT COALESCE(SUM(SoTien), 0) AS Paid FROM GIAO_DICH_THANH_TOAN
             WHERE MaLuotGui = ? AND TrangThaiGiaoDich = 'THANH_CONG'`
          )
          .get(reqRow.MaLuotGui) as { Paid: number } | undefined;
        const totalPaidAfter = Number(priorPaidRow?.Paid ?? 0) + Number(reqRow.SoTienYeuCau);
        const pkgFee = calculateFeeForDuration(db, bookedHours * 60).totalFee;
        if (totalPaidAfter >= pkgFee) {
          const startDate = parseSqlDateTime(sess.GioVao ?? sess.ThoiDiemTao) ?? now;
          const pkgExitDate = new Date(startDate.getTime() + bookedHours * 3600_000 + 15 * 60_000);
          if (pkgExitDate.getTime() > exitExpiryDate.getTime()) {
            exitExpiryDate = pkgExitDate;
            grantedPackageHours = bookedHours;
          }
        }
      }
    }
    const exitExpiry = toSqlDateTime(exitExpiryDate);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE YEU_CAU_THANH_TOAN SET TrangThaiYeuCau = 'THANH_CONG' WHERE MaYeuCau = ?`).run(maYeuCau);

      db.prepare(
        `INSERT INTO GIAO_DICH_THANH_TOAN
          (MaGiaoDich, MaThamChieuNganHang, SoTien, PhuongThucThanhToan, TrangThaiGiaoDich, ThoiDiemThanhToan, ThoiDiemTao, MaLuotGui, MaYeuCau, MaNV)
         VALUES (?, ?, ?, ?, 'THANH_CONG', ?, ?, ?, ?, NULL)`
      ).run(maGiaoDich, bankRef, reqRow.SoTienYeuCau, methodCol, nowStr, nowStr, reqRow.MaLuotGui, maYeuCau);

      db.prepare(`UPDATE LUOT_GUI_XE SET TrangThaiLuotGui = 'DA_THANH_TOAN' WHERE MaLuotGui = ?`).run(reqRow.MaLuotGui);

      // Revoke older exit passes & issue fresh exit pass
      db.prepare(`UPDATE QUYEN_RA SET TrangThaiQuyen = 'HET_HAN' WHERE MaLuotGui = ? AND TrangThaiQuyen = 'HIEU_LUC'`).run(
        reqRow.MaLuotGui
      );
      db.prepare(
        `INSERT INTO QUYEN_RA (MaQuyenRa, ThoiDiemBatDau, ThoiDiemHetHan, TrangThaiQuyen, ThoiDiemSuDung, MaLuotGui)
         VALUES (?, ?, ?, 'HIEU_LUC', NULL, ?)`
      ).run(maQuyenRa, nowStr, exitExpiry, reqRow.MaLuotGui);

      writeAuditLog(db, {
        loaiSuKien: 'THANH_TOAN',
        hanhDong: `Thanh toán thành công (${channel})`,
        doiTuongTacDong: 'GIAO_DICH_THANH_TOAN',
        maDoiTuong: maGiaoDich,
        noiDungChiTiet: grantedPackageHours
          ? `Ghi nhận ${Number(reqRow.SoTienYeuCau).toLocaleString('vi-VN')} đ (${bankRef}) cho lượt ${reqRow.MaLuotGui} · Đã thanh toán gói ${grantedPackageHours} giờ, cấp quyền đỗ & ra cổng ${maQuyenRa} đến ${exitExpiry} (+15 phút ra cổng).`
          : `Ghi nhận ${Number(reqRow.SoTienYeuCau).toLocaleString('vi-VN')} đ (${bankRef}) cho lượt ${reqRow.MaLuotGui} · Cấp quyền ra ${maQuyenRa} (15 phút).`,
        loaiTacNhan: channel === 'KIOSK' ? 'KIOSK' : 'KHACH_HANG',
        maTK: sess.MaTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const transaction = db.prepare(`SELECT * FROM GIAO_DICH_THANH_TOAN WHERE MaGiaoDich = ?`).get(maGiaoDich);
    const exitPass = db.prepare(`SELECT * FROM QUYEN_RA WHERE MaQuyenRa = ?`).get(maQuyenRa);

    broadcast('payment_confirmed', { maLuotGui: reqRow.MaLuotGui, maGiaoDich, maQuyenRa });
    res.json({
      idempotentReplay: false,
      grantedPackageHours,
      transaction,
      exitPass,
      session: enrichSession(db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(reqRow.MaLuotGui) as Record<string, unknown>),
    });
  });

  // =========================================================================
  // STAFF — GATE ENTRY LPR (NV · 01 — Bước 2, 3, 4)
  // =========================================================================
  app.post('/api/gate/entry/scan', (req, res) => {
    sweepTimeRules(db);
    const bienSo = normalizePlate(String(req.body.bienSo ?? ''));
    if (!bienSo) return res.status(400).json({ error: 'Vui lòng nhập hoặc quét biển số xe.' });

    // 1. Check duplicate active session (FR-15)
    const active = db
      .prepare(
        `SELECT * FROM LUOT_GUI_XE
         WHERE UPPER(BienSoXeThucTe) = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
         LIMIT 1`
      )
      .get(bienSo) as Record<string, unknown> | undefined;

    if (active) {
      return res.json({
        bienSo,
        status: 'DUPLICATE_ACTIVE',
        canAutoOpen: false,
        message: `Cảnh báo: Biển số ${bienSo} đang có lượt gửi chưa kết thúc (${active.MaLuotGui} tại ô ${active.MaODo}). Tạm chặn mở barie để nhân viên xác minh ảnh.`,
        conflictSession: enrichSession(active),
      });
    }

    // 2. Classify into 3 customer groups (Bước 2, FR-14)
    const veh = db
      .prepare(
        `SELECT p.*, t.HoTen, t.SDT
         FROM PHUONG_TIEN_DANG_KI p
         JOIN TAI_KHOAN t ON t.MaTK = p.MaTK
         WHERE UPPER(p.BienSoXe) = ?
         LIMIT 1`
      )
      .get(bienSo) as { MaPhuongTien: string; MaTK: string; HoTen: string; SDT: string; BienSoXe: string } | undefined;

    if (veh) {
      const resv = db
        .prepare(
          `SELECT d.*, o.Tang, o.KhuVuc, o.LoaiODo, o.TrangThaiODo, o.ChoPhepCapPhat
           FROM DAT_CHO d
           JOIN O_DO_XE o ON o.MaODo = d.MaODo
           WHERE d.MaPhuongTien = ? AND d.TrangThaiDatCho = 'GIU_CHO'
           ORDER BY d.GioDuKienDen ASC LIMIT 1`
        )
        .get(veh.MaPhuongTien) as
        | {
            MaDatCho: string;
            MaODo: string;
            Tang: string;
            KhuVuc: string;
            LoaiODo: string;
            TrangThaiODo: string;
            GioDuKienDen: string;
            ThoiDiemHetHan: string;
            ThoiLuongDuKienGio: number | null;
            ChoPhepCapPhat: number;
          }
        | undefined;

      if (resv) {
        const expectedDate = parseSqlDateTime(resv.GioDuKienDen);
        const earlyMinutes = expectedDate
          ? Math.round((expectedDate.getTime() - getNow().getTime()) / 60_000)
          : 0;
        const earlyArrival = earlyMinutes > 30;

        const occupiedByOther = Boolean(
          db
            .prepare(
              `SELECT 1 FROM LUOT_GUI_XE
               WHERE MaODo = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
               LIMIT 1`
            )
            .get(resv.MaODo)
        );
        const originalSlotReady =
          resv.ChoPhepCapPhat === 1 &&
          (resv.TrangThaiODo === 'TRONG' || resv.TrangThaiODo === 'GIU_CHO') &&
          !occupiedByOther;

        if (originalSlotReady) {
          return res.json({
            bienSo,
            status: 'READY',
            canAutoOpen: true,
            loaiKhach: 'DAT_TRUOC',
            customerName: veh.HoTen,
            maTK: veh.MaTK,
            maPhuongTien: veh.MaPhuongTien,
            reservation: resv,
            earlyArrival,
            earlyMinutes: earlyArrival ? earlyMinutes : 0,
            originalExpectedArrival: resv.GioDuKienDen,
            reassignedFromSlot: null,
            assignedSlot: { MaODo: resv.MaODo, Tang: resv.Tang, KhuVuc: resv.KhuVuc },
            needsPaperQr: false,
            printer: null,
            message: earlyArrival
              ? `Khách đến sớm so với lịch đặt (${resv.GioDuKienDen}) · Ô ${resv.MaODo} hiện trống → Kích hoạt sớm lịch ${resv.MaDatCho} tại đúng ô ${resv.MaODo} và tự cập nhật trên tài khoản.`
              : `Khớp lịch đặt trước ${resv.MaDatCho} → Cấp đúng ô ${resv.MaODo} (Tầng ${resv.Tang}).`,
          });
        }

        // Ô đã đặt hiện đang bận / bảo trì (VD khách đến sớm ngày 24) → Tự động bố trí ô trống thay thế!
        const replacement = pickReplacementSlot(resv.Tang, resv.LoaiODo);
        if (!replacement) {
          return res.json({
            bienSo,
            status: 'LOT_FULL',
            canAutoOpen: false,
            loaiKhach: 'DAT_TRUOC',
            customerName: veh.HoTen,
            reservation: resv,
            earlyArrival,
            message: `Ô đặt trước ${resv.MaODo} hiện chưa trống/đang bảo trì và bãi đã hết ô trống thay thế. Lịch đặt ${resv.MaDatCho} vẫn được giữ nguyên.`,
          });
        }

        return res.json({
          bienSo,
          status: 'READY',
          canAutoOpen: true,
          loaiKhach: 'DAT_TRUOC',
          customerName: veh.HoTen,
          maTK: veh.MaTK,
          maPhuongTien: veh.MaPhuongTien,
          reservation: resv,
          earlyArrival,
          earlyMinutes: earlyArrival ? earlyMinutes : 0,
          originalExpectedArrival: resv.GioDuKienDen,
          reassignedFromSlot: resv.MaODo,
          assignedSlot: replacement,
          needsPaperQr: false,
          printer: null,
          message: earlyArrival
            ? `Khách đến sớm so với lịch (${resv.GioDuKienDen}) · Ô ${resv.MaODo} hiện chưa trống/đang bảo trì → Tự động bố trí thay thế sang ô ${replacement.MaODo} (Tầng ${replacement.Tang}) và cập nhật tài khoản.`
            : `Ô đặt trước ${resv.MaODo} hiện đang bảo trì/chưa khả dụng → Tự động bố trí thay thế sang ô ${replacement.MaODo} (Tầng ${replacement.Tang}) và cập nhật tài khoản.`,
        });
      }

      // Registered customer without reservation -> auto assign available slot
      const autoSlot = pickAutoSlot();
      if (!autoSlot) {
        return res.json({
          bienSo,
          status: 'LOT_FULL',
          canAutoOpen: false,
          loaiKhach: 'CO_TAI_KHOAN',
          customerName: veh.HoTen,
          message: 'Bãi hiện đã hết ô trống khả dụng cho xe không đặt trước. Không mở barie.',
        });
      }
      return res.json({
        bienSo,
        status: 'READY',
        canAutoOpen: true,
        loaiKhach: 'CO_TAI_KHOAN',
        customerName: veh.HoTen,
        maTK: veh.MaTK,
        maPhuongTien: veh.MaPhuongTien,
        reservation: null,
        assignedSlot: autoSlot,
        needsPaperQr: false,
        printer: null,
        message: `Khách có tài khoản (${veh.HoTen}) chưa đặt trước → Tự động cấp ô ${autoSlot.MaODo} và liên kết tài khoản.`,
      });
    }

    // 3. Walk-in guest (VANG_LAI) -> auto assign slot + require working QR printer (primary or backup failover FR-21)
    const autoSlot = pickAutoSlot();
    if (!autoSlot) {
      return res.json({
        bienSo,
        status: 'LOT_FULL',
        canAutoOpen: false,
        loaiKhach: 'VANG_LAI',
        message: 'Bãi đã hết ô trống cho khách vãng lai (chỉ còn ô đang giữ cho khách đặt trước). Không mở barie.',
      });
    }
    const printer = pickWorkingPrinter();
    return res.json({
      bienSo,
      status: 'READY',
      canAutoOpen: true,
      loaiKhach: 'VANG_LAI',
      customerName: 'Khách vãng lai',
      maTK: null,
      maPhuongTien: null,
      reservation: null,
      assignedSlot: autoSlot,
      needsPaperQr: true,
      printer,
      message: printer?.isBackup
        ? `Khách vãng lai → Cấp ô ${autoSlot.MaODo} & tự động chuyển in vé QR sang máy in dự phòng ${printer.MaThietBi}.`
        : `Khách vãng lai → Cấp ô ${autoSlot.MaODo} & in vé QR qua ${printer?.MaThietBi ?? 'chế độ dự phòng'}.`,
    });
  });

  app.post('/api/gate/entry/confirm', (req, res) => {
    sweepTimeRules(db);
    const bienSo = normalizePlate(String(req.body.bienSo ?? ''));
    const maNV = String(req.body.maNV ?? 'NV02');
    if (!bienSo) return res.status(400).json({ error: 'Thiếu biển số xe.' });

    const duplicate = db
      .prepare(`SELECT MaLuotGui, MaODo FROM LUOT_GUI_XE WHERE UPPER(BienSoXeThucTe) = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')`)
      .get(bienSo) as { MaLuotGui: string; MaODo: string } | undefined;
    if (duplicate) {
      return res.status(409).json({
        error: `Từ chối mở barie: Biển số ${bienSo} vẫn đang có lượt mở ${duplicate.MaLuotGui} tại ô ${duplicate.MaODo}.`,
      });
    }

    const veh = db
      .prepare(`SELECT * FROM PHUONG_TIEN_DANG_KI WHERE UPPER(BienSoXe) = ? LIMIT 1`)
      .get(bienSo) as { MaPhuongTien: string; MaTK: string } | undefined;

    let loaiKhach = 'VANG_LAI';
    let maODo = '';
    let maDatCho: string | null = null;
    let maTK: string | null = null;
    let maPhuongTien: string | null = null;
    let earlyArrival = false;
    let originalExpectedArrival: string | null = null;
    let reassignedFromSlot: string | null = null;

    if (veh) {
      maTK = veh.MaTK;
      maPhuongTien = veh.MaPhuongTien;
      const resv = db
        .prepare(
          `SELECT d.MaDatCho, d.MaODo, d.GioDuKienDen, o.Tang, o.LoaiODo, o.TrangThaiODo, o.ChoPhepCapPhat
           FROM DAT_CHO d JOIN O_DO_XE o ON o.MaODo = d.MaODo
           WHERE d.MaPhuongTien = ? AND d.TrangThaiDatCho = 'GIU_CHO'
           ORDER BY d.GioDuKienDen ASC LIMIT 1`
        )
        .get(veh.MaPhuongTien) as
        | {
            MaDatCho: string;
            MaODo: string;
            GioDuKienDen: string;
            Tang: string;
            LoaiODo: string;
            TrangThaiODo: string;
            ChoPhepCapPhat: number;
          }
        | undefined;

      if (resv) {
        loaiKhach = 'DAT_TRUOC';
        maDatCho = resv.MaDatCho;
        originalExpectedArrival = resv.GioDuKienDen;
        const expectedDate = parseSqlDateTime(resv.GioDuKienDen);
        if (expectedDate && expectedDate.getTime() - getNow().getTime() > 30 * 60_000) {
          earlyArrival = true;
        }
        const occupiedByOther = Boolean(
          db
            .prepare(
              `SELECT 1 FROM LUOT_GUI_XE
               WHERE MaODo = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
               LIMIT 1`
            )
            .get(resv.MaODo)
        );
        const originalSlotReady =
          resv.ChoPhepCapPhat === 1 &&
          (resv.TrangThaiODo === 'TRONG' || resv.TrangThaiODo === 'GIU_CHO') &&
          !occupiedByOther;

        if (originalSlotReady) {
          maODo = resv.MaODo;
        } else {
          const replacement = pickReplacementSlot(resv.Tang, resv.LoaiODo);
          if (!replacement) {
            return res.status(409).json({
              error: `Ô ${resv.MaODo} hiện chưa trống và toàn bãi đã hết ô thay thế. Lịch đặt ${resv.MaDatCho} vẫn được giữ nguyên.`,
            });
          }
          reassignedFromSlot = resv.MaODo;
          maODo = replacement.MaODo;
        }
      } else {
        loaiKhach = 'CO_TAI_KHOAN';
        const autoSlot = pickAutoSlot();
        if (!autoSlot) return res.status(409).json({ error: 'Hết ô trống khả dụng.' });
        maODo = autoSlot.MaODo;
      }
    } else {
      const autoSlot = pickAutoSlot();
      if (!autoSlot) return res.status(409).json({ error: 'Hết ô trống cho khách vãng lai.' });
      maODo = autoSlot.MaODo;
    }

    const nowStr = toSqlDateTime();
    const maLuotGui = makeId('PS');
    let issuedQr: { MaVeQR: string; MaQRBaoMat: string; MaThietBi: string | null } | null = null;

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO LUOT_GUI_XE
          (MaLuotGui, BienSoXeThucTe, LoaiKhach, GioVao, GioRa, TrangThaiLuotGui, ThoiDiemTao, MaTK, MaPhuongTien, MaODo, MaDatCho)
         VALUES (?, ?, ?, ?, NULL, 'CHO_VAO_O', ?, ?, ?, ?, ?)`
      ).run(maLuotGui, bienSo, loaiKhach, nowStr, nowStr, maTK, maPhuongTien, maODo, maDatCho);

      if (maDatCho) {
        if (reassignedFromSlot || earlyArrival) {
          db.prepare(
            `UPDATE DAT_CHO
             SET MaODo = ?, GioDuKienDen = ?, TrangThaiDatCho = 'DA_NHAN_O'
             WHERE MaDatCho = ?`
          ).run(maODo, earlyArrival ? nowStr : originalExpectedArrival ?? nowStr, maDatCho);
        } else {
          db.prepare(`UPDATE DAT_CHO SET TrangThaiDatCho = 'DA_NHAN_O' WHERE MaDatCho = ?`).run(maDatCho);
        }
      }

      // Ô chuyển sang GIU_CHO (chờ xe vào ô) và HẠ GỜ CHẮN an toàn ngay sau khi qua cổng (Bước 4, FR-23)
      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'GIU_CHO' WHERE MaODo = ?`).run(maODo);
      db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_HA', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
        nowStr,
        maODo
      );

      if (loaiKhach === 'VANG_LAI') {
        const printer = pickWorkingPrinter();
        const maVeQR = makeId('QR');
        const maQRBaoMat = `SMK-${maLuotGui}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        db.prepare(
          `INSERT INTO VE_QR (MaVeQR, MaQRBaoMat, ThoiDiemPhatHanh, ThoiDiemVoHieu, TrangThaiVe, MaLuotGui, MaThietBi)
           VALUES (?, ?, ?, NULL, 'HIEU_LUC', ?, ?)`
        ).run(maVeQR, maQRBaoMat, nowStr, maLuotGui, printer?.MaThietBi ?? null);
        issuedQr = { MaVeQR: maVeQR, MaQRBaoMat: maQRBaoMat, MaThietBi: printer?.MaThietBi ?? null };
      }

      const earlyNote = earlyArrival
        ? ` Đến sớm so với lịch hẹn (${originalExpectedArrival}) → đã cập nhật lịch & tài khoản.`
        : '';
      const reassignNote = reassignedFromSlot
        ? ` Tự động bố trí ô thay thế từ ${reassignedFromSlot} → ${maODo} do ô cũ chưa trống/bảo trì.`
        : '';

      writeAuditLog(db, {
        loaiSuKien: 'CONG_VAO',
        hanhDong: reassignedFromSlot
          ? 'Mở barie vào bãi & bố trí ô thay thế tự động'
          : earlyArrival
            ? 'Mở barie vào bãi (kích hoạt sớm lịch đặt)'
            : 'Mở barie vào bãi & hạ gờ chắn',
        doiTuongTacDong: 'LUOT_GUI_XE',
        maDoiTuong: maLuotGui,
        noiDungChiTiet: `Xe ${bienSo} (${loaiKhach}) vào bãi → Cấp ô ${maODo}, đã hạ gờ chắn.${earlyNote}${reassignNote}${issuedQr ? ` Phát vé ${issuedQr.MaVeQR} (${issuedQr.MaThietBi}).` : ''}`,
        loaiTacNhan: 'NHAN_VIEN',
        maNV,
        maTK,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const session = enrichSession(db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(maLuotGui) as Record<string, unknown>);
    broadcast('gate_entry_confirmed', { maLuotGui, bienSo, maODo, earlyArrival, reassignedFromSlot });
    res.status(201).json({ session, issuedQr, earlyArrival, reassignedFromSlot, originalExpectedArrival });
  });

  // =========================================================================
  // BAY SENSORS (Bước 5 & Bước 8), SLOT SWAP (FR-30), INCIDENTS (NFR-23)
  // =========================================================================
  app.post('/api/sessions/:maLuotGui/sensor-parked', (req, res) => {
    const { maLuotGui } = req.params;
    const sess = db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(maLuotGui) as
      | { MaLuotGui: string; MaODo: string; BienSoXeThucTe: string }
      | undefined;
    if (!sess) return res.status(404).json({ error: 'Không tìm thấy lượt gửi.' });

    const nowStr = toSqlDateTime();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE LUOT_GUI_XE SET TrangThaiLuotGui = 'DANG_DO' WHERE MaLuotGui = ? AND TrangThaiLuotGui = 'CHO_VAO_O'`).run(maLuotGui);
      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'DANG_DO' WHERE MaODo = ?`).run(sess.MaODo);
      db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_HA', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
        nowStr,
        sess.MaODo
      );
      writeAuditLog(db, {
        loaiSuKien: 'CAM_BIEN',
        hanhDong: 'Ghi nhận xe đã đỗ vào ô',
        doiTuongTacDong: 'O_DO_XE',
        maDoiTuong: sess.MaODo,
        noiDungChiTiet: `Cảm biến ô ${sess.MaODo} xác nhận xe ${sess.BienSoXeThucTe} đã vào vị trí; duy trì gờ chắn hạ.`,
        loaiTacNhan: 'HE_THONG',
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('sensor_parked', { maLuotGui, maODo: sess.MaODo });
    res.json({ ok: true, maLuotGui, maODo: sess.MaODo });
  });

  // Bước 8 / FR-43: Xe rời ô -> nâng gờ chắn & giải phóng ô về TRONG, NHƯNG giữ LUOT_GUI_XE mở đến khi qua cổng ra!
  app.post('/api/sessions/:maLuotGui/sensor-left', (req, res) => {
    const { maLuotGui } = req.params;
    const sess = db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(maLuotGui) as
      | { MaLuotGui: string; MaODo: string; BienSoXeThucTe: string }
      | undefined;
    if (!sess) return res.status(404).json({ error: 'Không tìm thấy lượt gửi.' });

    const nowStr = toSqlDateTime();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'TRONG' WHERE MaODo = ? AND ChoPhepCapPhat = 1`).run(sess.MaODo);
      db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_NANG', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
        nowStr,
        sess.MaODo
      );
      writeAuditLog(db, {
        loaiSuKien: 'CAM_BIEN',
        hanhDong: 'Xe rời ô — tự động nâng gờ chắn',
        doiTuongTacDong: 'O_DO_XE',
        maDoiTuong: sess.MaODo,
        noiDungChiTiet: `Xe ${sess.BienSoXeThucTe} đã rời ô ${sess.MaODo}. Gờ chắn tự nâng và trả ô về Trống; lượt gửi ${maLuotGui} tiếp tục hoạt động cho tới khi qua cổng ra.`,
        loaiTacNhan: 'HE_THONG',
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('sensor_left', { maLuotGui, maODo: sess.MaODo });
    res.json({ ok: true, maLuotGui, maODo: sess.MaODo });
  });

  // Slot swap (FR-30): Cancel MaLuotGuiCu, create MaLuotGuiMoi, insert LICH_SU_DOI_O
  app.post('/api/staff/swap-slot', (req, res) => {
    const maLuotGuiCu = String(req.body.maLuotGuiCu ?? '').trim();
    const maODoMoi = String(req.body.maODoMoi ?? '').trim();
    const lyDoDoi = String(req.body.lyDoDoi ?? 'Ô được cấp phát đã có xe khác chiếm chỗ').trim();
    const maNV = String(req.body.maNV ?? 'NV02');

    const oldSess = db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(maLuotGuiCu) as
      | Record<string, unknown>
      | undefined;
    if (!oldSess) return res.status(404).json({ error: 'Không tìm thấy lượt gửi cần đổi ô.' });

    const newSlot = db.prepare(`SELECT * FROM O_DO_XE WHERE MaODo = ?`).get(maODoMoi) as
      | { TrangThaiODo: string; ChoPhepCapPhat: number }
      | undefined;
    if (!newSlot || newSlot.TrangThaiODo !== 'TRONG' || newSlot.ChoPhepCapPhat !== 1) {
      return res.status(409).json({ error: `Ô mới ${maODoMoi} không ở trạng thái Trống khả dụng.` });
    }

    const nowStr = toSqlDateTime();
    const maLuotGuiMoi = makeId('PS');
    const maLichSuDoi = makeId('DO');

    db.exec('BEGIN IMMEDIATE');
    try {
      // Cancel old session & release UNIQUE MaDatCho link safely so new session can inherit metadata
      db.prepare(`UPDATE LUOT_GUI_XE SET TrangThaiLuotGui = 'DA_HUY_DOI_O' WHERE MaLuotGui = ?`).run(maLuotGuiCu);

      db.prepare(
        `INSERT INTO LUOT_GUI_XE
          (MaLuotGui, BienSoXeThucTe, LoaiKhach, GioVao, GioRa, TrangThaiLuotGui, ThoiDiemTao, MaTK, MaPhuongTien, MaODo, MaDatCho)
         VALUES (?, ?, ?, ?, NULL, 'CHO_VAO_O', ?, ?, ?, ?, NULL)`
      ).run(
        maLuotGuiMoi,
        String(oldSess.BienSoXeThucTe),
        String(oldSess.LoaiKhach),
        String(oldSess.GioVao ?? nowStr),
        nowStr,
        (oldSess.MaTK as string | null) ?? null,
        (oldSess.MaPhuongTien as string | null) ?? null,
        maODoMoi
      );

      // Re-attach any active QR ticket to new session so guest ticket keeps working seamlessly
      db.prepare(`UPDATE VE_QR SET MaLuotGui = ? WHERE MaLuotGui = ? AND TrangThaiVe = 'HIEU_LUC'`).run(
        maLuotGuiMoi,
        maLuotGuiCu
      );

      // New bay reserved & stopper lowered; old bay kept occupied/flagged or freed if empty
      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'GIU_CHO' WHERE MaODo = ?`).run(maODoMoi);
      db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_HA', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
        nowStr,
        maODoMoi
      );

      db.prepare(
        `INSERT INTO LICH_SU_DOI_O (MaLichSuDoi, LyDoDoi, ThoiDiemDoi, MaNV, MaLuotGuiCu, MaLuotGuiMoi)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(maLichSuDoi, lyDoDoi, nowStr, maNV, maLuotGuiCu, maLuotGuiMoi);

      writeAuditLog(db, {
        loaiSuKien: 'DOI_O',
        hanhDong: 'Đổi ô đỗ cho lượt gửi',
        doiTuongTacDong: 'LICH_SU_DOI_O',
        maDoiTuong: maLichSuDoi,
        noiDungChiTiet: `Hủy lượt cũ ${maLuotGuiCu} (ô ${oldSess.MaODo}) → mở lượt mới ${maLuotGuiMoi} tại ô ${maODoMoi}. Lý do: ${lyDoDoi}.`,
        loaiTacNhan: 'NHAN_VIEN',
        maNV,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('slot_swapped', { maLuotGuiCu, maLuotGuiMoi, maODoMoi });
    res.status(201).json({
      MaLichSuDoi: maLichSuDoi,
      MaLuotGuiCu: maLuotGuiCu,
      MaLuotGuiMoi: maLuotGuiMoi,
      MaODoMoi: maODoMoi,
    });
  });

  app.post('/api/staff/incidents/:maSuCo/resolve', (req, res) => {
    const { maSuCo } = req.params;
    const maNV = String(req.body.maNV ?? 'NV02');
    const trangThai = String(req.body.trangThai ?? 'DA_XU_LI');
    const nowStr = toSqlDateTime();

    db.prepare(`UPDATE SU_CO SET TrangThaiSuCo = ?, ThoiDiemXuLi = ?, MaNV = ? WHERE MaSuCo = ?`).run(
      trangThai,
      nowStr,
      maNV,
      maSuCo
    );
    writeAuditLog(db, {
      loaiSuKien: 'SU_CO',
      hanhDong: trangThai === 'DA_XAC_MINH' ? 'Xác minh sự cố hiện trường' : 'Hoàn tất xử lý sự cố',
      doiTuongTacDong: 'SU_CO',
      maDoiTuong: maSuCo,
      noiDungChiTiet: `Nhân viên ${maNV} cập nhật sự cố ${maSuCo} → ${trangThai}.`,
      loaiTacNhan: 'NHAN_VIEN',
      maNV,
    });
    broadcast('incident_updated', { maSuCo, trangThai });
    res.json({ ok: true });
  });

  app.post('/api/staff/devices/:maThietBi/toggle-fault', (req, res) => {
    const { maThietBi } = req.params;
    const dev = db.prepare(`SELECT * FROM THIET_BI WHERE MaThietBi = ?`).get(maThietBi) as
      | { MaThietBi: string; LoaiThietBi: string; TrangThaiThietBi: string }
      | undefined;
    if (!dev) return res.status(404).json({ error: 'Không tìm thấy thiết bị.' });

    const nextState =
      dev.TrangThaiThietBi === 'HOAT_DONG'
        ? dev.LoaiThietBi === 'MAY_IN_QR'
          ? 'KET_GIAY'
          : 'LOI_TIN_HIEU'
        : 'HOAT_DONG';
    const nowStr = toSqlDateTime();
    db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = ?, LanPhanHoiCuoi = ? WHERE MaThietBi = ?`).run(
      nextState,
      nowStr,
      maThietBi
    );
    writeAuditLog(db, {
      loaiSuKien: 'THIET_BI',
      hanhDong: 'Cập nhật trạng thái thiết bị',
      doiTuongTacDong: 'THIET_BI',
      maDoiTuong: maThietBi,
      noiDungChiTiet: `Thiết bị ${maThietBi} chuyển trạng thái ${dev.TrangThaiThietBi} → ${nextState}.`,
      loaiTacNhan: 'NHAN_VIEN',
      maNV: 'NV02',
    });
    broadcast('device_toggled', { maThietBi, nextState });
    res.json({ maThietBi, TrangThaiThietBi: nextState });
  });

  app.post('/api/staff/devices/:maThietBi/report-issue', (req, res) => {
    const { maThietBi } = req.params;
    const maNV = String(req.body?.maNV ?? 'NV02').trim() || 'NV02';
    const rawMoTa = String(req.body?.moTa ?? '').trim();

    const dev = db
      .prepare(`SELECT MaThietBi, LoaiThietBi, ViTriLapDat, TrangThaiThietBi, MaODo FROM THIET_BI WHERE MaThietBi = ?`)
      .get(maThietBi) as
      | { MaThietBi: string; LoaiThietBi: string; ViTriLapDat: string; TrangThaiThietBi: string; MaODo: string | null }
      | undefined;
    if (!dev) {
      return res.status(404).json({ error: 'Không tìm thấy thiết bị.' });
    }

    const maSuCo = makeId('SC');
    const nowStr = toSqlDateTime();
    const moTaSuCo =
      rawMoTa ||
      `Ghi nhận bất thường thiết bị ${dev.MaThietBi} (${dev.ViTriLapDat}) — nhân viên ${maNV} yêu cầu kiểm tra kỹ thuật.`;

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO SU_CO (MaSuCo, LoaiSuCo, MoTaSuCo, TrangThaiSuCo, ThoiDiemPhatHien, ThoiDiemXuLi, MaNV, MaThietBi, MaODo, MaLuotGui)
         VALUES (?, 'THIET_BI', ?, 'CHO_XAC_MINH', ?, NULL, ?, ?, ?, NULL)`
      ).run(maSuCo, moTaSuCo, nowStr, maNV, dev.MaThietBi, dev.MaODo ?? null);

      writeAuditLog(db, {
        loaiSuKien: 'SU_CO',
        hanhDong: 'Nhân viên báo sự cố thiết bị',
        doiTuongTacDong: 'SU_CO',
        maDoiTuong: maSuCo,
        noiDungChiTiet: `Nhân viên ${maNV} báo sự cố thiết bị ${dev.MaThietBi}${dev.MaODo ? ` (ô ${dev.MaODo})` : ''}: ${moTaSuCo}`,
        loaiTacNhan: 'NHAN_VIEN',
        maNV,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('device_issue_reported', { maSuCo, maThietBi: dev.MaThietBi });
    res.status(201).json({
      MaSuCo: maSuCo,
      MaThietBi: dev.MaThietBi,
    });
  });

  // =========================================================================
  // STAFF — LOST TICKET & REISSUE QR (NV · 03 — FR-22, FR-45)
  // =========================================================================
  app.get('/api/staff/lost-ticket/search', (req, res) => {
    sweepTimeRules(db);
    const q = String(req.query.q ?? '').trim().toUpperCase();
    const rows = db
      .prepare(
        `SELECT * FROM LUOT_GUI_XE
         WHERE TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
           AND (? = '' OR UPPER(BienSoXeThucTe) LIKE ? OR UPPER(MaLuotGui) LIKE ? OR UPPER(MaODo) LIKE ?)
         ORDER BY ThoiDiemTao DESC LIMIT 10`
      )
      .all(q, `%${q}%`, `%${q}%`, `%${q}%`) as Array<Record<string, unknown>>;

    const results = rows.map((r) => {
      const enriched = enrichSession(r);
      const qrHistory = db
        .prepare(`SELECT * FROM VE_QR WHERE MaLuotGui = ? ORDER BY ThoiDiemPhatHanh DESC`)
        .all(String(r.MaLuotGui));
      return { ...enriched, qrHistory };
    });

    res.json({ results });
  });

  app.post('/api/staff/reissue-qr', (req, res) => {
    const maLuotGui = String(req.body.maLuotGui ?? '').trim();
    const maNV = String(req.body.maNV ?? 'NV02');
    const ghiChu = String(req.body.ghiChu ?? 'Đã đối chiếu ảnh xe tại cổng vào và giấy đăng ký xe.').trim();

    const sess = db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(maLuotGui) as
      | { MaLuotGui: string; BienSoXeThucTe: string; MaODo: string }
      | undefined;
    if (!sess) return res.status(404).json({ error: 'Không tìm thấy lượt gửi.' });

    const nowStr = toSqlDateTime();
    const prevCount = (
      db.prepare(`SELECT COUNT(*) AS c FROM VE_QR WHERE MaLuotGui = ?`).get(maLuotGui) as { c: number }
    ).c;
    const versionNum = prevCount + 1;
    const maVeMoi = `QR-${maLuotGui.slice(-4)}-V${versionNum}-${String(Date.now()).slice(-3)}`.slice(0, 20);
    const maBaoMatMoi = `SMK-REISSUE-${maLuotGui}-V${versionNum}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    const printer = pickWorkingPrinter();

    db.exec('BEGIN IMMEDIATE');
    try {
      // Revoke all old QR tickets for this session (ThoiDiemVoHieu) while keeping SAME MaLuotGui (FR-22)
      db.prepare(
        `UPDATE VE_QR SET TrangThaiVe = 'VO_HIEU', ThoiDiemVoHieu = ? WHERE MaLuotGui = ? AND TrangThaiVe = 'HIEU_LUC'`
      ).run(nowStr, maLuotGui);

      db.prepare(
        `INSERT INTO VE_QR (MaVeQR, MaQRBaoMat, ThoiDiemPhatHanh, ThoiDiemVoHieu, TrangThaiVe, MaLuotGui, MaThietBi)
         VALUES (?, ?, ?, NULL, 'HIEU_LUC', ?, ?)`
      ).run(maVeMoi, maBaoMatMoi, nowStr, maLuotGui, printer?.MaThietBi ?? null);

      writeAuditLog(db, {
        loaiSuKien: 'CAP_LAI_VE',
        hanhDong: 'Vô hiệu hóa QR cũ & cấp lại vé QR mới',
        doiTuongTacDong: 'VE_QR',
        maDoiTuong: maVeMoi,
        noiDungChiTiet: `Cấp lại vé ${maVeMoi} (giữ nguyên lượt ${maLuotGui} · ${sess.BienSoXeThucTe}). Ghi chú: ${ghiChu}`,
        loaiTacNhan: 'NHAN_VIEN',
        maNV,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const newTicket = db.prepare(`SELECT * FROM VE_QR WHERE MaVeQR = ?`).get(maVeMoi);
    broadcast('qr_reissued', { maLuotGui, maVeMoi });
    res.status(201).json({ newTicket, maLuotGui });
  });

  // =========================================================================
  // STAFF — 2-LANE EXIT & CASHIER (NV · 04 — Bước 9, FR-40, FR-42, FR-44)
  // =========================================================================
  app.post('/api/gate/exit/lane1', (req, res) => {
    sweepTimeRules(db);
    const bienSo = normalizePlate(String(req.body.bienSo ?? ''));
    const executeOpen = Boolean(req.body.executeOpen);

    const sessRow = db
      .prepare(
        `SELECT * FROM LUOT_GUI_XE
         WHERE UPPER(BienSoXeThucTe) = ? AND TrangThaiLuotGui IN ('CHO_VAO_O', 'DANG_DO', 'DA_THANH_TOAN')
         ORDER BY ThoiDiemTao DESC LIMIT 1`
      )
      .get(bienSo) as Record<string, unknown> | undefined;

    if (!sessRow) {
      return res.json({
        allowed: false,
        bienSo,
        checks: {
          plateMatched: false,
          paidInFull: false,
          exitPassValid: false,
        },
        reason: `Không tìm thấy lượt gửi đang hoạt động cho biển số ${bienSo}. Chuyển sang Làn 2 để nhân viên kiểm tra.`,
      });
    }

    const enriched = enrichSession(sessRow);
    const plateMatched = true;
    const paidInFull = enriched.fee.dueAmount === 0 && enriched.TrangThaiLuotGui === 'DA_THANH_TOAN';
    const exitPassValid = enriched.exitPassValid;
    const allowed = plateMatched && paidInFull && exitPassValid;

    if (!allowed) {
      let reason = 'Chưa đủ điều kiện mở barie tự động Làn 1 — Vui lòng điều hướng xe sang Làn 2 (Quầy thu ngân).';
      if (!exitPassValid && enriched.exitPass) {
        reason = `Quyền ra bãi đã hết hạn! Phí bổ sung cần thu thêm tại Làn 2: ${enriched.fee.dueAmount.toLocaleString('vi-VN')} đ.`;
      } else if (!paidInFull) {
        reason = `Lượt gửi chưa thanh toán đủ (còn thiếu ${enriched.fee.dueAmount.toLocaleString('vi-VN')} đ). Hướng dẫn khách thanh toán tại Kiosk hoặc Làn 2.`;
      }
      return res.json({
        allowed: false,
        opened: false,
        bienSo,
        session: enriched,
        checks: { plateMatched, paidInFull, exitPassValid },
        reason,
      });
    }

    if (!executeOpen) {
      return res.json({
        allowed: true,
        opened: false,
        bienSo,
        session: enriched,
        checks: { plateMatched, paidInFull, exitPassValid },
        reason: 'Đạt đủ cả 3 điều kiện — Sẵn sàng tự động mở barie Làn 1.',
      });
    }

    // Complete exit & close session!
    const nowStr = toSqlDateTime();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE LUOT_GUI_XE SET TrangThaiLuotGui = 'HOAN_TAT', GioRa = ? WHERE MaLuotGui = ?`).run(
        nowStr,
        enriched.MaLuotGui
      );
      if (enriched.exitPass) {
        db.prepare(`UPDATE QUYEN_RA SET TrangThaiQuyen = 'DA_SU_DUNG', ThoiDiemSuDung = ? WHERE MaQuyenRa = ?`).run(
          nowStr,
          String((enriched.exitPass as { MaQuyenRa: string }).MaQuyenRa)
        );
      }
      db.prepare(`UPDATE VE_QR SET TrangThaiVe = 'HOAN_TAT' WHERE MaLuotGui = ? AND TrangThaiVe = 'HIEU_LUC'`).run(
        enriched.MaLuotGui
      );
      // Ensure bay is freed & stopper raised if sensor-left wasn't triggered earlier
      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'TRONG' WHERE MaODo = ? AND ChoPhepCapPhat = 1`).run(enriched.MaODo);
      db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_NANG', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
        nowStr,
        enriched.MaODo
      );

      writeAuditLog(db, {
        loaiSuKien: 'CONG_RA',
        hanhDong: 'Mở barie tự động Làn 1 & đóng lượt gửi',
        doiTuongTacDong: 'LUOT_GUI_XE',
        maDoiTuong: String(enriched.MaLuotGui),
        noiDungChiTiet: `Xe ${bienSo} đạt 3 điều kiện (khớp lượt + PAID + quyền ra 15p) — mở barie Làn 1 tự động.`,
        loaiTacNhan: 'HE_THONG',
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('gate_exit_lane1', { maLuotGui: enriched.MaLuotGui, bienSo });
    res.json({
      allowed: true,
      opened: true,
      bienSo,
      session: { ...enriched, TrangThaiLuotGui: 'HOAN_TAT', GioRa: nowStr },
      checks: { plateMatched, paidInFull, exitPassValid },
      reason: 'Barie Làn 1 đã tự động mở và hoàn tất lượt gửi.',
    });
  });

  // Lane 2 Cashier: collect cash or supplementary overstay fee & open Lane 2 barrier (FR-40, FR-42, FR-44)
  app.post('/api/gate/exit/lane2', (req, res) => {
    sweepTimeRules(db);
    const maLuotGui = String(req.body.maLuotGui ?? '').trim();
    const phuongThuc = String(req.body.phuongThuc ?? 'TIEN_MAT_QUAY');
    const tienKhachDua = Number(req.body.tienKhachDua ?? 0);
    const maNV = String(req.body.maNV ?? 'NV02');

    const sessRow = db.prepare(`SELECT * FROM LUOT_GUI_XE WHERE MaLuotGui = ?`).get(maLuotGui) as
      | Record<string, unknown>
      | undefined;
    if (!sessRow) return res.status(404).json({ error: 'Không tìm thấy lượt gửi.' });

    const enriched = enrichSession(sessRow);
    const due = enriched.fee.dueAmount;

    if (phuongThuc === 'TIEN_MAT_QUAY' && due > 0 && tienKhachDua < due) {
      return res.status(400).json({
        error: `Tiền khách đưa (${tienKhachDua.toLocaleString('vi-VN')} đ) nhỏ hơn số tiền cần thu (${due.toLocaleString('vi-VN')} đ).`,
      });
    }

    const tienThoi = phuongThuc === 'TIEN_MAT_QUAY' ? Math.max(0, tienKhachDua - due) : 0;
    const nowStr = toSqlDateTime();
    const maGiaoDich = due > 0 ? makeId('GD') : null;

    db.exec('BEGIN IMMEDIATE');
    try {
      if (due > 0 && maGiaoDich) {
        const ref = phuongThuc === 'TIEN_MAT_QUAY' ? `CASH-${maGiaoDich}` : `QR2-${maGiaoDich}`;
        db.prepare(
          `INSERT INTO GIAO_DICH_THANH_TOAN
            (MaGiaoDich, MaThamChieuNganHang, SoTien, PhuongThucThanhToan, TrangThaiGiaoDich, ThoiDiemThanhToan, ThoiDiemTao, MaLuotGui, MaYeuCau, MaNV)
           VALUES (?, ?, ?, ?, 'THANH_CONG', ?, ?, ?, NULL, ?)`
        ).run(maGiaoDich, ref, due, phuongThuc, nowStr, nowStr, maLuotGui, maNV);
      }

      const maQuyenRa = makeId('QRA');
      db.prepare(
        `INSERT INTO QUYEN_RA (MaQuyenRa, ThoiDiemBatDau, ThoiDiemHetHan, TrangThaiQuyen, ThoiDiemSuDung, MaLuotGui)
         VALUES (?, ?, ?, 'DA_SU_DUNG', ?, ?)`
      ).run(maQuyenRa, nowStr, nowStr, nowStr, maLuotGui);

      db.prepare(`UPDATE LUOT_GUI_XE SET TrangThaiLuotGui = 'HOAN_TAT', GioRa = ? WHERE MaLuotGui = ?`).run(
        nowStr,
        maLuotGui
      );
      db.prepare(`UPDATE VE_QR SET TrangThaiVe = 'HOAN_TAT' WHERE MaLuotGui = ? AND TrangThaiVe = 'HIEU_LUC'`).run(
        maLuotGui
      );
      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'TRONG' WHERE MaODo = ? AND ChoPhepCapPhat = 1`).run(enriched.MaODo);
      db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_NANG', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
        nowStr,
        enriched.MaODo
      );

      writeAuditLog(db, {
        loaiSuKien: 'THU_NGAN_LAN2',
        hanhDong: 'Thu tiền tại Quầy Làn 2 & mở barie',
        doiTuongTacDong: 'LUOT_GUI_XE',
        maDoiTuong: maLuotGui,
        noiDungChiTiet: `Thu ${due.toLocaleString('vi-VN')} đ (${phuongThuc}${phuongThuc === 'TIEN_MAT_QUAY' ? `, khách đưa ${tienKhachDua.toLocaleString('vi-VN')} đ, thối ${tienThoi.toLocaleString('vi-VN')} đ` : ''}) cho xe ${enriched.BienSoXeThucTe} và mở barie Làn 2.`,
        loaiTacNhan: 'NHAN_VIEN',
        maNV,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('gate_exit_lane2', { maLuotGui, due, tienThoi });
    res.json({
      ok: true,
      maLuotGui,
      maGiaoDich,
      soTienThu: due,
      tienKhachDua,
      tienThoi,
      GioRa: nowStr,
    });
  });

  // =========================================================================
  // ADMIN / MANAGER ENDPOINTS (/admin — QL01..QL04)
  // =========================================================================
  app.post('/api/admin/tariff', (req, res) => {
    const phiToiThieu = Number(req.body.phiToiThieu ?? 30000);
    const giaGioTiep = Number(req.body.giaGioTiep ?? 15000);
    const phiToiDaNgay = Number(req.body.phiToiDaNgay ?? 180000);
    const maNV = String(req.body.maNV ?? 'QL01');

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE BIEU_PHI SET PhiToiThieu = ?, PhiToiDaNgay = ? WHERE MaBieuPhi = 'BP-TTTM-2026'`).run(
        phiToiThieu,
        phiToiDaNgay
      );
      db.prepare(`UPDATE QUY_TAC_TINH_PHI SET DonGia = ? WHERE MaQuyTac = 'QT-01'`).run(phiToiThieu);
      db.prepare(`UPDATE QUY_TAC_TINH_PHI SET DonGia = ? WHERE MaQuyTac = 'QT-02'`).run(giaGioTiep);
      db.prepare(`UPDATE QUY_TAC_TINH_PHI SET DonGia = ? WHERE MaQuyTac = 'QT-03'`).run(phiToiDaNgay);

      writeAuditLog(db, {
        loaiSuKien: 'BIEU_PHI',
        hanhDong: 'Cập nhật cấu hình biểu phí TTTM',
        doiTuongTacDong: 'BIEU_PHI',
        maDoiTuong: 'BP-TTTM-2026',
        noiDungChiTiet: `Cập nhật: 2h đầu ${phiToiThieu.toLocaleString('vi-VN')} đ, mỗi giờ tiếp +${giaGioTiep.toLocaleString('vi-VN')} đ, trần ngày ${phiToiDaNgay.toLocaleString('vi-VN')} đ.`,
        loaiTacNhan: 'QUAN_LY',
        maNV,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('tariff_updated', { phiToiThieu, giaGioTiep, phiToiDaNgay });
    res.json({ ok: true, phiToiThieu, giaGioTiep, phiToiDaNgay });
  });

  app.post('/api/admin/tariff/simulate', (req, res) => {
    const rawDur = req.body?.durationMinutes;
    let durationMinutes: number;
    if (rawDur === undefined || rawDur === null || (typeof rawDur === 'string' && rawDur.trim() === '')) {
      durationMinutes = 138;
    } else {
      const parsedDur = Number(rawDur);
      if (typeof rawDur === 'boolean' || !Number.isFinite(parsedDur) || parsedDur <= 0) {
        return res.status(400).json({ error: 'Thời lượng mô phỏng phải là số phút dương hợp lệ.' });
      }
      durationMinutes = Math.min(10080, Math.max(1, Math.ceil(parsedDur)));
    }

    const parseOptionalPositive = (val: unknown): { provided: boolean; value?: number; valid: boolean } => {
      if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) {
        return { provided: false, valid: true };
      }
      if (typeof val === 'boolean') return { provided: true, valid: false };
      const num = Number(val);
      if (!Number.isFinite(num) || num <= 0) return { provided: true, valid: false };
      return { provided: true, value: num, valid: true };
    };

    const draftBase = parseOptionalPositive(req.body?.phiToiThieu);
    const draftHourly = parseOptionalPositive(req.body?.giaGioTiep);
    const draftDaily = parseOptionalPositive(req.body?.phiToiDaNgay);

    if (!draftBase.valid || !draftHourly.valid || !draftDaily.valid) {
      return res.status(400).json({ error: 'Các mức phí nháp (phí khối đầu, giá giờ tiếp, trần ngày) phải là số dương hợp lệ.' });
    }

    const current = calculateFeeForDuration(db, durationMinutes);
    const hasDraft = draftBase.provided || draftHourly.provided || draftDaily.provided;

    let draft = current;
    let diff = 0;

    if (hasDraft) {
      const rules = db
        .prepare(`SELECT TuPhut, DenPhut, DonGia, CachTinh FROM QUY_TAC_TINH_PHI WHERE MaBieuPhi = ? ORDER BY TuPhut ASC`)
        .all(current.maBieuPhi) as Array<{
        TuPhut: number;
        DenPhut: number | null;
        DonGia: number;
        CachTinh: string;
      }>;
      const blockRule = rules.find((r) => r.CachTinh === 'CO_DINH_KHOI');
      const hourlyRule = rules.find((r) => r.CachTinh === 'THEO_GIO_LAM_TRON');
      const firstBlockMinutes = blockRule?.DenPhut ?? 120;
      const currentHourlyRate = Number(hourlyRule?.DonGia ?? 15000);

      draft = calculateFeeWithTariffParams(durationMinutes, {
        baseFee: draftBase.value ?? current.baseFee,
        hourlyRate: draftHourly.value ?? currentHourlyRate,
        maxDailyFee: draftDaily.value ?? current.maxDailyFee,
        firstBlockMinutes,
        maBieuPhi: 'DRAFT',
        tenBieuPhi: 'Biểu phí nháp đang chỉnh',
      });
      diff = draft.totalFee - current.totalFee;
    }

    res.json({
      ...current,
      current,
      draft,
      diff,
    });
  });

  app.get('/api/admin/audit-logs', (req, res) => {
    sweepTimeRules(db);
    const q = String(req.query.q ?? '').trim();
    const eventParam = String(req.query.event ?? 'ALL').trim().toUpperCase();
    const actorParam = String(req.query.actor ?? 'ALL').trim().toUpperCase();
    const rawLimit = req.query.limit !== undefined && String(req.query.limit).trim() !== '' ? Number(req.query.limit) : 100;
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 100;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (q.length > 0) {
      conditions.push(
        `LOWER(COALESCE(HanhDong,'') || ' ' || COALESCE(NoiDungChiTiet,'') || ' ' || COALESCE(MaDoiTuong,'') || ' ' || COALESCE(MaNV,'') || ' ' || COALESCE(MaTK,'') || ' ' || MaNhatKi) LIKE ?`
      );
      params.push(`%${q.toLowerCase()}%`);
    }
    if (eventParam && eventParam !== 'ALL') {
      conditions.push(`LoaiSuKien = ?`);
      params.push(eventParam);
    }
    if (actorParam && actorParam !== 'ALL') {
      conditions.push(`LoaiTacNhan = ?`);
      params.push(actorParam);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = db
      .prepare(`SELECT COUNT(*) AS c FROM NHAT_KI_HE_THONG ${whereClause}`)
      .get(...params) as { c: number };
    const logs = db
      .prepare(`SELECT * FROM NHAT_KI_HE_THONG ${whereClause} ORDER BY ThoiDiemGhiNhan DESC, MaNhatKi DESC LIMIT ?`)
      .all(...params, limit);

    res.json({ total: totalRow.c, logs });
  });

  app.post('/api/admin/maintenance/close-zone', (req, res) => {
    const tang = String(req.body.tang ?? 'B1');
    const khuVuc = String(req.body.khuVuc ?? 'Khu B');
    const noiDung = String(req.body.noiDung ?? `Tạm đóng ${khuVuc} Tầng ${tang} bảo trì thiết bị`).trim();
    const maNV = String(req.body.maNV ?? 'QL01');

    const targetSlots = db
      .prepare(`SELECT MaODo FROM O_DO_XE WHERE Tang = ? AND KhuVuc = ? AND TrangThaiODo = 'TRONG'`)
      .all(tang, khuVuc) as Array<{ MaODo: string }>;

    if (targetSlots.length === 0) {
      return res.status(400).json({ error: `Không có ô trống nào thuộc ${khuVuc} Tầng ${tang} để tạm đóng.` });
    }

    const firstBay = targetSlots[0].MaODo;
    const firstDev = db
      .prepare(`SELECT MaThietBi FROM THIET_BI WHERE MaODo = ? LIMIT 1`)
      .get(firstBay) as { MaThietBi: string } | undefined;

    const nowStr = toSqlDateTime();
    const maBaoTri = makeId('BT');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const s of targetSlots) {
        db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'BAO_TRI', ChoPhepCapPhat = 0 WHERE MaODo = ?`).run(s.MaODo);
        db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'BAO_TRI', LanPhanHoiCuoi = ? WHERE MaODo = ?`).run(nowStr, s.MaODo);
      }
      if (firstDev) {
        db.prepare(
          `INSERT INTO BAO_TRI (MaBaoTri, LoaiBaoTri, NoiDungBaoTri, ThoiDiemDuKien, ThoiDiemBatDau, ThoiDiemHoanThanh, TrangThaiBaoTri, KetQuaBaoTri, MaThietBi, MaNV, MaSuCo)
           VALUES (?, 'DONG_KHU_VUC', ?, ?, ?, NULL, 'CHO_KIEM_TRA', NULL, ?, ?, NULL)`
        ).run(maBaoTri, noiDung, nowStr, nowStr, firstDev.MaThietBi, maNV);
      }
      writeAuditLog(db, {
        loaiSuKien: 'BAO_TRI',
        hanhDong: 'Tạm đóng khu vực ngừng cấp phát',
        doiTuongTacDong: 'BAO_TRI',
        maDoiTuong: maBaoTri,
        noiDungChiTiet: `Đóng ${targetSlots.length} ô thuộc ${khuVuc} Tầng ${tang} (${targetSlots.map((x) => x.MaODo).join(', ')}).`,
        loaiTacNhan: 'QUAN_LY',
        maNV,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('zone_closed', { maBaoTri, tang, khuVuc });
    res.status(201).json({ maBaoTri, closedCount: targetSlots.length });
  });

  app.post('/api/admin/maintenance/:maBaoTri/reopen', (req, res) => {
    const { maBaoTri } = req.params;
    const checklistCompleted = Boolean(req.body.checklistCompleted);
    const maNV = String(req.body.maNV ?? 'QL01');

    if (!checklistCompleted) {
      return res.status(400).json({ error: 'Bắt buộc xác nhận đủ 4/4 hạng mục kiểm tra thiết bị trước khi mở lại khu vực (FR-51).' });
    }

    const order = db
      .prepare(
        `SELECT b.*, t.MaODo
         FROM BAO_TRI b JOIN THIET_BI t ON t.MaThietBi = b.MaThietBi
         WHERE b.MaBaoTri = ?`
      )
      .get(maBaoTri) as { MaBaoTri: string; MaThietBi: string; MaODo: string | null; LoaiBaoTri: string } | undefined;
    if (!order) return res.status(404).json({ error: 'Không tìm thấy lệnh bảo trì.' });

    const nowStr = toSqlDateTime();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE BAO_TRI SET TrangThaiBaoTri = 'HOAN_TAT', ThoiDiemHoanThanh = ?, KetQuaBaoTri = 'Đạt 4/4 hạng mục kiểm định thiết bị & mở lại cấp phát'
         WHERE MaBaoTri = ?`
      ).run(nowStr, maBaoTri);

      if (order.MaODo) {
        const refSlot = db.prepare(`SELECT Tang, KhuVuc FROM O_DO_XE WHERE MaODo = ?`).get(order.MaODo) as
          | { Tang: string; KhuVuc: string }
          | undefined;
        if (order.LoaiBaoTri === 'DONG_KHU_VUC' && refSlot) {
          const zoneSlots = db
            .prepare(`SELECT MaODo FROM O_DO_XE WHERE Tang = ? AND KhuVuc = ? AND TrangThaiODo = 'BAO_TRI'`)
            .all(refSlot.Tang, refSlot.KhuVuc) as Array<{ MaODo: string }>;
          for (const zs of zoneSlots) {
            db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'TRONG', ChoPhepCapPhat = 1 WHERE MaODo = ?`).run(zs.MaODo);
            db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_NANG', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
              nowStr,
              zs.MaODo
            );
            db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'HOAT_DONG', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'CAM_BIEN_O'`).run(
              nowStr,
              zs.MaODo
            );
          }
        } else {
          db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'TRONG', ChoPhepCapPhat = 1 WHERE MaODo = ?`).run(order.MaODo);
          db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'HOAT_DONG', LanPhanHoiCuoi = ? WHERE MaThietBi = ?`).run(
            nowStr,
            order.MaThietBi
          );
        }
      } else {
        db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'HOAT_DONG', LanPhanHoiCuoi = ? WHERE MaThietBi = ?`).run(
          nowStr,
          order.MaThietBi
        );
      }

      writeAuditLog(db, {
        loaiSuKien: 'BAO_TRI',
        hanhDong: 'Nghiệm thu kiểm tra thiết bị & mở lại',
        doiTuongTacDong: 'BAO_TRI',
        maDoiTuong: maBaoTri,
        noiDungChiTiet: `Quản lý ${maNV} duyệt mở lại lệnh ${maBaoTri} sau khi hoàn tất 4/4 hạng mục kiểm tra thiết bị.`,
        loaiTacNhan: 'QUAN_LY',
        maNV,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('maintenance_reopened', { maBaoTri });
    res.json({ ok: true, maBaoTri });
  });

  // Offline backfill & reconcile (FR-49, QL · 04)
  app.post('/api/admin/offline-backfill', (req, res) => {
    const bienSoXe = normalizePlate(String(req.body.bienSoXe ?? ''));
    const soTien = Number(req.body.soTien ?? 30000);
    const maNV = String(req.body.maNV ?? 'QL01');
    if (!bienSoXe || soTien <= 0) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ biển số và số tiền hợp lệ.' });
    }

    const now = getNow();
    const gioVao = toSqlDateTime(new Date(now.getTime() - 105 * 60_000));
    const gioRa = toSqlDateTime(now);
    const maLuotGui = makeId('PS');
    const maGiaoDich = makeId('GD');

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO LUOT_GUI_XE
          (MaLuotGui, BienSoXeThucTe, LoaiKhach, GioVao, GioRa, TrangThaiLuotGui, ThoiDiemTao, MaTK, MaPhuongTien, MaODo, MaDatCho)
         VALUES (?, ?, 'VANG_LAI', ?, ?, 'HOAN_TAT', ?, NULL, NULL, 'B2-A09', NULL)`
      ).run(maLuotGui, bienSoXe, gioVao, gioRa, gioRa);

      db.prepare(
        `INSERT INTO GIAO_DICH_THANH_TOAN
          (MaGiaoDich, MaThamChieuNganHang, SoTien, PhuongThucThanhToan, TrangThaiGiaoDich, ThoiDiemThanhToan, ThoiDiemTao, MaLuotGui, MaYeuCau, MaNV)
         VALUES (?, ?, ?, 'TIEN_MAT_DU_PHONG', 'THANH_CONG', ?, ?, ?, NULL, ?)`
      ).run(maGiaoDich, `OFFLINE-${maGiaoDich}`, soTien, gioRa, gioRa, maLuotGui, maNV);

      writeAuditLog(db, {
        loaiSuKien: 'NHAP_BU',
        hanhDong: 'Nhập bù & duyệt đồng bộ lượt ngoại tuyến',
        doiTuongTacDong: 'LUOT_GUI_XE',
        maDoiTuong: maLuotGui,
        noiDungChiTiet: `Đối soát không trùng lặp — ghi sổ xe ${bienSoXe} (${soTien.toLocaleString('vi-VN')} đ tiền mặt dự phòng).`,
        loaiTacNhan: 'QUAN_LY',
        maNV,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcast('offline_backfilled', { maLuotGui, maGiaoDich });
    res.status(201).json({ maLuotGui, maGiaoDich, soTien });
  });

  // =========================================================================
  // DEMO SIMULATOR & LIVE 17-TABLE SQLITE INSPECTOR
  // =========================================================================
  app.use('/api/sim', (req, res, next) => {
    const requireAuth =
      process.env.NODE_ENV === 'production' || process.env.REQUIRE_SIM_AUTH === '1';
    if (!requireAuth) return next();
    const token = String(req.header('x-smarking-admin-token') ?? '').trim();
    if (!token || !managerTokens.has(token)) {
      return res.status(403).json({
        error:
          'Chỉ tài khoản Quản lý (ql01) đã xác thực mới được phép truy cập công cụ hệ thống ở môi trường vận hành.',
      });
    }
    return next();
  });

  app.post('/api/sim/advance-time', (req, res) => {
    const minutes = Number(req.body.minutes ?? 16);
    const totalOffset = advanceDemoMinutes(minutes);
    sweepTimeRules(db);
    broadcast('time_advanced', { delta: minutes, totalOffset });
    res.json({ ok: true, demoOffsetMinutes: totalOffset, now: toSqlDateTime() });
  });

  app.post('/api/sim/fill-for-capacity-test', (_req, res) => {
    // Fill all remaining B1/B2 empty bays except 1 so walk-in capacity warning triggers cleanly!
    const empties = db
      .prepare(`SELECT MaODo FROM O_DO_XE WHERE TrangThaiODo = 'TRONG' AND ChoPhepCapPhat = 1 ORDER BY MaODo ASC`)
      .all() as Array<{ MaODo: string }>;
    const toFill = empties.slice(1);
    const nowStr = toSqlDateTime();
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const e of toFill) {
        db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'DANG_DO' WHERE MaODo = ?`).run(e.MaODo);
        db.prepare(`UPDATE THIET_BI SET TrangThaiThietBi = 'GO_HA', LanPhanHoiCuoi = ? WHERE MaODo = ? AND LoaiThietBi = 'GO_CHAN'`).run(
          nowStr,
          e.MaODo
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    broadcast('capacity_filled', { filledCount: toFill.length });
    res.json({ ok: true, filledCount: toFill.length });
  });

  app.post('/api/sim/reset', (_req, res) => {
    seedDemoData(db);
    broadcast('db_reset', {});
    res.json({ ok: true, now: toSqlDateTime() });
  });

  app.get('/api/sim/tables', (_req, res) => {
    sweepTimeRules(db);
    const summary = ALL_17_TABLES.map((name) => {
      const row = db.prepare(`SELECT COUNT(*) AS count FROM ${name}`).get() as { count: number };
      return { name, count: row.count };
    });
    res.json({ tableCount: summary.length, tables: summary });
  });

  app.get('/api/sim/tables/:tableName', (req, res) => {
    const name = String(req.params.tableName ?? '').toUpperCase();
    if (!(ALL_17_TABLES as readonly string[]).includes(name)) {
      return res.status(400).json({ error: 'Tên bảng không thuộc 17 bảng chuẩn ERD.' });
    }
    const rows = db.prepare(`SELECT * FROM ${name} LIMIT 100`).all();
    // Redact password hashes visually in inspector while preserving column presence
    const cleanRows = (rows as Array<Record<string, unknown>>).map((r) => {
      if ('MatKhauBam' in r && typeof r.MatKhauBam === 'string') {
        return { ...r, MatKhauBam: `${r.MatKhauBam.slice(0, 12)}… (SHA-256)` };
      }
      return r;
    });
    res.json({ table: name, count: cleanRows.length, rows: cleanRows });
  });

  // Serve built Vite SPA in production (or whenever dist/index.html is present)
  const __serverDir = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(__serverDir, '..', 'dist');
  const distIndex = path.join(distDir, 'index.html');
  if (fs.existsSync(distIndex)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  return { app, db };
}

// Start HTTP server when executed directly
const isMain = process.argv[1]?.endsWith('index.ts');
if (isMain) {
  const PORT = Number(process.env.PORT ?? 3001);
  const { app } = createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMARKING API + SSE listening on http://127.0.0.1:${PORT} (SQLite 17 ERD tables ready)`);
  });
}
