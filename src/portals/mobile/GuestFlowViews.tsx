import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ChevronLeft,
  HelpCircle,
  Navigation,
  QrCode,
  Search,
  X,
} from 'lucide-react';
import { LicensePlatePill, StatusBadge } from '../../components/DesignPrimitives';
import { Sheet } from '../../components/Shell';
import {
  apiRequest,
  computeElapsedSec,
  formatCountdownSec,
  formatDurationHms,
  formatTimeHm,
  formatVnd,
} from '../../lib/api';
import { QrCameraScanner } from './components/QrCameraScanner';

interface GuestTicketData {
  readOnly: boolean;
  MaLuotGui: string;
  BienSoChe: string;
  MaODo: string;
  Tang: string;
  KhuVuc: string;
  TrangThaiGoChan: string;
  TrangThaiLuotGui: string;
  GioVao: string | null;
  durationText: string;
  fee: {
    durationMinutes?: number;
    totalFee: number;
    paidAmount: number;
    dueAmount: number;
  };
  exitPass: {
    MaQuyenRa: string;
    ThoiDiemHetHan: string;
    TrangThaiQuyen: string;
  } | null;
  exitPassValid: boolean;
  exitPassRemainingSec: number;
  activeQr: {
    MaVeQR: string;
    MaQRBaoMat: string;
  } | null;
}

const SUPPORT_ISSUES = [
  {
    code: 'O_BI_CHIEM',
    title: 'Ô đỗ đã có xe khác chiếm chỗ',
    sub: 'Nhờ nhân viên kiểm tra và đổi sang ô trống khác',
  },
  {
    code: 'THIET_BI',
    title: 'Gờ chắn chưa hạ hoặc thiết bị không phản hồi',
    sub: 'Cần kỹ thuật viên mở khóa gờ tại vị trí đỗ',
  },
  {
    code: 'MAT_VE',
    title: 'Mất vé giấy / Cần nhân viên hỗ trợ trực tiếp',
    sub: 'Hỗ trợ xác minh đối chiếu tại tầng hầm',
  },
];

