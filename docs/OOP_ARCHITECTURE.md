# Kiến trúc Hướng Đối Tượng (OOAD / OOP) — Salon App

Tài liệu này mô tả chính xác kiến trúc OOP đang chạy trong codebase tại nhánh `hoa-chi`.

## 1. UML Class Diagram — Lõi Domain, Value Objects & Patterns

```mermaid
classDiagram
    class BaseEntity {
        <<abstract>>
        +number id
        +Date createdAt
        +Date updatedAt
    }

    class Money {
        <<value object>>
        -number value
        +of(amount)$ Money
        +nonNegative(amount, label)$ Money
        +add(other) Money
        +subtract(other) Money
        +percent(rate) Money
        +clampNonNegative() Money
        +toNumber() number
        +format() string
    }

    class TimeRange {
        <<value object>>
        +Date start
        +Date end
        +of(start, end)$ TimeRange
        +durationMinutes() number
        +overlaps(other) boolean
        +contains(point) boolean
        +covers(inner) boolean
    }

    class PhoneNumber {
        <<value object>>
        -string normalized
        +parse(raw)$ PhoneNumber
        +tryParse(raw)$ PhoneNumber
        +masked() string
        +equals(other) boolean
    }

    class UserAccount {
        +string username
        +Role role
        +Employee employee
        +Customer customer
        +assertValidLink() void
    }

    class Appointment {
        +AppointmentStatus status
        +canTransitionTo(next) boolean
        +transitionTo(next, reason) void
        +settleDeposit(refund) DepositStatus
        +totalQuoted() number
    }

    class ServiceSession {
        +SessionStatus status
        +isEditable() boolean
        +canTransitionTo(next) boolean
        +transitionTo(next) void
    }

    class Invoice {
        +InvoiceStatus status
        +number subtotal
        +number discountTotal
        +number total
        +recalculate() void
        +previewTotalsWithout(itemId) Totals
        +addAdjustment(desc, amount) InvoiceItem
        +canTransitionTo(next) boolean
        +transitionTo(next, reason) void
    }

    class Complaint {
        +ComplaintStatus status
        +canTransitionTo(next) boolean
        +transitionTo(next, resolution) void
    }

    class Equipment {
        +EquipmentStatus status
        +isAvailable() boolean
        +transitionTo(next) void
    }

    class CommissionStrategy {
        <<interface>>
        +string mode
        +supports(mode) boolean
        +compute(ctx) CommissionResult[]
    }

    class FixedTaskCommissionStrategy
    class PercentSplitCommissionStrategy
    class CommissionStrategyRegistry
    class CommissionCalculator

    class PromotionSpecification {
        <<interface>>
        +isSatisfiedBy(ctx) boolean
    }

    class DiscountStrategy {
        <<interface>>
        +string type
        +supports(type) boolean
        +compute(promo, eligible) Map
    }

    class NotificationChannel {
        <<interface>>
        +describe(msg) string
        +canSend(msg) boolean
        +send(msg) Promise
    }

    class CustomerIntentHandler {
        <<interface>>
        +CustomerIntent intent
        +handle(input) Promise
    }

    BaseEntity <|-- UserAccount
    BaseEntity <|-- Appointment
    BaseEntity <|-- ServiceSession
    BaseEntity <|-- Invoice
    BaseEntity <|-- Complaint
    BaseEntity <|-- Equipment

    CommissionStrategy <|.. FixedTaskCommissionStrategy
    CommissionStrategy <|.. PercentSplitCommissionStrategy
    CommissionStrategyRegistry o-- CommissionStrategy
    CommissionCalculator ..> CommissionStrategyRegistry
    CommissionCalculator ..> Money
    Invoice ..> Money
    UserAccount ..> PhoneNumber

    DiscountStrategy <|.. PercentDiscountStrategy
    DiscountStrategy <|.. FixedAmountDiscountStrategy
    PromotionSpecification <|.. AllOfPromotionSpec
    NotificationChannel <|.. EmailNotificationChannel
    NotificationChannel <|.. WebhookNotificationChannel
    ReminderJobService o-- NotificationChannel
    CustomerIntentRegistry o-- CustomerIntentHandler
```

## 2. State Machine Diagrams (khớp 1:1 với bảng `TRANSITIONS`)

### 2.1 `Appointment` (`apps/api/src/appointments/appointment.entities.ts`)
```mermaid
stateDiagram-v2
    [*] --> BOOKED
    BOOKED --> CONFIRMED
    BOOKED --> LATE
    BOOKED --> CHECKED_IN
    BOOKED --> CANCELLED
    BOOKED --> NO_SHOW
    CONFIRMED --> LATE
    CONFIRMED --> CHECKED_IN
    CONFIRMED --> CANCELLED
    CONFIRMED --> NO_SHOW
    LATE --> CHECKED_IN
    LATE --> NO_SHOW
    LATE --> CANCELLED
    CHECKED_IN --> IN_SERVICE
    CHECKED_IN --> COMPLETED
    CHECKED_IN --> CANCELLED
    IN_SERVICE --> COMPLETED
    IN_SERVICE --> CANCELLED
    COMPLETED --> [*]
    CANCELLED --> [*]
    NO_SHOW --> [*]
```

### 2.2 `Invoice` (`apps/api/src/billing/billing.entities.ts`)
```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> PENDING
    DRAFT --> CANCELLED
    PENDING --> PAID
    PENDING --> CANCELLED
    PAID --> CANCELLED
    CANCELLED --> [*]
```

