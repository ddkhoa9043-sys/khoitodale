-- ============================================================================
-- SMARKING — HỆ THỐNG QUẢN LÝ BÃI ĐỖ Ô TÔ THÔNG MINH TẠI TTTM
-- Relational Database Schema — Đủ 17 Bảng Chuẩn Theo ERD
-- Tương thích: SQLite (Node.js node:sqlite) & chuẩn ANSI SQL
-- ============================================================================
PRAGMA foreign_keys = ON;

-- 1. TAI_KHOAN (Tài khoản khách hàng)
CREATE TABLE IF NOT EXISTS TAI_KHOAN (
  MaTK            VARCHAR(20)  PRIMARY KEY,
  HoTen           VARCHAR(100) NOT NULL,
  SDT             VARCHAR(15)  NOT NULL UNIQUE,
  Email           VARCHAR(100) NULL,
  TrangThaiTK     VARCHAR(20)  NOT NULL DEFAULT 'HOAT_DONG',
  NgayTao         DATE         NOT NULL,
  MatKhauBam      VARCHAR(255) NOT NULL
);

-- 2. PHUONG_TIEN_DANG_KI (Phương tiện đã liên kết với tài khoản)
CREATE TABLE IF NOT EXISTS PHUONG_TIEN_DANG_KI (
  MaPhuongTien       VARCHAR(20) PRIMARY KEY,
  BienSoXe           VARCHAR(20) NOT NULL UNIQUE,
  SoGiayDangKiXe     VARCHAR(50) NOT NULL,
  TrangThaiPhuongTien VARCHAR(20) NOT NULL DEFAULT 'HOAT_DONG', -- 'MAC_DINH' | 'HOAT_DONG' | 'NGUNG_DUNG'
  MaTK               VARCHAR(20) NOT NULL,
  FOREIGN KEY (MaTK) REFERENCES TAI_KHOAN(MaTK)
);

-- 3. NHAN_VIEN (Nhân viên vận hành & Quản lý bãi xe)
CREATE TABLE IF NOT EXISTS NHAN_VIEN (
  MaNV              VARCHAR(20)  PRIMARY KEY,
  HoTen             VARCHAR(100) NOT NULL,
  VaiTro            VARCHAR(30)  NOT NULL, -- 'NHAN_VIEN' | 'QUAN_LY' | 'KY_THUAT'
  TenDangNhap       VARCHAR(50)  NOT NULL UNIQUE,
  MatKhauBam        VARCHAR(255) NOT NULL,
  TrangThaiNhanVien VARCHAR(20)  NOT NULL DEFAULT 'HOAT_DONG'
);

-- 4. O_DO_XE (Danh mục ô đỗ xe tầng hầm B1/B2)
CREATE TABLE IF NOT EXISTS O_DO_XE (
  MaODo            VARCHAR(20) PRIMARY KEY,
  Tang             VARCHAR(10) NOT NULL, -- 'B1' | 'B2'
  KhuVuc           VARCHAR(30) NOT NULL, -- 'Khu A' | 'Khu B' | 'Khu C' | 'Khu D'
  LoaiODo          VARCHAR(20) NOT NULL, -- 'TIEU_CHUAN' | 'GAN_THANG_MAY' | 'XE_DIEN_EV' | 'O_RONG'
  TrangThaiODo     VARCHAR(20) NOT NULL DEFAULT 'TRONG', -- 'TRONG' | 'GIU_CHO' | 'DANG_DO' | 'BAO_TRI'
  ChoPhepCapPhat   INTEGER     NOT NULL DEFAULT 1 -- BIT: 1 = Cho phép, 0 = Ngừng cấp phát
);

-- 5. THIET_BI (Cảm biến ô, Gờ chắn cơ giới, Barie, Camera LPR, Máy in vé, Kiosk)
CREATE TABLE IF NOT EXISTS THIET_BI (
  MaThietBi        VARCHAR(20)  PRIMARY KEY,
  LoaiThietBi      VARCHAR(30)  NOT NULL, -- 'CAM_BIEN_O' | 'GO_CHAN' | 'BARIE_VAO' | 'BARIE_RA' | 'CAMERA_LPR' | 'MAY_IN_QR' | 'KIOSK'
  TrangThaiThietBi VARCHAR(20)  NOT NULL DEFAULT 'HOAT_DONG', -- 'HOAT_DONG' | 'GO_NANG' | 'GO_HA' | 'KET_GIAY' | 'LOI_TIN_HIEU' | 'BAO_TRI'
  ViTriLapDat      VARCHAR(100) NOT NULL,
  LanPhanHoiCuoi   DATETIME     NULL,
  MaODo            VARCHAR(20)  NULL,
  FOREIGN KEY (MaODo) REFERENCES O_DO_XE(MaODo)
);

