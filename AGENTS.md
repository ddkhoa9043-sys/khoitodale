# Smarking Web — Project Rules (Smart Parking System)

Quy tắc bắt buộc áp dụng cho toàn bộ dự án Web **Hệ thống bãi đỗ xe thông minh Smarking** (`smarking-web/`).

- **Stack chuẩn:** Frontend React 19 + TypeScript 5.8 + Vite 6 (`http://localhost:5173`, proxy `/api` → `http://127.0.0.1:3001`) + Tailwind CSS v4; Backend Express 5 + Node 22 (`--experimental-strip-types`, `node:sqlite`, WAL mode).
- **Figma đồng bộ:** `https://www.figma.com/design/VjOAttIuDDv2u3zRM8kltf/SMARKING` (`fileKey: VjOAttIuDDv2u3zRM8kltf`). Font chuẩn: `Plus Jakarta Sans` + `JetBrains Mono` *(lưu ý: `JetBrains Mono` không có weight `SemiBold`, chỉ dùng `Regular`/`Medium`/`Bold`/`ExtraBold`)*.
- **Tài khoản mẫu (`server/seed.ts`):**
  - Khách hàng: `51G-889.24` / `Smarking@2026` (`TK-001`, 2 xe: `51G-889.24` mặc định & `51H-402.18` xe phụ)
  - Nhân viên: `nv02` / `123456` (`NV02 · Trần Minh Khôi`)
  - Quản lý: `ql01` / `123456` (`QL01 · Võ Bảo Ngọc`)
- **Lệnh kiểm chứng chuẩn** (chạy trong `smarking-web/`):
  - `npm test` — Chạy integration tests Backend & SQLite (`server/integration.test.ts`).
  - `npm run build` — Kiểm tra TypeScript & Vite production build.
  - `npm run dev` — Chạy đồng thời API (`3001`) và Web (`5173`).

---

## 1. Ràng buộc Kiến trúc 4 Portal & Real-Time Sync
- Dự án vận hành 4 Portal độc lập cùng dùng chung 1 nguồn trạng thái sống:
  1. `MobilePortal` (+ `GuestFlowViews`) — Khách hàng đăng ký & khách vãng lai.
  2. `KioskPortal` — Màn hình cảm ứng thanh toán tự động (`01A` → `01B` → `02` → `03`).
  3. `StaffPortal` — Nhân viên vận hành làn vào/ra, đổi ô, xử lý sự cố & mất vé (`nv01`–`nv04`).
  4. `AdminPortal` — Quản lý bãi, biểu phí, bảo trì, doanh thu & nhật ký (`ql01`–`ql04`).
- `PortalLauncher`, `SplitDemoView` (`/split`) và `DemoSimulatorDrawer` phải luôn hoạt động liền mạch.
- Mọi thay đổi trạng thái từ người dùng hoặc simulator phải đồng bộ tức thời qua SSE `/api/events` (`src/hooks/useSmarkingLive.ts`) và callback `onActionDone()`.

---

## 2. Ràng buộc Toàn vẹn Nghiệp vụ & 17 Bảng SQLite
- **Schema 17 bảng bất biến:** Mọi thay đổi cấu trúc dữ liệu bắt buộc đồng bộ đồng thời 4 nơi:
  1. `database/schema_17_tables.sql`
  2. `server/db.ts` (`ALL_17_TABLES`, `resetDatabaseFile`)
  3. `server/seed.ts`
  4. `server/integration.test.ts`
- **Không phá hủy DB runtime:** Không chạy `npm run db:reset` hoặc xóa `server/data/smarking.db*` khi chưa được người dùng yêu cầu rõ ràng.
- **Một nguồn tính phí duy nhất (`server/feeEngine.ts`):**
  - Không nhân bản logic tính phí ở Frontend. Frontend chỉ hiển thị kết quả trả về từ `feeEngine.ts` hoặc `/api/admin/tariff/simulate`.
  - Bảo toàn công thức đọc từ `BIEU_PHI` (`TrangThaiBieuPhi = 'DANG_AP_DUNG'`) & `QUY_TAC_TINH_PHI`: khối đầu `CO_DINH_KHOI` (mặc định 120 phút = 30.000đ), giờ vượt `THEO_GIO_LAM_TRON` (+15.000đ/giờ), trần ngày `PhiToiDaNgay` (180.000đ/24h), trừ số đã thanh toán (`GIAO_DICH_THANH_TOAN` trạng thái `THANH_CONG`).