### 2.3 `ServiceSession` (`apps/api/src/sessions/session.entities.ts`)
```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> IN_SERVICE
    OPEN --> AWAITING_PAYMENT
    OPEN --> CANCELLED
    IN_SERVICE --> AWAITING_PAYMENT
    IN_SERVICE --> CANCELLED
    AWAITING_PAYMENT --> COMPLETED
    AWAITING_PAYMENT --> IN_SERVICE
    AWAITING_PAYMENT --> CANCELLED
    COMPLETED --> AWAITING_PAYMENT
    CANCELLED --> [*]
```

### 2.4 `Complaint` (`apps/api/src/operations/operations.entities.ts`)
```mermaid
stateDiagram-v2
    [*] --> RECEIVED
    RECEIVED --> IN_PROGRESS
    RECEIVED --> RESOLVED
    IN_PROGRESS --> WAITING_CUSTOMER
    IN_PROGRESS --> RESOLVED
    WAITING_CUSTOMER --> IN_PROGRESS
    WAITING_CUSTOMER --> RESOLVED
    RESOLVED --> CLOSED
    RESOLVED --> IN_PROGRESS
    CLOSED --> [*]
```

## 3. Sequence Diagram — Luồng đặt lịch HITL của `CustomerAssistant`

```mermaid
sequenceDiagram
    actor User as Khách hàng
    participant UI as CustomerChatWidget
    participant API as CustomerAssistantService
    participant Guard as CustomerAssistantLimiter
    participant Tok as CustomerActionTokenService
    participant Appt as AppointmentsService

    User->>UI: "Đặt cắt tóc ngày mai 10h"
    UI->>API: POST /api/customer-assistant/stream (SSE)
    API->>Guard: consumeRequest(rlKey)
    API->>API: parseCustomerMessage + check AvailabilityEngine (TimeRange)
    API->>Tok: sign(BOOK_APPOINTMENT, sub|sid, TTL=300s)
    API-->>UI: card xác nhận + actionToken (HITL)
    User->>UI: Nhấn "Xác nhận"
    UI->>API: POST /api/customer-assistant/confirm
    API->>Tok: verify & consume(jti) [timingSafeEqual + replay LRU]
    API->>Appt: createBooking(...)
    API-->>UI: Mã lịch hẹn (LH-xxxxx)
```

## 4. Architecture Decision Records (ADRs)

1. **ADR-01 — Composition thay vì Inheritance cho `UserAccount`:**
   `UserAccount` giữ liên kết `customer` hoặc `employee` thay vì ép phân cấp SQL `Person -> Customer/Employee` để tránh join nặng và đa bảng phức tạp trong TypeORM. Bất biến XOR được cưỡng chế bằng `UserAccount.assertValidLink()` tại mọi điểm tạo tài khoản trong `AuthService`.
2. **ADR-02 — Strategy + Post-processing Overlay + Specification cho Billing:**
   Tách `CommissionStrategy` (`FixedTask`, `PercentSplit`) + hàm overlay tỷ lệ cá nhân `applyPersonalRateOverlay` và `PromotionSpecification` + `DiscountStrategy` để thêm chính sách hoa hồng / khuyến mãi mới mà không sửa engine lõi (OCP).
3. **ADR-03 — Least-Privilege DI cho `CustomerAssistantModule`:**
   Trợ lý khách hàng chỉ import `Appointments`, `Catalog`, `Branches`, `Loyalty`, `Customers` — tuyệt đối không import `Reports`, `Inventory`, `Employees`, `Billing`, `Payroll`, `Operations`. `CustomerAssistantLimiter` và `CustomerActionTokenService` được cấp qua `useFactory` provider của Nest DI.
4. **ADR-04 — Single Source of Truth + Contract Tests (BE ↔ FE):**
   `Role`, `PHONE_RE`, `maskPhone`, `apiUpload`, `useStickyScroll` được đồng bộ qua `packages/shared`, và khóa chặt bằng test tự động `apps/api/src/common/contracts.spec.ts` để ngăn lệch hợp đồng (như lỗi `BRANCH_MANAGER` trước đây).

## 5. Ma trận mẫu thiết kế đang chạy thực tế

| Pattern | Vị trí triển khai |
|---|---|
| Value Object | `Money` (`Invoice`, `CommissionCalculator`), `TimeRange` (`AvailabilityEngine`), `PhoneNumber` (`AuthService`) |
| Strategy | `CommissionStrategy`, `DiscountStrategy`, `NotificationChannel` |
| Rate Overlay (Helper Function) | `applyPersonalRateOverlay` (`commission.strategies.ts`) |
| Specification | `AllOfPromotionSpec`, `ActiveDateSpec`, `MemberOnlySpec`, `FirstVisitSpec` |
| Command / Handler Registry | `CustomerIntentRegistry` (`ServiceInfo`, `BranchInfo`, `PolicyInfo`, `StylistInfo`, `Consult`) |
| State Transition Table | `Invoice.transitionTo()`, `ServiceSession.transitionTo()`, `Complaint.transitionTo()`, `Equipment.transitionTo()`, `Appointment.transitionTo()` (một số nhánh hoàn tác/đổi lịch đặc biệt xử lý riêng: hủy hóa đơn đã thanh toán hoàn `COMPLETED → IN_SERVICE`, khách tự đổi lịch về `BOOKED`, dời giờ muộn về `CONFIRMED`) |
| Observer / Pub-Sub | `DeskEvents` (Socket.IO `desk.changed`, `desk.handoff`) |
| State Machine (Frontend) | `booking-machine.ts`, `invoice-detail-state.ts` |
| NestJS Auth Guards | `AuthGuard`, `CustomerStrictAuthGuard` |
