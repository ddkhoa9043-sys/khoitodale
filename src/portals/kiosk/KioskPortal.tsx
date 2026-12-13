import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Delete,
  Keyboard,
  Printer,
  QrCode,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  BrandBadge,
  LicensePlatePill,
  StatusBadge,
  VietQrMatrix,
} from '../../components/DesignPrimitives';
import type { OverviewData } from '../../hooks/useSmarkingLive';
import { apiRequest, formatCountdownSec, formatDateTimeVi, formatTimeHm, formatVnd } from '../../lib/api';
import { QrCameraScanner } from '../mobile/components/QrCameraScanner';

interface KioskSession {
  MaLuotGui: string;
  BienSoChe: string;
  MaODo: string;
  Tang: string;
  KhuVuc: string;
  GioVao: string | null;
  TrangThaiLuotGui: string;
  durationText: string;
  fee: {
    maBieuPhi: string;
    tenBieuPhi: string;
    durationMinutes: number;
    totalFee: number;
    paidAmount: number;
    dueAmount: number;
  };
  exitPass: {
    MaQuyenRa: string;
    ThoiDiemBatDau: string;
    ThoiDiemHetHan: string;
    TrangThaiQuyen: string;
  } | null;
  exitPassValid: boolean;
  exitPassRemainingSec: number;
}

