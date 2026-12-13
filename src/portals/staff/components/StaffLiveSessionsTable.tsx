import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, DoorOpen, Search } from 'lucide-react';
import { Panel, StatusDot, UrgentTag } from '../../../components/Shell';
import type { EnrichedSession } from '../../../hooks/useSmarkingLive';
import { formatTimeHm, formatVnd, guestTypeLabel, viLabel } from '../../../lib/api';

type SessionFilter = 'ALL' | 'CHO_VAO_O' | 'DANG_DO' | 'DA_THANH_TOAN' | 'OVER_10M';

export function StaffLiveSessionsTable({
  sessions,
  onConfirmParked,
  onSelectSwap,
  onSendToExit,
}: {
  sessions: EnrichedSession[];
  onConfirmParked: (session: EnrichedSession) => Promise<void> | void;
  onSelectSwap: (session: EnrichedSession) => void;
  onSendToExit: (session: EnrichedSession) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SessionFilter>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      ALL: sessions.length,
      CHO_VAO_O: sessions.filter((s) => s.TrangThaiLuotGui === 'CHO_VAO_O').length,
      DANG_DO: sessions.filter((s) => s.TrangThaiLuotGui === 'DANG_DO').length,
      DA_THANH_TOAN: sessions.filter((s) => s.TrangThaiLuotGui === 'DA_THANH_TOAN').length,
      OVER_10M: sessions.filter((s) => s.over10MinWaiting).length,
    }),
    [sessions]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    return sessions.filter((s) => {
      if (filter === 'OVER_10M' && !s.over10MinWaiting) return false;
      if (
        filter !== 'ALL' &&
        filter !== 'OVER_10M' &&
        s.TrangThaiLuotGui !== filter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.BienSoXeThucTe.toUpperCase().includes(q) ||
        s.MaLuotGui.toUpperCase().includes(q) ||
        s.MaODo.toUpperCase().includes(q)
      );
    });
  }, [sessions, query, filter]);

  async function handlePark(s: EnrichedSession) {
    setBusyId(s.MaLuotGui);
    try {
      await onConfirmParked(s);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Panel
      title={`Lượt gửi đang hoạt động (${sessions.length})`}
      action={
        <span className="text-[12px] tabular-nums text-[#6B7280]">
          Đang hiện {filtered.length}/{sessions.length} lượt
        </span>
      }
      flush
    >
      {/* Thanh tìm kiếm & chip lọc trạng thái */}
      <div className="space-y-2.5 border-b border-[#E5E7EB] px-5 py-3.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm nhanh theo biển số, mã lượt gửi hoặc mã ô..."
            className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] pl-9 pr-3 text-[13.5px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', `Tất cả (${counts.ALL})`],
              ['CHO_VAO_O', `Chờ vào ô (${counts.CHO_VAO_O})`],
              ['DANG_DO', `Đang đỗ (${counts.DANG_DO})`],
              ['DA_THANH_TOAN', `Đã thanh toán (${counts.DA_THANH_TOAN})`],
              ['OVER_10M', `Quá 10 phút (${counts.OVER_10M})`],
            ] as const
          ).map(([id, label]) => {
            const active = filter === id;
            const isOverAlert = id === 'OVER_10M' && counts.OVER_10M > 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`btn-press cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium tabular-nums transition-colors ${
                  active
                    ? 'bg-[#18202C] text-white'
                    : isOverAlert
                      ? 'border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] hover:bg-[#FEE2E2]'
                      : 'border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#FAFAFB]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bảng lượt gửi sticky header */}
      <div className="thin-scroll max-h-[380px] overflow-auto">
        {filtered.length === 0 ? (
          <div className="px-5 py-8 text-center text-[13px] text-[#6B7280]">
            Không có lượt gửi nào phù hợp bộ lọc hiện tại.
          </div>
        ) : (
          <table className="w-full text-left text-[12.5px]">
            <thead className="sticky top-0 z-10 bg-[#FAFAFB] shadow-[0_1px_0_#E5E7EB]">
              <tr className="border-b border-[#E5E7EB]">
                <th className="whitespace-nowrap px-3 py-2.5 text-[11.5px] font-medium text-[#6B7280]">Biển số &amp; Lượt</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-[11.5px] font-medium text-[#6B7280]">Ô / Loại</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-[11.5px] font-medium text-[#6B7280]">Giờ vào</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-[11.5px] font-medium text-[#6B7280]">Trạng thái</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right text-[11.5px] font-medium text-[#6B7280]">
                  Tạm tính / Nợ
                </th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right text-[11.5px] font-medium text-[#6B7280]">
                  Thao tác nhanh
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F3]">
              {filtered.map((s) => (
                <tr key={s.MaLuotGui} className="hover:bg-[#FAFAFB]">
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <div className="font-mono-code font-bold text-[#111827]">{s.BienSoXeThucTe}</div>
                    <div className="font-mono-code text-[11px] font-normal text-[#6B7280]">
                      {s.MaLuotGui}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2.5">
                    <div>
                      <span className="font-mono-code font-bold text-[#111827]">{s.MaODo}</span>
                      <span className="ml-1 text-[11.5px] text-[#6B7280]">· {s.Tang}</span>
                    </div>
                    <div className="text-[11px] text-[#6B7280]">{guestTypeLabel(s.LoaiKhach)}</div>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2.5 tabular-nums">
                    <div className="font-mono-code font-medium text-[#111827]">
                      {formatTimeHm(s.GioVao)}
                    </div>
                    <div className="text-[11px] text-[#6B7280]">{s.durationText}</div>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2.5">
                    <div className="flex flex-col items-start gap-1">
                      <StatusDot
                        tone={
                          s.TrangThaiLuotGui === 'DA_THANH_TOAN'
                            ? 'ok'
                            : s.TrangThaiLuotGui === 'CHO_VAO_O'
                              ? 'wait'
                              : 'ok'
                        }
                      >
                        {viLabel(s.TrangThaiLuotGui)} ·{' '}
                        {s.TrangThaiGoChan === 'GO_HA' ? 'Gờ: Hạ' : 'Gờ: Nâng'}
                      </StatusDot>
                      {s.over10MinWaiting && <UrgentTag>Quá 10p chưa vào ô</UrgentTag>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                    <div className="font-mono-code font-bold text-[#111827] tabular-nums">
                      {s.fee.dueAmount === 0 ? '0 đ' : formatVnd(s.fee.dueAmount)}
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      {s.fee.dueAmount === 0
                        ? s.exitPassValid
                          ? 'Quyền ra hiệu lực'
                          : 'Đã trả trước'
                        : `Tổng ${formatVnd(s.fee.totalFee)}`}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {s.TrangThaiLuotGui === 'CHO_VAO_O' && (
                        <button
                          type="button"
                          disabled={busyId === s.MaLuotGui}
                          onClick={() => handlePark(s)}
                          className="btn-press inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-[#22C55E] px-2.5 text-[12px] font-semibold text-white hover:bg-[#16A34A] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Xác nhận vào ô</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectSwap(s)}
                        className="btn-press inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F3F4F6]"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5 text-[#6B7280]" />
                        <span>Đổi ô</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSendToExit(s)}
                        className="btn-press inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-[#18202C] px-2.5 text-[12px] font-medium text-white hover:bg-[#232D3C]"
                      >
                        <DoorOpen className="h-3.5 w-3.5 text-[#FBD449]" />
                        <span>Cổng ra</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Panel>
  );
}