- **4 Quy tắc Thời gian & Trạng thái Nghiệp vụ Bất biến:**
  1. Giữ chỗ đặt trước (`DAT_CHO`): **15 phút** (quá hạn tự hủy & giải phóng ô về `TRONG`).
  2. Yêu cầu thanh toán VietQR (`YEU_CAU_THANH_TOAN`): **5 phút**.
  3. Quyền ra cổng sau thanh toán (`QUYEN_RA`): **15 phút**.
  4. Màn hình biên lai Kiosk `03`: tự động xóa thông tin riêng tư sau **30 giây** (FR-34).
  5. **Gờ chắn luôn ở trạng thái `Gờ: Hạ`** khi xe đang đỗ.
  6. **Biển số phải che dạng `51K-***77`** (`maskLicensePlate`) tại Kiosk và trang Khách vãng lai.
  7. **Trang Khách vãng lai (`GuestFlowViews.tsx`) CHỈ cho xem trạng thái + gửi yêu cầu hỗ trợ** (không thêm thanh toán trực tiếp vào luồng Guest).
  8. **Ngôn ngữ giao diện 100% Tiếng Việt thương mại tự nhiên:** không để lộ tên bảng DB, mã FR/NFR hay mã enum thô trên UI (trừ tab soi CSDL 17 bảng trong `DemoSimulatorDrawer`); luôn đi qua `viLabel()` và `humanizeLogText()`.
- **Đồng hồ giả lập & Audit Log:**
  - Server luôn dùng `getNow()` và `toSqlDateTime()` từ `server/db.ts` (không dùng `new Date()` trực tiếp cho logic nghiệp vụ) để tương thích `DemoSimulatorDrawer` (nút tròn `44×44` ở góc dưới phải, `demoOffsetMinutes`).
  - Mọi thao tác nghiệp vụ quan trọng phải ghi nhật ký vào `NHAT_KI_HE_THONG` qua `writeAuditLog()`.

---

## 3. Ràng buộc Hệ thống Giao diện & Trải nghiệm
- **Nguồn Design System duy nhất:** `src/styles/tokens.css`, `src/components/DesignPrimitives.tsx`, `src/components/Shell.tsx`.
- **Chuẩn theo từng loại thiết bị/vai trò:**
  - **Mobile & Guest:** Chuẩn `mobile-native` (vùng chạm ≥ 44px, `touch-action: manipulation`, safe-area, chống zoom input iOS, bottom sheet & sticky CTA rõ ràng).
  - **Kiosk:** Thao tác cảm ứng 1 chạm, nút lớn ≥ 56px, độ tương phản cao, che biển số qua `maskLicensePlate` tại màn hình công khai.
  - **Staff & Admin:** Mật độ thông tin sạch, mọi số tiền/thời gian/biển số dùng `tabular-nums` hoặc `.font-mono-code`, ưu tiên hành động 1 chạm cho thao tác lặp lại.

---

## 4. Điều phối Multi-Agent & Quy trình Chuẩn
- Với nhiệm vụ lớn hoặc chạm nhiều lớp, áp dụng quy trình 5 bước trong `.agents/skills/smarking-architect/SKILL.md`: **Audit (Read-Only) → Chốt phương án → Thực thi tách lớp (API/DB ↔ Tokens/UI) → Test tự động + Verify `localhost:5173` → Báo cáo kèm link file**.
- Hồ sơ phân vai Subagent đặt tại `../.agents/agents/` (`ui-engineer.md`, `be-engineer.md`, `qa-tester.md`).
