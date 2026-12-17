# Phần mềm quản lý salon tóc — SE100.R11

Đồ án môn Phương pháp phát triển phần mềm hướng đối tượng (UIT). Hệ thống quản lý salon unisex đa chi nhánh gồm API, web khách hàng và web nhân viên:

| Thư mục | Vai trò | Công nghệ | Cổng |
|---|---|---|---|
| `apps/api/` | API + nghiệp vụ + CSDL | NestJS 11, TypeORM, PostgreSQL 16 | 3000 |
| `apps/web-customer/` | Website khách hàng: xem dịch vụ, đặt lịch không cần tài khoản, tài khoản thành viên | React 19 + Vite | 5173 |
| `apps/web-staff/` | Cổng nhân viên cho chủ salon, lễ tân, stylist và thợ phụ | React 19 + Vite | 5174 |
| `packages/shared/` | Thư viện và design system **Atelier Luxury Haircare** (`theme.css`, `api`, `auth`, `format`, `theme`) dùng chung cho 2 web | TypeScript + CSS | — |

## Tính năng chính

- **Web khách:** xem dịch vụ và stylist, đặt lịch vãng lai hoặc bằng tài khoản, chọn chi nhánh và khung giờ, quản lý và đặt lại lịch. Khách có hóa đơn đã thanh toán có thể đánh giá thợ. Trang đặt lịch hiển thị đánh giá và ảnh trước/sau của stylist. Giao diện hỗ trợ tiếng Việt và tiếng Anh.
- **Tài khoản và thành viên:** xác minh số điện thoại bằng OTP khi đăng ký, đăng nhập và liên kết Google khi đã cấu hình. Hệ thống tích điểm, xếp hạng thành viên theo mức chi tiêu và cho phép đổi điểm thành giảm giá trên hóa đơn tại quầy.
- **Lễ tân và phục vụ:** quản lý lịch theo thợ và chi nhánh, hàng chờ walk-in, check-in, phân công và ghế phục vụ. Bảng lễ tân cập nhật realtime khi có lịch mới, khách check-in hoặc phiên hoàn tất.
- **Hóa đơn và thanh toán:** thu và hoàn cọc, hiển thị VietQR cho lịch chờ đặt cọc khi đã cấu hình tài khoản nhận, ghi nhận tiền mặt và xác nhận chuyển khoản. Tại quầy có thể áp dụng khuyến mãi, bán gói dịch vụ trả trước, dùng lượt còn lại của gói và áp voucher quà tặng vào hóa đơn. Chủ salon có thể phát hành voucher dùng một lần. Hỗ trợ lập, hủy và in hóa đơn hoặc lưu PDF qua trình duyệt.
- **Quản lý vận hành:** phân quyền dữ liệu theo chi nhánh, quản lý ca làm, chấm công PIN/QR, tính lương và hoa hồng. Kho theo chi nhánh hỗ trợ chuyển kho, cảnh báo sắp hết, gợi ý nhập theo mức tiêu thụ 30 ngày và gắn nhà cung cấp vào phiếu nhập. Có quản lý thiết bị, chi phí, tư vấn và khiếu nại.
- **Báo cáo:** xem doanh thu và đối chiếu chi nhánh. Xuất Excel cho báo cáo doanh thu, hoa hồng và bảng lương.

## Ảnh màn hình

Ảnh chụp từ ứng dụng chạy với dữ liệu demo.

| Đặt lịch theo chi nhánh | Bảng lịch lễ tân |
|---|---|
| ![Chọn chi nhánh và dịch vụ trên web khách](docs/screenshots/customer-booking-branch.png) | ![Bảng lịch có lịch hẹn và ca làm theo thợ](docs/screenshots/staff-today-board.png) |

- **Web khách** · [Xác nhận đặt cọc VietQR](docs/screenshots/customer-vietqr-deposit.png) · [Đánh giá và ảnh trước/sau](docs/screenshots/customer-stylist-portfolio.png) · [Tài khoản và lịch sử dịch vụ](docs/screenshots/customer-account.png)
- **Web nhân viên** · [Gói dịch vụ và voucher trên hóa đơn](docs/screenshots/staff-invoice-package-voucher.png) · [Báo cáo theo chi nhánh](docs/screenshots/staff-branch-reports.png) · [Chấm công tại quầy](docs/screenshots/staff-attendance.png) · [Nhập kho và nhà cung cấp](docs/screenshots/staff-inventory-supplier.png) · [Quản lý chi nhánh](docs/screenshots/staff-branches.png) · [Lịch theo thợ](docs/screenshots/staff-stylist-calendar.png) · [Bảng lương](docs/screenshots/staff-payroll.png)