-- 6. DAT_CHO (Đặt chỗ trước trên ứng dụng/website)
CREATE TABLE IF NOT EXISTS DAT_CHO (
  MaDatCho            VARCHAR(20) PRIMARY KEY,
  GioDuKienDen        DATETIME    NOT NULL,
  ThoiDiemHetHan      DATETIME    NOT NULL,
  ThoiLuongDuKienGio  INTEGER     NULL DEFAULT 2,
  TrangThaiDatCho     VARCHAR(20) NOT NULL DEFAULT 'GIU_CHO', -- 'GIU_CHO' | 'DA_NHAN_O' | 'DA_HUY' | 'HET_HAN'
  ThoiDiemTao         DATETIME    NOT NULL,
  ThoiDiemHuy         DATETIME    NULL,
  MaTK                VARCHAR(20) NOT NULL,
  MaPhuongTien        VARCHAR(20) NOT NULL,
  MaODo               VARCHAR(20) NOT NULL,
  FOREIGN KEY (MaTK) REFERENCES TAI_KHOAN(MaTK),
  FOREIGN KEY (MaPhuongTien) REFERENCES PHUONG_TIEN_DANG_KI(MaPhuongTien),
  FOREIGN KEY (MaODo) REFERENCES O_DO_XE(MaODo)
);

-- 7. LUOT_GUI_XE (Lượt gửi xe thực tế — Parking Session)
CREATE TABLE IF NOT EXISTS LUOT_GUI_XE (
  MaLuotGui        VARCHAR(20) PRIMARY KEY,
  BienSoXeThucTe   VARCHAR(20) NOT NULL,
  LoaiKhach        VARCHAR(20) NOT NULL, -- 'DAT_TRUOC' | 'CO_TAI_KHOAN' | 'VANG_LAI'
  GioVao           DATETIME    NULL,
  GioRa            DATETIME    NULL,
  TrangThaiLuotGui VARCHAR(20) NOT NULL, -- 'CHO_VAO_O' | 'DANG_DO' | 'DA_THANH_TOAN' | 'HOAN_TAT' | 'DA_HUY_DOI_O'
  ThoiDiemTao      DATETIME    NOT NULL,
  MaTK             VARCHAR(20) NULL,
  MaPhuongTien     VARCHAR(20) NULL,
  MaODo            VARCHAR(20) NOT NULL,
  MaDatCho         VARCHAR(20) NULL UNIQUE,
  FOREIGN KEY (MaTK) REFERENCES TAI_KHOAN(MaTK),
  FOREIGN KEY (MaPhuongTien) REFERENCES PHUONG_TIEN_DANG_KI(MaPhuongTien),
  FOREIGN KEY (MaODo) REFERENCES O_DO_XE(MaODo),
  FOREIGN KEY (MaDatCho) REFERENCES DAT_CHO(MaDatCho)
);

-- 8. VE_QR (Vé QR phát hành cho khách vãng lai & cấp lại khi mất vé)
CREATE TABLE IF NOT EXISTS VE_QR (
  MaVeQR           VARCHAR(20)  PRIMARY KEY,
  MaQRBaoMat       VARCHAR(255) NOT NULL UNIQUE,
  ThoiDiemPhatHanh DATETIME     NOT NULL,
  ThoiDiemVoHieu   DATETIME     NULL,
  TrangThaiVe      VARCHAR(20)  NOT NULL DEFAULT 'HIEU_LUC', -- 'HIEU_LUC' | 'VO_HIEU' | 'HOAN_TAT'
  MaLuotGui        VARCHAR(20)  NOT NULL,
  MaThietBi        VARCHAR(20)  NULL,
  FOREIGN KEY (MaLuotGui) REFERENCES LUOT_GUI_XE(MaLuotGui),
  FOREIGN KEY (MaThietBi) REFERENCES THIET_BI(MaThietBi)
);

-- 9. LICH_SU_DOI_O (Lịch sử đổi ô: hủy MaLuotGuiCu, tạo MaLuotGuiMoi)
CREATE TABLE IF NOT EXISTS LICH_SU_DOI_O (
  MaLichSuDoi  VARCHAR(20)  PRIMARY KEY,
  LyDoDoi      VARCHAR(255) NOT NULL,
  ThoiDiemDoi  DATETIME     NOT NULL,
  MaNV         VARCHAR(20)  NOT NULL,
  MaLuotGuiCu  VARCHAR(20)  NOT NULL,
  MaLuotGuiMoi VARCHAR(20)  NOT NULL,
  FOREIGN KEY (MaNV) REFERENCES NHAN_VIEN(MaNV),
  FOREIGN KEY (MaLuotGuiCu) REFERENCES LUOT_GUI_XE(MaLuotGui),
  FOREIGN KEY (MaLuotGuiMoi) REFERENCES LUOT_GUI_XE(MaLuotGui)
);

