import type { DatabaseSync } from 'node:sqlite';
import { getNow, hashPassword, resetDatabaseFile, toSqlDate, toSqlDateTime } from './db.ts';

function minusMins(base: Date, mins: number): string {
  return toSqlDateTime(new Date(base.getTime() - mins * 60_000));
}

function plusMins(base: Date, mins: number): string {
  return toSqlDateTime(new Date(base.getTime() + mins * 60_000));
}

export type SlotSeedRow = [string, string, string, string, string, number];

export const EXTRA_16_SLOTS: SlotSeedRow[] = [
  // Tầng B1 (+8 ô → tổng 20 ô: Khu A 10 ô, Khu B 10 ô)
  ['B1-A07', 'B1', 'Khu A', 'GAN_THANG_MAY', 'TRONG', 1],
  ['B1-A08', 'B1', 'Khu A', 'TIEU_CHUAN', 'TRONG', 1],
  ['B1-A09', 'B1', 'Khu A', 'TIEU_CHUAN', 'TRONG', 1],
  ['B1-A10', 'B1', 'Khu A', 'O_RONG', 'TRONG', 1],
  ['B1-B07', 'B1', 'Khu B', 'XE_DIEN_EV', 'TRONG', 1],
  ['B1-B08', 'B1', 'Khu B', 'TIEU_CHUAN', 'TRONG', 1],
  ['B1-B09', 'B1', 'Khu B', 'O_RONG', 'TRONG', 1],
  ['B1-B10', 'B1', 'Khu B', 'TIEU_CHUAN', 'TRONG', 1],
  // Tầng B2 (+8 ô → tổng 20 ô: Khu A 8 ô, Khu B 4 ô, Khu C 4 ô, Khu D 4 ô)
  ['B2-A03', 'B2', 'Khu A', 'GAN_THANG_MAY', 'TRONG', 1],
  ['B2-A04', 'B2', 'Khu A', 'GAN_THANG_MAY', 'TRONG', 1],
  ['B2-A05', 'B2', 'Khu A', 'O_RONG', 'TRONG', 1],
  ['B2-A06', 'B2', 'Khu A', 'TIEU_CHUAN', 'TRONG', 1],
  ['B2-B01', 'B2', 'Khu B', 'XE_DIEN_EV', 'TRONG', 1],
  ['B2-B02', 'B2', 'Khu B', 'XE_DIEN_EV', 'TRONG', 1],
  ['B2-B03', 'B2', 'Khu B', 'TIEU_CHUAN', 'TRONG', 1],
  ['B2-B04', 'B2', 'Khu B', 'O_RONG', 'TRONG', 1],
];

const LEGACY_REPLACED_B2_SLOTS = ['B2-C05', 'B2-C06', 'B2-C07', 'B2-C08'] as const;

/**
 * Mở rộng bãi đỗ từ 24 ô lên đủ 40 ô (20 ô B1 + 20 ô B2) bằng INSERT OR IGNORE.
 * Đồng thời chuẩn hóa mượt 4 ô B2-C05..C08 (nếu chưa có dữ liệu tham chiếu) sang Khu B (B2-B01..B04)
 * để Tầng B2 hiển thị liền mạch Khu A → Khu B → Khu C → Khu D.
 * Idempotent 100% và không chạm bất kỳ tài khoản/lượt gửi/đặt chỗ hiện có nào.
 */
