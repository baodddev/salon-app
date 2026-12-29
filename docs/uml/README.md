# Salon Atelier UML Diagrams

Core UML diagrams for `salon-app` in Excalidraw v2 (`.excalidraw`), SVG, and PNG formats. Authentication boilerplate (login, register, password reset) is omitted.

## Diagrams

| File | Type | Exports | Scope |
| :--- | :--- | :--- | :--- |
| [`01-use-case-overview.excalidraw`](./01-use-case-overview.excalidraw) | Use Case | [PNG](./01-use-case-overview.png) · [SVG](./01-use-case-overview.svg) | Core capabilities (`UC-01` to `UC-10`), actor hierarchy, and include/extend links. |
| [`02-activity-booking-to-checkout.excalidraw`](./02-activity-booking-to-checkout.excalidraw) | Activity | [PNG](./02-activity-booking-to-checkout.png) · [SVG](./02-activity-booking-to-checkout.svg) | End-to-end flow from online booking and VietQR deposit to service session and atomic checkout. |
| [`03-class-diagram.excalidraw`](./03-class-diagram.excalidraw) | Class | [PNG](./03-class-diagram.png) · [SVG](./03-class-diagram.svg) | OOP domain model: `BaseEntity`, core aggregates, value objects (`Money`, `PhoneNumber`, `TimeRange`), `LoyaltyEngine`, and Strategy/Specification interfaces. |
| [`04-state-machine-diagrams.excalidraw`](./04-state-machine-diagrams.excalidraw) | State Machine | [PNG](./04-state-machine-diagrams.png) · [SVG](./04-state-machine-diagrams.svg) | Lifecycles of `AppointmentStatus`, `SessionStatus`, `InvoiceStatus`, `ComplaintStatus`, and `EquipmentStatus`. |
| [`05-sequence-booking-to-checkout.excalidraw`](./05-sequence-booking-to-checkout.excalidraw) | Sequence | [PNG](./05-sequence-booking-to-checkout.png) · [SVG](./05-sequence-booking-to-checkout.svg) | Runtime flow for booking, deposit, check-in, session, and transactional checkout. |
| [`06-sequence-ai-assistant-and-tablet.excalidraw`](./06-sequence-ai-assistant-and-tablet.excalidraw) | Sequence | [PNG](./06-sequence-ai-assistant-and-tablet.png) · [SVG](./06-sequence-ai-assistant-and-tablet.svg) | Customer AI Assistant SSE streaming with staff handoff, and Desk Tablet rotating attendance QR. |
| [`07-sequence-operations-and-inventory.excalidraw`](./07-sequence-operations-and-inventory.excalidraw) | Sequence | [PNG](./07-sequence-operations-and-inventory.png) · [SVG](./07-sequence-operations-and-inventory.svg) | Dynamic hair BOM stock deduction, stock transfers, cash drawer, discount approval, payroll, and retention recalls. |
| [`08-component-architecture.excalidraw`](./08-component-architecture.excalidraw) | Component | [PNG](./08-component-architecture.png) · [SVG](./08-component-architecture.svg) | Monorepo clients, shared package, NestJS modules, PostgreSQL, realtime gateway, and formal verification. |
