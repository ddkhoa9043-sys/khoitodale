# Smarking Frontend Rules (`src/`)

Áp dụng khi tạo hoặc chỉnh sửa bất kỳ file giao diện, component, hook hoặc style nào trong `smarking-web/src/`.

## 1. Design Tokens & Primitives
- Ưu tiên tuyệt đối các CSS variables từ `src/styles/tokens.css` (`--action-primary`, `--surface-canvas`, `--surface-subtle`, `--text-primary`, `--border-hairline`, v.v.).
- Không thêm mã màu hex cứng mới rải rác trong JSX/TSX; khi chỉnh sửa một component đang dùng màu hex cũ, chủ động chuyển sang biến semantic tương ứng trong `tokens.css`.
- Tái sử dụng `StatusBadge`, `LicensePlatePill`, `BrandBadge`, `ParkingSlotTopDown`, `CarTopDown`, `VietQrMatrix` (`src/components/DesignPrimitives.tsx`) và `AppShell`, `Panel`, `PageHeader`, `FillBar`, `StatusDot`, `UrgentTag`, `Sheet` (`src/components/Shell.tsx`).

## 2. Chống phình to Monolith Portal
- Các file portal chính hiện khá lớn (`MobilePortal.tsx`, `StaffPortal.tsx`, `AdminPortal.tsx`, `KioskPortal.tsx`). Khi thêm màn hình con, modal/sheet mới hoặc cải tiến khối UI độc lập, **tách ra file component riêng** trong cùng thư mục portal (ví dụ `src/portals/mobile/components/...`) thay vì kéo dài thêm file gốc.

## 3. Data Fetching, Real-Time, Việt hóa & Định dạng
- Mọi request tới Backend phải đi qua `apiRequest` trong `src/lib/api.ts`; không gọi `fetch()` rời rạc.
- Sau mỗi hành động thay đổi dữ liệu (đặt chỗ, thanh toán, mở barie, đổi ô, bảo trì...), luôn gọi `onActionDone()` để làm mới tức thời song song với SSE `useSmarkingLive`.
- **100% Tiếng Việt thương mại tự nhiên:** Không để lộ tên bảng SQLite, mã FR/NFR hay mã enum thô trên UI (trừ tab soi 17 bảng trong `DemoSimulatorDrawer`); luôn chuyển đổi qua `viLabel()` và `humanizeLogText()`.
- Mọi giá trị tiền tệ, đồng hồ đếm ngược, giờ vào/ra và mã vé phải dùng helper trong `src/lib/api.ts` (`formatVnd`, `formatCountdownSec`, `formatTimeHm`, `formatDateTimeVi`) kèm class `tabular-nums` để không bị giật layout khi đếm giây.
- **Chuẩn Layout đã chốt:**
  - `AppShell`: sidebar trái tối `#18202C` rộng `240px`, tự thu về rail `64px` ở màn hình hẹp và luôn ép `64px` trong `/split`; nền phẳng `#FAFAFB`, viền hairline `1px #E5E7EB`, điểm nhấn `#FBD449`, chỉ dùng `UrgentTag` đỏ cho cảnh báo khẩn cấp.
  - `MobilePortal`: giữ chế độ chuyển đổi Khung điện thoại (`375×812`) ↔ Web rộng (`560px`) lưu tại `localStorage` (`smarking.mobile.view`); motion trượt mượt `cubic-bezier(0.22, 1, 0.36, 1)` tôn trọng `prefers-reduced-motion`.
  - `GuestFlowViews`: chỉ cho phép xem trạng thái (che biển số `51K-***77`) + gửi yêu cầu hỗ trợ.
  - `DemoSimulatorDrawer`: giữ dạng nút tròn `44×44` ở góc dưới phải.

## 4. Ergonomics & Accessibility
- Nút tương tác giữ class `.pressable` / `.btn-press` có phản hồi tức thì, trạng thái `disabled` rõ ràng khi đang gửi API để chống bấm đúp (double-submit).
- Mọi input trên Mobile dùng `font-size >= 16px` (hoặc cấu hình chống auto-zoom trên iOS), nút quan trọng nằm trong vùng thao tác ngón cái.
