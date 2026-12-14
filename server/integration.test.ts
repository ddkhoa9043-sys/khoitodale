import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { ALL_17_TABLES, getDb, setDemoOffsetMinutes } from './db.ts';
import { createApp } from './index.ts';
import { EXTRA_16_SLOTS, ensureExpanded40Slots, seedDemoData } from './seed.ts';

async function api(baseUrl: string, method: string, urlPath: string, body?: unknown) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, data: json };
}

async function runTests() {
  const tmpDbPath = path.join(os.tmpdir(), `smarking-test-${Date.now()}.db`);
  const db = getDb(tmpDbPath);
  seedDemoData(db);
  const { app } = createApp(db);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Verify all 17 ERD tables exist
    const tablesRes = await api(baseUrl, 'GET', '/api/sim/tables');
    assert.equal(tablesRes.status, 200);
    assert.equal(tablesRes.data.tableCount, 17, 'Must have exactly 17 ERD tables');
    for (const t of ALL_17_TABLES) {
      assert.ok(tablesRes.data.tables.some((x: { name: string }) => x.name === t), `Missing table ${t}`);
    }

    // 2. Customer login (hashed password)
    const loginOk = await api(baseUrl, 'POST', '/api/auth/login', { identifier: '51G-889.24', password: 'Smarking@2026' });
    assert.equal(loginOk.status, 200);
    assert.equal(loginOk.data.account.MaTK, 'TK-001');

    // 3. Reserve B1-A04 for 51G-889.24 & verify duplicate reservation is blocked (FR-08)
    const res1 = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: 'PT-001',
      maODo: 'B1-A04',
      arrivalDelayMins: 5,
    });
    assert.equal(res1.status, 201);
    const resDup = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: 'PT-001',
      maODo: 'B1-A03',
      arrivalDelayMins: 5,
    });
    assert.equal(resDup.status, 409, 'Overlapping reservation must be rejected (FR-08)');

    // 4. Entry gate LPR recognizes 51G-889.24 as DAT_TRUOC -> B1-A04 -> lowers stopper GO_HA
    const scan1 = await api(baseUrl, 'POST', '/api/gate/entry/scan', { bienSo: '51G-889.24' });
    assert.equal(scan1.data.loaiKhach, 'DAT_TRUOC');
    assert.equal(scan1.data.assignedSlot.MaODo, 'B1-A04');

    const conf1 = await api(baseUrl, 'POST', '/api/gate/entry/confirm', { bienSo: '51G-889.24', maNV: 'NV02' });
    assert.equal(conf1.status, 201);
    const sessId = conf1.data.session.MaLuotGui;
    assert.equal(conf1.data.session.TrangThaiGoChan, 'GO_HA', 'Stopper must lower on entry (FR-23)');

    // 5. Sensor confirms parked -> pay via VietQR -> idempotent replay check (NFR-15) -> 15m exit pass -> sensor left -> Lane 1 Auto Exit!
    await api(baseUrl, 'POST', `/api/sessions/${sessId}/sensor-parked`);
    const payReq = await api(baseUrl, 'POST', '/api/payments/request', { maLuotGui: sessId, phuongThuc: 'VIETQR' });
    assert.equal(payReq.status, 201);
    const payOk = await api(baseUrl, 'POST', `/api/payments/${payReq.data.MaYeuCau}/confirm`, { channel: 'WEB' });
    assert.equal(payOk.status, 200);
    assert.equal(payOk.data.idempotentReplay, false);

    // Idempotent second call must NOT double-charge!
    const payReplay = await api(baseUrl, 'POST', `/api/payments/${payReq.data.MaYeuCau}/confirm`, { channel: 'WEB' });
    assert.equal(payReplay.data.idempotentReplay, true);

    // Car leaves bay -> bay freed & stopper GO_NANG, session stays open until gate exit (FR-43)
    await api(baseUrl, 'POST', `/api/sessions/${sessId}/sensor-left`);
    const lane1 = await api(baseUrl, 'POST', '/api/gate/exit/lane1', { bienSo: '51G-889.24', executeOpen: true });
    assert.equal(lane1.data.allowed, true);
    assert.equal(lane1.data.opened, true);
    assert.equal(lane1.data.session.TrangThaiLuotGui, 'HOAN_TAT');

    // 6. Overstay >15m test on seeded 51D-638.90 -> Lane 1 MUST reject -> Lane 2 collects +15,000đ & returns 35,000đ change!
    const lane1Over = await api(baseUrl, 'POST', '/api/gate/exit/lane1', { bienSo: '51D-638.90', executeOpen: true });
    assert.equal(lane1Over.data.allowed, false, 'Expired 15m exit pass must be rejected at Lane 1 (FR-42)');

    const lane2Cash = await api(baseUrl, 'POST', '/api/gate/exit/lane2', {
      maLuotGui: 'PS-20261128-0115',
      phuongThuc: 'TIEN_MAT_QUAY',
      tienKhachDua: 50000,
      maNV: 'NV02',
    });
    assert.equal(lane2Cash.status, 200);
    assert.equal(lane2Cash.data.soTienThu, 15000);
    assert.equal(lane2Cash.data.tienThoi, 35000);

    // 7. Duplicate active plate blocked at entry gate (FR-15)
    const dupGate = await api(baseUrl, 'POST', '/api/gate/entry/scan', { bienSo: '51F-552.10' });
    assert.equal(dupGate.data.status, 'DUPLICATE_ACTIVE');
    assert.equal(dupGate.data.canAutoOpen, false);

    // 8. Lost ticket reissue revokes old QR V1 and keeps SAME MaLuotGui (FR-22)
    const reissue = await api(baseUrl, 'POST', '/api/staff/reissue-qr', {
      maLuotGui: 'PS-20261128-0198',
      maNV: 'NV02',
      ghiChu: 'Test xác minh mất vé',
    });
    assert.equal(reissue.status, 201);
    const oldLookup = await api(baseUrl, 'GET', '/api/guest/ticket/QR-20261128-0198-V1');
    assert.equal(oldLookup.status, 410, 'Revoked old QR must return 410 Gone (FR-22)');
    const newLookup = await api(baseUrl, 'GET', `/api/guest/ticket/${reissue.data.newTicket.MaVeQR}`);
    assert.equal(newLookup.status, 200);
    assert.equal(newLookup.data.BienSoChe, '51K-***77');

    // 9. Slot swap creates LICH_SU_DOI_O (FR-30)
    const swap = await api(baseUrl, 'POST', '/api/staff/swap-slot', {
      maLuotGuiCu: 'PS-20261128-0201',
      maODoMoi: 'B1-A03',
      lyDoDoi: 'Ô B1-B03 bị chiếm chỗ',
      maNV: 'NV02',
    });
    assert.equal(swap.status, 201);
    assert.ok(swap.data.MaLuotGuiMoi);

    // 10. Reopen Zone D blocked without 4/4 checklist (FR-51), succeeds with checklist
    const reopenFail = await api(baseUrl, 'POST', '/api/admin/maintenance/BT-039/reopen', {
      checklistCompleted: false,
      maNV: 'QL01',
    });
    assert.equal(reopenFail.status, 400);
    const reopenOk = await api(baseUrl, 'POST', '/api/admin/maintenance/BT-039/reopen', {
      checklistCompleted: true,
      maNV: 'QL01',
    });
    assert.equal(reopenOk.status, 200);

    // 11. Time travel expires 15m reservation automatically
    const resTemp = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: 'PT-001',
      maODo: 'B1-A02',
      arrivalDelayMins: 0,
    });
    assert.equal(resTemp.status, 201);
    await api(baseUrl, 'POST', '/api/sim/advance-time', { minutes: 20 });
    const dashAfter = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
    const expiredObj = dashAfter.data.reservations.find((r: { MaDatCho: string }) => r.MaDatCho === resTemp.data.MaDatCho);
    assert.equal(expiredObj.TrangThaiDatCho, 'HET_HAN', 'Reservation must auto-expire after +20m');
    assert.equal(expiredObj.remainingSec, 0, 'Expired reservation must have remainingSec = 0');

    // 12. POST /api/fees/estimate (90m = 30k, 180m = 45k, 1440m capped at 180k, clamp & validation)
    const est90 = await api(baseUrl, 'POST', '/api/fees/estimate', { durationMinutes: 90 });
    assert.equal(est90.status, 200);
    assert.equal(est90.data.totalFee, 30000);
    assert.equal(est90.data.extraHours, 0);
    assert.equal(est90.data.cappedByDailyMax, false);

    const est180 = await api(baseUrl, 'POST', '/api/fees/estimate', { durationMinutes: 180 });
    assert.equal(est180.status, 200);
    assert.equal(est180.data.totalFee, 45000);
    assert.equal(est180.data.extraHours, 1);
    assert.equal(est180.data.extraFee, 15000);
    assert.equal(est180.data.cappedByDailyMax, false);

    const est1440 = await api(baseUrl, 'POST', '/api/fees/estimate', { durationMinutes: 1440 });
    assert.equal(est1440.status, 200);
    assert.equal(est1440.data.totalFee, 180000);
    assert.equal(est1440.data.maxDailyFee, 180000);
    assert.equal(est1440.data.cappedByDailyMax, true);

    const estDefault = await api(baseUrl, 'POST', '/api/fees/estimate', {});
    assert.equal(estDefault.status, 200);
    assert.equal(estDefault.data.durationMinutes, 120);
    assert.equal(estDefault.data.totalFee, 30000);

    const estClamped = await api(baseUrl, 'POST', '/api/fees/estimate', { durationMinutes: 50000 });
    assert.equal(estClamped.status, 200);
    assert.equal(estClamped.data.durationMinutes, 10080);

    const estBadZero = await api(baseUrl, 'POST', '/api/fees/estimate', { durationMinutes: 0 });
    assert.equal(estBadZero.status, 400);
    const estBadNeg = await api(baseUrl, 'POST', '/api/fees/estimate', { durationMinutes: -30 });
    assert.equal(estBadNeg.status, 400);
    const estBadStr = await api(baseUrl, 'POST', '/api/fees/estimate', { durationMinutes: 'abc' });
    assert.equal(estBadStr.status, 400);

    // 13. PATCH /api/customer/:maTK/profile (validation + update + dashboard NgayTao)
    const profBadEmail = await api(baseUrl, 'PATCH', '/api/customer/TK-001/profile', {
      hoTen: 'Nguyễn Minh Tuấn',
      email: 'email-sai-dinh-dang',
    });
    assert.equal(profBadEmail.status, 400);

    const profShortName = await api(baseUrl, 'PATCH', '/api/customer/TK-001/profile', {
      hoTen: 'A',
      email: 'a@b.com',
    });
    assert.equal(profShortName.status, 400);

    const profOk = await api(baseUrl, 'PATCH', '/api/customer/TK-001/profile', {
      hoTen: 'Nguyễn Minh Tuấn Pro',
      email: 'minhtuan.pro@smarking.vn',
    });
    assert.equal(profOk.status, 200);
    assert.equal(profOk.data.ok, true);
    assert.equal(profOk.data.account.HoTen, 'Nguyễn Minh Tuấn Pro');
    assert.equal(profOk.data.account.Email, 'minhtuan.pro@smarking.vn');
    assert.ok(profOk.data.account.NgayTao, 'account must include NgayTao');

    const dashProfile = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
    assert.equal(dashProfile.data.account.HoTen, 'Nguyễn Minh Tuấn Pro');
    assert.equal(dashProfile.data.account.Email, 'minhtuan.pro@smarking.vn');
    assert.ok(dashProfile.data.account.NgayTao, 'dashboard.account must include NgayTao');

    // 14. POST /api/customer/:maTK/password (wrong old 400, change ok, relogin ok, restore ok)
    const pwdWrong = await api(baseUrl, 'POST', '/api/customer/TK-001/password', {
      currentPassword: 'WrongPassword',
      newPassword: 'NewPassword@2026',
    });
    assert.equal(pwdWrong.status, 400);

    const pwdShort = await api(baseUrl, 'POST', '/api/customer/TK-001/password', {
      currentPassword: 'Smarking@2026',
      newPassword: '123',
    });
    assert.equal(pwdShort.status, 400);

    const pwdSame = await api(baseUrl, 'POST', '/api/customer/TK-001/password', {
      currentPassword: 'Smarking@2026',
      newPassword: 'Smarking@2026',
    });
    assert.equal(pwdSame.status, 400);

    const pwdOk = await api(baseUrl, 'POST', '/api/customer/TK-001/password', {
      currentPassword: 'Smarking@2026',
      newPassword: 'NewPassword@2026',
    });
    assert.equal(pwdOk.status, 200);
    assert.equal(pwdOk.data.ok, true);

    const loginOldFail = await api(baseUrl, 'POST', '/api/auth/login', {
      identifier: '51G-889.24',
      password: 'Smarking@2026',
    });
    assert.equal(loginOldFail.status, 401);

    const loginNewOk = await api(baseUrl, 'POST', '/api/auth/login', {
      identifier: '51G-889.24',
      password: 'NewPassword@2026',
    });
    assert.equal(loginNewOk.status, 200);
    assert.equal(loginNewOk.data.account.MaTK, 'TK-001');

    const pwdRestore = await api(baseUrl, 'POST', '/api/customer/TK-001/password', {
      currentPassword: 'NewPassword@2026',
      newPassword: 'Smarking@2026',
    });
    assert.equal(pwdRestore.status, 200);

    // 15. DELETE /api/customer/:maTK/vehicles/:maPT, remainingSec > 0, NGUNG_DUNG protection & re-add
    // 15a. Cannot remove vehicle currently parked (PT-002 / 51H-402.18 in PS-20261128-0139)
    const delParked = await api(baseUrl, 'DELETE', '/api/customer/TK-001/vehicles/PT-002');
    assert.equal(delParked.status, 409, 'Must block deleting vehicle in active parking session');

    // 15b. Cannot remove sole active vehicle (TK-002 only has PT-003)
    const delLast = await api(baseUrl, 'DELETE', '/api/customer/TK-002/vehicles/PT-003');
    assert.equal(delLast.status, 409, 'Must block deleting sole active vehicle');

    // 15c. Create active reservation -> verify remainingSec > 0 & block deleting reserved vehicle
    const resLive = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: 'PT-001',
      maODo: 'B1-A02',
      arrivalDelayMins: 10,
    });
    assert.equal(resLive.status, 201);

    const dashWithRes = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
    const liveResObj = dashWithRes.data.reservations.find(
      (r: { MaDatCho: string }) => r.MaDatCho === resLive.data.MaDatCho
    );
    assert.equal(liveResObj.TrangThaiDatCho, 'GIU_CHO');
    assert.ok(typeof liveResObj.remainingSec === 'number' && liveResObj.remainingSec > 0, 'GIU_CHO reservation must have remainingSec > 0');

    const delReserved = await api(baseUrl, 'DELETE', '/api/customer/TK-001/vehicles/PT-001');
    assert.equal(delReserved.status, 409, 'Must block deleting vehicle with active GIU_CHO reservation');

    const cancelLive = await api(baseUrl, 'POST', `/api/reservations/${resLive.data.MaDatCho}/cancel`);
    assert.equal(cancelLive.status, 200);

    // 15d. Add new vehicle -> set default -> remove it -> auto-promote PT-001 -> hidden in dashboard -> re-add reactivates
    const addVeh = await api(baseUrl, 'POST', '/api/customer/TK-001/vehicles', {
      bienSoXe: '51K-999.88',
      soGiayDangKiXe: '11223344',
      setDefault: false,
    });
    assert.equal(addVeh.status, 201);
    const maPtNew = addVeh.data.MaPhuongTien;

    const setDefNew = await api(baseUrl, 'POST', `/api/customer/TK-001/vehicles/${maPtNew}/default`);
    assert.equal(setDefNew.status, 200);

    const delNew = await api(baseUrl, 'DELETE', `/api/customer/TK-001/vehicles/${maPtNew}`);
    assert.equal(delNew.status, 200);
    assert.equal(delNew.data.ok, true);
    assert.equal(delNew.data.maPhuongTien, maPtNew);

    const dashAfterDel = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
    assert.ok(
      !dashAfterDel.data.vehicles.some((v: { MaPhuongTien: string }) => v.MaPhuongTien === maPtNew),
      'Dashboard must hide NGUNG_DUNG vehicles'
    );
    const pt001AfterDel = dashAfterDel.data.vehicles.find((v: { MaPhuongTien: string }) => v.MaPhuongTien === 'PT-001');
    assert.equal(pt001AfterDel.TrangThaiPhuongTien, 'MAC_DINH', 'Removing default vehicle must auto-promote next active vehicle');

    // NGUNG_DUNG protection on default, reservation, and other account add
    const defRemoved = await api(baseUrl, 'POST', `/api/customer/TK-001/vehicles/${maPtNew}/default`);
    assert.equal(defRemoved.status, 404);
    const resRemoved = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: maPtNew,
      maODo: 'B1-A02',
      arrivalDelayMins: 5,
    });
    assert.equal(resRemoved.status, 404);
    const otherAccAdd = await api(baseUrl, 'POST', '/api/customer/TK-002/vehicles', {
      bienSoXe: '51K-999.88',
      soGiayDangKiXe: '99887766',
      setDefault: false,
    });
    assert.equal(otherAccAdd.status, 409, 'Other account cannot steal a NGUNG_DUNG plate');

    // Re-add removed plate by same owner -> reactivates cleanly!
    const reAddVeh = await api(baseUrl, 'POST', '/api/customer/TK-001/vehicles', {
      bienSoXe: '51K-999.88',
      soGiayDangKiXe: '55667788',
      setDefault: false,
    });
    assert.equal(reAddVeh.status, 201);
    assert.equal(reAddVeh.data.MaPhuongTien, maPtNew, 'Re-adding removed vehicle must reactivate existing record');

    const dashAfterReAdd = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
    const reactivatedVeh = dashAfterReAdd.data.vehicles.find((v: { MaPhuongTien: string }) => v.MaPhuongTien === maPtNew);
    assert.ok(reactivatedVeh, 'Reactivated vehicle must appear in dashboard');
    assert.equal(reactivatedVeh.SoGiayDangKiXe, '55667788');
    assert.equal(reactivatedVeh.TrangThaiPhuongTien, 'HOAT_DONG');

    // 16. POST /api/customer/support (creates SU_CO visible in /api/overview incidents)
    const supBadType = await api(baseUrl, 'POST', '/api/customer/support', {
      maTK: 'TK-001',
      maLuotGui: 'PS-20261128-0139',
      loaiSuCo: 'INVALID_TYPE',
    });
    assert.equal(supBadType.status, 400);

    const supWrongOwner = await api(baseUrl, 'POST', '/api/customer/support', {
      maTK: 'TK-001',
      maLuotGui: 'PS-20261128-0198',
      loaiSuCo: 'HO_TRO_KHACH',
    });
    assert.equal(supWrongOwner.status, 404);

    const supCompleted = await api(baseUrl, 'POST', '/api/customer/support', {
      maTK: 'TK-001',
      maLuotGui: 'PS-20261126-0088',
      loaiSuCo: 'HO_TRO_KHACH',
    });
    assert.equal(supCompleted.status, 409);

    const supOk = await api(baseUrl, 'POST', '/api/customer/support', {
      maTK: 'TK-001',
      maLuotGui: 'PS-20261128-0139',
      loaiSuCo: 'O_BI_CHIEM',
      moTa: 'Cần nhân viên hỗ trợ kiểm tra vị trí đỗ B2-A08.',
    });
    assert.equal(supOk.status, 201);
    assert.ok(supOk.data.MaSuCo);
    assert.equal(supOk.data.MaODo, 'B2-A08');
    assert.equal(supOk.data.MaLuotGui, 'PS-20261128-0139');

    const overviewAfterSup = await api(baseUrl, 'GET', '/api/overview');
    const createdInc = overviewAfterSup.data.incidents.find(
      (i: { MaSuCo: string }) => i.MaSuCo === supOk.data.MaSuCo
    );
    assert.ok(createdInc, 'Created customer support incident must appear in /api/overview incidents');
    assert.equal(createdInc.TrangThaiSuCo, 'CHO_XAC_MINH');
    assert.equal(createdInc.LoaiSuCo, 'O_BI_CHIEM');
    assert.equal(createdInc.MaODo, 'B2-A08');
    assert.equal(createdInc.MaLuotGui, 'PS-20261128-0139');

    // 17. Verify expanded 40-slot lot (20 B1 + 20 B2) in /api/overview
    assert.equal(overviewAfterSup.data.capacity.total, 40, 'Total capacity must be 40 slots');
    assert.equal(overviewAfterSup.data.capacity.b1Total, 20, 'B1 must have 20 slots');
    assert.equal(overviewAfterSup.data.capacity.b2Total, 20, 'B2 must have 20 slots');
    assert.equal(overviewAfterSup.data.slots.length, 40);
    for (const [maO] of EXTRA_16_SLOTS) {
      const slot = overviewAfterSup.data.slots.find((s: { MaODo: string }) => s.MaODo === maO);
      assert.ok(slot, `Missing expanded slot ${maO}`);
      assert.ok(slot.GoChanId, `Missing barrier device for ${maO}`);
      assert.ok(slot.CamBienId, `Missing sensor device for ${maO}`);
    }

    // 18. Concurrent reservations for 2 different vehicles under the same account (TK-001)
    const multiRes1 = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: 'PT-001',
      maODo: 'B1-A07',
      arrivalDelayMins: 10,
    });
    assert.equal(multiRes1.status, 201);

    const multiRes2 = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: maPtNew,
      maODo: 'B2-A03',
      arrivalDelayMins: 15,
    });
    assert.equal(multiRes2.status, 201);

    const dashMulti = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
    const activeResList = dashMulti.data.reservations.filter(
      (r: { TrangThaiDatCho: string }) => r.TrangThaiDatCho === 'GIU_CHO'
    );
    assert.equal(activeResList.length, 2, 'Account must be able to hold 2 concurrent GIU_CHO reservations for 2 vehicles');
    const r1 = activeResList.find((r: { MaDatCho: string }) => r.MaDatCho === multiRes1.data.MaDatCho);
    const r2 = activeResList.find((r: { MaDatCho: string }) => r.MaDatCho === multiRes2.data.MaDatCho);
    assert.ok(r1 && r1.remainingSec > 0, 'First concurrent reservation must have remainingSec > 0');
    assert.ok(r2 && r2.remainingSec > 0, 'Second concurrent reservation must have remainingSec > 0');

    // Cancel first reservation -> second must remain GIU_CHO with remainingSec > 0
    const cancelMulti1 = await api(baseUrl, 'POST', `/api/reservations/${multiRes1.data.MaDatCho}/cancel`);
    assert.equal(cancelMulti1.status, 200);

    const dashAfterCancel1 = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
    const r1After = dashAfterCancel1.data.reservations.find(
      (r: { MaDatCho: string }) => r.MaDatCho === multiRes1.data.MaDatCho
    );
    const r2After = dashAfterCancel1.data.reservations.find(
      (r: { MaDatCho: string }) => r.MaDatCho === multiRes2.data.MaDatCho
    );
    assert.equal(r1After.TrangThaiDatCho, 'DA_HUY');
    assert.equal(r1After.remainingSec, 0);
    assert.equal(r2After.TrangThaiDatCho, 'GIU_CHO', 'Cancelling 1st reservation must not affect 2nd reservation');
    assert.ok(r2After.remainingSec > 0);

    // Cancel second reservation cleanly
    const cancelMulti2 = await api(baseUrl, 'POST', `/api/reservations/${multiRes2.data.MaDatCho}/cancel`);
    assert.equal(cancelMulti2.status, 200);

    // 19. Idempotency & non-destructive 24 -> 40 upgrade via ensureExpanded40Slots(db)
    const devCountBefore = (db.prepare(`SELECT COUNT(*) AS c FROM THIET_BI`).get() as { c: number }).c;
    assert.equal(ensureExpanded40Slots(db), 0, 'Repeated ensureExpanded40Slots on 40-slot DB must insert 0 rows');
    assert.equal(ensureExpanded40Slots(db), 0, 'Second repeated ensureExpanded40Slots must still insert 0 rows');
    assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM O_DO_XE`).get() as { c: number }).c, 40);
    assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM THIET_BI`).get() as { c: number }).c, devCountBefore);

    // Simulate legacy 24-slot runtime DB -> createApp() upgrades to 40 slots without touching existing accounts/sessions
    const legacyDbPath = path.join(os.tmpdir(), `smarking-legacy24-${Date.now()}.db`);
    const legacyDb = getDb(legacyDbPath);
    try {
      seedDemoData(legacyDb);
      const extraIds = EXTRA_16_SLOTS.map(([maO]) => maO);
      for (const maO of extraIds) {
        legacyDb.prepare(`DELETE FROM THIET_BI WHERE MaODo = ?`).run(maO);
        legacyDb.prepare(`DELETE FROM O_DO_XE WHERE MaODo = ?`).run(maO);
      }
      assert.equal((legacyDb.prepare(`SELECT COUNT(*) AS c FROM O_DO_XE`).get() as { c: number }).c, 24);
      assert.equal((legacyDb.prepare(`SELECT COUNT(*) AS c FROM THIET_BI`).get() as { c: number }).c, 58);

      // Update TK-001 name to verify existing runtime data is preserved 100%
      legacyDb.prepare(`UPDATE TAI_KHOAN SET HoTen = ? WHERE MaTK = 'TK-001'`).run('Khách Runtime Hiện Có');

      createApp(legacyDb);
      assert.equal((legacyDb.prepare(`SELECT COUNT(*) AS c FROM O_DO_XE`).get() as { c: number }).c, 40);
      assert.equal((legacyDb.prepare(`SELECT COUNT(*) AS c FROM THIET_BI`).get() as { c: number }).c, 90);
      const preservedAcc = legacyDb.prepare(`SELECT HoTen FROM TAI_KHOAN WHERE MaTK = 'TK-001'`).get() as { HoTen: string };
      assert.equal(preservedAcc.HoTen, 'Khách Runtime Hiện Có', 'Upgrade must preserve all existing accounts & runtime data');
      assert.equal(ensureExpanded40Slots(legacyDb), 0, 'Post-upgrade call must be idempotent');
    } finally {
      legacyDb.close();
      try {
        fs.unlinkSync(legacyDbPath);
      } catch {}
    }

    // 20. POST /api/admin/tariff/simulate with draft comparison & backward compatibility
    const simDraft = await api(baseUrl, 'POST', '/api/admin/tariff/simulate', {
      durationMinutes: 180,
      phiToiThieu: 40000,
      giaGioTiep: 20000,
      phiToiDaNgay: 200000,
    });
    assert.equal(simDraft.status, 200);
    assert.equal(simDraft.data.totalFee, 45000, 'Top-level totalFee must stay backward-compatible with current tariff');
    assert.equal(simDraft.data.current.totalFee, 45000);
    assert.equal(simDraft.data.draft.totalFee, 60000);
    assert.equal(simDraft.data.draft.maBieuPhi, 'DRAFT');
    assert.equal(simDraft.data.diff, 15000);

    const simNoDraft = await api(baseUrl, 'POST', '/api/admin/tariff/simulate', { durationMinutes: 180 });
    assert.equal(simNoDraft.status, 200);
    assert.equal(simNoDraft.data.diff, 0);
    assert.equal(simNoDraft.data.draft.totalFee, simNoDraft.data.current.totalFee);

    const simNegBase = await api(baseUrl, 'POST', '/api/admin/tariff/simulate', {
      durationMinutes: 180,
      phiToiThieu: -5000,
    });
    assert.equal(simNegBase.status, 400, 'Negative draft fee must return 400');

    const simNaNHourly = await api(baseUrl, 'POST', '/api/admin/tariff/simulate', {
      durationMinutes: 180,
      giaGioTiep: 'abc',
    });
    assert.equal(simNaNHourly.status, 400, 'NaN draft fee must return 400');

    // 21. GET /api/admin/audit-logs search & filter by q, event, actor, limit
    const auditAll = await api(baseUrl, 'GET', '/api/admin/audit-logs?limit=50');
    assert.equal(auditAll.status, 200);
    assert.ok(auditAll.data.total > 0 && Array.isArray(auditAll.data.logs) && auditAll.data.logs.length > 0);
    assert.ok(auditAll.data.logs.length <= 50);

    const auditFiltered = await api(
      baseUrl,
      'GET',
      '/api/admin/audit-logs?q=BT-039&event=BAO_TRI&actor=QUAN_LY&limit=50'
    );
    assert.equal(auditFiltered.status, 200);
    assert.ok(auditFiltered.data.total >= 1 && auditFiltered.data.logs.length >= 1, 'Must find BT-039 maintenance audit log');
    for (const log of auditFiltered.data.logs as Array<{
      LoaiSuKien: string;
      LoaiTacNhan: string;
      HanhDong: string;
      NoiDungChiTiet: string | null;
      MaDoiTuong: string | null;
    }>) {
      assert.equal(log.LoaiSuKien, 'BAO_TRI');
      assert.equal(log.LoaiTacNhan, 'QUAN_LY');
      const combined = `${log.HanhDong ?? ''} ${log.NoiDungChiTiet ?? ''} ${log.MaDoiTuong ?? ''}`.toLowerCase();
      assert.ok(combined.includes('bt-039'), 'Filtered log must match keyword BT-039');
    }

    const auditLimitOne = await api(baseUrl, 'GET', '/api/admin/audit-logs?limit=1');
    assert.equal(auditLimitOne.status, 200);
    assert.equal(auditLimitOne.data.logs.length, 1);
    assert.ok(auditLimitOne.data.total >= 1);

    // 22. POST /api/staff/devices/:maThietBi/report-issue -> 201 creates SU_CO visible in /api/overview, 404 for unknown device
    const repNotFound = await api(baseUrl, 'POST', '/api/staff/devices/TB-KHONG-TON-TAI/report-issue', {
      maNV: 'NV02',
      moTa: 'Test thiết bị không tồn tại',
    });
    assert.equal(repNotFound.status, 404);

    const repOk = await api(baseUrl, 'POST', '/api/staff/devices/TB-PR-01/report-issue', {
      maNV: 'NV02',
      moTa: 'Máy in vé chính TB-PR-01 báo đèn đỏ, cần kỹ thuật kiểm tra cụm cắt giấy.',
    });
    assert.equal(repOk.status, 201);
    assert.ok(repOk.data.MaSuCo);
    assert.equal(repOk.data.MaThietBi, 'TB-PR-01');

    const overviewAfterRep = await api(baseUrl, 'GET', '/api/overview');
    const devInc = overviewAfterRep.data.incidents.find(
      (i: { MaSuCo: string }) => i.MaSuCo === repOk.data.MaSuCo
    );
    assert.ok(devInc, 'Reported device issue must appear in /api/overview incidents');
    assert.equal(devInc.LoaiSuCo, 'THIET_BI');
    assert.equal(devInc.TrangThaiSuCo, 'CHO_XAC_MINH');
    assert.equal(devInc.MaThietBi, 'TB-PR-01');
    assert.equal(devInc.MaNV, 'NV02');

    const auditDevRep = await api(
      baseUrl,
      'GET',
      `/api/admin/audit-logs?q=${encodeURIComponent(repOk.data.MaSuCo)}&event=SU_CO&actor=NHAN_VIEN&limit=10`
    );
    assert.equal(auditDevRep.status, 200);
    assert.equal(auditDevRep.data.total, 1, 'Device issue report must be recorded in NHAT_KI_HE_THONG');

    // 23. POST /api/reservations with explicit expectedArrival + expectedDurationHours & validation
    const pastArrival = new Date(Date.now() - 30 * 60_000);
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const toLocalIsoMinute = (d: Date) =>
      `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

    const resPast = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: 'PT-001',
      maODo: 'B1-A04',
      expectedArrival: toLocalIsoMinute(pastArrival),
      expectedDurationHours: 3,
    });
    assert.equal(resPast.status, 400, 'Expected arrival in the past must return 400');

    const resBadDur = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: 'PT-001',
      maODo: 'B1-A04',
      expectedDurationHours: 48,
    });
    assert.equal(resBadDur.status, 400, 'Duration > 24h must return 400');

    const overviewNowRes = await api(baseUrl, 'GET', '/api/overview');
    const serverNowDate = new Date(String(overviewNowRes.data.now).replace(' ', 'T'));
    const futureArrival = new Date(serverNowDate.getTime() + 45 * 60_000);
    const resScheduled = await api(baseUrl, 'POST', '/api/reservations', {
      maTK: 'TK-001',
      maPhuongTien: 'PT-001',
      maODo: 'B1-A04',
      expectedArrival: toLocalIsoMinute(futureArrival),
      expectedDurationHours: 4,
    });
    assert.equal(resScheduled.status, 201, 'Scheduled reservation with expectedArrival & duration must succeed');
    assert.equal(resScheduled.data.expectedDurationHours, 4);
    assert.equal(resScheduled.data.estimatedFee.totalFee, 60000, '4 hours must calculate 30k + 2*15k = 60k via feeEngine');
    const scheduledExp = new Date(String(resScheduled.data.ThoiDiemHetHan).replace(' ', 'T'));
    const scheduledArr = new Date(String(resScheduled.data.GioDuKienDen).replace(' ', 'T'));
    assert.equal(
      Math.round((scheduledExp.getTime() - scheduledArr.getTime()) / 60_000),
      15,
      'Hold expiry must remain exactly GioDuKienDen + 15 minutes'
    );
    const cancelScheduled = await api(baseUrl, 'POST', `/api/reservations/${resScheduled.data.MaDatCho}/cancel`);
    assert.equal(cancelScheduled.status, 200);

    // 24. GET /api/health & Production /api/sim/* manager token guard
    const healthRes = await api(baseUrl, 'GET', '/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.data.ok, true);
    assert.equal(healthRes.data.totalSlots, 40);

    process.env.REQUIRE_SIM_AUTH = '1';
    try {
      const unauthSim = await api(baseUrl, 'POST', '/api/sim/reset');
      assert.equal(unauthSim.status, 403, 'Unauthenticated /api/sim/reset must be blocked with 403 in production');

      const staffLogin = await api(baseUrl, 'POST', '/api/staff/login', {
        tenDangNhap: 'nv02',
        password: '123456',
      });
      assert.equal(staffLogin.status, 200);
      assert.equal(staffLogin.data.simToken, undefined, 'Non-manager staff must not receive simToken');

      const mgrLogin = await api(baseUrl, 'POST', '/api/staff/login', {
        tenDangNhap: 'ql01',
        password: '123456',
      });
      assert.equal(mgrLogin.status, 200);
      assert.ok(typeof mgrLogin.data.simToken === 'string' && mgrLogin.data.simToken.length > 16);

      const authTablesRes = await fetch(`${baseUrl}/api/sim/tables`, {
        headers: { 'x-smarking-admin-token': mgrLogin.data.simToken },
      });
      assert.equal(authTablesRes.status, 200, 'Authenticated manager token must access /api/sim/tables');
    } finally {
      delete process.env.REQUIRE_SIM_AUTH;
    }

    // 25. Prepaid booked duration package (e.g. 6 hours) vs 15-minute exit pass
    {
      setDemoOffsetMinutes(0);
      const ov25 = await api(baseUrl, 'GET', '/api/overview');
      const freeSlot25 = ov25.data.slots.find(
        (s: { TrangThaiODo: string; ChoPhepCapPhat: number }) =>
          s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1
      );
      assert.ok(freeSlot25, 'Need a free slot for test #25');

      const now25 = new Date(String(ov25.data.now).replace(' ', 'T'));
      const resv6h = await api(baseUrl, 'POST', '/api/reservations', {
        maTK: 'TK-001',
        maPhuongTien: 'PT-001',
        maODo: freeSlot25.MaODo,
        expectedArrival: toLocalIsoMinute(new Date(now25.getTime() + 5 * 60_000)),
        expectedDurationHours: 6,
      });
      assert.equal(resv6h.status, 201, '6-hour reservation must succeed');
      assert.equal(resv6h.data.expectedDurationHours, 6);

      const entry6h = await api(baseUrl, 'POST', '/api/gate/entry/confirm', {
        bienSo: '51G-889.24',
        maNV: 'NV02',
      });
      assert.equal(entry6h.status, 201);
      const sess6hId = entry6h.data.session.MaLuotGui as string;
      assert.equal(entry6h.data.session.bookedDurationHours, 6);
      assert.equal(entry6h.data.session.prepaidPackage.totalFee, 90000);
      assert.equal(entry6h.data.session.prepaidPackage.isPrepaidComplete, false);

      // Pay full 6-hour package right away
      const payReq6h = await api(baseUrl, 'POST', '/api/payments/request', {
        maLuotGui: sess6hId,
        phuongThuc: 'VIETQR',
        payMode: 'BOOKED_PACKAGE',
      });
      assert.equal(payReq6h.status, 201);
      assert.equal(payReq6h.data.payMode, 'BOOKED_PACKAGE');
      assert.equal(payReq6h.data.SoTienYeuCau, 90000, '6h booked package must charge 90,000đ');

      const payConfirm6h = await api(
        baseUrl,
        'POST',
        `/api/payments/${payReq6h.data.MaYeuCau}/confirm`,
        { channel: 'WEB' }
      );
      assert.equal(payConfirm6h.status, 200);
      assert.equal(payConfirm6h.data.grantedPackageHours, 6);
      assert.equal(payConfirm6h.data.session.prepaidPackage.isPrepaidComplete, true);
      assert.equal(payConfirm6h.data.session.fee.dueAmount, 0);
      assert.ok(
        payConfirm6h.data.session.exitPassRemainingSec >= 360 * 60,
        'Prepaid 6h package must grant at least 6h (+15m grace) before expiry'
      );

      // Fast-forward +3 hours (180 min): still valid, dueAmount = 0
      setDemoOffsetMinutes(180);
      const ov3h = await api(baseUrl, 'GET', '/api/overview');
      const sessAt3h = ov3h.data.activeSessions.find((s: { MaLuotGui: string }) => s.MaLuotGui === sess6hId);
      assert.ok(sessAt3h, 'Session must remain active after 3h');
      assert.equal(sessAt3h.exitPassValid, true);
      assert.equal(sessAt3h.fee.dueAmount, 0);

      // Fast-forward to +6h10m (370 min): inside 15-min exit grace window -> still 0đ & Lane 1 allowed!
      setDemoOffsetMinutes(370);
      const lane1Grace = await api(baseUrl, 'POST', '/api/gate/exit/lane1', {
        bienSo: '51G-889.24',
        executeOpen: false,
      });
      assert.equal(lane1Grace.status, 200);
      assert.equal(lane1Grace.data.allowed, true, 'Within 6h + 15m grace window, Lane 1 must allow exit');
      assert.equal(lane1Grace.data.session.fee.dueAmount, 0);

      // Fast-forward to +6h25m (385 min): past 6h15m -> exit pass expired & overtime fee charged!
      setDemoOffsetMinutes(385);
      const lane1Over = await api(baseUrl, 'POST', '/api/gate/exit/lane1', {
        bienSo: '51G-889.24',
        executeOpen: false,
      });
      assert.equal(lane1Over.status, 200);
      assert.equal(lane1Over.data.allowed, false, 'Past 6h15m, Lane 1 must deny and route to Lane 2');
      assert.ok(lane1Over.data.session.fee.dueAmount > 0, 'Overtime beyond 6h15m must incur additional fee');

      // Cleanly settle & close via Lane 2 and restore clock
      const settle25 = await api(baseUrl, 'POST', '/api/gate/exit/lane2', {
        maLuotGui: sess6hId,
        phuongThuc: 'TIEN_MAT_QUAY',
        tienKhachDua: 500000,
        maNV: 'NV02',
      });
      assert.equal(settle25.status, 200);
      setDemoOffsetMinutes(0);
    }

    // 26. Early arrival handling (e.g. booked for Day 25, arriving early on Day 24)
    {
      const ov26 = await api(baseUrl, 'GET', '/api/overview');
      const freeSlots26 = ov26.data.slots.filter(
        (s: { TrangThaiODo: string; ChoPhepCapPhat: number }) =>
          s.TrangThaiODo === 'TRONG' && s.ChoPhepCapPhat === 1
      );
      assert.ok(freeSlots26.length >= 2, 'Need at least 2 free slots for test #26');
      const slotA = freeSlots26[0].MaODo as string;
      const slotB = freeSlots26[1].MaODo as string;
      const now26 = new Date(String(ov26.data.now).replace(' ', 'T'));
      const tomorrowArrival = toLocalIsoMinute(new Date(now26.getTime() + 24 * 3600_000));

      // Case A: Booked bay is free/held -> activate early on the same bay & update account
      const resvA = await api(baseUrl, 'POST', '/api/reservations', {
        maTK: 'TK-001',
        maPhuongTien: 'PT-001',
        maODo: slotA,
        expectedArrival: tomorrowArrival,
        expectedDurationHours: 5,
      });
      assert.equal(resvA.status, 201);

      const scanEarlyA = await api(baseUrl, 'POST', '/api/gate/entry/scan', {
        bienSo: '51G-889.24',
      });
      assert.equal(scanEarlyA.status, 200);
      assert.equal(scanEarlyA.data.status, 'READY');
      assert.equal(scanEarlyA.data.earlyArrival, true);
      assert.equal(scanEarlyA.data.reassignedFromSlot, null);
      assert.equal(scanEarlyA.data.assignedSlot.MaODo, slotA);

      const confirmEarlyA = await api(baseUrl, 'POST', '/api/gate/entry/confirm', {
        bienSo: '51G-889.24',
        maNV: 'NV02',
      });
      assert.equal(confirmEarlyA.status, 201);
      assert.equal(confirmEarlyA.data.earlyArrival, true);
      assert.equal(confirmEarlyA.data.reassignedFromSlot, null);
      assert.ok(confirmEarlyA.data.originalExpectedArrival, 'Must return originalExpectedArrival for Staff confirmation banner');
      assert.equal(confirmEarlyA.data.session.MaODo, slotA);
      assert.equal(confirmEarlyA.data.session.bookedDurationHours, 5);

      const dashA = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
      const updatedResvA = dashA.data.reservations.find(
        (r: { MaDatCho: string }) => r.MaDatCho === resvA.data.MaDatCho
      );
      assert.equal(updatedResvA.TrangThaiDatCho, 'DA_NHAN_O');

      // Close session A cleanly
      const settleA = await api(baseUrl, 'POST', '/api/gate/exit/lane2', {
        maLuotGui: confirmEarlyA.data.session.MaLuotGui,
        phuongThuc: 'TIEN_MAT_QUAY',
        tienKhachDua: 500000,
        maNV: 'NV02',
      });
      assert.equal(settleA.status, 200);

      // Case B: Booked bay becomes unavailable (BAO_TRI) -> auto-assign replacement bay & update DAT_CHO
      const resvB = await api(baseUrl, 'POST', '/api/reservations', {
        maTK: 'TK-001',
        maPhuongTien: 'PT-001',
        maODo: slotB,
        expectedArrival: tomorrowArrival,
        expectedDurationHours: 4,
      });
      assert.equal(resvB.status, 201);

      db.prepare(`UPDATE O_DO_XE SET TrangThaiODo = 'BAO_TRI', ChoPhepCapPhat = 0 WHERE MaODo = ?`).run(
        slotB
      );

      const scanEarlyB = await api(baseUrl, 'POST', '/api/gate/entry/scan', {
        bienSo: '51G-889.24',
      });
      assert.equal(scanEarlyB.status, 200);
      assert.equal(scanEarlyB.data.status, 'READY');
      assert.equal(scanEarlyB.data.earlyArrival, true);
      assert.equal(scanEarlyB.data.reassignedFromSlot, slotB);
      assert.ok(scanEarlyB.data.assignedSlot.MaODo && scanEarlyB.data.assignedSlot.MaODo !== slotB);

      const confirmEarlyB = await api(baseUrl, 'POST', '/api/gate/entry/confirm', {
        bienSo: '51G-889.24',
        maNV: 'NV02',
      });
      assert.equal(confirmEarlyB.status, 201);
      assert.equal(confirmEarlyB.data.earlyArrival, true);
      assert.equal(confirmEarlyB.data.reassignedFromSlot, slotB);
      assert.notEqual(confirmEarlyB.data.session.MaODo, slotB);

      const dashB = await api(baseUrl, 'GET', '/api/customer/TK-001/dashboard');
      const updatedResvB = dashB.data.reservations.find(
        (r: { MaDatCho: string }) => r.MaDatCho === resvB.data.MaDatCho
      );
      assert.equal(updatedResvB.TrangThaiDatCho, 'DA_NHAN_O');
      assert.equal(
        updatedResvB.MaODo,
        confirmEarlyB.data.session.MaODo,
        'Reservation MaODo in customer account must update to the replacement bay'
      );

      // Close session B cleanly
      const settleB = await api(baseUrl, 'POST', '/api/gate/exit/lane2', {
        maLuotGui: confirmEarlyB.data.session.MaLuotGui,
        phuongThuc: 'TIEN_MAT_QUAY',
        tienKhachDua: 500000,
        maNV: 'NV02',
      });
      assert.equal(settleB.status, 200);
    }

    console.log('✅ ALL 26 SMARKING FULL-STACK + 17-TABLE ERD INTEGRATION TESTS PASSED!');
  } finally {
    setDemoOffsetMinutes(0);
    server.close();
    db.close();
    try {
      fs.unlinkSync(tmpDbPath);
    } catch {}
  }
}

runTests().catch((err) => {
  console.error('❌ Integration test failed:', err);
  process.exit(1);
});
