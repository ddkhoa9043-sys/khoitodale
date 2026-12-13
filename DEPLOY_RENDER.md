# Hướng dẫn Deploy Smarking Web lên Render.com (Miễn phí)

Dự án đã được đóng gói sẵn chạy **1 server Node 22 duy nhất** (Express phục vụ cả `dist/` Frontend + API + SSE + SQLite 17 bảng), tự động khóa bảo mật `/api/sim/*` theo tài khoản Quản lý (`ql01`).

## Bước 1: Tạo Repository trống trên GitHub
1. Truy cập https://github.com/new
2. Đặt tên repo là `smarking-web` (Public hoặc Private đều được), **không** tích chọn thêm README/gitignore.
3. Sao chép đường dẫn repo (ví dụ: `https://github.com/<ten-cua-ban>/smarking-web.git`).

## Bước 2: Đẩy mã nguồn từ thư mục `smarking-web/` lên GitHub
Mở PowerShell trong `C:\Users\Khôi\Downloads\Final HTTT\smarking-web` và chạy:
```powershell
git remote add origin https://github.com/<ten-cua-ban>/smarking-web.git
git branch -M main
git push -u origin main
```

## Bước 3: Deploy 1 chạm trên Render.com
1. Đăng nhập https://render.com bằng tài khoản GitHub.
2. Chọn **New + → Blueprint** (hoặc **Web Service** → chọn repo `smarking-web`, Runtime: **Docker**).
3. Render sẽ tự đọc file `render.yaml` và `Dockerfile` → bấm **Apply / Deploy**.
4. Chờ ~2–3 phút build xong, bạn sẽ nhận đường dẫn HTTPS thật dạng:
   `https://smarking-smart-parking.onrender.com`

## Bước 4: Mẹo trình bày trên 1 màn hình Laptop khi bảo vệ
- **Trước giờ bảo vệ 2 phút:** Mở sẵn đường dẫn web để Render Free thức dậy tức thì.
- **Mở sẵn 3 tab trình duyệt:**
  1. **Tab 1 — Khách hàng:** `/` → Đăng nhập `51G-889.24` / `Smarking@2026` → xem Sơ đồ tầng hầm B1/B2, đặt chỗ, hoặc tra cứu vé giấy bằng mã QR `public/demo-qr-ve-giay.png`.
  2. **Tab 2 — Nhân viên & Quản lý:** `/login` → Tab **Nhân viên** (`nv02` / `123456`) hoặc **Quản lý** (`ql01` / `123456`). Trong Cổng Quản lý có nút **CSDL 17 bảng & Giả lập** (hoặc bấm `Ctrl+Shift+S`).
  3. **Tab 3 — Kiosk tầng hầm:** Bấm **Mở màn hình Kiosk** trong thanh bên Nhân viên/Quản lý (mở `/kiosk`), nhấn **`F11`** phóng toàn màn hình rồi đưa mã QR vào webcam để quét thanh toán VietQR.