-- 10. BIEU_PHI (Danh mục biểu phí TTTM)
CREATE TABLE IF NOT EXISTS BIEU_PHI (
  MaBieuPhi        VARCHAR(20)    PRIMARY KEY,
  TenBieuPhi       VARCHAR(100)   NOT NULL,
  ThoiDiemBatDau   DATETIME       NOT NULL,
  ThoiDiemKetThuc  DATETIME       NULL,
  PhiToiThieu      DECIMAL(12, 2) NOT NULL,
  PhiToiDaNgay     DECIMAL(12, 2) NOT NULL,
  TrangThaiBieuPhi VARCHAR(20)    NOT NULL DEFAULT 'DANG_AP_DUNG'
);

-- 11. QUY_TAC_TINH_PHI (Các bậc đơn giá thuộc biểu phí)
CREATE TABLE IF NOT EXISTS QUY_TAC_TINH_PHI (
  MaQuyTac  VARCHAR(20)    PRIMARY KEY,
  TuPhut    INTEGER        NOT NULL,
  DenPhut   INTEGER        NULL,
  DonGia    DECIMAL(12, 2) NOT NULL,
  CachTinh  VARCHAR(30)    NOT NULL, -- 'CO_DINH_KHOI' | 'THEO_GIO_LAM_TRON' | 'TRAN_NGAY'
  MaBieuPhi VARCHAR(20)    NOT NULL,
  FOREIGN KEY (MaBieuPhi) REFERENCES BIEU_PHI(MaBieuPhi)
);

-- 12. YEU_CAU_THANH_TOAN (Yêu cầu thanh toán có mã tham chiếu & thời hạn hiệu lực)
CREATE TABLE IF NOT EXISTS YEU_CAU_THANH_TOAN (
  MaYeuCau        VARCHAR(20)    PRIMARY KEY,
  SoTienYeuCau    DECIMAL(12, 2) NOT NULL,
  PhuongThuc      VARCHAR(30)    NOT NULL, -- 'VIETQR' | 'VI_DIEN_TU' | 'THE_NGAN_HANG' | 'TIEN_MAT'
  ThoiDiemTao     DATETIME       NOT NULL,
  ThoiDiemHetHan  DATETIME       NULL,
  TrangThaiYeuCau VARCHAR(20)    NOT NULL DEFAULT 'CHO_THANH_TOAN', -- 'CHO_THANH_TOAN' | 'THANH_CONG' | 'DA_HUY' | 'HET_HAN'
  MaLuotGui       VARCHAR(20)    NOT NULL,
  MaBieuPhi       VARCHAR(20)    NOT NULL,
  FOREIGN KEY (MaLuotGui) REFERENCES LUOT_GUI_XE(MaLuotGui),
  FOREIGN KEY (MaBieuPhi) REFERENCES BIEU_PHI(MaBieuPhi)
);

-- 13. GIAO_DICH_THANH_TOAN (Kết quả giao dịch đã xác nhận từ Ngân hàng / Kiosk / Thu ngân)
CREATE TABLE IF NOT EXISTS GIAO_DICH_THANH_TOAN (
  MaGiaoDich          VARCHAR(20)    PRIMARY KEY,
  MaThamChieuNganHang VARCHAR(100)   NULL UNIQUE,
  SoTien              DECIMAL(12, 2) NOT NULL,
  PhuongThucThanhToan VARCHAR(30)    NOT NULL, -- 'VIETQR_WEB' | 'VIETQR_KIOSK' | 'VI_DIEN_TU' | 'TIEN_MAT_QUAY' | 'TIEN_MAT_DU_PHONG'
  TrangThaiGiaoDich   VARCHAR(20)    NOT NULL, -- 'THANH_CONG' | 'THAT_BAI'
  ThoiDiemThanhToan   DATETIME       NULL,
  ThoiDiemTao         DATETIME       NOT NULL,
  MaLuotGui           VARCHAR(20)    NOT NULL,
  MaYeuCau            VARCHAR(20)    NULL,
  MaNV                VARCHAR(20)    NULL,
  FOREIGN KEY (MaLuotGui) REFERENCES LUOT_GUI_XE(MaLuotGui),
  FOREIGN KEY (MaYeuCau) REFERENCES YEU_CAU_THANH_TOAN(MaYeuCau),
  FOREIGN KEY (MaNV) REFERENCES NHAN_VIEN(MaNV)
);

