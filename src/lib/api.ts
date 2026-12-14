export async function apiRequest<T = any>(
  url: string,
  options?: { method?: string; body?: unknown; headers?: Record<string, string> }
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers ?? {}),
  };
  if (typeof window !== 'undefined' && url.startsWith('/api/sim')) {
    const token = localStorage.getItem('smarking_admin_token');
    if (token) headers['x-smarking-admin-token'] = token;
  }
  const res = await fetch(url, {
    method: options?.method ?? (options?.body ? 'POST' : 'GET'),
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Lỗi máy chủ (${res.status})`);
  }
  return data as T;
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} đ`;
}

export function formatTimeHm(sqlDateTime: string | null | undefined): string {
  if (!sqlDateTime) return '--:--';
  const parts = sqlDateTime.split(' ');
  const time = parts[1] ?? parts[0];
  return time.slice(0, 5);
}

export function formatDateTimeVi(sqlDateTime: string | null | undefined): string {
  if (!sqlDateTime) return '--';
  const [datePart, timePart] = sqlDateTime.split(' ');
  if (!datePart || !timePart) return sqlDateTime;
  const [y, m, d] = datePart.split('-');
  return `${timePart.slice(0, 5)} · ${d}/${m}/${y}`;
}

export function formatCountdownSec(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatDurationHms(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function computeElapsedSec(
  startSql: string | null | undefined,
  serverNowSql: string | null | undefined,
  fallbackMinutes: number,
  tickSec: number
): number {
  if (startSql && serverNowSql) {
    const startMs = new Date(startSql.includes('T') ? startSql : startSql.replace(' ', 'T')).getTime();
    const nowMs = new Date(
      serverNowSql.includes('T') ? serverNowSql : serverNowSql.replace(' ', 'T')
    ).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(nowMs)) {
      return Math.max(0, Math.floor((nowMs - startMs) / 1000) + tickSec);
    }
  }
  return Math.max(0, Math.round(fallbackMinutes * 60) + tickSec);
}

export function slotTypeLabel(loai: string): string {
  switch (loai) {
    case 'GAN_THANG_MAY':
      return 'Gần thang máy';
    case 'XE_DIEN_EV':
      return 'Xe điện EV';
    case 'O_RONG':
      return 'Ô rộng (SUV)';
    default:
      return 'Tiêu chuẩn';
  }
}

export function guestTypeLabel(loai: string): string {
  switch (loai) {
    case 'DAT_TRUOC':
      return 'Đặt trước';
    case 'CO_TAI_KHOAN':
      return 'Có tài khoản';
    default:
      return 'Vãng lai (Vé QR)';
  }
}

/** Nhãn tiếng Việt cho mọi mã trạng thái thô từ CSDL. Không để lộ mã gốc ra giao diện. */
const VI_LABELS: Record<string, string> = {
  // Thiết bị / ô đỗ / gờ chắn
  HOAT_DONG: 'Hoạt động',
  KET_GIAY: 'Kẹt giấy',
  LOI_TIN_HIEU: 'Lỗi tín hiệu',
  BAO_TRI: 'Đang bảo trì',
  NGUNG_HOAT_DONG: 'Ngừng hoạt động',
  GO_NANG: 'Gờ nâng',
  GO_HA: 'Gờ hạ',
  TRONG: 'Trống',
  GIU_CHO: 'Giữ chỗ',
  DANG_DO: 'Đang đỗ',
  // Lượt gửi & đặt chỗ
  CHO_VAO_O: 'Chờ vào ô',
  DA_THANH_TOAN: 'Đã thanh toán',
  CHUA_THANH_TOAN: 'Chưa thanh toán',
  HOAN_TAT: 'Hoàn tất',
  DA_NHAN_O: 'Đã nhận ô',
  DA_HUY: 'Đã hủy',
  HET_HAN: 'Hết hạn',
  HIEU_LUC: 'Còn hiệu lực',
  DAT_CHO: 'Đặt chỗ',
  DAT_TRUOC: 'Đặt trước',
  CO_TAI_KHOAN: 'Có tài khoản',
  LUOT_GUI: 'Lượt gửi',
  LUOT_GUI_XE: 'Lượt gửi xe',
  // Sự kiện & kết quả nhật ký
  CAM_BIEN: 'Cảm biến',
  THANH_TOAN: 'Thanh toán',
  TAI_KHOAN: 'Tài khoản',
  THIET_BI: 'Thiết bị',
  BIEU_PHI: 'Biểu phí',
  THANH_CONG: 'Thành công',
  THAT_BAI: 'Thất bại',
  CANH_BAO: 'Cảnh báo',
  NHAP_BU: 'Nhập bù',
  // Sự cố / bảo trì / hỗ trợ
  DA_XU_LI: 'Đã xử lý',
  DANG_XU_LI: 'Đang xử lý',
  CHUA_XU_LI: 'Chưa xử lý',
  DA_XAC_MINH: 'Đã xác minh',
  CHO_XAC_MINH: 'Chờ xác minh',
  MO: 'Đang mở',
  DONG: 'Đã đóng',
  DUPLICATE_ACTIVE: 'Trùng biển số',
  MAT_VE: 'Mất vé',
  CAP_LAI_VE: 'Cấp lại vé',
  DOI_O: 'Đổi ô đỗ',
  SU_CO: 'Sự cố',
  // Khách / vai trò
  KHACH_HANG: 'Khách hàng',
  KHACH_VANG_LAI: 'Khách vãng lai',
  VANG_LAI: 'Vãng lai',
  NHAN_VIEN: 'Nhân viên',
  QUAN_LY: 'Quản lý',
  HE_THONG: 'Hệ thống',
  // Kênh thanh toán
  TIEN_MAT_QUAY: 'Tiền mặt tại quầy',
  TIEN_MAT_DU_PHONG: 'Tiền mặt dự phòng',
  VI_DIEN_TU: 'Ví điện tử',
  THE_NGAN_HANG: 'Thẻ ngân hàng',
  VIETQR_WEB: 'VietQR trực tuyến',
  VIETQR_KIOSK: 'VietQR tại Kiosk',
  VIETQR: 'VietQR ngân hàng',
  PAID: 'Đã thanh toán',
  WEB: 'Website/App',
  KIOSK: 'Kiosk',
  // Loại sự cố & phương tiện & biểu phí
  O_BI_CHIEM: 'Ô bị chiếm chỗ',
  HO_TRO_KHACH: 'Hỗ trợ tại bãi',
  DA_HUY_DOI_O: 'Đã đổi ô đỗ',
  NGUNG_DUNG: 'Ngừng sử dụng',
  CO_DINH_KHOI: 'Cố định khối đầu',
  THEO_GIO_LAM_TRON: 'Theo giờ (làm tròn lên)',
  TRAN_NGAY: 'Trần tối đa theo ngày',
  // Thiết bị / làn
  CONG_VAO: 'Cổng vào',
  CONG_RA: 'Cổng ra',
  THU_NGAN_LAN2: 'Thu ngân làn 2',
  MAC_DINH: 'Mặc định',
  BARIE: 'Barie',
  BARIE_VAO: 'Barie cổng vào',
  BARIE_RA: 'Barie cổng ra',
  CAM_BIEN_VONG_TU: 'Cảm biến vòng từ',
  CAM_BIEN_O: 'Cảm biến ô đỗ',
  CAMERA_LPR: 'Camera nhận diện biển số',
  MAY_IN_QR: 'Máy in vé QR',
  GO_CHAN: 'Gờ chắn ô đỗ',
  KIOSK_TT: 'Kiosk thanh toán',
  DEN_CHI_DAN: 'Đèn chỉ dẫn',
  PHUONG_TIEN: 'Phương tiện',
  DONG_KHU_VUC: 'Đóng khu vực',
  CHO_KIEM_TRA: 'Chờ kiểm tra',
};

export function viLabel(code: string | null | undefined): string {
  if (!code) return '—';
  if (VI_LABELS[code]) return VI_LABELS[code];
  // Dự phòng: không bao giờ hiện mã IN_HOA_GẠCH_DƯỚI thô
  if (/^[A-Z0-9]+(_[A-Z0-9]+)*$/.test(code)) {
    const s = code.toLowerCase().replace(/_/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  return code;
}

/** Thay thế mã enum kỹ thuật nằm xen trong chuỗi mô tả nhật ký sang tiếng Việt dễ đọc. */
export function humanizeLogText(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/\b[A-Z]{2,}(?:_[A-Z0-9]+)+\b/g, (tok) => viLabel(tok))
    .replace(/\b(PAID|WEB)\b/g, (tok) => VI_LABELS[tok] ?? tok);
}

export const slotStatusLabel = viLabel;
export const deviceStatusLabel = viLabel;
export const sessionStatusLabel = viLabel;
export const barrierLabelVi = viLabel;

/** Phần trăm lấp đầy 0–100. */
export function fillPercent(total: number, available: number): number {
  if (!total) return 0;
  return Math.round(((total - available) / total) * 100);
}