export function ensureExpanded40Slots(db: DatabaseSync): number {
  const pingTime = minusMins(getNow(), 1);
  let insertedSlots = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    // Gỡ an toàn các ô B2-C05..C08 cũ nếu còn trống và không có khóa ngoại tham chiếu
    for (const oldId of LEGACY_REPLACED_B2_SLOTS) {
      const slot = db
        .prepare(`SELECT TrangThaiODo FROM O_DO_XE WHERE MaODo = ?`)
        .get(oldId) as { TrangThaiODo: string } | undefined;
      if (!slot || slot.TrangThaiODo !== 'TRONG') continue;
      const refs = db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM DAT_CHO WHERE MaODo = ?) +
             (SELECT COUNT(*) FROM LUOT_GUI_XE WHERE MaODo = ?) +
             (SELECT COUNT(*) FROM SU_CO WHERE MaODo = ?) +
             (SELECT COUNT(*) FROM BAO_TRI WHERE MaThietBi IN (SELECT MaThietBi FROM THIET_BI WHERE MaODo = ?)) AS total`
        )
        .get(oldId, oldId, oldId, oldId) as { total: number };
      if (refs.total === 0) {
        db.prepare(`DELETE FROM THIET_BI WHERE MaODo = ?`).run(oldId);
        db.prepare(`DELETE FROM O_DO_XE WHERE MaODo = ?`).run(oldId);
      }
    }

    const insertSlot = db.prepare(
      `INSERT OR IGNORE INTO O_DO_XE (MaODo, Tang, KhuVuc, LoaiODo, TrangThaiODo, ChoPhepCapPhat)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertDev = db.prepare(
      `INSERT OR IGNORE INTO THIET_BI (MaThietBi, LoaiThietBi, TrangThaiThietBi, ViTriLapDat, LanPhanHoiCuoi, MaODo)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    for (const [maO, tang, khu, loai, trangThai, capPhat] of EXTRA_16_SLOTS) {
      const result = insertSlot.run(maO, tang, khu, loai, trangThai, capPhat);
      insertedSlots += Number(result.changes ?? 0);
      const short = maO.replace('-', '');
      insertDev.run(`TB-GC-${short}`, 'GO_CHAN', 'GO_NANG', `Ô ${maO} · Tầng ${tang}`, pingTime, maO);
      insertDev.run(`TB-CB-${short}`, 'CAM_BIEN_O', 'HOAT_DONG', `Ô ${maO} · Tầng ${tang}`, pingTime, maO);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return insertedSlots;
}

export function seedDemoData(db: DatabaseSync): void {
  resetDatabaseFile(db);

  const now = getNow();
  const today = toSqlDate(now);

  // 1. TAI_KHOAN (Khách hàng đã đăng ký)
  const insertAcc = db.prepare(
    `INSERT INTO TAI_KHOAN (MaTK, HoTen, SDT, Email, TrangThaiTK, NgayTao, MatKhauBam)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertAcc.run('TK-001', 'Nguyễn Minh Tuấn', '0908412889', 'minhtuan@gmail.com', 'HOAT_DONG', today, hashPassword('Smarking@2026'));
  insertAcc.run('TK-002', 'Lê Hoàng Anh', '0912345678', 'hoanganh@gmail.com', 'HOAT_DONG', today, hashPassword('Smarking@2026'));
  insertAcc.run('TK-003', 'Phạm Thảo Vy', '0987654321', null, 'HOAT_DONG', today, hashPassword('Smarking@2026'));

  // 2. PHUONG_TIEN_DANG_KI
  const insertVeh = db.prepare(
    `INSERT INTO PHUONG_TIEN_DANG_KI (MaPhuongTien, BienSoXe, SoGiayDangKiXe, TrangThaiPhuongTien, MaTK)
     VALUES (?, ?, ?, ?, ?)`
  );
  insertVeh.run('PT-001', '51G-889.24', '04829104', 'MAC_DINH', 'TK-001');
  insertVeh.run('PT-002', '51H-402.18', '09184722', 'HOAT_DONG', 'TK-001');
  insertVeh.run('PT-003', '59A-218.45', '07319055', 'MAC_DINH', 'TK-002');
  insertVeh.run('PT-004', '51F-118.04', '06441920', 'MAC_DINH', 'TK-003');

  // 3. NHAN_VIEN
  const insertStaff = db.prepare(
    `INSERT INTO NHAN_VIEN (MaNV, HoTen, VaiTro, TenDangNhap, MatKhauBam, TrangThaiNhanVien)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertStaff.run('NV02', 'Trần Minh Khôi', 'NHAN_VIEN', 'nv02', hashPassword('123456'), 'HOAT_DONG');
  insertStaff.run('NV04', 'Đặng Văn Tâm', 'KY_THUAT', 'nv04', hashPassword('123456'), 'HOAT_DONG');
  insertStaff.run('NV05', 'Nguyễn Quốc Bảo', 'KY_THUAT', 'nv05', hashPassword('123456'), 'HOAT_DONG');
  insertStaff.run('QL01', 'Võ Bảo Ngọc', 'QUAN_LY', 'ql01', hashPassword('123456'), 'HOAT_DONG');

  // 4. O_DO_XE — 40 ô đỗ thật (20 ô Tầng B1 + 20 ô Tầng B2) tính KPI động 100%
  const slots: SlotSeedRow[] = [
    // Tầng B1 — Khu A (6 ô gốc + 4 ô mở rộng = 10 ô)
    ['B1-A01', 'B1', 'Khu A', 'GAN_THANG_MAY', 'DANG_DO', 1], // Xe 51F-118.04 đã thanh toán, sẵn sàng test Làn 1 Tự động!
    ['B1-A02', 'B1', 'Khu A', 'GAN_THANG_MAY', 'TRONG', 1],
    ['B1-A03', 'B1', 'Khu A', 'GAN_THANG_MAY', 'TRONG', 1],
    ['B1-A04', 'B1', 'Khu A', 'GAN_THANG_MAY', 'TRONG', 1],   // Sẵn sàng để Minh Tuấn (51G-889.24) đặt chỗ ngay!
    ['B1-A05', 'B1', 'Khu A', 'TIEU_CHUAN', 'GIU_CHO', 1],    // Lịch đặt trước của 59A-218.45 (TK-002)
    ['B1-A06', 'B1', 'Khu A', 'TIEU_CHUAN', 'BAO_TRI', 0],    // Đang bảo trì gờ chắn
    // Tầng B1 — Khu B (6 ô gốc + 4 ô mở rộng = 10 ô)
    ['B1-B01', 'B1', 'Khu B', 'O_RONG', 'TRONG', 1],
    ['B1-B02', 'B1', 'Khu B', 'TIEU_CHUAN', 'DANG_DO', 1],    // Xe 51G-441.20
    ['B1-B03', 'B1', 'Khu B', 'TIEU_CHUAN', 'GIU_CHO', 1],    // Xe 51A-904.12 qua cổng 12p chưa vào ô (cảnh báo >10p!)
    ['B1-B04', 'B1', 'Khu B', 'XE_DIEN_EV', 'TRONG', 1],
    ['B1-B05', 'B1', 'Khu B', 'XE_DIEN_EV', 'TRONG', 1],
    ['B1-B06', 'B1', 'Khu B', 'O_RONG', 'TRONG', 1],
    // Tầng B2 — Khu A (4 ô gốc + 4 ô mở rộng = 8 ô)
    ['B2-A07', 'B2', 'Khu A', 'O_RONG', 'DANG_DO', 1],        // Xe 51F-552.10 (dùng test trùng biển số cổng vào!)
    ['B2-A08', 'B2', 'Khu A', 'O_RONG', 'DANG_DO', 1],        // Xe thứ 2 của Minh Tuấn: 51H-402.18 (02:18 · 45.000đ)
    ['B2-A09', 'B2', 'Khu A', 'TIEU_CHUAN', 'TRONG', 1],
    ['B2-A10', 'B2', 'Khu A', 'TIEU_CHUAN', 'TRONG', 1],
    // Tầng B2 — Khu C (4 ô gốc + 4 ô mở rộng = 8 ô)
    ['B2-C09', 'B2', 'Khu C', 'TIEU_CHUAN', 'TRONG', 1],
    ['B2-C10', 'B2', 'Khu C', 'XE_DIEN_EV', 'TRONG', 1],
    ['B2-C11', 'B2', 'Khu C', 'TIEU_CHUAN', 'DANG_DO', 1],    // Xe 51D-638.90 quá hạn quyền ra 15p (+15.000đ Làn 2!)
    ['B2-C12', 'B2', 'Khu C', 'TIEU_CHUAN', 'DANG_DO', 1],    // Khách vãng lai 51K-704.77 (51K-***77 · PS-20261128-0198)
    // Tầng B2 — Khu D (4 ô tạm đóng bảo trì định kỳ cho QL-03!)
    ['B2-D01', 'B2', 'Khu D', 'TIEU_CHUAN', 'BAO_TRI', 0],
    ['B2-D02', 'B2', 'Khu D', 'TIEU_CHUAN', 'BAO_TRI', 0],
    ['B2-D03', 'B2', 'Khu D', 'TIEU_CHUAN', 'BAO_TRI', 0],
    ['B2-D04', 'B2', 'Khu D', 'XE_DIEN_EV', 'BAO_TRI', 0],
    // 16 ô mở rộng chuẩn (B1-A07..A10, B1-B07..B10, B2-A03..A06, B2-C05..C08)
    ...EXTRA_16_SLOTS,
  ];

  const insertSlot = db.prepare(
    `INSERT INTO O_DO_XE (MaODo, Tang, KhuVuc, LoaiODo, TrangThaiODo, ChoPhepCapPhat)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertDev = db.prepare(
    `INSERT INTO THIET_BI (MaThietBi, LoaiThietBi, TrangThaiThietBi, ViTriLapDat, LanPhanHoiCuoi, MaODo)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  for (const [maO, tang, khu, loai, trangThai, capPhat] of slots) {
    insertSlot.run(maO, tang, khu, loai, trangThai, capPhat);
    const short = maO.replace('-', '');
    // Gờ chắn: đang đỗ hoặc chờ xe vào thì Gờ Hạ; trống / giữ chỗ đặt trước thì Gờ Nâng; bảo trì thì BAO_TRI
    const goState =
      trangThai === 'BAO_TRI'
        ? 'BAO_TRI'
        : trangThai === 'DANG_DO' || maO === 'B1-B03'
          ? 'GO_HA'
          : 'GO_NANG';
    const cbState = trangThai === 'BAO_TRI' ? 'BAO_TRI' : 'HOAT_DONG';
    insertDev.run(`TB-GC-${short}`, 'GO_CHAN', goState, `Ô ${maO} · Tầng ${tang}`, minusMins(now, 1), maO);
    insertDev.run(`TB-CB-${short}`, 'CAM_BIEN_O', cbState, `Ô ${maO} · Tầng ${tang}`, minusMins(now, 1), maO);
  }

  // Thiết bị cổng, camera, máy in & Kiosk
  const gateDevices: Array<[string, string, string, string, string]> = [
    ['TB-BR-01', 'BARIE_VAO', 'HOAT_DONG', 'Cổng vào Làn 1 · Tầng B1', minusMins(now, 0)],
    ['TB-CB-01', 'CAM_BIEN_O', 'HOAT_DONG', 'Vòng từ Cổng vào Làn 1', minusMins(now, 0)],
    ['TB-CAM-IN01', 'CAMERA_LPR', 'HOAT_DONG', 'Camera LPR Cổng vào Làn 1', minusMins(now, 0)],
    ['TB-PR-01', 'MAY_IN_QR', 'KET_GIAY', 'Máy in vé chính · Cổng vào Làn 1', minusMins(now, 12)],
    ['TB-PR-02', 'MAY_IN_QR', 'HOAT_DONG', 'Máy in vé dự phòng · Cổng vào Làn 1', minusMins(now, 0)],
    ['TB-CAM-OUT01', 'CAMERA_LPR', 'HOAT_DONG', 'Camera LPR Cổng ra Làn 1', minusMins(now, 0)],
    ['TB-BR-OUT01', 'BARIE_RA', 'HOAT_DONG', 'Barie Cổng ra Làn 1 (Tự động)', minusMins(now, 0)],
    ['TB-BR-OUT02', 'BARIE_RA', 'HOAT_DONG', 'Barie Cổng ra Làn 2 (Thu ngân)', minusMins(now, 0)],
    ['TB-KS-B101', 'KIOSK', 'HOAT_DONG', 'Kiosk #01 · Sảnh thang máy Tầng B1', minusMins(now, 0)],
    ['TB-KS-B202', 'KIOSK', 'HOAT_DONG', 'Kiosk #02 · Sảnh thang máy Tầng B2', minusMins(now, 0)],
  ];
  for (const [id, loai, st, pos, ping] of gateDevices) {
    insertDev.run(id, loai, st, pos, ping, null);
  }

  // 5. BIEU_PHI & QUY_TAC_TINH_PHI
  db.prepare(
    `INSERT INTO BIEU_PHI (MaBieuPhi, TenBieuPhi, ThoiDiemBatDau, ThoiDiemKetThuc, PhiToiThieu, PhiToiDaNgay, TrangThaiBieuPhi)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run('BP-TTTM-2026', 'Biểu phí TTTM 2026 (Ô tô 4–7 chỗ)', '2026-01-01 00:00:00', null, 30000, 180000, 'DANG_AP_DUNG');

  const insertRule = db.prepare(
    `INSERT INTO QUY_TAC_TINH_PHI (MaQuyTac, TuPhut, DenPhut, DonGia, CachTinh, MaBieuPhi)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertRule.run('QT-01', 0, 120, 30000, 'CO_DINH_KHOI', 'BP-TTTM-2026');
  insertRule.run('QT-02', 121, 1440, 15000, 'THEO_GIO_LAM_TRON', 'BP-TTTM-2026');
  insertRule.run('QT-03', 481, 1440, 180000, 'TRAN_NGAY', 'BP-TTTM-2026');

  // 6. DAT_CHO (Lịch đặt trước mẫu: 59A-218.45 đang giữ B1-A05 + 1 lịch cũ đã hủy quá hạn của Minh Tuấn cho tab Lịch sử)
  const insertRes = db.prepare(
    `INSERT INTO DAT_CHO (MaDatCho, GioDuKienDen, ThoiDiemHetHan, ThoiLuongDuKienGio, TrangThaiDatCho, ThoiDiemTao, ThoiDiemHuy, MaTK, MaPhuongTien, MaODo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertRes.run('DC-20261128-091', plusMins(now, 5), plusMins(now, 20), 2, 'GIU_CHO', minusMins(now, 10), null, 'TK-002', 'PT-003', 'B1-A05');
  insertRes.run('DC-20261122-041', minusMins(now, 8640), minusMins(now, 8625), 2, 'HET_HAN', minusMins(now, 8670), minusMins(now, 8625), 'TK-001', 'PT-001', 'B1-A02');

  // 7. LUOT_GUI_XE (Các lượt đang hoạt động + lịch sử đã hoàn tất)
  const insertSess = db.prepare(
    `INSERT INTO LUOT_GUI_XE (MaLuotGui, BienSoXeThucTe, LoaiKhach, GioVao, GioRa, TrangThaiLuotGui, ThoiDiemTao, MaTK, MaPhuongTien, MaODo, MaDatCho)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  // Lượt 1: Minh Tuấn xe thứ 2 (51H-402.18) đang đỗ tại B2-A08 — vào 138 phút trước (02:18 · 45.000 đ)
  insertSess.run('PS-20261128-0139', '51H-402.18', 'CO_TAI_KHOAN', minusMins(now, 138), null, 'DANG_DO', minusMins(now, 138), 'TK-001', 'PT-002', 'B2-A08', null);

  // Lượt 2: Khách vãng lai (51K-704.77 -> 51K-***77) đang đỗ tại B2-C12 — vào 92 phút trước (01g 32p · 30.000 đ)
  insertSess.run('PS-20261128-0198', '51K-704.77', 'VANG_LAI', minusMins(now, 92), null, 'DANG_DO', minusMins(now, 92), null, null, 'B2-C12', null);

  // Lượt 3: Xe đã thanh toán đủ & còn quyền ra 15p (51F-118.04 tại B1-A01 — test Làn 1 Tự động!)
  insertSess.run('PS-20261128-0142', '51F-118.04', 'CO_TAI_KHOAN', minusMins(now, 140), null, 'DA_THANH_TOAN', minusMins(now, 140), 'TK-003', 'PT-004', 'B1-A01', null);

  // Lượt 4: Xe quá hạn quyền ra 15p (+18p -> tổng 168p = 45.000đ, đã trả 30.000đ, cần thu thêm 15.000đ ở Làn 2!)
  insertSess.run('PS-20261128-0115', '51D-638.90', 'VANG_LAI', minusMins(now, 168), null, 'DA_THANH_TOAN', minusMins(now, 168), null, null, 'B2-C11', null);

  // Lượt 5: Xe đang đỗ để test cảnh báo trùng biển số tại Cổng vào (51F-552.10 tại B2-A07)
  insertSess.run('PS-20261128-0164', '51F-552.10', 'VANG_LAI', minusMins(now, 205), null, 'DANG_DO', minusMins(now, 205), null, null, 'B2-A07', null);

  // Lượt 6: Xe 51G-441.20 đang đỗ bình thường tại B1-B02
  insertSess.run('PS-20261128-0177', '51G-441.20', 'VANG_LAI', minusMins(now, 65), null, 'DANG_DO', minusMins(now, 65), null, null, 'B1-B02', null);

  // Lượt 7: Xe 51A-904.12 qua cổng 12 phút trước nhưng chưa có cảm biến xác nhận vào ô (test FR-26 quá 10p!)
  insertSess.run('PS-20261128-0201', '51A-904.12', 'VANG_LAI', minusMins(now, 12), null, 'CHO_VAO_O', minusMins(now, 12), null, null, 'B1-B03', null);

  // 2 Lượt lịch sử đã hoàn tất của Minh Tuấn (hiển thị trên tab Lịch sử M09D + doanh thu ca QL04)
  insertSess.run('PS-20261126-0088', '51H-402.18', 'CO_TAI_KHOAN', minusMins(now, 2880), minusMins(now, 2775), 'HOAN_TAT', minusMins(now, 2880), 'TK-001', 'PT-002', 'B1-B06', null);
  insertSess.run('PS-20261125-0054', '51G-889.24', 'CO_TAI_KHOAN', minusMins(now, 4320), minusMins(now, 4130), 'HOAN_TAT', minusMins(now, 4320), 'TK-001', 'PT-001', 'B1-A02', null);

  // 8. VE_QR cho các lượt vãng lai
  const insertQr = db.prepare(
    `INSERT INTO VE_QR (MaVeQR, MaQRBaoMat, ThoiDiemPhatHanh, ThoiDiemVoHieu, TrangThaiVe, MaLuotGui, MaThietBi)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertQr.run('QR-20261128-0198-V1', 'SMK-SEC-0198-A9F2', minusMins(now, 92), null, 'HIEU_LUC', 'PS-20261128-0198', 'TB-PR-02');
  insertQr.run('QR-20261128-0115-V1', 'SMK-SEC-0115-B4D1', minusMins(now, 168), null, 'HIEU_LUC', 'PS-20261128-0115', 'TB-PR-01');
  insertQr.run('QR-20261128-0164-V1', 'SMK-SEC-0164-C7E9', minusMins(now, 205), null, 'HIEU_LUC', 'PS-20261128-0164', 'TB-PR-01');
  insertQr.run('QR-20261128-0201-V1', 'SMK-SEC-0201-D2A8', minusMins(now, 12), null, 'HIEU_LUC', 'PS-20261128-0201', 'TB-PR-02');

  // 9. YEU_CAU_THANH_TOAN, GIAO_DICH_THANH_TOAN & QUYEN_RA mẫu
  const insertReq = db.prepare(
    `INSERT INTO YEU_CAU_THANH_TOAN (MaYeuCau, SoTienYeuCau, PhuongThuc, ThoiDiemTao, ThoiDiemHetHan, TrangThaiYeuCau, MaLuotGui, MaBieuPhi)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertTx = db.prepare(
    `INSERT INTO GIAO_DICH_THANH_TOAN (MaGiaoDich, MaThamChieuNganHang, SoTien, PhuongThucThanhToan, TrangThaiGiaoDich, ThoiDiemThanhToan, ThoiDiemTao, MaLuotGui, MaYeuCau, MaNV)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertExit = db.prepare(
    `INSERT INTO QUYEN_RA (MaQuyenRa, ThoiDiemBatDau, ThoiDiemHetHan, TrangThaiQuyen, ThoiDiemSuDung, MaLuotGui)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  // Giao dịch thành công cho 51F-118.04 (còn 13 phút quyền ra Làn 1!)
  insertReq.run('YC-20261128-1042', 45000, 'VIETQR', minusMins(now, 3), plusMins(now, 2), 'THANH_CONG', 'PS-20261128-0142', 'BP-TTTM-2026');
  insertTx.run('GD-20261128-8812', 'VCB-992841012', 45000, 'VIETQR_WEB', 'THANH_CONG', minusMins(now, 2), minusMins(now, 2), 'PS-20261128-0142', 'YC-20261128-1042', null);
  insertExit.run('QR-EX-8812', minusMins(now, 2), plusMins(now, 13), 'HIEU_LUC', null, 'PS-20261128-0142');

  // Giao dịch lần 1 cho 51D-638.90 (trả 30.000đ cách đây 33 phút -> Quyền ra hết hạn cách đây 18 phút -> quá giờ Làn 2!)
  insertReq.run('YC-20261128-0991', 30000, 'VIETQR', minusMins(now, 34), minusMins(now, 29), 'THANH_CONG', 'PS-20261128-0115', 'BP-TTTM-2026');
  insertTx.run('GD-20261128-8750', 'VCB-992830115', 30000, 'VIETQR_KIOSK', 'THANH_CONG', minusMins(now, 33), minusMins(now, 33), 'PS-20261128-0115', 'YC-20261128-0991', null);
  insertExit.run('QR-EX-8750', minusMins(now, 33), minusMins(now, 18), 'HET_HAN', null, 'PS-20261128-0115');

  // Giao dịch lịch sử của Minh Tuấn
  insertTx.run('GD-20261126-7410', 'MB-884120088', 30000, 'VIETQR_KIOSK', 'THANH_CONG', minusMins(now, 2780), minusMins(now, 2780), 'PS-20261126-0088', null, null);
  insertTx.run('GD-20261125-7102', 'VCB-881092054', 60000, 'VIETQR_WEB', 'THANH_CONG', minusMins(now, 4135), minusMins(now, 4135), 'PS-20261125-0054', null, null);

  // 10. SU_CO (Tuân thủ NFR-23: chỉ mô tả trạng thái bất thường ghi nhận, không tự kết luận nguyên nhân!)
  const insertInc = db.prepare(
    `INSERT INTO SU_CO (MaSuCo, LoaiSuCo, MoTaSuCo, TrangThaiSuCo, ThoiDiemPhatHien, ThoiDiemXuLi, MaNV, MaThietBi, MaODo, MaLuotGui)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertInc.run(
    'SC-20261128-041',
    'THIET_BI',
    'Ghi nhận bất thường: Máy in vé chính TB-PR-01 không phản hồi lệnh in tại Cổng vào Làn 1; đã tự động chuyển sang máy in dự phòng TB-PR-02.',
    'CHO_XAC_MINH',
    minusMins(now, 12),
    null,
    null,
    'TB-PR-01',
    null,
    null
  );
  insertInc.run(
    'SC-20261128-042',
    'CAM_BIEN_LECH',
    'Ghi nhận bất thường: Cảm biến tại ô B1-A06 báo trạng thái bất ổn định khi gờ chắn đang khóa bảo trì. Chưa kết luận nguyên nhân — cần kiểm tra trực tiếp.',
    'CHO_XAC_MINH',
    minusMins(now, 6),
    null,
    null,
    'TB-CB-B1A06',
    'B1-A06',
    null
  );

  // 11. BAO_TRI (Lệnh đóng Khu D Tầng B2 + khắc phục máy in TB-PR-01)
  const insertMaint = db.prepare(
    `INSERT INTO BAO_TRI (MaBaoTri, LoaiBaoTri, NoiDungBaoTri, ThoiDiemDuKien, ThoiDiemBatDau, ThoiDiemHoanThanh, TrangThaiBaoTri, KetQuaBaoTri, MaThietBi, MaNV, MaSuCo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertMaint.run(
    'BT-041',
    'KHAN_CAP',
    'Kiểm tra và khắc phục lỗi kẹt giấy máy in vé chính Cổng vào Làn 1',
    plusMins(now, 30),
    minusMins(now, 10),
    null,
    'DANG_SUA',
    null,
    'TB-PR-01',
    'NV04',
    'SC-20261128-041'
  );
  insertMaint.run(
    'BT-039',
    'DONG_KHU_VUC',
    'Tạm đóng Khu D Tầng B2 (4 ô B2-D01 → B2-D04) bảo dưỡng định kỳ đèn & cảm biến trần',
    plusMins(now, 45),
    minusMins(now, 120),
    null,
    'CHO_KIEM_TRA',
    null,
    'TB-CB-B2D01',
    'NV05',
    null
  );

  // 12. NHAT_KI_HE_THONG (Audit log ban đầu)
  const insertLog = db.prepare(
    `INSERT INTO NHAT_KI_HE_THONG (MaNhatKi, LoaiSuKien, HanhDong, DoiTuongTacDong, MaDoiTuong, NoiDungChiTiet, ThoiDiemGhiNhan, KetQuaThaoTac, LoaiTacNhan, MaNV, MaTK)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertLog.run('NK-0001', 'BAO_TRI', 'Tạm đóng khu vực bảo trì', 'O_DO_XE', 'B2-D01', 'Tạm đóng 4 ô Khu D Tầng B2 (Lệnh BT-039) — ngừng cấp phát mới.', minusMins(now, 120), 'THANH_CONG', 'QUAN_LY', 'QL01', null);
  insertLog.run('NK-0002', 'SU_CO', 'Chuyển máy in vé dự phòng', 'THIET_BI', 'TB-PR-01', 'TB-PR-01 không phản hồi; tự động chuyển lệnh in vé QR sang TB-PR-02.', minusMins(now, 12), 'THANH_CONG', 'HE_THONG', null, null);
  insertLog.run('NK-0003', 'THANH_TOAN', 'Xác nhận thanh toán & cấp quyền ra', 'LUOT_GUI_XE', 'PS-20261128-0142', 'Thanh toán VietQR 45.000 đ (GD-20261128-8812) · Cấp quyền ra QR-EX-8812 (15 phút).', minusMins(now, 2), 'THANH_CONG', 'KHACH_HANG', null, 'TK-003');
}
