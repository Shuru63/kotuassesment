# KOTU ReturnDesk

A returns and refund management system for KOTU's school uniform store, built with **FastAPI**, **PostgreSQL**, and **Next.js (TypeScript)** according to `API_CONTRACT.md`.

---

## How to Run

### 1. Start Mock Services (in `candidate-kit`)
```bash
python3 candidate-kit/mocks/mock_server.py --port 9100
```

### 2. One-Command Start (Docker Compose)
```bash
cp .env.example .env   # optional; defaults work with the mock server out of the box
docker compose up --build
```
- **Parent & Staff Portal:** http://localhost:3000 (Parent OTP login at `/login`; Staff login at `/staff/login`)
- **Backend API & Docs:** http://localhost:8000 and http://localhost:8000/docs
- **Migrations & Seed Data:** `Kotubakend/entrypoint.sh` automatically runs `alembic upgrade head` and seeds `support@kotu.test`, `warehouse@kotu.test`, and `admin@kotu.test` on startup.

### 3. Local Dev & Test Commands (without Docker)
Backend tests (inside `Kotubakend/.venv`):
```bash
Kotubakend/.venv/bin/pytest -v Kotubakend/tests
```
Public smoke tests (against running backend on `:8000` and mock server on `:9100`):
```bash
cd candidate-kit/public_tests
CANDIDATE_URL=http://localhost:8000 MOCK_URL=http://localhost:9100 pytest -q
```

---

## Decisions (Where `API_CONTRACT.md` Was Silent)

1. **Token Format & Expiry:** HS256 JWT (`PyJWT`) carrying `sub`, `role`, and `phone`/`email`, defaulting to 24h expiry (`JWT_EXPIRE_MINUTES=1440`).
2. **Idempotency Scoping:**
   - `POST /api/tickets`: `Idempotency-Key` is scoped per `(scope="create_ticket", customer_phone, key)` and persisted atomically alongside the ticket so retries return `200` with the original ticket.
   - `POST /api/staff/tickets/{id}/refund`: Scoped per `(scope="refund", ticket_id, key)`. A `502 REFUND_FAILED` response does not poison the key and clears `refund_in_progress`, allowing safe retries.
3. **Concurrency Guarantees:**
   - Ticket creation locks the target `orders` row (`SELECT ... FOR UPDATE` on PostgreSQL + per-order async lock) before validating `returnable_quantity`.
   - Staff state transitions use atomic conditional `UPDATE ... WHERE id = :id AND status = :from_status` so concurrent requests produce one `200` and one `409 INVALID_TRANSITION`.
   - Refunds perform a two-phase atomic claim (`UPDATE ... SET refund_in_progress = true WHERE status = 'TO_BE_REFUNDED' AND refund_in_progress = false`) prior to calling Razorpay outside the DB transaction so concurrent requests with different keys result in one payout and one `409`.
4. **Extra Customer Endpoint & Fields:** Added `GET /api/me/tickets` for the Parent Portal's "My Returns" tab and included `price_paise`, `total_discount_paise`, `product_type`, and `shipping_address` on `GET /api/me/orders` so the parent UI can preview GST breakdowns before submission (while preserving all contracted keys).
5. **Webhook `X-Shopify-Webhook-Id` & Line Upserts:** Duplicate `X-Shopify-Webhook-Id` deliveries short-circuit with `duplicate: true` and no side effects. Order updates upsert existing `order_lines` and retain lines already referenced by tickets.
6. **Non-Numeric Ticket IDs:** Requests like `GET /api/tickets/abc` return `404 TICKET_NOT_FOUND` rather than `422`.

---

## What Was Skipped & Why

- **Exchanges & Courier Pickup Booking (`POST /{courier}/pickup`, `/fynd/styles/...`):** Out of scope per `API_CONTRACT.md` (`POST /api/tickets` allows `RETURN` only).
- **Real SMS OTP Gateway:** When `APP_ENV=test`, OTP is fixed to `123456`; non-test mode generates a 6-digit code in `otp_codes` without an external SMS provider.
- **File/Photo Upload Storage:** Kept parent flow focused on fast OTP login, item/reason selection, GST breakdown review, and real-time ticket tracking.

---

## AI Tools Used

- **Google Antigravity (AI coding assistant):** Used for scaffolding FastAPI endpoints, SQLAlchemy/Alembic models, GST integer-paise math, Next.js mobile-first UI screens, and test suites; all generated code was reviewed and verified via unit, edge-case, and smoke tests.
