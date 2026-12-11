# KOTU ReturnDesk

Returns and refund management platform for KOTU's school uniform store, built with **FastAPI**, **PostgreSQL**, and **Next.js (TypeScript)**.

---

## Project Architecture

### Backend (`Kotubakend/app/`)
Layered by responsibility so each feature is easy to locate and modify:
- `core/` — Environment config (`config.py`), async SQLAlchemy engine & UTC helpers (`database.py`), standardized JSON error handling (`errors.py`), JWT & bcrypt auth (`security.py`), and staff seeding (`seed.py`).
- `models/` — Relational ORM tables grouped by domain (`auth.py`, `order.py`, `ticket.py`).
- `schemas/` — Pydantic request validation schemas (`auth.py`, `ticket.py`, `staff.py`).
- `services/` — Reusable domain & integration logic: Indian phone normalization (`phone.py`), integer-paise GST math (`money.py`), return eligibility & ticket serialization (`ticket_rules.py`), parallel courier rate client (`courier.py`), and Razorpay refund client (`razorpay.py`).
- `controllers/` — Feature-level orchestration (`health_controller.py`, `auth_controller.py`, `webhook_controller.py`, `order_controller.py`, `ticket_controller.py`, `staff_controller.py`).
- `routers/` — Thin HTTP route definitions (`health.py`, `auth.py`, `webhooks.py`, `orders.py`, `tickets.py`, `staff.py`) aggregated in `routers/__init__.py`.

### Frontend (`KotuFrontend/src/`)
Mobile-first Next.js App Router portal organized by layer:
- `types/` — Shared TypeScript interfaces (`index.ts`).
- `utils/` — Currency/date formatting (`format.ts`), client-side integer-paise GST preview (`gst.ts`), and local session storage (`session.ts`).
- `services/` — Feature-scoped API clients (`http.ts`, `auth.ts`, `orders.ts`, `tickets.ts`, `staff.ts`).
- `hooks/` — Reusable authentication guard hook (`useAuthSession.ts`).
- `components/` — Reusable UI blocks grouped into `common/`, `orders/`, `returns/`, and `staff/`.
- `app/` — Parent portal (`/login`, `/orders`, `/orders/[orderId]/return`, `/tickets/[id]`) and staff console (`/staff/login`, `/staff/tickets`, `/staff/tickets/[id]`).

---

## How to Run

### 1. Start Mock Services
```bash
python3 candidate-kit/mocks/mock_server.py --port 9100
```

### 2. Run Everything with Docker Compose
```bash
cp .env.example .env   # optional; defaults work out of the box with the mock server
docker compose up --build
```
- **Web App:** http://localhost:3000 (Parent login `/login`, Staff login `/staff/login`)
- **Backend API & Swagger Docs:** http://localhost:8000 and http://localhost:8000/docs
- **Automatic Setup:** `Kotubakend/entrypoint.sh` runs `alembic upgrade head` and seeds the staff accounts (`support@kotu.test`, `warehouse@kotu.test`, `admin@kotu.test`) on startup.

### 3. Local Development & Testing (Virtual Environment)
Run backend unit and API edge-case tests inside `Kotubakend/.venv`:
```bash
Kotubakend/.venv/bin/pytest -v Kotubakend/tests
```
Run the acceptance smoke tests against a running backend (`:8000`) and mock server (`:9100`):
```bash
cd candidate-kit/public_tests
CANDIDATE_URL=http://localhost:8000 MOCK_URL=http://localhost:9100 pytest -q
```

---

## Key Engineering Decisions

1. **JWT Auth & Expiry:** HS256 JWT tokens carry `sub`, `role`, and `phone`/`email` with a 24-hour default TTL (`JWT_EXPIRE_MINUTES=1440`).
2. **Idempotency Scoping:**
   - `POST /api/tickets` scopes `Idempotency-Key` per `(customer_phone, key)` and persists the response atomically alongside the ticket so retries return the original ticket without creating duplicates.
   - `POST /api/staff/tickets/{id}/refund` scopes `Idempotency-Key` per `(ticket_id, key)`. Upstream `502 REFUND_FAILED` errors clear the in-flight lock without caching failure so admins can retry safely.
3. **Concurrency Safety:**
   - Return creation locks the target order row (`SELECT ... FOR UPDATE` on PostgreSQL) before validating `returnable_quantity`.
   - Staff state transitions execute an atomic conditional `UPDATE ... WHERE id = :id AND status = :from_status` so concurrent requests result in one `200` and one `409 INVALID_TRANSITION`.
   - Refund payouts acquire a two-phase atomic claim (`refund_in_progress = true`) before calling Razorpay outside the database transaction, guaranteeing at-most-once payout when two admins click simultaneously.
4. **Parent Portal Helpers:** Added `GET /api/me/tickets` for the "My Returns" tab and included pricing/address metadata on `GET /api/me/orders` for client-side GST previews while keeping all contracted fields intact.
5. **Non-Numeric Ticket IDs:** Requests with non-numeric IDs (such as `/api/tickets/abc`) return `404 TICKET_NOT_FOUND` rather than `422`.

---

## Out of Scope / Skipped

- **Exchanges & Courier Pickup Booking:** Only `RETURN` tickets and parallel courier rate comparison (`/rates`) are implemented per `API_CONTRACT.md`; `/pickup` and `/fynd` inventory endpoints are left out of scope.
- **Live SMS Gateway:** `APP_ENV=test` fixes parent OTPs to `123456`; non-test mode persists a generated 6-digit OTP in `otp_codes` without integrating an external SMS vendor.
- **Photo Uploads:** Omitted to keep the mobile return flow focused on item selection, GST breakdown accuracy, and status tracking.

---

## AI Tools Used

- **Google Antigravity:** Assisted with FastAPI/Next.js scaffolding, SQLAlchemy/Alembic setup, GST unit tests, and edge-case test coverage; all business logic, contract rules, and code structure were reviewed and verified end-to-end.
