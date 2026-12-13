import React, { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  Database,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Sliders,
  X,
  AlertTriangle,
  CheckCircle2,
  Cpu,
} from 'lucide-react';
import type { OverviewData } from '../hooks/useSmarkingLive';
import { apiRequest, formatDateTimeVi , viLabel } from '../lib/api';

interface TableSummary {
  name: string;
  count: number;
}

export function DemoSimulatorDrawer({
  overview,
  liveVersion,
  onActionDone,
  liftAboveBottomNav = false,
}: {
  overview: OverviewData | null;
  liveVersion: number;
  onActionDone: () => void;
  liftAboveBottomNav?: boolean;
}) {
  const isProd = import.meta.env.PROD;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'sim' | 'db'>('db');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);
  const [hasManagerToken, setHasManagerToken] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean(localStorage.getItem('smarking_admin_token')) : false
  );
  const [unlockUser, setUnlockUser] = useState('ql01');
  const [unlockPw, setUnlockPw] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  // Mở bảng qua sự kiện từ Cổng Quản lý hoặc phím tắt bí mật Ctrl+Shift+S
  useEffect(() => {
    const onOpenEvent = () => {
      setHasManagerToken(Boolean(localStorage.getItem('smarking_admin_token')));
      setOpen(true);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setHasManagerToken(Boolean(localStorage.getItem('smarking_admin_token')));
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener('smarking:open-sim-drawer', onOpenEvent);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('smarking:open-sim-drawer', onOpenEvent);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  async function handleUnlockManager(e: React.FormEvent) {
    e.preventDefault();
    setUnlockBusy(true);
    try {
      const res = await apiRequest<{ staff: { VaiTro: string; HoTen: string }; simToken?: string }>(
        '/api/staff/login',
        {
          method: 'POST',
          body: { tenDangNhap: unlockUser.trim(), password: unlockPw },
        }
      );
      if (res.staff.VaiTro !== 'QUAN_LY' || !res.simToken) {
        showNotice(false, 'Chỉ tài khoản Quản lý (ql01) mới được phép mở công cụ hệ thống.');
        return;
      }
      localStorage.setItem('smarking_admin', JSON.stringify(res.staff));
      localStorage.setItem('smarking_admin_token', res.simToken);
      setHasManagerToken(true);
      setUnlockPw('');
      showNotice(true, `Đã xác thực Quản lý ${res.staff.HoTen}.`);
    } catch (err) {
      showNotice(false, err instanceof Error ? err.message : 'Xác thực thất bại.');
    } finally {
      setUnlockBusy(false);
    }
  }

  // DB Inspector states
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [selectedTable, setSelectedTable] = useState<string>('LUOT_GUI_XE');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loadingTable, setLoadingTable] = useState(false);

  function showNotice(ok: boolean, msg: string) {
    setNotice({ ok, msg });
    window.setTimeout(() => setNotice((prev) => (prev?.msg === msg ? null : prev)), 4000);
  }

  const loadTableSummaries = useCallback(async () => {
    try {
      const data = await apiRequest<{ tables: TableSummary[] }>('/api/sim/tables');
      setTables(data.tables);
    } catch {
      // ignore background poll failures
    }
  }, []);

  const loadTableRows = useCallback(async (tableName: string) => {
    setLoadingTable(true);
    try {
      const data = await apiRequest<{ rows: Array<Record<string, unknown>> }>(`/api/sim/tables/${tableName}`);
      setRows(data.rows);
    } catch (err) {
      showNotice(false, err instanceof Error ? err.message : 'Không tải được dữ liệu bảng.');
    } finally {
      setLoadingTable(false);
    }
  }, []);

  useEffect(() => {
    if (!open || tab !== 'db') return;
    if (isProd && !hasManagerToken) return;
    loadTableSummaries();
    loadTableRows(selectedTable);
  }, [open, tab, selectedTable, liveVersion, isProd, hasManagerToken, loadTableSummaries, loadTableRows]);

  async function runAction(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      onActionDone();
      showNotice(true, label);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Thao tác thất bại.';
      if (msg.includes('Quản lý')) {
        localStorage.removeItem('smarking_admin_token');
        setHasManagerToken(false);
      }
      showNotice(false, msg);
    } finally {
      setBusy(false);
    }
  }

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const needsUnlock = isProd && !hasManagerToken;

  return (
    <>
      {/* Nút tròn 44×44 CHỈ hiện ở môi trường Localhost Dev; ẩn hoàn toàn trên Production để không che giao diện và không để khách bấm */}
      {!isProd && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Mở Bảng Giả lập Demo & 17 Bảng CSDL SQLite"
          className={`fixed z-40 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#18202C] text-white shadow-[0_8px_24px_rgba(24,32,44,0.28)] ring-1 ring-white/15 transition hover:bg-[#2C3748] active:scale-95 ${
            liftAboveBottomNav ? 'bottom-[76px] right-3 sm:bottom-5 sm:right-5' : 'bottom-3 right-3'
          }`}
          title="Giả lập Demo & 17 Bảng CSDL SQLite"
        >
          <Database className="h-4 w-4 text-[#FBD449]" />
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#FBD449]" />
        </button>
      )}

      {/* Slide-over Drawer */}
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#111827]/35 backdrop-blur-[2px]">
          <div className="flex h-full w-full max-w-[680px] flex-col bg-white shadow-2xl">
            {/* Drawer Header */}
            <div className="flex items-center justify-between bg-[#212936] px-5 py-4 text-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FBD449] text-[#111827]">
                  <Sliders className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-[15px] font-bold leading-tight">Bảng Giả lập Demo &amp; CSDL SQLite</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[12px] text-[#9CA3AF]">
                    <span className="font-mono">{formatDateTimeVi(overview?.now)}</span>
                    {overview && overview.demoOffsetMinutes > 0 && (
                      <span className="rounded-full bg-[#FBD449]/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#FBD449]">
                        +{overview.demoOffsetMinutes}p
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                aria-label="Đóng bảng giả lập"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Mode Switcher (chỉ hiện sau khi đã mở khóa) */}
            {!needsUnlock && (
            <div className="flex gap-2 border-b border-[#E5E6EB] bg-[#F5F6F8] px-5 py-3">
              <button
                type="button"
                onClick={() => setTab('sim')}
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold transition ${
                  tab === 'sim'
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                <Cpu className="h-4 w-4" />
                Giả lập IoT &amp; Thời gian
              </button>
              <button
                type="button"
                onClick={() => setTab('db')}
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold transition ${
                  tab === 'db'
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                <Database className="h-4 w-4" />
                Soi CSDL 17 Bảng ERD
              </button>
            </div>
            )}

            {/* Inline Feedback Toast */}
            {notice && (
              <div
                className={`mx-5 mt-3 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[13px] font-medium ${
                  notice.ok ? 'bg-[#E6F8EE] text-[#15803D]' : 'bg-[#FDECEC] text-[#DC2626]'
                }`}
              >
                {notice.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
                <span>{notice.msg}</span>
              </div>
            )}

            {/* Drawer Content */}
            {needsUnlock ? (
              <div className="flex flex-1 flex-col justify-center p-6">
                <form
                  onSubmit={handleUnlockManager}
                  className="mx-auto w-full max-w-[380px] space-y-4 rounded-2xl border border-[#E5E7EB] bg-[#FAFAFB] p-6"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#18202C] text-[#FBD449]">
                      <Lock className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="text-[15px] font-bold text-[#111827]">
                        Xác thực quyền Quản lý
                      </div>
                      <div className="text-[12px] text-[#6B7280]">
                        Bảo vệ công cụ CSDL &amp; giả lập trên môi trường vận hành
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-[#374151]">
                      Tên đăng nhập Quản lý
                    </label>
                    <input
                      type="text"
                      required
                      value={unlockUser}
                      onChange={(e) => setUnlockUser(e.target.value)}
                      placeholder="VD: ql01"
                      className="h-11 w-full rounded-xl border border-[#D1D5DB] bg-white px-3.5 font-mono-code text-[14px] font-medium text-[#111827] outline-none focus:border-[#18202C]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-[#374151]">
                      Mật khẩu
                    </label>
                    <input
                      type="password"
                      required
                      value={unlockPw}
                      onChange={(e) => setUnlockPw(e.target.value)}
                      placeholder="Nhập mật khẩu quản lý"
                      className="h-11 w-full rounded-xl border border-[#D1D5DB] bg-white px-3.5 text-[14px] text-[#111827] outline-none focus:border-[#18202C]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={unlockBusy}
                    className="btn-press h-11 w-full cursor-pointer rounded-xl bg-[#18202C] text-[14px] font-semibold text-[#FBD449] hover:bg-[#212936] disabled:opacity-60"
                  >
                    {unlockBusy ? 'Đang xác thực...' : 'Mở khóa bảng Quản lý'}
                  </button>
                </form>
              </div>
            ) : (
            <div className="flex-1 overflow-y-auto p-5">
              {tab === 'sim' ? (
                <div className="space-y-5">
                  {/* Time Travel */}
                  <div className="rounded-2xl bg-[#F5F6F8] p-4">
                    <div className="mb-1 flex items-center gap-2 text-[14px] font-bold text-[#111827]">
                      <Clock className="h-4 w-4 text-[#D97706]" />
                      Tua nhanh đồng hồ hệ thống (Kiểm thử quy tắc 10p &amp; 15p)
                    </div>
                    <p className="mb-3 text-[12px] text-[#6B7280]">
                      Đồng hồ máy chủ cộng dồn tức thì để chứng minh tự động hủy đặt chỗ sau 15 phút, cảnh báo chưa vào ô quá 10 phút, hoặc hết hạn quyền ra bãi 15 phút.
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction('Đã tua nhanh +11 phút (kiểm tra cảnh báo quá 10 phút chưa vào ô).', () =>
                            apiRequest('/api/sim/advance-time', { body: { minutes: 11 } })
                          )
                        }
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2.5 text-[13px] font-semibold text-[#111827] shadow-sm transition hover:bg-[#FEF6DC] disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5 text-[#D97706]" />
                        +11 phút (Test &gt;10p)
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction('Đã tua nhanh +16 phút (tự động quét hết hạn giữ chỗ 15p & quyền ra 15p).', () =>
                            apiRequest('/api/sim/advance-time', { body: { minutes: 16 } })
                          )
                        }
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FBD449] px-3 py-2.5 text-[13px] font-bold text-[#111827] shadow-sm transition hover:bg-[#F5CA32] disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" />
                        +16 phút (Test hết 15p)
                      </button>
                    </div>
                  </div>

                  {/* Quick Bay Sensor Triggers */}
                  <div className="rounded-2xl bg-[#F5F6F8] p-4">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[14px] font-bold text-[#111827]">
                        Giả lập Cảm biến đỗ xe &amp; Gờ chắn ({overview?.activeSessions.length ?? 0} lượt đang mở)
                      </span>
                      <span className="text-[11px] font-medium text-[#6B7280]">Cập nhật SSE tức thì</span>
                    </div>
                    <p className="mb-3 text-[12px] text-[#6B7280]">
                      Gờ chắn luôn <strong>hạ suốt thời gian đỗ</strong> và chỉ <strong>tự nâng lên</strong> khi cảm biến báo xe rời ô, đồng thời giải phóng ô về trạng thái trống.
                    </p>
                    <div className="space-y-2">
                      {(overview?.activeSessions ?? []).map((s) => (
                        <div
                          key={s.MaLuotGui}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 shadow-xs"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[13px] font-bold text-[#111827]">{s.BienSoXeThucTe}</span>
                              <span className="rounded-md bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#374151]">
                                {s.MaODo}
                              </span>
                              <span className="text-[11px] font-semibold text-[#6B7280]">{viLabel(s.TrangThaiLuotGui)}</span>
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[#6B7280]">
                              {s.MaLuotGui} · {viLabel(s.TrangThaiGoChan)}
                            </div>
                          </div>
                          <div className="flex gap-1.5">
                            {s.TrangThaiLuotGui === 'CHO_VAO_O' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  runAction(`Cảm biến ${s.MaODo}: Xe ${s.BienSoXeThucTe} đã đỗ vào ô (đang đỗ).`, () =>
                                    apiRequest(`/api/sessions/${s.MaLuotGui}/sensor-parked`, { method: 'POST' })
                                  )
                                }
                                className="rounded-lg bg-[#E6F8EE] px-2.5 py-1.5 text-[12px] font-semibold text-[#15803D] hover:bg-[#D1F2DF]"
                              >
                                Xe vào ô
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  runAction(`Cảm biến ${s.MaODo}: Xe rời ô — Gờ tự nâng & trả ô TRỐNG.`, () =>
                                    apiRequest(`/api/sessions/${s.MaLuotGui}/sensor-left`, { method: 'POST' })
                                  )
                                }
                                className="rounded-lg bg-[#FEF6DC] px-2.5 py-1.5 text-[12px] font-semibold text-[#B45309] hover:bg-[#FDE9AC]"
                              >
                                Xe rời ô (Nâng gờ)
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Capacity & Reset */}
                  <div className="rounded-2xl bg-[#F5F6F8] p-4">
                    <div className="mb-3 text-[14px] font-bold text-[#111827]">Kịch bản kiểm thử nhanh &amp; Khôi phục dữ liệu</div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction('Đã lấp đầy các ô trống (chừa 1 ô cuối) để kiểm thử cảnh báo hết chỗ.', () =>
                            apiRequest('/api/sim/fill-for-capacity-test', { method: 'POST' })
                          )
                        }
                        className="flex items-center justify-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-[13px] font-semibold text-[#B45309] shadow-sm hover:bg-[#FEF6DC] disabled:opacity-50"
                      >
                        <AlertTriangle className="h-4 w-4" />
                        Làm đầy bãi (chừa 1 ô)
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction('Đã khôi phục toàn bộ 17 bảng CSDL SQLite về dữ liệu gốc ban đầu.', () =>
                            apiRequest('/api/sim/reset', { method: 'POST' })
                          )
                        }
                        className="flex items-center justify-center gap-2 rounded-xl bg-[#212936] px-3.5 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-[#111827] disabled:opacity-50"
                      >
                        <RotateCcw className="h-4 w-4 text-[#FBD449]" />
                        Reset dữ liệu gốc (17 bảng)
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[14px] font-bold text-[#111827]">
                        SQLite Thực tế — {tables.length || 17} / 17 Bảng Chuẩn ERD
                      </div>
                      <div className="text-[12px] text-[#6B7280]">
                        File: <code className="font-mono text-[#111827]">server/data/smarking.db</code> (PRAGMA foreign_keys = ON)
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        loadTableSummaries();
                        loadTableRows(selectedTable);
                      }}
                      className="flex items-center gap-1.5 rounded-xl bg-[#F5F6F8] px-3 py-1.5 text-[12px] font-semibold text-[#111827] hover:bg-[#E5E6EB]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingTable ? 'animate-spin' : ''}`} />
                      Làm mới
                    </button>
                  </div>

                  {/* 17 Table Selector Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {tables.map((t) => {
                      const active = t.name === selectedTable;
                      return (
                        <button
                          key={t.name}
                          type="button"
                          onClick={() => setSelectedTable(t.name)}
                          className={`rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-semibold transition ${
                            active
                              ? 'bg-[#212936] text-[#FBD449] shadow-xs'
                              : 'bg-[#F5F6F8] text-[#374151] hover:bg-[#E5E6EB]'
                          }`}
                        >
                          {t.name}{' '}
                          <span className={active ? 'text-white/80' : 'text-[#6B7280]'}>({t.count})</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Live SQLite Rows Table */}
                  <div className="overflow-hidden rounded-2xl border border-[#E5E6EB] bg-white">
                    <div className="flex items-center justify-between border-b border-[#E5E6EB] bg-[#F5F6F8] px-3.5 py-2">
                      <span className="font-mono text-[12px] font-bold text-[#111827]">
                        SELECT * FROM {selectedTable} LIMIT 100
                      </span>
                      <span className="text-[11px] font-semibold text-[#6B7280]">{rows.length} dòng</span>
                    </div>
                    {rows.length === 0 ? (
                      <div className="p-6 text-center text-[13px] text-[#6B7280]">
                        Bảng <span className="font-mono font-semibold">{selectedTable}</span> hiện chưa có bản ghi nào.
                      </div>
                    ) : (
                      <div className="max-h-[420px] overflow-auto">
                        <table className="w-full border-collapse text-left font-mono text-[11px]">
                          <thead className="sticky top-0 bg-[#F9FAFB] text-[#6B7280]">
                            <tr>
                              {columns.map((col) => (
                                <th
                                  key={col}
                                  className="whitespace-nowrap border-b border-[#E5E6EB] px-3 py-2 font-semibold"
                                >
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F3F4F6]">
                            {rows.map((r, idx) => (
                              <tr key={idx} className="hover:bg-[#F9FAFB]">
                                {columns.map((col) => (
                                  <td
                                    key={col}
                                    className="max-w-[220px] truncate whitespace-nowrap px-3 py-2 text-[#111827]"
                                    title={String(r[col] ?? 'NULL')}
                                  >
                                    {r[col] === null || r[col] === undefined ? (
                                      <span className="text-[#9CA3AF]">NULL</span>
                                    ) : (
                                      String(r[col])
                                    )}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

