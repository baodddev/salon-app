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
   - `main`: Nhánh ổn định để demo và nộp bài. **Chỉ nhóm trưởng merge**, bằng Pull Request từ `dev` sang `main`.
   - `dev`: Nhánh phát triển chung (nhánh mặc định của repo). Mọi PR của thành viên đều nhắm vào `dev`.
   - Cả hai nhánh đều bị khóa: **không push trực tiếp**, không force-push, không xóa.
   - Tạo branch từ `dev` mới nhất cho mỗi issue: `git checkout dev && git pull && git checkout -b feat/22-chi-nhanh`.

   ```
   feat/22-chi-nhanh ──PR──▶ dev ──PR (nhóm trưởng merge)──▶ main
                       CI xanh → tự duyệt + tự merge
   ```

2. **Đặt tên nhánh (Branch Naming):** `<loại>/<số-issue>-<mô-tả>`
   - Tính năng mới: `feat/22-chi-nhanh`, `feat/34-vietqr`
   - Sửa lỗi: `fix/13-mo-lai-hoa-don`
   - Tối ưu / Refactor: `refactor/<số-issue>-<mô-tả>`
   - Tài liệu: `docs/<số-issue>-<mô-tả>`
   - Kiểm thử: `test/<số-issue>-<mô-tả>`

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
- Ghi `Closes #<số-issue>` trong mô tả PR để issue tự đóng khi merge.
- PR vào `dev`: khi **CI xanh** (quét bí mật, unit test, build API và 2 web), GitHub Actions **tự duyệt và tự Squash and merge**, rồi xóa nhánh. CI đỏ thì sửa và push tiếp, PR tự chạy lại.
- Chưa muốn merge (đang làm dở): tạo PR ở dạng **Draft**. Bấm *Ready for review* khi xong thì CI mới tự merge.
- Tự merge không thay cho việc review: PR chạm vào phạm vi người khác vẫn phải tag người đó xem trước khi bỏ Draft.
- PR từ `dev` vào `main`: chỉ nhóm trưởng tạo và merge, thường vào cuối mỗi sprint.
- Tuyệt đối **không commit file bí mật (`.env`), file `node_modules/`, file dump dữ liệu cá nhân hay file binary nặng**.

---

## 5. Phân công và phạm vi công việc

Công việc được chia trên GitHub Project **Salon App**. Mỗi issue có **mã công việc** (`SL-22`, ở đầu tiêu đề), người phụ trách (Assignee), ngày bắt đầu (`Start`), hạn (`Due`) và sprint. Lọc việc của mình bằng `assignee:@me`.

1. **Chỉ làm issue của mình.** Muốn nhận thêm việc hoặc đổi việc thì trao đổi trong nhóm và để nhóm trưởng gán lại.
2. **Không sửa phần việc của người khác.** Mỗi issue có mục *Phạm vi được sửa*. Chỉ sửa trong phạm vi đó.
3. **Cần thay đổi ngoài phạm vi** (ví dụ thêm một trường vào module người khác): comment vào issue của người phụ trách hoặc nhắn nhóm trước. Người đó tự sửa, hoặc đồng ý cho bạn sửa và **phải được tag review PR**.
4. **File dùng chung** (`apps/api/src/app.module.ts`, `apps/api/src/entities.ts`, `apps/api/src/migrations/`, `apps/web-staff/src/App.tsx`, `apps/web-staff/src/lib/nav.ts`, `apps/web-staff/src/lib/types.ts`, `packages/shared/`): chỉ **thêm** dòng mới, không sửa hay xóa phần người khác đã viết. Pull `main` ngay trước khi sửa.
5. **Công việc tiên quyết:** mục *Công việc tiên quyết (cần hoàn thành trước)* trong issue liệt kê mã các việc phải merge vào `dev` trước (GitHub cũng hiện ở mục *Blocked by*). Chưa xong thì làm phần không phụ thuộc trước. Mục *Công việc đang chờ việc này* cho biết ai đang đợi mình, nên ưu tiên làm đúng hạn.
6. **Cập nhật trạng thái** trên project: kéo sang *In Progress* khi bắt đầu. Issue tự sang *Done* khi PR được merge. Trễ hạn thì báo nhóm trưởng sớm.
7. **Commit bằng tài khoản của chính mình.** Đặt `git config user.name` và `git config user.email` trùng với tài khoản GitHub để commit được tính đúng người.

### Kiểm tra tự động (bắt buộc để merge vào `dev`)

Mỗi PR vào `dev` phải qua bước **Kiểm tra phạm vi** (`.github/workflows/scope.yml`). PR bị chặn khi:

- Tài khoản GitHub của bạn chưa có trong `.github/team.json`.
- Tên nhánh không có số issue (`feat/22-chi-nhanh`).
- Issue đó không mang nhãn của bạn, hoặc đã được giao cho người khác.
- PR sửa file thuộc phạm vi người khác (theo `.github/team.json`). Muốn qua thì người phụ trách phạm vi đó phải **approve** PR. Bước kiểm tra tự chạy lại khi họ approve, rồi PR tự merge.
- PR xóa hoặc sửa dòng có sẵn trong file dùng chung. Chỉ được thêm dòng; muốn sửa thì nhóm trưởng approve.

`package.json`, `package-lock.json`, `.env.example` của các app thì ai cũng sửa được. `.github/` và `CONTRIBUTING.md` chỉ nhóm trưởng duyệt (`CODEOWNERS`). Xem lý do bị chặn: mở PR → mục Checks → *Kiểm tra phạm vi* → Details.

| Người | Phạm vi chính |
|---|---|
| TV1 `@baodddev` (nhóm trưởng) | `apps/api/src/common/`, `apps/api/src/auth/`, `apps/api/test/`, `.github/`, Docker, `scripts/` |
| TV2 `@CuongNguyen7983` | `apps/api/src/billing/`, `apps/api/src/reports/`, trang hóa đơn và Dashboard ở web nhân viên |
| TV3 `@north2k6` | Các trang lễ tân của web nhân viên, `apps/api/src/payroll/`, `apps/api/src/realtime/` |
| TV4 `@huyhoang171106` | `apps/api/src/` các module `appointments`, `sessions`, `operations`, `inventory`, `employees`, `catalog`, `customers`, `branches`, migration, seed |
| TV5 `@HufaCung` | `apps/web-customer/`, `docs/`, `README.md`, các module mới `reviews`, `portfolio` |