Ảnh VietQR dùng tài khoản ngân hàng demo. Ảnh tóc trong portfolio là dữ liệu mẫu để minh họa cách giao diện hiển thị cặp trước/sau. [Ảnh của Ron Lach](https://www.pexels.com/photo/back-view-of-a-woman-s-hair-9489719/) · [Ảnh của daria](https://www.pexels.com/photo/elegant-long-wavy-hair-in-natural-light-38714663/)

## Chạy thử

Yêu cầu: Node.js ≥ 20, PostgreSQL 16 (hoặc Docker).

```bash
# Chạy toàn bộ hệ thống (DB + API + 2 Web)
npm run dev          # hoặc ./scripts/dev.sh

# Hoặc chạy từng phần:
# 1. CSDL
docker compose up -d db             # hoặc tự tạo DB "salon", user/pass salon/salon

# 2. Backend
cd apps/api
cp .env.example .env
npm install
npm run seed                        # dữ liệu mẫu; "npm run seed -- --reset" để xóa và tạo lại
npm run seed:history                # xóa rồi tạo ~16 tuần lịch sử (lịch, hóa đơn, hoa hồng, kho, chi phí, lương) + lịch 7 ngày tới, ~3,5 phút
npm run start:dev                   # http://localhost:3000/api — Swagger: /api/docs

# 3. Web khách hàng (terminal khác)
cd apps/web-customer && npm install && npm run dev     # http://localhost:5173

# 4. Cổng nhân viên (terminal khác)
cd apps/web-staff && npm install && npm run dev        # http://localhost:5174
```

### Chạy bằng Docker

Chỉ cần Docker, không cần cài Node.js. Một lệnh dựng CSDL, API và 2 web; lần đầu API tự tạo dữ liệu mẫu.

```bash
docker compose up -d --build      # Web khách :5173 · Web nhân viên :5174 · API :3000/api (Swagger /api/docs)
docker compose logs -f api        # xem log API
docker compose down               # dừng (thêm -v để xóa luôn dữ liệu CSDL)

# E2E web khách (đặt lịch, đăng ký, đăng nhập) khi hệ thống đang chạy
cd apps/web-customer && npm install && npx playwright install chromium && npm run test:e2e
```

Đặt `JWT_SECRET` trong biến môi trường hoặc file `.env` ở thư mục gốc trước khi chạy thật.

### Đăng nhập bằng Google (tùy chọn)

Chưa có Client ID thì nút Google tự ẩn, mọi chức năng khác vẫn chạy bình thường.

1. Vào [Google Cloud Console](https://console.cloud.google.com), tạo hoặc chọn một project.
2. **Google Auth Platform → Get started**: điền tên app và email, *Audience* chọn **External**.
3. **Google Auth Platform → Clients → Create client**: loại **Web application**, *Authorized JavaScript origins* thêm `http://localhost:5173` (và domain thật khi triển khai). Không cần redirect URI, không cần client secret.
4. Khi app còn ở chế độ *Testing*, chỉ email có trong **Audience → Test users** đăng nhập được; bấm **Publish app** để mở cho mọi người.
5. Dán Client ID vào:
   - `apps/api/.env` → `GOOGLE_CLIENT_ID=...`
   - `apps/web-customer/.env` → `VITE_GOOGLE_CLIENT_ID=...`
   - `.env` ở thư mục gốc → `GOOGLE_CLIENT_ID=...` (cho `docker compose`, truyền vào cả API và bản build web khách)
6. Khởi động lại API và web khách (Docker: `docker compose up -d --build`).

### Đặt cọc qua VietQR (tùy chọn)

Đặt `VIETQR_BANK_BIN`, `VIETQR_ACCOUNT_NO` và `VIETQR_ACCOUNT_NAME` trong `apps/api/.env` khi chạy API trực tiếp hoặc trong `.env` ở thư mục gốc khi chạy Docker. Màn hình xác nhận lịch cần cọc hiển thị QR, số tiền và nội dung chuyển khoản. Lễ tân xác nhận đã nhận cọc trên hệ thống.

### Tài khoản mẫu

Các tài khoản dưới đây do seed tạo cho môi trường demo và dùng mật khẩu `123456`.

| Vai trò | Đăng nhập |
|---|---|
| Chủ salon | `owner` |
| Lễ tân | `letan` |
| Stylist (thợ chính) | `ST-001` … `ST-004` |
| Thợ phụ | `TP-001`, `TP-002` |
| Khách thành viên (web khách) | `0901234567` |

## Kiểm thử

```bash
cd apps/api
npm test             # unit test API
npm run test:e2e     # kịch bản trên CSDL thật (chạy "npm run seed -- --reset" trước)
```

Kịch bản e2e đi hết luồng trung tâm: đặt lịch → chống trùng lịch (kể cả 2 request đồng thời) → check-in → phục vụ, thêm dịch vụ phát sinh → hóa đơn giữ giá cũ khi đổi bảng giá → thanh toán chuyển khoản chống trùng → trừ kho → chốt hoa hồng → báo cáo → khóa hủy sát giờ → no-show giải phóng thợ.

## Kiến trúc (mục 6.1.2)

`Presentation (2 web React)` → `Application (NestJS controllers + services)` → `Domain (entity + lớp nghiệp vụ thuần)` → `Persistence (TypeORM)` → `PostgreSQL`.

Các lớp nghiệp vụ thuần, không phụ thuộc framework, có unit test riêng:

- `appointments/availability.engine.ts` — tính khung giờ khả dụng: BR-01 trùng lịch, BR-02 ca làm, BR-03 giờ mở cửa, BR-04 chuyên môn, BR-05 dịch vụ ngừng, BR-17 thợ phụ.
- `billing/commission.calculator.ts` — chia hoa hồng theo % hoặc định mức cố định (mục 3.8.4, BR-19).
- `billing/promotion.engine.ts` — chọn khuyến mãi có lợi nhất cho khách (mục 3.5).
- `Appointment.transitionTo()` — máy trạng thái lịch hẹn (mục 4.3.1).

Ánh xạ quy tắc nghiệp vụ → mã nguồn:

| Quy tắc | Nơi xử lý |
|---|---|
| BR-01, R-06, ngoại lệ 16 (2 lễ tân đặt cùng khung giờ) | `AvailabilityEngine` + khóa `pg_advisory_xact_lock` theo ngày, kiểm tra lại trong transaction |
| BR-07, BR-08 (giá & hoa hồng lịch sử) | `InvoiceItem.unitPrice`, `CommissionLine` chốt khi hóa đơn PAID |
| BR-09 (không xuất âm kho) | `InventoryService`, `BillingService.finalizeIfPaid` (cấu hình `ALLOW_NEGATIVE_STOCK`) |
| BR-10, BR-15 (thanh toán) | `BillingService.pay` — mã giao dịch duy nhất, chuyển khoản chờ xác nhận |
| BR-11, BR-12 (dịch vụ thực hiện / xác nhận phát sinh) | `SessionsService.addItem/confirmItem/complete` |
| BR-13 (khiếu nại) | `OperationsService` — luồng trạng thái + lịch sử, không xóa |
| BR-16, NFR-08 (audit) | `AuditService` ghi đổi giá, hoa hồng, hủy hóa đơn, no-show… |
| BR-18 (khóa sửa/hủy < 2h) | `AppointmentsService.assertCustomerCanModify` |
| BR-20 (no-show, ân hạn 15', đặt cọc) | `AppointmentsService.noShow`, `Customer.requiresDeposit` |

Tham số nghiệp vụ (giờ mở cửa, 2 giờ, 15 phút, ngưỡng no-show…) nằm trong `apps/api/.env`.

## Tài liệu

- `docs/HANDOFF.md` — tài liệu bàn giao, tài khoản mẫu và ghi chú vận hành.
- `docs/LIEN_KET_GIAO_DIEN.md` — sơ đồ liên kết giao diện, luồng màn hình và ma trận điều hướng.
- `docs/lien-ket-giao-dien.html` — sơ đồ trực quan tương tác (mở trên trình duyệt).
- `docs/API.md` — danh sách endpoint, quyền, dữ liệu trả về.

## Giới hạn hiện tại / hướng phát triển

- OTP xác minh số điện thoại khi đăng ký gửi qua SMS giả lập (ghi log API), chưa nối SMS/Zalo thật (mục 1.5.3).
- OTP, giới hạn tần suất và cache AuthGuard lưu trong bộ nhớ, chỉ đúng khi chạy một instance API.
- Khách walk-in không để lại thông tin được gắn vào hồ sơ chung “Khách vãng lai”.
- Nhắc lịch (FR-25) hỗ trợ email khi cấu hình SMTP. Khi chưa cấu hình kênh gửi, API ghi log và web khách hiển thị thông báo.
- `DB_SYNC=true` tự tạo bảng khi phát triển; triển khai thật nên tắt và dùng migration.
