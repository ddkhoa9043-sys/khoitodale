import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Panel, StatusDot, UrgentTag } from '../../../components/Shell';
import type { OverviewData } from '../../../hooks/useSmarkingLive';
import { formatTimeHm, viLabel } from '../../../lib/api';

type DeviceItem = OverviewData['allDevices'][number];
type DeviceFilter = 'ALL' | 'FAULT' | 'GATE_KIOSK' | 'GO_CHAN' | 'CAM_BIEN';

const FAULT_STATES = new Set(['KET_GIAY', 'LOI_TIN_HIEU', 'BAO_TRI', 'NGUNG_HOAT_DONG']);

function isDeviceFault(d: DeviceItem): boolean {
  return FAULT_STATES.has(d.TrangThaiThietBi);
}

export function AdminDeviceMonitor({
  devices,
  className = '',
}: {
  devices: DeviceItem[];
  className?: string;
}) {
  const [filter, setFilter] = useState<DeviceFilter>('ALL');
  const [query, setQuery] = useState('');

  const counts = useMemo(
    () => ({
      ALL: devices.length,
      FAULT: devices.filter(isDeviceFault).length,
      GATE_KIOSK: devices.filter((d) => !d.MaODo).length,
      GO_CHAN: devices.filter((d) => d.LoaiThietBi === 'GO_CHAN').length,
      CAM_BIEN: devices.filter((d) => d.LoaiThietBi === 'CAM_BIEN_O' || d.LoaiThietBi === 'CAM_BIEN_VONG_TU').length,
    }),
    [devices]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return devices.filter((d) => {
      if (filter === 'FAULT' && !isDeviceFault(d)) return false;
      if (filter === 'GATE_KIOSK' && d.MaODo) return false;
      if (filter === 'GO_CHAN' && d.LoaiThietBi !== 'GO_CHAN') return false;
      if (
        filter === 'CAM_BIEN' &&
        d.LoaiThietBi !== 'CAM_BIEN_O' &&
        d.LoaiThietBi !== 'CAM_BIEN_VONG_TU'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        d.MaThietBi.toLowerCase().includes(q) ||
        d.ViTriLapDat.toLowerCase().includes(q) ||
        (d.MaODo ?? '').toLowerCase().includes(q) ||
        viLabel(d.LoaiThietBi).toLowerCase().includes(q)
      );
    });
  }, [devices, filter, query]);

  return (
    <Panel
      title={`Giám sát thiết bị (${devices.length})`}
      className={className}
      flush
      action={
        counts.FAULT > 0 ? (
          <UrgentTag>{counts.FAULT} cần xử lý</UrgentTag>
        ) : (
          <StatusDot tone="ok">Toàn bộ ổn định</StatusDot>
        )
      }
    >
      <div className="space-y-2.5 border-b border-[#E5E7EB] px-4 py-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm mã thiết bị, vị trí lắp đặt hoặc mã ô..."
            className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] pl-8 pr-3 text-[13px] text-[#111827] outline-none focus:border-[#18202C] focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', `Tất cả (${counts.ALL})`],
              ['FAULT', `Lỗi & Bảo trì (${counts.FAULT})`],
              ['GATE_KIOSK', `Cổng & Kiosk (${counts.GATE_KIOSK})`],
              ['GO_CHAN', `Gờ chắn (${counts.GO_CHAN})`],
              ['CAM_BIEN', `Cảm biến (${counts.CAM_BIEN})`],
            ] as const
          ).map(([id, lbl]) => {
            const active = filter === id;
            const alert = id === 'FAULT' && counts.FAULT > 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`btn-press cursor-pointer rounded-md px-2.5 py-1 text-[11.5px] font-medium tabular-nums ${
                  active
                    ? 'bg-[#18202C] text-white'
                    : alert
                      ? 'border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
                      : 'border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#FAFAFB]'
                }`}
              >
                {lbl}
              </button>
            );
          })}
        </div>
      </div>

      <div className="thin-scroll max-h-[460px] divide-y divide-[#F0F1F3] overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="px-5 py-8 text-center text-[13px] text-[#6B7280]">
            Không có thiết bị nào khớp bộ lọc.
          </div>
        ) : (
          filtered.map((d) => {
            const bad = isDeviceFault(d);
            const urgent = d.TrangThaiThietBi === 'KET_GIAY' || d.TrangThaiThietBi === 'LOI_TIN_HIEU';
            return (
              <div
                key={d.MaThietBi}
                className={`flex items-center justify-between gap-3 px-4 py-2.5 ${
                  bad ? 'bg-[#FEF2F2]/60' : 'hover:bg-[#FAFAFB]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono-code text-[12.5px] font-bold text-[#111827]">
                      {d.MaThietBi}
                    </span>
                    <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[11px] font-medium text-[#4B5563]">
                      {viLabel(d.LoaiThietBi)}
                    </span>
                    {d.MaODo && (
                      <span className="font-mono-code text-[11.5px] font-medium text-[#6B7280]">
                        · Ô {d.MaODo}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-[#6B7280]">
                    {d.ViTriLapDat} · Phản hồi{' '}
                    <span className="font-mono-code font-normal tabular-nums">
                      {formatTimeHm(d.LanPhanHoiCuoi)}
                    </span>
                  </div>
                </div>

                <div className="shrink-0">
                  {urgent ? (
                    <UrgentTag>{viLabel(d.TrangThaiThietBi)}</UrgentTag>
                  ) : (
                    <StatusDot tone={bad ? 'wait' : 'ok'}>{viLabel(d.TrangThaiThietBi)}</StatusDot>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-[#E5E7EB] bg-[#FAFAFB] px-4 py-2 text-[11.5px] tabular-nums text-[#6B7280]">
        Hiển thị {filtered.length} / {devices.length} thiết bị trong hệ thống
      </div>
    </Panel>
  );
}
