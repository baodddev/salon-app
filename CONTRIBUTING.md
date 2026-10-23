# Hướng dẫn cộng tác & Đóng góp mã nguồn (Contributing Guidelines)

Chào mừng các thành viên tham gia phát triển dự án **Phần mềm quản lý salon tóc (SE100.R11)**! Để làm việc nhóm hiệu quả, tránh xung đột mã nguồn và giữ chất lượng code ổn định, vui lòng tuân thủ các quy chuẩn sau:

---

## 1. Chuẩn bị môi trường làm việc

1. **Yêu cầu cài đặt:**
   - Node.js ≥ 20
   - Docker & Docker Compose (để chạy PostgreSQL)
   - Git

2. **Khởi chạy lần đầu:**
   ```bash
   # 1. Khởi động CSDL PostgreSQL
   docker compose up -d db

   # 2. Cài đặt và cấu hình API (Backend)
   cd apps/api
   cp .env.example .env
   npm install
   npm run seed:history     # Khởi tạo dữ liệu mẫu và lịch sử hoạt động
   npm run start:dev        # API chạy tại http://localhost:3000/api (Swagger: /api/docs)

   # 3. Khởi động Web Khách hàng (terminal mới)
   cd apps/web-customer
   cp .env.example .env
   npm install
   npm run dev              # Chạy tại http://localhost:5173

   # 4. Khởi động Web Nhân viên (terminal mới)
   cd apps/web-staff
   cp .env.example .env
   npm install
   npm run dev              # Chạy tại http://localhost:5174
   ```

Hoặc dùng script có sẵn tại thư mục gốc:
```bash
npm run dev    # hoặc ./scripts/dev.sh — Chạy đồng thời docker db, API, 2 frontends
npm run stop   # hoặc ./scripts/stop.sh — Dừng tất cả tiến trình
```

---

## 2. Quy trình làm việc với Git (Git Workflow)

1. **Nhánh chính:**
   - `main`: Nhánh ổn định, luôn sẵn sàng chạy production/demo. **Không push trực tiếp lên `main`**.
   - `develop` (hoặc tạo branch tính năng trực tiếp từ `main`).

2. **Đặt tên nhánh (Branch Naming):**
   - Tính năng mới: `feature/<ten-tinh-nang>` hoặc `feat/<mo-ta>` (ví dụ: `feat/payment-vnpay`, `feat/export-excel`)
   - Sửa lỗi: `fix/<loi-can-sua>` (ví dụ: `fix/overlap-booking`, `fix/login-token-expired`)
   - Tối ưu / Refactor: `refactor/<mo-ta>`
   - Tài liệu: `docs/<mo-ta>`

3. **Quy tắc Commit (Conventional Commits):**
   - Format: `<type>(<scope>): <mô tả ngắn bằng tiếng Việt hoặc tiếng Anh>`
   - Ví dụ:
     - `feat(billing): thêm tính năng tính lương hoa hồng tự động`
     - `fix(appointments): sửa lỗi kiểm tra trùng khung giờ thợ chính`
     - `docs(api): cập nhật danh sách endpoint mục 3.8`
     - `refactor(web-staff): chuyển đổi bảng nhân viên sang infinite scroll`

---

## 3. Quy chuẩn Code & Kiểm thử (Quality Gates)

Trước khi commit và tạo Pull Request (PR), hãy đảm bảo tất cả kiểm tra sau đều pass trên máy local:

```bash
# 1. Kiểm tra unit test API
cd apps/api
npm test

# 2. Kiểm tra build API
npm run build

# 3. Kiểm tra build & typecheck 2 frontend
cd ../web-customer && npm run build
cd ../web-staff && npm run build
```

Hệ thống **GitHub Actions CI** sẽ tự động chạy lại các bước trên cho mỗi Pull Request. Nếu CI báo đỏ (fail), PR sẽ không được merge.

---

## 4. Tạo Pull Request (PR)

- Đặt tiêu đề PR rõ ràng.
- Ghi chú các thay đổi chính, lý do thay đổi và ảnh chụp màn hình (nếu thay đổi giao diện).
- Tag ít nhất 1 thành viên trong nhóm để review trước khi bấm `Merge`.
- Tuyệt đối **không commit file bí mật (`.env`), file `node_modules/`, file dump dữ liệu cá nhân hay file binary nặng**.
