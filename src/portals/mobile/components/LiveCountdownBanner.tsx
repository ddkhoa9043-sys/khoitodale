import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, Clock, ShieldCheck } from 'lucide-react';
import type { EnrichedSession } from '../../../hooks/useSmarkingLive';
import { formatCountdownSec, formatTimeHm } from '../../../lib/api';

export interface ActiveReservationCountdown {
  MaDatCho: string;
  MaODo: string;
  Tang: string;
  KhuVuc?: string;
  BienSoXe: string;
  ThoiDiemHetHan: string;
  remainingSec?: number;
}

function parseSqlDateTime(str?: string | null): number | null {
  if (!str) return null;
  const iso = str.includes('T') ? str : str.replace(' ', 'T');
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

export function computeReservationRemainingSec(
  resv: Pick<ActiveReservationCountdown, 'ThoiDiemHetHan' | 'remainingSec'>,
  serverNow?: string | null
): number {
  if (typeof resv.remainingSec === 'number') {
    return Math.max(0, Math.floor(resv.remainingSec));
  }
  const expMs = parseSqlDateTime(resv.ThoiDiemHetHan);
  const nowMs = parseSqlDateTime(serverNow) ?? Date.now();
  if (!expMs) return 0;
  return Math.max(0, Math.floor((expMs - nowMs) / 1000));
}

export function LiveCountdownBanner({
  activeReservations,
  exitPassSessions,
  serverNow,
  liveVersion,
  onOpenReservation,
  onOpenExitPass,
  compact = false,
}: {
  activeReservations: ActiveReservationCountdown[];
  exitPassSessions: EnrichedSession[];
  serverNow?: string | null;
  liveVersion: number;
  onOpenReservation: () => void;
  onOpenExitPass: (session: EnrichedSession) => void;
  compact?: boolean;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);

  const resBases = useMemo(
    () =>
      activeReservations.map((r) => ({
        item: r,
        baseSec: computeReservationRemainingSec(r, serverNow),
      })),
    [activeReservations, serverNow]
  );

  const exitBases = useMemo(
    () =>
      exitPassSessions
        .filter((s) => s.exitPassValid && (s.exitPassRemainingSec ?? 0) > 0)
        .map((s) => ({
          item: s,
          baseSec: Math.max(0, Math.floor(s.exitPassRemainingSec ?? 0)),
        })),
    [exitPassSessions]
  );

  const signature = useMemo(() => {
    const rSig = resBases.map((x) => `${x.item.MaDatCho}:${x.baseSec}`).join(',');
    const eSig = exitBases.map((x) => `${x.item.MaLuotGui}:${x.baseSec}`).join(',');
    return `${liveVersion}|${serverNow ?? ''}|${rSig}|${eSig}`;
  }, [liveVersion, serverNow, resBases, exitBases]);

  // Reset bộ đếm mỗi khi dữ liệu máy chủ / SSE / DemoSimulator thay đổi
  useEffect(() => {
    setElapsedSec(0);
  }, [signature]);

  const hasAny = resBases.some((x) => x.baseSec > 0) || exitBases.some((x) => x.baseSec > 0);

  useEffect(() => {
    if (!hasAny) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasAny]);

  const liveExits = exitBases
    .map((x) => ({ item: x.item, left: Math.max(0, x.baseSec - elapsedSec) }))
    .filter((x) => x.left > 0);

  const liveRes = resBases
    .map((x) => ({ item: x.item, left: Math.max(0, x.baseSec - elapsedSec) }))
    .filter((x) => x.left > 0);

  if (liveExits.length === 0 && liveRes.length === 0) return null;

  const urgentRes = liveRes.some((r) => r.left < 180);

  return (
    <div
      className={`border-b border-[var(--border-subtle)] bg-white/95 backdrop-blur-sm ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2'
      }`}
    >
      <div className="flex flex-col gap-1.5">
        {/* Quyền ra cổng đang hiệu lực (mỗi xe 1 thanh rõ nét) */}
        {liveExits.map(({ item: sess, left }) => (
          <div
            key={sess.MaLuotGui}
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
              left < 60
                ? 'border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]'
                : left < 180
                  ? 'border-[#FCD34D] bg-[#FEF3C7] text-[#92400E]'
                  : 'border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {left < 180 ? (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="truncate text-[12px] font-semibold leading-tight">
                  {sess.prepaidPackage?.isPrepaidComplete && left > 900 ? (
                    <>
                      Gói {sess.prepaidPackage.durationHours} giờ ·{' '}
                      <span className="font-mono-code font-bold">{sess.BienSoXeThucTe}</span>
                    </>
                  ) : (
                    <>
                      Quyền ra Làn 1 ·{' '}
                      <span className="font-mono-code font-bold">{sess.BienSoXeThucTe}</span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 truncate text-[11px] opacity-85">
                  {sess.prepaidPackage?.isPrepaidComplete && left > 900
                    ? `Ô ${sess.MaODo} · Đỗ đến ${formatTimeHm(sess.prepaidPackage.parkUntil)} (+15p ra cổng)`
                    : `Ô ${sess.MaODo} · Trước ${formatTimeHm(sess.exitPass?.ThoiDiemHetHan)}`}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span className="font-mono-code text-[15px] font-bold tabular-nums">
                {formatCountdownSec(left)}
              </span>
              <button
                type="button"
                onClick={() => onOpenExitPass(sess)}
                className="btn-press inline-flex min-h-[32px] cursor-pointer items-center gap-0.5 rounded-lg bg-white px-2 text-[11.5px] font-semibold text-[#111827] shadow-2xs"
              >
                <span>Mở vé</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}

        {/* Giữ chỗ 1 xe */}
        {liveRes.length === 1 && (
          <div
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
              liveRes[0].left < 180
                ? 'border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]'
                : 'border-[#FBD449] bg-[#FEF9E7] text-[#111827]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {liveRes[0].left < 180 ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#B91C1C]" />
              ) : (
                <Clock className="h-4 w-4 shrink-0 text-[#B45309]" />
              )}
              <div className="min-w-0">
                <div className="truncate text-[12px] font-semibold leading-tight">
                  Giữ chỗ Ô{' '}
                  <span className="font-mono-code font-bold">{liveRes[0].item.MaODo}</span> ·{' '}
                  <span className="font-mono-code font-medium">{liveRes[0].item.BienSoXe}</span>
                </div>
                <div className="mt-0.5 truncate text-[11px] opacity-80">
                  Tầng {liveRes[0].item.Tang} · Hạn {formatTimeHm(liveRes[0].item.ThoiDiemHetHan)}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span
                className={`font-mono-code text-[15px] font-bold tabular-nums ${
                  liveRes[0].left < 180 ? 'text-[#B91C1C]' : 'text-[#B45309]'
                }`}
              >
                {formatCountdownSec(liveRes[0].left)}
              </span>
              <button
                type="button"
                onClick={onOpenReservation}
                className="btn-press inline-flex min-h-[32px] cursor-pointer items-center gap-0.5 rounded-lg bg-[#18202C] px-2.5 text-[11.5px] font-semibold text-white"
              >
                <span>Xem</span>
                <ChevronRight className="h-3.5 w-3.5 text-[#FBD449]" />
              </button>
            </div>
          </div>
        )}

        {/* Giữ chỗ ĐA XE (>= 2 xe): danh sách thu gọn có đồng hồ riêng từng xe */}
        {liveRes.length >= 2 && (
          <div
            className={`rounded-xl border px-3 py-2 ${
              urgentRes
                ? 'border-[#FCA5A5] bg-[#FEE2E2]/80 text-[#991B1B]'
                : 'border-[#FBD449] bg-[#FEF9E7] text-[#111827]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[12px] font-bold">
                {urgentRes ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#B91C1C]" />
                ) : (
                  <Clock className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                )}
                <span>Đang giữ {liveRes.length} chỗ</span>
              </div>
              <button
                type="button"
                onClick={onOpenReservation}
                className="btn-press inline-flex min-h-[28px] cursor-pointer items-center gap-0.5 rounded-lg bg-[#18202C] px-2.5 text-[11.5px] font-semibold text-white"
              >
                <span>Quản lý</span>
                <ChevronRight className="h-3 w-3 text-[#FBD449]" />
              </button>
            </div>
            <div className="mt-1.5 space-y-1 border-t border-black/10 pt-1.5">
              {liveRes.map(({ item: r, left }) => (
                <button
                  key={r.MaDatCho}
                  type="button"
                  onClick={onOpenReservation}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-left text-[11.5px] hover:bg-black/5"
                >
                  <span className="truncate">
                    <span className="font-mono-code font-bold">Ô {r.MaODo}</span> ·{' '}
                    <span className="font-mono-code font-medium">{r.BienSoXe}</span>
                  </span>
                  <span
                    className={`shrink-0 font-mono-code text-[12.5px] font-bold tabular-nums ${
                      left < 180 ? 'text-[#B91C1C]' : 'text-[#B45309]'
                    }`}
                  >
                    {formatCountdownSec(left)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