export function GuestFlowViews({
  onExitToLogin,
  liveVersion,
  quickTicketCodes,
  viewportFixed = true,
  embedded = false,
  demoMode = false,
  initialCode = '',
  autoOpenScan = false,
  onActionDone,
}: {
  viewportFixed?: boolean;
  embedded?: boolean;
  onExitToLogin: () => void;
  liveVersion: number;
  quickTicketCodes: Array<{ MaLuotGui: string; MaODo: string; BienSoChe: string }>;
  demoMode?: boolean;
  initialCode?: string;
  autoOpenScan?: boolean;
  onActionDone?: () => void;
}) {
  const [step, setStep] = useState<'scan' | 'ticket'>('scan');
  const [codeInput, setCodeInput] = useState(initialCode);
  const [scannerOpen, setScannerOpen] = useState(Boolean(autoOpenScan));
  const [ticket, setTicket] = useState<GuestTicketData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Support Bottom Sheet states (M10B & M10C)
  const [sheet, setSheet] = useState<'none' | 'form' | 'done'>('none');
  const [selectedIssue, setSelectedIssue] = useState(SUPPORT_ISSUES[0].code);
  const [note, setNote] = useState('');
  const [submittedTicket, setSubmittedTicket] = useState<{ MaSuCo: string; MaODo: string | null } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const lastAutoLookupRef = useRef<string>('');

  const lookupCode = useCallback(async (targetCode: string) => {
    const clean = targetCode.trim();
    if (!clean) {
      setError('Vui lòng quét mã QR hoặc nhập mã lượt gửi in trên vé giấy.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<GuestTicketData>(`/api/guest/ticket/${encodeURIComponent(clean)}`);
      setTicket(data);
      setCodeInput(data.MaLuotGui);
      setScannerOpen(false);
      setStep('ticket');
    } catch (e: any) {
      setError(e?.message || 'Không tìm thấy vé QR. Vui lòng kiểm tra lại mã vé.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const clean = initialCode.trim();
    if (clean && clean !== lastAutoLookupRef.current) {
      lastAutoLookupRef.current = clean;
      setCodeInput(clean);
      lookupCode(clean);
    }
  }, [initialCode, lookupCode]);

  useEffect(() => {
    if (autoOpenScan) {
      setStep('scan');
      setScannerOpen(true);
    }
  }, [autoOpenScan]);

  useEffect(() => {
    if (step === 'ticket' && ticket?.MaLuotGui) {
      apiRequest<GuestTicketData>(`/api/guest/ticket/${encodeURIComponent(ticket.MaLuotGui)}`)
        .then(setTicket)
        .catch(() => {});
    }
  }, [liveVersion, step, ticket?.MaLuotGui]);

  const [exitTick, setExitTick] = useState(0);
  useEffect(() => {
    setExitTick(0);
    if (step !== 'ticket' || !ticket) return;
    const t = window.setInterval(() => setExitTick((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [step, ticket?.MaLuotGui, ticket?.exitPassRemainingSec, ticket?.exitPassValid, liveVersion]);

  async function submitSupport() {
    if (!ticket) return;
    setSubmitting(true);
    setError(null);
    try {
      const issueObj = SUPPORT_ISSUES.find((i) => i.code === selectedIssue);
      const res = await apiRequest<{ MaSuCo: string; MaODo: string | null }>('/api/guest/support', {
        method: 'POST',
        body: {
          maLuotGui: ticket.MaLuotGui,
          loaiSuCo: selectedIssue,
          moTa: `${issueObj?.title ?? 'Hỗ trợ tại bãi'}${note.trim() ? ` — ${note.trim()}` : ''}`,
        },
      });
      setSubmittedTicket(res);
      setNote('');
      setSheet('done');
      onActionDone?.();
    } catch (e: any) {
      setError(e?.message || 'Không thể gửi yêu cầu hỗ trợ.');
    } finally {
      setSubmitting(false);
    }
  }

  const sheetAlignClass = viewportFixed ? 'sm:max-w-[430px] sm:mx-auto' : '';

  // =========================================================================
  // M10A · TRA CỨU & QUÉT MÃ QR VÉ GIẤY (KHÁCH VÃNG LAI — 1 CỘT MOBILE-FIRST)
  // =========================================================================
  if (step === 'scan') {
    return (
      <div className={embedded ? 'flex h-full flex-col bg-[#FAFAFB]' : 'space-y-4'}>
        {/* Header */}
        <div
          className={`flex items-center justify-between gap-2 ${
            embedded ? 'border-b border-[var(--border-subtle)] bg-white px-4 py-2.5' : ''
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onExitToLogin}
              className="pressable flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-white"
              aria-label="Quay lại"
            >
              <ChevronLeft className="h-5 w-5 text-[#111827]" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-[16.5px] font-bold leading-tight text-[#111827]">
                Tra cứu vé giấy
              </h1>
              <p className="truncate text-[12px] text-[#6B7280]">Khách vãng lai · Không cần đăng nhập</p>
            </div>
          </div>
          <StatusBadge tone="maintenance">Chỉ xem</StatusBadge>
        </div>

        <div className={embedded ? 'phone-scroll flex-1 space-y-4 overflow-y-auto p-4' : 'space-y-4'}>
          {/* Camera QR Scanner thật hoặc khung bật Camera */}
          {scannerOpen ? (
            <QrCameraScanner
              active={scannerOpen}
              onDetected={(code) => {
                setCodeInput(code);
                lookupCode(code);
              }}
              onClose={() => setScannerOpen(false)}
            />
          ) : (
            <div className="space-y-4 rounded-[22px] bg-[#18202C] p-5 text-center text-white">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10">
                <QrCode className="h-7 w-7 text-[#FBD449]" strokeWidth={1.8} />
              </div>
              <div>
                <div className="text-[15.5px] font-bold text-white">Quét mã QR in trên vé giấy</div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-white/70">
                  Dùng camera điện thoại quét nhanh mã QR nhận tại cổng vào để xem vị trí ô đỗ và phí tạm tính.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="btn-press inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#FBD449] px-5 text-[14.5px] font-semibold text-[#111827] hover:bg-[#F0C429]"
              >
                <Camera className="h-4.5 w-4.5" />
                <span>Mở camera quét mã QR</span>
              </button>
            </div>
          )}

          {/* Nhập mã lượt gửi thủ công */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              lookupCode(codeInput);
            }}
            className="space-y-3 rounded-[20px] border border-[var(--border-subtle)] bg-white p-4"
          >
            <label
              htmlFor="guest-ticket-code"
              className="block text-[13px] font-semibold text-[#111827]"
            >
              Hoặc nhập mã lượt gửi / mã vé QR
            </label>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                id="guest-ticket-code"
                type="text"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="VD: PS-20261128-0198"
                autoCapitalize="characters"
                autoCorrect="off"
                className="h-12 w-full rounded-xl border-[1.5px] border-[#18202C] bg-white pl-10 pr-3.5 font-mono-code text-[16px] font-medium text-[#111827] outline-none"
              />
            </div>

            {demoMode && quickTicketCodes.length > 0 && (
              <div className="space-y-1.5 pt-0.5">
                <div className="text-[11.5px] font-medium text-[#6B7280]">
                  Vé mẫu đang đỗ (Chế độ Demo):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quickTicketCodes.slice(0, 4).map((q) => (
                    <button
                      key={q.MaLuotGui}
                      type="button"
                      onClick={() => {
                        setCodeInput(q.MaLuotGui);
                        lookupCode(q.MaLuotGui);
                      }}
                      className="pressable cursor-pointer rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 py-1.5 font-mono-code text-[11.5px] font-medium text-[#374151] hover:border-[#18202C]"
                    >
                      {q.MaLuotGui} · Ô {q.MaODo}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl bg-[#FEE2E2] p-3 text-[12.5px] font-medium text-[#B91C1C]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-press h-12 w-full cursor-pointer rounded-xl bg-[#FBD449] text-[14.5px] font-semibold text-[#111827] hover:bg-[#F0C429] disabled:opacity-60"
            >
              {loading ? 'Đang tra cứu...' : 'Tra cứu vé'}
            </button>
          </form>

          <p className="text-center text-[11.5px] text-[#6B7280]">
            Trang tra cứu chỉ hiển thị trạng thái &amp; hỗ trợ sự cố · Biển số được che bảo mật
          </p>
        </div>
      </div>
    );
  }

  // =========================================================================
  // M10 · VÉ KHÁCH VÃNG LAI (CHỈ XEM — 1 CỘT MOBILE-FIRST)
  // =========================================================================
  const isPaid = ticket?.TrangThaiLuotGui === 'DA_THANH_TOAN' && ticket.fee.dueAmount === 0;
  const exitLeft = Math.max(0, (ticket?.exitPassRemainingSec ?? 0) - exitTick);

  return (
    <div className={embedded ? 'relative flex h-full flex-col bg-[#FAFAFB]' : 'space-y-4'}>
      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2 ${
          embedded ? 'border-b border-[var(--border-subtle)] bg-white px-4 py-2.5' : ''
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setStep('scan')}
            className="pressable flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-white"
            aria-label="Tra cứu mã vé khác"
          >
            <ChevronLeft className="h-5 w-5 text-[#111827]" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[16.5px] font-bold leading-tight text-[#111827]">
              Vé khách vãng lai
            </h1>
            {ticket && (
              <div className="truncate font-mono-code text-[11.5px] font-medium text-[#6B7280]">
                {ticket.MaLuotGui}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setStep('scan');
            setScannerOpen(false);
          }}
          className="btn-press shrink-0 cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#111827]"
        >
          Tra mã khác
        </button>
      </div>

      {ticket && (
        <div className={embedded ? 'phone-scroll flex-1 space-y-3.5 overflow-y-auto p-4' : 'space-y-3.5'}>
          {/* Main Ticket Info Card */}
          <div className="space-y-3.5 rounded-[22px] border border-[var(--border-subtle)] bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <LicensePlatePill plate={ticket.BienSoChe} masked />
              {isPaid ? (
                <StatusBadge tone="paid">Đã thanh toán</StatusBadge>
              ) : (
                <StatusBadge tone="reserved">Chưa thanh toán</StatusBadge>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-[#18202C] p-3.5 text-white">
                <div className="text-[11px] text-[#9CA3AF]">Vị trí ô đỗ</div>
                <div className="mt-1 font-mono-code text-[22px] font-bold leading-tight text-[#FBD449]">
                  {ticket.MaODo}
                </div>
                <div className="mt-1 text-[11.5px] text-[#D1D5DB]">
                  Tầng {ticket.Tang} · {ticket.KhuVuc}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#FAFAFB] p-3.5">
                <div className="text-[11px] text-[#6B7280]">
                  {isPaid ? 'Đã thanh toán' : 'Phí tạm tính'}
                </div>
                <div className="mt-1 font-mono-code text-[20px] font-bold leading-tight text-[#000000] tabular-nums">
                  {formatVnd(isPaid ? ticket.fee.paidAmount : ticket.fee.dueAmount)}
                </div>
                <div className="mt-1 font-mono-code text-[11px] font-normal text-[#6B7280] tabular-nums">
                  {formatDurationHms(
                    computeElapsedSec(
                      null,
                      null,
                      ticket.fee.durationMinutes ?? 0,
                      exitTick
                    )
                  )}{' '}
                  · {formatTimeHm(ticket.GioVao)}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl bg-[#F5F6F8] p-3">
              <Navigation className="mt-0.5 h-4 w-4 shrink-0 text-[#111827]" />
              <div>
                <div className="text-[12.5px] font-semibold text-[#111827]">
                  Chỉ dẫn tới ô {ticket.MaODo}
                </div>
                <div className="mt-0.5 text-[12px] leading-relaxed text-[#6B7280]">
                  Tầng {ticket.Tang} → {ticket.KhuVuc} ·{' '}
                  <strong className="font-semibold text-[#111827]">
                    {ticket.TrangThaiGoChan === 'GO_HA' ? 'Gờ: Hạ (xe đang đỗ)' : 'Gờ: Nâng'}
                  </strong>
                </div>
              </div>
            </div>
          </div>

          {isPaid && ticket.exitPassValid && exitLeft > 0 ? (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#86EFAC] bg-[#DCFCE7] p-4">
              <div>
                <div className="text-[13px] font-bold text-[#15803D]">
                  Quyền ra bãi 15 phút đang hiệu lực
                </div>
                <div className="mt-0.5 text-[11.5px] text-[#15803D]/90">
                  Lái xe thẳng ra Làn 1 tự động · Không cần quét QR
                </div>
              </div>
              <span className="font-mono-code text-[20px] font-bold text-[#15803D] tabular-nums">
                {formatCountdownSec(exitLeft)}
              </span>
            </div>
          ) : (
            <div className="space-y-1.5 rounded-2xl border border-[#FBD449]/70 bg-[#FEF9E7] p-4">
              <div className="text-[13.5px] font-bold text-[#111827]">
                Thanh toán tại Kiosk hoặc Quầy thu ngân
              </div>
              <p className="text-[12px] leading-relaxed text-[#4B5563]">
                Nhập mã{' '}
                <span className="font-mono-code font-bold text-[#111827]">{ticket.MaLuotGui}</span>{' '}
                tại Kiosk tầng hầm B1/B2 hoặc Quầy Làn 2 để thanh toán và kích hoạt quyền ra bãi 15 phút.
              </p>
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => setSheet('form')}
              className="btn-press flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#FBD449] text-[14.5px] font-semibold text-[#111827] hover:bg-[#F0C429]"
            >
              <HelpCircle className="h-4.5 w-4.5" />
              <span>Gửi yêu cầu hỗ trợ tại bãi</span>
            </button>
            <p className="text-center text-[11.5px] text-[#6B7280]">
              Trang tra cứu chỉ xem · Không hỗ trợ thanh toán trực tiếp
            </p>
          </div>
        </div>
      )}

      {/* M10B · BOTTOM SHEET GỬI YÊU CẦU HỖ TRỢ */}
      <Sheet
        open={sheet === 'form'}
        onClose={() => setSheet('none')}
        wide={false}
        viewportFixed={viewportFixed}
        className={sheetAlignClass}
      >
        {ticket && (
          <div className="phone-scroll max-h-[85dvh] space-y-3.5 overflow-y-auto overscroll-contain px-5 pt-3 pb-5">
            <div className="mx-auto h-1 w-10 rounded-full bg-[#D1D5DB]" />
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[18px] font-bold text-[#111827]">Gửi yêu cầu hỗ trợ tại bãi</h3>
                <p className="font-mono-code text-[12px] font-medium text-[#6B7280]">
                  {ticket.MaLuotGui} · Ô {ticket.MaODo} · {ticket.BienSoChe}
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng biểu mẫu hỗ trợ"
                onClick={() => setSheet('none')}
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#F5F6F8]"
              >
                <X className="h-4 w-4 text-[#111827]" />
              </button>
            </div>

            <div className="text-[12.5px] font-semibold text-[#111827]">
              Chọn vấn đề bạn đang gặp
            </div>
            <div className="space-y-2">
              {SUPPORT_ISSUES.map((opt) => {
                const active = selectedIssue === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setSelectedIssue(opt.code)}
                    className={`pressable flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-2xl p-3 text-left ${
                      active
                        ? 'border-[1.5px] border-[#FBD449] bg-[#FEF9E7]'
                        : 'border border-transparent bg-[#F5F6F8]'
                    }`}
                  >
                    <div>
                      <div className="text-[13px] font-semibold text-[#111827]">{opt.title}</div>
                      <div className="mt-0.5 text-[11.5px] text-[#6B7280]">{opt.sub}</div>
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

            <div>
              <label
                htmlFor="guest-support-note"
                className="mb-1 block text-[12px] font-semibold text-[#111827]"
              >
                Mô tả thêm (không bắt buộc)
              </label>
              <textarea
                id="guest-support-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="VD: Có xe khác đỗ lấn vạch vào ô của tôi, nhờ nhân viên kiểm tra giúp..."
                className="w-full resize-none rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-2.5 text-[16px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
              />
            </div>

            {error && (
              <div className="rounded-xl bg-[#FEE2E2] p-2.5 text-[12.5px] font-medium text-[#B91C1C]">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={submitSupport}
              className="pressable h-[48px] w-full cursor-pointer rounded-2xl bg-[#FBD449] text-[14.5px] font-semibold text-[#111827] hover:bg-[#F0C429] disabled:opacity-60"
            >
              {submitting ? 'Đang gửi...' : 'Gửi yêu cầu ngay'}
            </button>
            <button
              type="button"
              onClick={() => setSheet('none')}
              className="h-[42px] w-full cursor-pointer rounded-2xl border border-[#E5E7EB] text-[13.5px] font-semibold text-[#111827]"
            >
              Đóng
            </button>
          </div>
        )}
      </Sheet>

      {/* M10C · BOTTOM SHEET ĐÃ TIẾP NHẬN YÊU CẦU */}
      <Sheet
        open={sheet === 'done'}
        onClose={() => setSheet('none')}
        wide={false}
        viewportFixed={viewportFixed}
        className={sheetAlignClass}
      >
        {submittedTicket && ticket && (
          <div className="flex flex-col items-center gap-3.5 px-5 pt-3 pb-6 text-center">
            <div className="h-1 w-10 rounded-full bg-[#D1D5DB]" />
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DCFCE7]">
              <Check className="h-7 w-7 stroke-[2.6] text-[#15803D]" />
            </div>
            <div>
              <h3 className="text-[19px] font-bold text-[#111827]">Đã gửi yêu cầu hỗ trợ</h3>
              <p className="mt-1 text-[13px] text-[#6B7280]">
                Nhân viên trực Tầng {ticket.Tang} đã nhận cảnh báo trên màn hình giám sát và sẽ có mặt trong 2–3 phút.
              </p>
            </div>
            <div className="w-full space-y-2 rounded-2xl bg-[#F5F6F8] p-3.5 text-[12.5px]">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Mã sự cố</span>
                <span className="font-mono-code font-bold text-[#111827]">
                  {submittedTicket.MaSuCo}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Vị trí / Lượt gửi</span>
                <span className="font-mono-code font-medium text-[#111827]">
                  Ô {ticket.MaODo} · {ticket.MaLuotGui}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280]">Trạng thái</span>
                <StatusBadge tone="warning">Chờ xác minh</StatusBadge>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSheet('none')}
              className="pressable h-[48px] w-full cursor-pointer rounded-2xl bg-[#FBD449] text-[14.5px] font-semibold text-[#111827]"
            >
              Quay lại vé của tôi
            </button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