-- 14. QUYEN_RA (Quyền ra bãi tự động Làn 1 có hiệu lực 15 phút sau thanh toán)
CREATE TABLE IF NOT EXISTS QUYEN_RA (
  MaQuyenRa      VARCHAR(20) PRIMARY KEY,
  ThoiDiemBatDau DATETIME    NOT NULL,
  ThoiDiemHetHan DATETIME    NOT NULL,
  TrangThaiQuyen VARCHAR(20) NOT NULL DEFAULT 'HIEU_LUC', -- 'HIEU_LUC' | 'DA_SU_DUNG' | 'HET_HAN'
  ThoiDiemSuDung DATETIME    NULL,
  MaLuotGui      VARCHAR(20) NOT NULL,
  FOREIGN KEY (MaLuotGui) REFERENCES LUOT_GUI_XE(MaLuotGui)
);

-- 15. SU_CO (Sự cố thiết bị, lệch cảm biến, yêu cầu hỗ trợ khách tại bãi)
CREATE TABLE IF NOT EXISTS SU_CO (
  MaSuCo           VARCHAR(20)  PRIMARY KEY,
  LoaiSuCo         VARCHAR(30)  NOT NULL, -- 'THIET_BI' | 'CAM_BIEN_LECH' | 'O_BI_CHIEM' | 'MAT_VE' | 'HO_TRO_KHACH'
  MoTaSuCo         VARCHAR(255) NOT NULL,
  TrangThaiSuCo    VARCHAR(20)  NOT NULL DEFAULT 'CHO_XAC_MINH', -- 'CHO_XAC_MINH' | 'DA_XAC_MINH' | 'DA_XU_LI'
  ThoiDiemPhatHien DATETIME     NOT NULL,
  ThoiDiemXuLi     DATETIME     NULL,
  MaNV             VARCHAR(20)  NULL,
  MaThietBi        VARCHAR(20)  NULL,
  MaODo            VARCHAR(20)  NULL,
  MaLuotGui        VARCHAR(20)  NULL,
  FOREIGN KEY (MaNV) REFERENCES NHAN_VIEN(MaNV),
  FOREIGN KEY (MaThietBi) REFERENCES THIET_BI(MaThietBi),
  FOREIGN KEY (MaODo) REFERENCES O_DO_XE(MaODo),
  FOREIGN KEY (MaLuotGui) REFERENCES LUOT_GUI_XE(MaLuotGui)
);

-- 16. BAO_TRI (Lệnh bảo trì thiết bị & đóng khu vực tạm thời)
CREATE TABLE IF NOT EXISTS BAO_TRI (
  MaBaoTri          VARCHAR(20)  PRIMARY KEY,
  LoaiBaoTri        VARCHAR(30)  NOT NULL, -- 'KHAN_CAP' | 'DINH_KY' | 'DONG_KHU_VUC'
  NoiDungBaoTri     VARCHAR(255) NOT NULL,
  ThoiDiemDuKien    DATETIME     NOT NULL,
  ThoiDiemBatDau    DATETIME     NULL,
  ThoiDiemHoanThanh DATETIME     NULL,
  TrangThaiBaoTri   VARCHAR(20)  NOT NULL DEFAULT 'DANG_MO', -- 'DANG_MO' | 'DANG_SUA' | 'CHO_KIEM_TRA' | 'HOAN_TAT'
  KetQuaBaoTri      VARCHAR(255) NULL,
  MaThietBi         VARCHAR(20)  NOT NULL,
  MaNV              VARCHAR(20)  NOT NULL,
  MaSuCo            VARCHAR(20)  NULL,
  FOREIGN KEY (MaThietBi) REFERENCES THIET_BI(MaThietBi),
  FOREIGN KEY (MaNV) REFERENCES NHAN_VIEN(MaNV),
  FOREIGN KEY (MaSuCo) REFERENCES SU_CO(MaSuCo)
);

-- 17. NHAT_KI_HE_THONG (Audit Log — Lưu vết toàn bộ thao tác quan trọng)
CREATE TABLE IF NOT EXISTS NHAT_KI_HE_THONG (
  MaNhatKi        VARCHAR(20)  PRIMARY KEY,
  LoaiSuKien      VARCHAR(50)  NOT NULL,
  HanhDong        VARCHAR(100) NOT NULL,
  DoiTuongTacDong VARCHAR(50)  NULL,
  MaDoiTuong      VARCHAR(20)  NULL,
  NoiDungChiTiet  VARCHAR(500) NULL,
  ThoiDiemGhiNhan DATETIME     NOT NULL,
  KetQuaThaoTac   VARCHAR(20)  NOT NULL DEFAULT 'THANH_CONG',
  LoaiTacNhan     VARCHAR(20)  NOT NULL, -- 'KHACH_HANG' | 'KHACH_VANG_LAI' | 'KIOSK' | 'NHAN_VIEN' | 'QUAN_LY' | 'HE_THONG'
  MaNV            VARCHAR(20)  NULL,
  MaTK            VARCHAR(20)  NULL,
  FOREIGN KEY (MaNV) REFERENCES NHAN_VIEN(MaNV),
  FOREIGN KEY (MaTK) REFERENCES TAI_KHOAN(MaTK)
);