export function KioskPortal({
  overview,
  onActionDone,
  compact = false,
}: {
  overview: OverviewData | null;
  onActionDone: () => void;
  compact?: boolean;
}) {
  const [screen, setScreen] = useState<'01A' | '01B' | '02' | '03'>('01A');
  const [keypadCode, setKeypadCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [session, setSession] = useState<KioskSession | null>(null);
  const [payMethod, setPayMethod] = useState<'VIETQR' | 'VI_DIEN_TU' | 'CASH_HINT'>('VIETQR');
  const [payReq, setPayReq] = useState<{
    MaYeuCau: string;
    SoTienYeuCau: number;
    expiresLeft: number;
  } | null>(null);

  const [receipt, setReceipt] = useState<{
    MaGiaoDich: string;
    MaThamChieuNganHang: string;
    SoTien: number;
    ThoiDiemThanhToan: string;
    MaQuyenRa: string;
    ThoiDiemHetHan: string;
    exitSecLeft: number;
    autoClearSec: number;
  } | null>(null);

  // Tick 5-min VietQR expiry
  useEffect(() => {
    if (screen !== '02' || !payReq) return;
    const t = window.setInterval(() => {
      setPayReq((p) => (p ? { ...p, expiresLeft: Math.max(0, p.expiresLeft - 1) } : null));
    }, 1000);
    return () => window.clearInterval(t);
  }, [screen, payReq?.MaYeuCau]);

  // Tick 15:00 exit pass & 30s privacy clear on Kiosk 03 (FR-34)
  useEffect(() => {
    if (screen !== '03' || !receipt) return;
    const t = window.setInterval(() => {
      setReceipt((r) => {
        if (!r) return null;
        if (r.autoClearSec <= 1) {
          endAndClear();
          return null;
        }
        return {
          ...r,
          exitSecLeft: Math.max(0, r.exitSecLeft - 1),
          autoClearSec: r.autoClearSec - 1,
        };
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [screen, receipt?.MaGiaoDich]);

  function endAndClear() {
    setSession(null);
    setPayReq(null);
    setReceipt(null);
    setError(null);
    setScreen('01A');
  }

  async function lookupAndStartPayment(rawCode: string) {
    const clean = rawCode.trim();
    if (!clean) {
      setError('Vui lòng quét mã QR hoặc nhập mã lượt gửi.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const s = await apiRequest<KioskSession>(`/api/kiosk/session/${encodeURIComponent(clean)}`);
      setSession(s);

      // If already paid with valid exit pass, jump straight to 03!
      if (s.fee.dueAmount === 0 && s.exitPassValid && s.exitPass) {
        setReceipt({
          MaGiaoDich: 'DA-THANH-TOAN',
          MaThamChieuNganHang: 'XAC-NHAN-TRUOC',
          SoTien: s.fee.paidAmount,
          ThoiDiemThanhToan: s.exitPass.ThoiDiemBatDau,
          MaQuyenRa: s.exitPass.MaQuyenRa,
          ThoiDiemHetHan: s.exitPass.ThoiDiemHetHan,
          exitSecLeft: s.exitPassRemainingSec,
          autoClearSec: 30,
        });
        setScreen('03');
        return;
      }

      // Create fresh VietQR payment request (FR-35)
      const reqRes = await apiRequest<{
        MaYeuCau: string;
        SoTienYeuCau: number;
        expiresInSeconds: number;
      }>('/api/payments/request', {
        method: 'POST',
        body: { maLuotGui: s.MaLuotGui, phuongThuc: 'VIETQR' },
      });
      setPayReq({
        MaYeuCau: reqRes.MaYeuCau,
        SoTienYeuCau: reqRes.SoTienYeuCau,
        expiresLeft: reqRes.expiresInSeconds,
      });
      setPayMethod('VIETQR');
      setScreen('02');
    } catch (e: any) {
      setError(e.message || 'Không tìm thấy mã lượt gửi.');
    } finally {
      setLoading(false);
    }
  }

  async function refreshQr() {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const reqRes = await apiRequest<{
        MaYeuCau: string;
        SoTienYeuCau: number;
        expiresInSeconds: number;
      }>('/api/payments/request', {
        method: 'POST',
        body: { maLuotGui: session.MaLuotGui, phuongThuc: payMethod === 'VI_DIEN_TU' ? 'VI_DIEN_TU' : 'VIETQR' },
      });
      setPayReq({
        MaYeuCau: reqRes.MaYeuCau,
        SoTienYeuCau: reqRes.SoTienYeuCau,
        expiresLeft: reqRes.expiresInSeconds,
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function cancelPaymentRequest() {
    if (!payReq) return endAndClear();
    try {
      await apiRequest(`/api/payments/${encodeURIComponent(payReq.MaYeuCau)}/cancel`, { method: 'POST' });
      onActionDone();
    } catch {}
    endAndClear();
  }

  async function checkTransaction() {
    if (!payReq) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        transaction: { MaGiaoDich: string; MaThamChieuNganHang: string; SoTien: number; ThoiDiemThanhToan: string };
        exitPass: { MaQuyenRa: string; ThoiDiemHetHan: string };
      }>(`/api/payments/${encodeURIComponent(payReq.MaYeuCau)}/confirm`, {
        method: 'POST',
        body: { channel: 'KIOSK' },
      });
      setReceipt({
        MaGiaoDich: res.transaction.MaGiaoDich,
        MaThamChieuNganHang: res.transaction.MaThamChieuNganHang,
        SoTien: res.transaction.SoTien,
        ThoiDiemThanhToan: res.transaction.ThoiDiemThanhToan,
        MaQuyenRa: res.exitPass.MaQuyenRa,
        ThoiDiemHetHan: res.exitPass.ThoiDiemHetHan,
        exitSecLeft: 900,
        autoClearSec: 30,
      });
      onActionDone();
      setScreen('03');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  function pressKey(ch: string) {
    setError(null);
    if (ch === 'CLEAR') {
      setKeypadCode('');
    } else if (ch === 'BACK') {
      setKeypadCode((prev) => prev.slice(0, -1));
    } else {
      setKeypadCode((prev) => (prev.length >= 15 ? prev : prev + ch));
    }
  }

  const nowLabel = formatDateTimeVi(overview?.now);

  const pageWrap = 'flex-1 p-6 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch view-in';

  useEffect(() => {
    if (!compact) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [screen, compact]);
  const keyBase =
    'btn-press min-h-[84px] rounded-[20px] bg-white hover:bg-[#ECEEF2] font-mono-code text-[34px] font-bold tabular-nums text-[#111827] cursor-pointer';

  const stepTitle =
    screen === '01A'
      ? 'Sảnh thang máy Tầng B2'
      : screen === '01B'
        ? 'Nhập mã lượt gửi'
        : screen === '02'
          ? 'Xác nhận phí và thanh toán'
          : 'Thanh toán hoàn tất';

  return (
    <div className={compact ? 'w-full pb-16' : 'min-h-screen bg-[#E9ECEF] p-3 lg:p-6 pb-24 flex items-center justify-center'}>
      <div
        className={`w-full max-w-[1280px] bg-[#F5F6F8] rounded-[24px] overflow-hidden shadow-2xl flex flex-col ${
          compact ? 'min-h-[680px]' : 'min-h-[760px]'
        }`}
      >
        <header className="bg-[#212936] px-6 lg:px-10 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5">
            <BrandBadge size="md" />
            <div>
              <div className="text-[16px] font-semibold text-white">Smarking</div>
              <div className="text-[13px] text-[#B8C0CC]">{stepTitle}</div>
            </div>
          </div>

          <div className="flex items-center gap-3.5 flex-wrap">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#2C3647] px-4 py-2 text-[14px] tabular-nums text-[#F3F4F6]">
              <Clock className="w-4 h-4 text-[#FBD449]" />
              <span>{nowLabel}</span>
            </div>

            {screen === '01A' && (
              <span className="inline-flex items-center gap-2 rounded-full bg-[#14532D] px-4 py-2 text-[13px] font-medium text-[#86EFAC]">
                <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
                Sẵn sàng
              </span>
            )}

            {screen === '01B' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setScreen('01A');
                }}
                className="btn-press inline-flex items-center gap-2 rounded-2xl bg-[#2C3647] hover:bg-[#374151] px-5 min-h-[56px] text-[15px] font-medium text-white cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
                Quay lại quét QR
              </button>
            )}

            {(screen === '02' || screen === '03') && (
              <button
                type="button"
                onClick={endAndClear}
                className="btn-press inline-flex items-center gap-2 rounded-2xl bg-[#EF4444] hover:bg-[#DC2626] px-5 min-h-[56px] text-[15px] font-medium text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
                {screen === '03' ? 'Hoàn tất' : 'Hủy và quay lại'}
              </button>
            )}
          </div>
        </header>

        {/* Quét QR */}
        {screen === '01A' && (
          <div key="01A" className={pageWrap}>
            <div className="lg:col-span-7 flex flex-col items-center justify-center text-center gap-5">
              <div>
                <h1 className="text-[34px] font-bold text-[#111827]">Quét mã QR trên vé</h1>
                <p className="text-[17px] text-[#4B5563] mt-2">
                  Đưa mã QR trên vé giấy vào trước camera để thanh toán tự động
                </p>
              </div>

              <div className="w-full max-w-[460px] text-left shadow-sm rounded-[22px]">
                <QrCameraScanner
                  active={screen === '01A'}
                  hideHeaderClose
                  onDetected={(code) => lookupAndStartPayment(code)}
                  onClose={() => {}}
                  onManualEntry={() => {
                    setError(null);
                    setScreen('01B');
                  }}
                />
              </div>

              {error && (
                <div role="alert" className="w-full max-w-[460px] rounded-2xl bg-[#FEE2E2] p-4 text-[15px] font-medium text-[#B91C1C]">
                  {error}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 flex flex-col justify-center gap-8">
              <div className="space-y-5">
                <h2 className="text-[20px] font-semibold text-[#111827]">Thanh toán trong 3 bước</h2>
                {[
                  { n: '1', t: 'Quét mã QR hoặc nhập mã lượt gửi', s: 'Xem biển số che, vị trí xe và phí hiện tại.' },
                  { n: '2', t: 'Quét VietQR trên màn hình', s: 'Dùng ứng dụng ngân hàng hoặc ví MoMo, ZaloPay.' },
                  { n: '3', t: 'Ra bãi trong 15 phút', s: 'Đi theo biển chỉ dẫn tới Làn 1, barie tự mở.' },
                ].map((st) => (
                  <div key={st.n} className="flex items-start gap-4">
                    <span className="w-10 h-10 rounded-full bg-[#212936] text-white flex items-center justify-center text-[16px] font-semibold tabular-nums shrink-0">
                      {st.n}
                    </span>
                    <div>
                      <div className="text-[16px] font-medium text-[#111827]">{st.t}</div>
                      <div className="text-[14px] text-[#6B7280] mt-0.5 leading-snug">{st.s}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 text-[#111827]">
                <div className="min-w-0">
                  <div className="text-[15px] font-medium">{overview?.tariff?.TenBieuPhi ?? 'Biểu phí ô tô'}</div>
                  <div className="text-[13px] text-[#6B7280]">06:00 – 23:00</div>
                </div>
                <div className="flex shrink-0 gap-5 tabular-nums text-right">
                  <div>
                    <div className="whitespace-nowrap text-[12px] text-[#6B7280]">2 giờ đầu</div>
                    <div className="whitespace-nowrap text-[16px] font-semibold">{formatVnd(overview?.tariff?.PhiToiThieu ?? 30000)}</div>
                  </div>
                  <div>
                    <div className="whitespace-nowrap text-[12px] text-[#6B7280]">Mỗi giờ tiếp</div>
                    <div className="whitespace-nowrap text-[16px] font-semibold">+{formatVnd(overview?.tariffRules?.[1]?.DonGia ?? 15000)}</div>
                  </div>
                  <div>
                    <div className="whitespace-nowrap text-[12px] text-[#6B7280]">Tối đa/ngày</div>
                    <div className="whitespace-nowrap text-[16px] font-semibold">{formatVnd(overview?.tariff?.PhiToiDaNgay ?? 180000)}</div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setScreen('01B');
                }}
                className="btn-press w-full min-h-[72px] rounded-[20px] bg-[#212936] hover:bg-[#2C3647] px-6 flex items-center justify-between text-left cursor-pointer"
              >
                <div className="flex items-center gap-4">
                  <Keyboard className="w-6 h-6 text-[#FBD449]" />
                  <div>
                    <div className="text-[17px] font-medium text-white">Nhập mã lượt gửi</div>
                    <div className="text-[13px] text-[#B8C0CC]">Khi mã QR trên vé bị mờ hoặc nhàu</div>
                  </div>
                </div>
                <span className="text-[#FBD449] text-2xl">›</span>
              </button>
            </div>
          </div>
        )}

        {/* Nhập mã bằng bàn phím */}
        {screen === '01B' && (
          <div key="01B" className={pageWrap}>
            <div className="lg:col-span-5 flex flex-col justify-center gap-6">
              <div>
                <h2 className="text-[28px] font-bold text-[#111827]">Nhập mã lượt gửi in trên vé</h2>
                <p className="text-[15px] text-[#4B5563] mt-2">
                  Nhập dãy số dưới mã QR, ví dụ 20261128-0198.
                </p>
              </div>

              <div className="rounded-2xl bg-white border-2 border-[#111827] px-5 min-h-[76px] flex items-center justify-between">
                <div className="font-mono-code text-[28px] font-bold tabular-nums text-[#111827] tracking-wider flex items-center">
                  <span className="text-[#6B7280] mr-0.5">PS-</span>
                  <span>{keypadCode}</span>
                  <span className="inline-block w-[3px] h-8 bg-[#FBD449] ml-1 animate-pulse rounded" />
                </div>
                {keypadCode && (
                  <button
                    type="button"
                    onClick={() => pressKey('CLEAR')}
                    aria-label="Xóa hết"
                    className="btn-press w-14 h-14 -mr-2 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-5 h-5 text-[#374151]" />
                  </button>
                )}
              </div>

              {error && (
                <div role="alert" className="rounded-2xl bg-[#FEE2E2] p-4 flex items-start gap-2.5 text-[15px] font-medium text-[#B91C1C]">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="button"
                disabled={loading || !keypadCode.trim()}
                onClick={() => lookupAndStartPayment(`PS-${keypadCode}`)}
                className="btn-press w-full min-h-[68px] rounded-2xl bg-[#FBD449] hover:bg-[#F0C429] text-[#111827] font-semibold text-[19px] cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Đang tra cứu...' : 'Tra cứu lượt gửi'}
              </button>

              <p className="text-[13px] text-[#6B7280]">
                Mất vé hoặc mã bị mờ? Liên hệ quầy hỗ trợ tầng B1/B2.
              </p>
            </div>

            <div className="lg:col-span-7 flex flex-col gap-4">
              <div className="flex-1 grid grid-cols-3 gap-4">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
                  <button key={n} type="button" onClick={() => pressKey(n)} className={keyBase}>
                    {n}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => pressKey('-')}
                  aria-label="Dấu gạch"
                  className={keyBase}
                >
                  –
                </button>
                <button type="button" onClick={() => pressKey('0')} className={keyBase}>
                  0
                </button>
                <button
                  type="button"
                  onClick={() => pressKey('BACK')}
                  aria-label="Xóa ký tự cuối"
                  className="btn-press min-h-[84px] rounded-[20px] bg-[#E5E7EB] hover:bg-[#D9DCE1] flex items-center justify-center cursor-pointer"
                >
                  <Delete className="w-8 h-8 text-[#111827]" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Xác nhận phí và thanh toán */}
        {screen === '02' && session && payReq && (
          <div key="02" className={pageWrap}>
            <div className="lg:col-span-6 flex flex-col justify-center gap-7">
              <div className="flex items-center justify-between">
                <h2 className="text-[26px] font-bold text-[#111827]">Thông tin lượt gửi</h2>
                <StatusBadge tone="warning">Chờ thanh toán</StatusBadge>
              </div>

              <div className="rounded-[20px] bg-[#212936] p-6 flex items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="text-[13px] text-[#B8C0CC]">Biển số (đã che)</div>
                  <LicensePlatePill plate={session.BienSoChe} masked size="lg" />
                </div>
                <div className="text-right">
                  <div className="text-[13px] text-[#B8C0CC]">Vị trí đỗ</div>
                  <div className="text-[24px] font-semibold tabular-nums text-[#FBD449]">
                    {session.MaODo} · Tầng {session.Tang}
                  </div>
                  <div className="text-[13px] text-[#D1D5DB]">{session.KhuVuc}</div>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-8 gap-y-4 text-[#111827]">
                <div>
                  <dt className="text-[13px] text-[#6B7280]">Giờ vào</dt>
                  <dd className="text-[16px] tabular-nums">{formatDateTimeVi(session.GioVao)}</dd>
                </div>
                <div>
                  <dt className="text-[13px] text-[#6B7280]">Thời gian đã đỗ</dt>
                  <dd className="text-[16px] tabular-nums">{session.durationText}</dd>
                </div>
              </dl>

              <div className="flex items-end justify-between gap-4">
                <div>
                  <div className="text-[17px] font-medium text-[#111827]">Tổng phí cần thanh toán</div>
                  <div className="text-[13px] text-[#6B7280]">
                    {session.fee.paidAmount > 0
                      ? `Đã trả trước ${formatVnd(session.fee.paidAmount)} · Thu phần phát sinh`
                      : 'Đã bao gồm VAT'}
                  </div>
                </div>
                <div className="text-[48px] leading-none font-bold text-[#111827] tabular-nums">
                  {formatVnd(payReq.SoTienYeuCau)}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                {[
                  { id: 'VIETQR' as const, title: 'QR ngân hàng', sub: 'VietQR 24/7' },
                  { id: 'VI_DIEN_TU' as const, title: 'Ví điện tử', sub: 'MoMo · ZaloPay' },
                  { id: 'CASH_HINT' as const, title: 'Tiền mặt', sub: 'Tại quầy Làn 2' },
                ].map((m) => {
                  const active = payMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPayMethod(m.id)}
                      className={`btn-press min-h-[64px] rounded-2xl px-4 py-3 text-left cursor-pointer ${
                        active ? 'bg-[#FEF9E7] ring-2 ring-[#FBD449]' : 'bg-white'
                      }`}
                    >
                      <div className="text-[15px] font-medium text-[#111827]">{m.title}</div>
                      <div className="text-[12px] text-[#6B7280] mt-0.5">{m.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-6 flex flex-col items-center justify-center gap-5">
              <h2 className="text-[24px] font-bold text-[#111827] text-center">
                {payMethod === 'CASH_HINT' ? 'Thanh toán tiền mặt' : 'Quét mã VietQR'}
              </h2>

              {payMethod === 'CASH_HINT' ? (
                <div className="max-w-md text-center space-y-2 py-8">
                  <div className="text-[20px] font-semibold text-[#111827]">
                    Vui lòng đến quầy thu ngân Làn 2
                  </div>
                  <p className="text-[16px] text-[#4B5563]">
                    Đưa vé cho nhân viên để thanh toán {formatVnd(payReq.SoTienYeuCau)} và mở barie.
                  </p>
                </div>
              ) : (
                <>
                  <div className="rounded-[28px] bg-white shadow-sm p-5">
                    <VietQrMatrix seedText={payReq.MaYeuCau} size={280} />
                  </div>
                  <div
                    className={`text-[40px] leading-none font-semibold tabular-nums ${
                      payReq.expiresLeft > 0 ? 'text-[#111827]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {formatCountdownSec(payReq.expiresLeft)}
                  </div>
                  <p className="text-[14px] text-[#6B7280] -mt-2">Thời gian còn hiệu lực của mã</p>
                  <p className="text-[14px] text-[#B45309] text-center">
                    Chỉ quét một lần rồi nhấn “Kiểm tra giao dịch” để tránh thanh toán trùng.
                  </p>
                </>
              )}

              {error && (
                <div role="alert" className="w-full rounded-2xl bg-[#FEE2E2] p-4 text-[15px] font-medium text-[#B91C1C]">
                  {error}
                </div>
              )}

              <div className="w-full max-w-[520px] space-y-3">
                {payMethod !== 'CASH_HINT' && (
                  <button
                    type="button"
                    disabled={loading || payReq.expiresLeft === 0}
                    onClick={checkTransaction}
                    className="btn-press w-full min-h-[64px] rounded-2xl bg-[#FBD449] hover:bg-[#F0C429] text-[#111827] font-semibold text-[18px] cursor-pointer disabled:opacity-50"
                  >
                    {loading ? 'Đang kiểm tra giao dịch...' : 'Kiểm tra giao dịch'}
                  </button>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={refreshQr}
                    className="btn-press min-h-[56px] rounded-2xl bg-white hover:bg-[#ECEEF2] text-[15px] font-medium text-[#111827] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className="w-5 h-5" />
                    Tạo mã mới
                  </button>
                  <button
                    type="button"
                    onClick={cancelPaymentRequest}
                    className="btn-press min-h-[56px] rounded-2xl bg-[#FEE2E2] hover:bg-[#FECACA] text-[15px] font-medium text-[#B91C1C] cursor-pointer"
                  >
                    Hủy thanh toán
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Biên nhận và quyền ra 15 phút */}
        {screen === '03' && session && receipt && (
          <div key="03" className={pageWrap}>
            <div className="lg:col-span-6 flex flex-col justify-center gap-7">
              <div className="flex items-center gap-4">
                <span className="w-14 h-14 rounded-full bg-[#DCFCE7] flex items-center justify-center shrink-0">
                  <Check className="w-8 h-8 text-[#15803D]" strokeWidth={2.8} />
                </span>
                <div>
                  <h2 className="text-[28px] font-bold text-[#111827]">Thanh toán thành công</h2>
                  <p className="text-[15px] text-[#4B5563]">Cảm ơn quý khách</p>
                </div>
              </div>

              <div className="flex items-end justify-between gap-4">
                <span className="text-[17px] font-medium text-[#111827]">Số tiền đã thanh toán</span>
                <span className="text-[44px] leading-none font-bold text-[#15803D] tabular-nums">
                  {formatVnd(receipt.SoTien)}
                </span>
              </div>

              <dl className="space-y-3 text-[15px]">
                {[
                  ['Mã giao dịch', receipt.MaGiaoDich, true],
                  ['Biển số (đã che)', session.BienSoChe, true],
                  ['Vị trí · thời gian đỗ', `${session.MaODo} · ${session.durationText}`, false],
                  ['Thời điểm thanh toán', formatDateTimeVi(receipt.ThoiDiemThanhToan), true],
                ].map(([lbl, val, mono]) => (
                  <div key={String(lbl)} className="flex items-center justify-between gap-4">
                    <dt className="text-[#6B7280]">{lbl}</dt>
                    <dd className={`text-[#111827] ${mono ? 'tabular-nums' : ''}`}>{val}</dd>
                  </div>
                ))}
              </dl>

              <button
                type="button"
                onClick={() => window.print()}
                className="btn-press min-h-[56px] rounded-2xl bg-white hover:bg-[#ECEEF2] text-[15px] font-medium text-[#111827] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-5 h-5" />
                In biên nhận
              </button>
            </div>

            <div className="lg:col-span-6 rounded-[28px] bg-[#212936] p-8 lg:p-10 flex flex-col items-center justify-center text-center gap-6 text-white">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#14532D] px-4 py-2 text-[14px] font-medium text-[#86EFAC]">
                <span className="w-2 h-2 rounded-full bg-[#4ADE80]" />
                Quyền ra bãi đang hiệu lực
              </span>

              <div>
                <div className="text-[15px] text-[#B8C0CC]">Thời gian rời bãi còn lại</div>
                <div className="text-[96px] leading-none font-bold tabular-nums text-[#FBD449] my-3">
                  {formatCountdownSec(receipt.exitSecLeft)}
                </div>
                <div className="text-[16px] text-[#F3F4F6]">
                  Có hiệu lực đến {formatTimeHm(receipt.ThoiDiemHetHan)}
                </div>
              </div>

              <ul className="w-full text-left space-y-3 text-[15px] text-[#E5E7EB]">
                <li className="flex items-start gap-3">
                  <span className="w-2 h-2 rounded-full bg-[#4ADE80] mt-2 shrink-0" />
                  <span>Gờ chắn tại ô {session.MaODo} đã hạ, lái xe thẳng ra làn thoát.</span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-2 h-2 rounded-full bg-[#FBD449] mt-2 shrink-0" />
                  <span>Đi theo biển chỉ dẫn ra Làn 1, không cần quét lại mã QR.</span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-2 h-2 rounded-full bg-[#F59E0B] mt-2 shrink-0" />
                  <span>
                    Nếu rời bãi sau {formatTimeHm(receipt.ThoiDiemHetHan)}, đi Làn 2 để thanh toán phần phát sinh.
                  </span>
                </li>
              </ul>

              <div className="text-[13px] text-[#B8C0CC]">
                Màn hình tự xóa thông tin sau{' '}
                <span className="font-semibold tabular-nums text-white">{receipt.autoClearSec}s</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
