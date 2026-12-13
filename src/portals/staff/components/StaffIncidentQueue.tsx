import React, { useMemo, useState } from 'react';
import { Check, MapPin, Search, ShieldCheck } from 'lucide-react';
import { Panel, StatusDot } from '../../../components/Shell';
import type { OverviewData } from '../../../hooks/useSmarkingLive';
import { formatTimeHm, humanizeLogText, viLabel } from '../../../lib/api';

type IncidentItem = OverviewData['incidents'][number];
type IncidentFilter = 'OPEN' | 'DONE' | 'ALL';

export function StaffIncidentQueue({
  incidents,
  onUpdateStatus,
  onHighlightSlot,
}: {
  incidents: IncidentItem[];
  onUpdateStatus: (maSuCo: string, nextStatus: 'DA_XAC_MINH' | 'DA_XU_LI') => Promise<void> | void;
  onHighlightSlot?: (maODo: string) => void;
}) {
  const [filter, setFilter] = useState<IncidentFilter>('OPEN');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      OPEN: incidents.filter((i) => i.TrangThaiSuCo !== 'DA_XU_LI').length,
      DONE: incidents.filter((i) => i.TrangThaiSuCo === 'DA_XU_LI').length,
      ALL: incidents.length,
    }),
    [incidents]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (filter === 'OPEN' && inc.TrangThaiSuCo === 'DA_XU_LI') return false;
      if (filter === 'DONE' && inc.TrangThaiSuCo !== 'DA_XU_LI') return false;
      if (!q) return true;
      const haystack = [
        inc.MaSuCo,
        inc.MaODo ?? '',
        inc.MaThietBi ?? '',
        inc.MaLuotGui ?? '',
        viLabel(inc.LoaiSuCo),
        humanizeLogText(inc.MoTaSuCo),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [incidents, filter, query]);

  async function handleAction(maSuCo: string, nextStatus: 'DA_XAC_MINH' | 'DA_XU_LI') {
    setBusyId(`${maSuCo}:${nextStatus}`);
    try {
      await onUpdateStatus(maSuCo, nextStatus);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Panel
      title="Sự cố & Hỗ trợ khách hàng"
      action={
        counts.OPEN > 0 ? (
          <span className="text-[12.5px] font-semibold tabular-nums text-[#B91C1C]">
            {counts.OPEN} chờ xử lý
          </span>
        ) : (
          <span className="text-[12.5px] text-[#15803D]">Đã xử lý hết</span>
        )
      }
      flush
    >
      <div className="space-y-2.5 border-b border-[#E5E7EB] px-4 py-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['OPEN', `Chờ xử lý (${counts.OPEN})`],
              ['DONE', `Đã xử lý (${counts.DONE})`],
              ['ALL', `Tất cả (${counts.ALL})`],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`btn-press cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium tabular-nums ${
                filter === id
                  ? 'bg-[#18202C] text-white'
                  : 'border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#FAFAFB]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm mã sự cố, mã ô hoặc nội dung..."
            className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] pl-8 pr-3 text-[13px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
          />
        </div>
      </div>

      <div className="thin-scroll max-h-[440px] divide-y divide-[#E5E7EB] overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="px-5 py-8 text-center text-[13px] text-[#6B7280]">
            Không có sự cố nào trong mục này.
          </div>
        ) : (
          filtered.map((inc) => {
            const tone =
              inc.TrangThaiSuCo === 'DA_XU_LI'
                ? 'ok'
                : inc.TrangThaiSuCo === 'DA_XAC_MINH'
                  ? 'wait'
                  : 'alert';
            return (
              <div key={inc.MaSuCo} className="space-y-2 px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono-code text-[12px] font-bold text-[#111827]">
                      {inc.MaSuCo}
                    </span>
                    <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[11px] font-medium text-[#374151]">
                      {viLabel(inc.LoaiSuCo)}
                    </span>
                    {inc.MaODo && (
                      <span className="font-mono-code text-[11.5px] font-medium text-[#4B5563]">
                        · Ô {inc.MaODo}
                      </span>
                    )}
                    {!inc.MaODo && inc.MaThietBi && (
                      <span className="font-mono-code text-[11.5px] font-medium text-[#4B5563]">
                        · {inc.MaThietBi}
                      </span>
                    )}
                  </div>
                  <StatusDot tone={tone}>{viLabel(inc.TrangThaiSuCo)}</StatusDot>
                </div>

                <p className="text-[13px] leading-relaxed text-[#374151]">
                  {humanizeLogText(inc.MoTaSuCo)}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono-code text-[11.5px] font-normal text-[#6B7280] tabular-nums">
                    Phát hiện lúc {formatTimeHm(inc.ThoiDiemPhatHien)}
                  </span>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {inc.MaODo && onHighlightSlot && (
                      <button
                        type="button"
                        onClick={() => onHighlightSlot(inc.MaODo!)}
                        className="btn-press inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#374151] hover:bg-[#FAFAFB]"
                      >
                        <MapPin className="h-3.5 w-3.5 text-[#6B7280]" />
                        <span>Chọn ô</span>
                      </button>
                    )}

                    {inc.TrangThaiSuCo === 'CHO_XAC_MINH' && (
                      <button
                        type="button"
                        disabled={busyId === `${inc.MaSuCo}:DA_XAC_MINH`}
                        onClick={() => handleAction(inc.MaSuCo, 'DA_XAC_MINH')}
                        className="btn-press inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-[#FBD449] bg-[#FEF9E7] px-2.5 text-[12px] font-semibold text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Xác minh</span>
                      </button>
                    )}

                    {inc.TrangThaiSuCo !== 'DA_XU_LI' && (
                      <button
                        type="button"
                        disabled={busyId === `${inc.MaSuCo}:DA_XU_LI`}
                        onClick={() => handleAction(inc.MaSuCo, 'DA_XU_LI')}
                        className="btn-press inline-flex h-8 cursor-pointer items-center gap-1 rounded-md bg-[#18202C] px-2.5 text-[12px] font-semibold text-white hover:bg-[#232D3C] disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5 text-[#FBD449]" />
                        <span>Hoàn tất</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </Panel>
  );
}
