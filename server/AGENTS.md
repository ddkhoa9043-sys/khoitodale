# Smarking Backend & Database Rules (`server/`)

Áp dụng khi tạo hoặc chỉnh sửa API Express, logic tính phí, truy vấn SQLite, seed dữ liệu hoặc integration tests trong `smarking-web/server/`.

## 1. SQLite & Tính toàn vẹn 17 Bảng
- Sử dụng Node built-in `node:sqlite` (`DatabaseSync`) qua `getDb()` trong `server/db.ts`.
- Luôn bảo đảm `PRAGMA foreign_keys = ON` và dùng prepared statements có tham số `?` — tuyệt đối không nối chuỗi SQL từ input người dùng.
- Các thao tác nghiệp vụ thay đổi nhiều bảng (ví dụ: đặt chỗ + khóa `O_DO_XE`, xác nhận thanh toán + tạo `GIAO_DICH_THANH_TOAN` + cấp `QUYEN_RA`) phải giữ trạng thái nhất quán và xử lý xung đột (race condition / ô không còn `TRONG`).
- Không xóa dữ liệu lịch sử để "sửa nhanh"; thay đổi trạng thái theo đúng vòng đời nghiệp vụ và ghi nhật ký bằng `writeAuditLog()`.

## 2. Logic Tính phí & Thời gian
- Mọi phép tính phí đi qua `calculateFeeForDuration()` và `calculateSessionFee()` trong `server/feeEngine.ts`.
- Luôn lấy thời gian hiện tại qua `getNow()` / `toSqlDateTime()` từ `server/db.ts` để `DemoSimulatorDrawer` (`/api/sim/advance-time`) hoạt động chính xác cho toàn bộ mốc **15 phút giữ chỗ**, **5 phút VietQR**, và **15 phút quyền ra cổng**.
- Bảo toàn hàm auto-sweep quá hạn trong `server/index.ts` chạy trước các thao tác đọc/ghi nhạy cảm về trạng thái.

## 3. Express 5 API & SSE Real-Time
- Giữ chuẩn cấu trúc lỗi JSON rõ ràng bằng Tiếng Việt có ý nghĩa nghiệp vụ để Frontend hiển thị trực tiếp cho người dùng.
- Sau mọi endpoint `POST`/`PUT`/`PATCH`/`DELETE` làm đổi dữ liệu bãi xe, bắt buộc phát sự kiện SSE (`/api/events`) để cả 4 portal cập nhật ngay.
- Mọi thay đổi ở `feeEngine.ts`, `db.ts` hoặc `server/index.ts` bắt buộc có test tương ứng và vượt qua `npm test` (`server/integration.test.ts`).
