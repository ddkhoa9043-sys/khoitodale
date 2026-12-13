import React, { useState } from 'react';
import { AlertCircle, Check, HelpCircle, X } from 'lucide-react';
import { StatusBadge } from '../../../components/DesignPrimitives';
import { Sheet } from '../../../components/Shell';
import type { EnrichedSession } from '../../../hooks/useSmarkingLive';
import { apiRequest } from '../../../lib/api';

const CUSTOMER_ISSUES = [
  {
    code: 'O_BI_CHIEM',
    title: 'Ô đỗ đã có xe khác chiếm chỗ / đỗ lấn vạch',
    sub: 'Nhờ nhân viên kiểm tra hiện trường và hỗ trợ đổi ô trống',
  },
  {
    code: 'THIET_BI',
    title: 'Gờ chắn chưa hạ hoặc cảm biến không phản hồi',
    sub: 'Yêu cầu nhân viên kỹ thuật kiểm tra thiết bị tại ô đỗ',
  },
  {
    code: 'HO_TRO_KHACH',
    title: 'Cần nhân viên hỗ trợ trực tiếp tại tầng hầm',
    sub: 'Điều phối nhân viên trực gần nhất đến vị trí xe của bạn',
  },
] as const;

export function CustomerSupportSheet({
  open,
  onClose,
  accountId,
  session,
  viewportFixed = true,
  onActionDone,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  accountId: string;
  session: EnrichedSession | null;
  viewportFixed?: boolean;
  onActionDone: () => void;
  onNotify?: (type: 'ok' | 'err', msg: string) => void;
}) {
  const [selectedIssue, setSelectedIssue] = useState<string>(CUSTOMER_ISSUES[0].code);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    MaSuCo: string;
    MaODo: string | null;
    MaLuotGui: string | null;
  } | null>(null);

  function handleClose() {
    onClose();
    window.setTimeout(() => {
      setSubmitted(null);
      setError(null);
      setNote('');
      setSelectedIssue(CUSTOMER_ISSUES[0].code);
    }, 240);
  }

  async function handleSubmit() {
    if (!session || !accountId) return;
    setSubmitting(true);
    setError(null);
    try {
      const issue = CUSTOMER_ISSUES.find((item) => item.code === selectedIssue);
      const moTa = `${issue?.title ?? 'Yêu cầu hỗ trợ tại ô'}${note.trim() ? ` — ${note.trim()}` : ''}`;
      const res = await apiRequest<{
        MaSuCo: string;
        MaODo: string | null;
        MaLuotGui: string | null;
      }>('/api/customer/support', {
        method: 'POST',
        body: {
          maTK: accountId,
          maLuotGui: session.MaLuotGui,
          loaiSuCo: selectedIssue,
          moTa,
        },
      });
      setSubmitted(res);
      onActionDone();
      onNotify?.('ok', `Đã gửi yêu cầu hỗ trợ (${res.MaSuCo}).`);
    } catch (err: any) {
      setError(err?.message || 'Không thể gửi yêu cầu hỗ trợ. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      wide={viewportFixed}
      viewportFixed={viewportFixed}
      className={viewportFixed ? 'sm:max-w-[500px] sm:mx-auto' : ''}
    >
      {session && (
        <div className="max-h-[88dvh] overflow-y-auto overscroll-contain px-5 pt-3 pb-5 phone-scroll">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D1D5DB]" />

          {submitted ? (
            <div className="flex flex-col items-center gap-3.5 pb-1 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DCFCE7]">
                <Check className="h-7 w-7 stroke-[2.6] text-[#15803D]" />
              </div>
              <div>
                <h3 className="text-[19px] font-bold text-[#111827]">Đã tiếp nhận yêu cầu hỗ trợ</h3>
                <p className="mt-1 text-[13px] text-[#6B7280]">
                  Nhân viên trực Tầng {session.Tang} đã nhận cảnh báo trên màn hình điều phối và sẽ đến hỗ trợ trong ít phút.
                </p>
              </div>
              <div className="w-full space-y-2 rounded-2xl bg-[#F5F6F8] p-3.5 text-[12.5px]">
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Mã sự cố</span>
                  <span className="font-mono-code font-bold text-[#111827]">{submitted.MaSuCo}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Vị trí / Lượt gửi</span>
                  <span className="font-mono-code font-medium text-[#111827]">
                    Ô {submitted.MaODo ?? session.MaODo} · {submitted.MaLuotGui ?? session.MaLuotGui}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Trạng thái</span>
                  <StatusBadge tone="warning">Chờ xác minh</StatusBadge>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="btn-press h-12 w-full cursor-pointer rounded-2xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)]"
              >
                Đóng &amp; Quay lại lượt gửi
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FEF9E7] text-[#B45309]">
                    <HelpCircle className="h-4.5 w-4.5" />
                  </span>
                  <div>
                    <h3 className="text-[18px] font-bold text-[#111827]">Báo sự cố tại ô đỗ</h3>
                    <p className="font-mono-code text-[12px] font-medium text-[#6B7280]">
                      Ô {session.MaODo} · {session.BienSoXeThucTe} · {session.MaLuotGui}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Đóng biểu mẫu báo sự cố"
                  onClick={handleClose}
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#F5F6F8] text-[#111827]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-[12.5px] font-semibold text-[#111827]">
                  Chọn tình huống bạn đang gặp
                </div>
                {CUSTOMER_ISSUES.map((opt) => {
                  const active = selectedIssue === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setSelectedIssue(opt.code)}
                      className={`btn-press flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-2xl p-3 text-left ${
                        active
                          ? 'border-[1.5px] border-[var(--action-primary)] bg-[#FEF9E7]'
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
                  htmlFor="customer-support-note"
                  className="mb-1.5 block text-[12px] font-semibold text-[#111827]"
                >
                  Mô tả thêm (không bắt buộc)
                </label>
                <textarea
                  id="customer-support-note"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="VD: Gờ chắn chưa hạ hoàn toàn hoặc có xe đỗ lấn sang ô của tôi..."
                  className="w-full resize-none rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-3 text-[16px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-[#FEE2E2] p-3 text-[12.5px] font-medium text-[#B91C1C]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="h-12 cursor-pointer rounded-xl border border-[#E5E7EB] px-4 text-[14px] font-semibold text-[#374151]"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmit}
                  className="btn-press h-12 flex-1 cursor-pointer rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[#111827] hover:bg-[var(--action-primary-pressed)] disabled:opacity-60"
                >
                  {submitting ? 'Đang gửi báo cáo...' : 'Gửi yêu cầu hỗ trợ'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
