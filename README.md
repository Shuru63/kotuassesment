<div align="center">

# KOTU ReturnDesk

**Mobile-first Uniform Returns, Courier Rate Comparison, GST Breakdown & Razorpay Refund Platform**

![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-336791?style=flat-square&logo=postgresql&logoColor=white)
![Next.js](https://img.shields.io/badge/Frontend-Next.js%2015-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![TailwindCSS](https://img.shields.io/badge/UI-Tailwind%20CSS-38B2AC?style=flat-square&logo=tailwindcss&logoColor=white)

</div>

---

## Table of Contents

- [1. Quick Start & Demo Logins](#1-quick-start--demo-logins)
- [2. Architecture & Return Lifecycle](#2-architecture--return-lifecycle)
- [3. Backend Deep Dive (`Kotubakend/`)](#3-backend-deep-dive-kotubakend)
  - [3.1 Folder Structure](#31-folder-structure)
  - [3.2 API Endpoints Reference](#32-api-endpoints-reference)
  - [3.3 Core & Database Layer](#33-core--database-layer)
  - [3.4 Models & Request Schemas](#34-models--request-schemas)
  - [3.5 Business Logic & External Services](#35-business-logic--external-services)
  - [3.6 Controllers & Routers](#36-controllers--routers)
- [4. Frontend Deep Dive (`KotuFrontend/`)](#4-frontend-deep-dive-kotufrontend)
  - [4.1 Folder Structure](#41-folder-structure)
  - [4.2 Role-Tailored Screens & Access](#42-role-tailored-screens--access)
  - [4.3 Types, Utilities, Hooks & API Services](#43-types-utilities-hooks--api-services)
  - [4.4 Reusable Components](#44-reusable-components)
  - [4.5 Pages & User Journeys](#45-pages--user-journeys)
- [5. Testing & Verification](#5-testing--verification)
- [6. Key Engineering Decisions & Out of Scope](#6-key-engineering-decisions--out-of-scope)

---

## 1. Quick Start & Demo Logins

### One-Command Start (Docker Compose)

```bash
# Terminal 1: Start external mock services (iThink, ShipDelight, Razorpay)
python3 candidate-kit/mocks/mock_server.py --port 9100

# Terminal 2: Start PostgreSQL + Backend (:8000) + Frontend (:3000)
cp .env.example .env   # optional; defaults connect to Docker Postgres + host mocks
docker compose up --build
```

- **Web App:** `http://localhost:3000`
- **Backend API & Swagger Docs:** `http://localhost:8000` · `http://localhost:8000/docs`
- **All Local Commands & Failure Simulations:** See [RUN_COMMANDS.md](./RUN_COMMANDS.md)

### Demo Credentials

| Role | Where to Log In | Credentials | What You Can Test |
|---|---|---|---|
| **Parent (`CUSTOMER`)** | `/login` | Phone `9876543210` · OTP `123456` | 8 orders covering partial returns, `NOT_DELIVERED`, `OUTSIDE_RETURN_WINDOW`, rejected re-return, and `CLOSED` refunds *(run `python -m app.core.seed_demo` inside `Kotubakend/`)* |
| **Support (`SUPPORT`)** | `/staff/login` | `support@kotu.test` / `Support@123` | `Support Triage Desk` — approve `LODGED → WAREHOUSE_PENDING` or reject with mandatory note |
| **Warehouse (`WAREHOUSE`)** | `/staff/login` | `warehouse@kotu.test` / `Warehouse@123` | `Warehouse & Logistics Desk` — pickup specs, parallel courier rate comparison, mark inspected (`TO_BE_REFUNDED`) |
| **Admin (`ADMIN`)** | `/staff/login` | `admin@kotu.test` / `Admin@123` | `Admin Finance & Operations` — full audit logs, GST breakdown, stage overrides, exclusive Razorpay refund payout |

---

## 2. Architecture & Return Lifecycle

### System Overview

```mermaid
flowchart LR
  Shopify["Shopify Storefront\n(Order Webhook)"] -->|"HMAC-SHA256"| API["FastAPI Backend\n:8000"]
  Web["Next.js 15 Portal\n(Parent + Staff UI) :3000"] <-->|"REST + HS256 JWT"| API
  API <--> DB["PostgreSQL\n(Neon / Docker)"]
  API -->|"Parallel 2s Timeout"| Couriers["iThink + ShipDelight\n:9100"]
  API -->|"At-Most-Once Payout"| Razorpay["Razorpay Refunds\n:9100"]
```

### Ticket State Machine & Allowed Roles

```mermaid
stateDiagram-v2
  [*] --> LODGED: "Parent submits return (Idempotency-Key)"
  LODGED --> WAREHOUSE_PENDING: "SUPPORT or ADMIN approves"
  LODGED --> REJECTED: "SUPPORT or ADMIN rejects (note required)"
  WAREHOUSE_PENDING --> TO_BE_REFUNDED: "WAREHOUSE or ADMIN inspects"
  TO_BE_REFUNDED --> CLOSED: "ADMIN issues Razorpay refund"
```

> [!NOTE]
> Rejecting a `LODGED` ticket (`LODGED → REJECTED`) immediately restores those uniform units back into the parent's `returnable_quantity`, allowing a fresh return request within the 15-day window.

---

## 3. Backend Deep Dive (`Kotubakend/`)

The backend follows a strict **Router → Controller → Service → Model** layered architecture so HTTP routing, validation, business calculations, and database locking remain clean and easy to maintain.

### 3.1 Folder Structure

```text
Kotubakend/
├── alembic/                 # Database migration scripts & Alembic environment
├── alembic.ini              # Migration config
├── entrypoint.sh            # Runs alembic upgrade head -> staff seed -> uvicorn
├── requirements.txt         # FastAPI, SQLAlchemy[asyncio], psycopg, PyJWT, bcrypt, httpx, pytest
├── tests/                   # GST, RBAC, concurrency, API edge cases & contract tests
└── app/
    ├── main.py              # App factory, CORS, exception handlers, lifespan DB & HTTP pool init
    ├── core/                # Config, DB engine, errors, locks, JWT security, staff & demo seeds
    ├── models/              # SQLAlchemy ORM models (auth, order, ticket)
    ├── schemas/             # Pydantic validation schemas
    ├── services/            # Reusable domain math, phone rules, eligibility, courier & Razorpay clients
    ├── controllers/         # Feature orchestration, transactions, locks & idempotency
    └── routers/             # Thin /api route definitions
```

---

### 3.2 API Endpoints Reference

| Method & Path | Auth Role | Key Behavior & Validation | Main Error Codes |
|---|---|---|---|
| `GET /api/health` | Public | Liveness check returning `{"status": "ok"}`. | — |
| `POST /api/webhooks/shopify/orders` | HMAC Header | Verifies raw-body `X-Shopify-Hmac-Sha256`, normalizes phone, converts rupees to integer paise, deduplicates `X-Shopify-Webhook-Id`, upserts order & lines. | `401 INVALID_SIGNATURE`, `400 INVALID_PAYLOAD` |
| `POST /api/auth/otp/request` | Public | Validates Indian 10-digit mobile (`6–9`). Saves `123456` in `test` mode or random 6-digit OTP (`10m` TTL). | `422 INVALID_PHONE` |
| `POST /api/auth/otp/verify` | Public | Constant-time OTP verification (5-attempt lockout in non-test mode). Returns `CUSTOMER` JWT. | `422 INVALID_PHONE`, `401 INVALID_OTP` |
| `POST /api/auth/staff/login` | Public | Case-insensitive email lookup + bcrypt password check. Returns `{token, role}` (never hashes). | `401 INVALID_CREDENTIALS` |
| `GET /api/me/orders` | `CUSTOMER` | Lists customer's orders newest-first with per-line eligibility (`returnable_quantity`, `eligible`, `ineligible_reason`). | `401 UNAUTHENTICATED`, `403 FORBIDDEN` |
| `GET /api/me/tickets` | `CUSTOMER` | Lists customer's own return tickets newest-first (staff-only `status_history` omitted). | `401 UNAUTHENTICATED`, `403 FORBIDDEN` |
| `POST /api/tickets` | `CUSTOMER` | Requires `Idempotency-Key`. Validates strict contract precedence, computes GST breakdown, locks order row, creates `LODGED` ticket. | `400 IDEMPOTENCY_KEY_REQUIRED`, `404 ORDER_NOT_FOUND`, `422 VALIDATION_ERROR` / `NOT_DELIVERED` / `OUTSIDE_RETURN_WINDOW` / `QUANTITY_EXCEEDS_RETURNABLE` |
| `GET /api/tickets/{id}` | Customer / Staff | Customers can view only own tickets (`404` otherwise, no `status_history`). Staff view all tickets + full `status_history`. | `404 TICKET_NOT_FOUND` |
| `GET /api/staff/tickets` | Staff | Filters by `status`, literal escaped `q` (order `#name` or phone), `page`, `page_size` (max `100`), newest-first. | `403 FORBIDDEN`, `422 VALIDATION_ERROR` |
| `POST /api/staff/tickets/{id}/transition` | Role-Gated Staff | Executes atomic conditional transition (`LODGED → WAREHOUSE_PENDING/REJECTED`, `WAREHOUSE_PENDING → TO_BE_REFUNDED`). | `403 FORBIDDEN`, `409 INVALID_TRANSITION`, `422 NOTE_REQUIRED` |
| `GET /api/staff/tickets/{id}/courier-rates` | Staff | Requires `WAREHOUSE_PENDING`. Calls iThink + ShipDelight in parallel (`2s` timeout), sorts cheapest/fastest first. | `409 INVALID_STATE` |
| `POST /api/staff/tickets/{id}/refund` | `ADMIN` | Requires `Idempotency-Key` and `TO_BE_REFUNDED`. Guarantees at-most-once Razorpay payout and transitions to `CLOSED`. | `400 IDEMPOTENCY_KEY_REQUIRED`, `403 FORBIDDEN`, `409 INVALID_STATE`, `502 REFUND_FAILED` |

---

### 3.3 Core & Database Layer

- **`app/main.py`** (`create_app()`, `lifespan()`): Wires CORS origins, global error handlers, and `api_router`; ensures tables exist on startup, seeds default staff users, opens the shared `httpx.AsyncClient` pool, and cleans up DB/HTTP pools on shutdown.
- **`app/core/config.py`** (`Settings`, `get_settings()`): Loads environment variables via Pydantic Settings and normalizes `DATABASE_URL` into both async (`postgresql+psycopg://` / `sqlite+aiosqlite:///`) and sync URLs (for Alembic migrations).
- **`app/core/database.py`** (`Base`, `utcnow()`, `ensure_utc()`, `iso_utc()`, `create_engine_from_url()`, `get_db()`): Enforces UTC ISO-8601 (`...Z`) timestamps, configures Neon/Postgres connection pooling (`pool_pre_ping=True`, `pool_size=5`, `max_overflow=10`), and sets SQLite WAL + foreign-key pragmas during unit/E2E test runs.
- **`app/core/errors.py`** (`AppError`, `error_response()`, `register_exception_handlers()`): Standardizes every failure into `{"error": {"code": "...", "message": "..."}}` — ensuring malformed JSON returns `400 INVALID_PAYLOAD` (webhooks) or `400 INVALID_JSON` (all other endpoints), never `500`.
- **`app/core/locks.py`** (`KeyedLockMap`): Maintains per-order and per-ticket `asyncio.Lock` instances in a `WeakValueDictionary` so concurrent requests serialize safely without unbounded memory growth.
- **`app/core/security.py`** (`Principal`, `STAFF_ROLES`, `CUSTOMER_ROLE`, `hash_password()`, `verify_password()`, `create_access_token()`, `decode_access_token()`, `require_customer()`, `require_staff()`, `require_admin()`, `require_idempotency_key()`): Handles bcrypt password verification, HS256 JWT tokens, role authorization, and mandatory `Idempotency-Key` checks.
- **`app/core/seed.py` & `app/core/seed_demo.py`**: `seed.py` idempotently creates the 3 staff accounts on every boot; `seed_demo.py` optionally loads 20 orders (`#KOTU1042`–`#KOTU1061` across `HR`, `DL`, `MH`, `KA`, `UP`) and 15 tickets across every workflow stage for instant UI & API testing.

---

### 3.4 Models & Request Schemas

#### ORM Tables (`app/models/`)
- **`auth.py`:**
  - `StaffUser` (`staff_users`): `id`, unique lowercase `email`, `password_hash`, `role` (`SUPPORT` | `WAREHOUSE` | `ADMIN`), `created_at`.
  - `OtpCode` (`otp_codes`): `phone` (PK), `code`, `expires_at`, `updated_at`.
- **`order.py`:**
  - `Order` (`orders`): Shopify `id` (`BigInteger` PK), `name`, indexed E.164 `phone`, `email`, `created_at`, nullable `delivered_at`, `razorpay_payment_id`, `shipping_province_code`, `shipping_city`, `shipping_zip`.
  - `OrderLine` (`order_lines`): `id` (`BigInteger` PK), FK `order_id`, `sku`, `title`, `product_type`, `quantity`, `price_paise`, `total_discount_paise`.
  - `WebhookDelivery` (`webhook_deliveries`): `webhook_id` (PK), `order_id`, `created_at`.
- **`ticket.py`:**
  - `Ticket` (`tickets`): `id`, FK `order_id`, indexed `customer_phone`, `type`, `reason`, indexed `status`, `note`, `transition_note`, `refund_amount_paise`, `refund_lines_json`, `refund_id`, `refund_in_progress` (DB payout lock flag), timestamps.
  - `TicketItem` (`ticket_items`): Per-line returned quantities linked to `tickets.id` and `order_lines.id`.
  - `TicketStatusHistory` (`ticket_status_history`): Audit log recording `from_status`, `to_status`, `actor_role`, `actor_id`, `note`, and `created_at`.
  - `IdempotencyRecord` (`idempotency_records`): Unique `(scope, actor_id, key)` caching response `status_code` and `response_json`.

#### Request Validation (`app/schemas/`)
- **`auth.py`:** `OtpRequestBody`, `OtpVerifyBody`, `StaffLoginBody`.
- **`ticket.py`:** `TicketItemInput`, `CreateTicketRequest`.
- **`staff.py`:** `TransitionBody`.

---

### 3.5 Business Logic & External Services

#### Exact GST & Refund Formula (`app/services/money.py`)
All rupee strings are parsed via `Decimal(..., ROUND_HALF_UP)` (never `float`) into integer paise (`GST_THRESHOLD_PAISE = 250_000`, i.e., `₹2,500.00`):
1. `line_paid = max(0, unit_price_paise * line_quantity - total_discount_paise)`
2. `amount = round_half_up(line_paid * return_quantity / line_quantity)`
3. **Rate rule:** `18%` if `product_type.upper() == "BELT"` **or** discounted unit price (`line_paid / line_quantity`) `> ₹2,500`; otherwise **`5%`**.
4. `taxable = round_half_up(amount * 100 / (100 + gst_rate))` and `tax = amount - taxable`.
5. **State split:** Haryana (`HR`, intra-state warehouse) uses `cgst = floor(tax / 2)`, `sgst = tax - cgst`, `igst = 0`; all other states use `igst = tax`, `cgst = sgst = 0`.

#### Other Domain Services (`app/services/`)
- **`phone.py`** (`normalize_indian_phone()`): Strips spaces, dashes, dots, and parentheses; accepts `+91`, `0091`, 12-digit `91...`, 11-digit `0...`, or raw 10-digit numbers starting with `6–9` and normalizes to `+91XXXXXXXXXX`.
- **`ticket_rules.py`** (`RETURN_WINDOW`, `parse_ticket_id()`, `compute_non_rejected_quantities()`, `compute_line_eligibility()`, `serialize_ticket()`, `load_ticket_with_relations()`): Enforces 15-day return window (`timedelta(days=15)`), computes returnable quantities (`quantity - non_rejected_units`), enforces `404` for non-numeric IDs, and strips `status_history` for customers.
- **`http_client.py`** (`init_http_client()`, `close_http_client()`, `get_http_client()`): Manages a shared `httpx.AsyncClient` connection pool.
- **`courier.py`** (`compare_courier_rates()`): Sends `{"pickup_pincode", "delivery_pincode": "121001", "weight_grams": 500 * total_units}` concurrently to iThink and ShipDelight (`2.0s` timeout per courier). Slow/failing couriers appear in `unavailable` (`TIMEOUT` | `ERROR`), while available quotes sort by `(rate_paise, eta_days)` ascending.
- **`razorpay.py`** (`create_razorpay_refund()`): Posts integer-paise refund payloads to Razorpay with `10.0s` timeout, converting upstream failures or missing IDs into `502 REFUND_FAILED`.

---

### 3.6 Controllers & Routers

Each router in `app/routers/` delegates to a dedicated feature controller in `app/controllers/`:

- **`health.py` → `health_controller.py`:** Simple service heartbeat.
- **`webhooks.py` → `webhook_controller.py`:** Validates raw-body HMAC signature (`hmac.compare_digest`), parses strict payloads (`parse_rupees_to_paise`, timezone-aware ISO dates), deduplicates retries by `X-Shopify-Webhook-Id`, and locks/upserts existing orders without deleting line items already referenced by return tickets.
- **`auth.py` → `auth_controller.py`:** Handles OTP generation/verification (fixed `123456` in `APP_ENV=test`, DB-persisted expiring OTP + `MAX_OTP_ATTEMPTS = 5` lockout in production) and staff login.
- **`orders.py` → `order_controller.py`:** Computes live line eligibility across every customer order.
- **`tickets.py` → `ticket_controller.py`:** Validates `create_return_ticket` in strict precedence (`VALIDATION_ERROR` → `ORDER_NOT_FOUND` → unknown line → `NOT_DELIVERED` → `OUTSIDE_RETURN_WINDOW` → `QUANTITY_EXCEEDS_RETURNABLE`), prevents over-returning under concurrent requests via `KeyedLockMap` + `SELECT ... FOR UPDATE`, snapshots GST breakdown, and caches `IdempotencyRecord` responses per `(phone, key)`.
- **`staff.py` → `staff_controller.py`:**
  - `list_staff_tickets`: Literal `ILIKE` search with `_escape_like()` (`\`, `%`, `_`) across order names and customer phones, capped `page_size <= 100`.
  - `transition_ticket`: Enforces `ALLOWED_TRANSITIONS` + role matrix (`SUPPORT`/`ADMIN` vs `WAREHOUSE`/`ADMIN`), requires non-empty `note` on rejection (`422 NOTE_REQUIRED`), and executes an atomic `UPDATE ... WHERE status = :expected` so concurrent transitions yield one `200` and one `409 INVALID_TRANSITION`.
  - `get_ticket_courier_rates`: Verifies `WAREHOUSE_PENDING` state and delegates to parallel courier quotes.
  - `issue_ticket_refund`: Combines in-memory `_inflight_refunds` event coalescing + DB `refund_in_progress=True` claim (with `60s` stale lock guard), calls Razorpay outside any open DB transaction, resets `refund_in_progress=False` on `502 REFUND_FAILED` so retries (with the same or new key) succeed, or commits `CLOSED` + `refund_id` + `TicketStatusHistory` + `IdempotencyRecord` atomically.

---

## 4. Frontend Deep Dive (`KotuFrontend/`)

Mobile-first Next.js 15 App Router UI designed to remain usable on **`360px` phone viewports** up to wide desktop monitors, using warm high-contrast surfaces (`#FAF8F5` background, `#0F2A44` navy headers, `tabular-nums`, and minimum `40px–48px` tap targets).

### 4.1 Folder Structure

```text
KotuFrontend/src/
├── types/index.ts           # TypeScript contracts mirroring backend payloads
├── utils/
│   ├── format.ts            # INR paise formatting, dates, UUID generator
│   ├── gst.ts               # Exact client-side integer-paise GST refund preview
│   └── session.ts           # LocalStorage auth session persistence
├── hooks/
│   └── useAuthSession.ts    # Client route guard redirecting unauthenticated/wrong-mode users
├── services/
│   ├── http.ts              # Fetch client with ApiError envelope & 401 session cleanup
│   ├── auth.ts              # OTP & staff login endpoints
│   ├── orders.ts            # Customer orders API
│   ├── tickets.ts           # Return lodging & tracking APIs
│   └── staff.ts             # Staff list, transition, courier quotes & refund payout APIs
├── components/
│   ├── common/              # AppShell, ErrorBanner, LoadingCard, StatusBadge
│   ├── orders/              # OrderCard
│   ├── returns/             # GstBreakdownCard, StatusTimeline
│   └── staff/               # ReturnedItemsCard, AuditHistoryCard, CourierRatesPanel, TicketActionsPanel
└── app/                     # Next.js App Router pages (Parent & Staff portals)
```

---

### 4.2 Role-Tailored Screens & Access

Each authenticated role gets a distinct workspace tailored to its real-world responsibilities:

| Role | Default Landing & Header | Primary Focus / Queue | Hidden / Restricted Data | Exclusive / Allowed Actions |
|---|---|---|---|---|
| **`CUSTOMER`** | `/orders` (**My Uniform Orders** & **My Returns**) | Own delivered orders, item eligibility, GST refund preview, return timeline & `refund_id` | Cannot see internal staff `status_history` or staff queues (`403`) | Request OTP return with `Idempotency-Key` |
| **`SUPPORT`** | `/staff/tickets` (**Support Triage Desk**) | Defaults to **`Needs Review` (`LODGED`)**; columns: Customer, Claim & Reason, Parent Note | Cannot mark warehouse inspection or trigger Razorpay refunds | Approve (`WAREHOUSE_PENDING`) or Reject (`REJECTED` with required note); view courier rates read-only |
| **`WAREHOUSE`** | `/staff/tickets` (**Warehouse & Logistics Desk**) | Defaults to **`Awaiting Inspection` (`WAREHOUSE_PENDING`)**; columns: Uniform Items, Pickup Pincode, Weight (`500g × units`); shows `Pickup & Parcel Specifications` card | **Hides `GstBreakdownCard`** (financial numbers hidden from warehouse view); cannot triage `LODGED` or issue refunds | Fetch parallel **Compare Couriers** quotes and mark inspected (`TO_BE_REFUNDED`) |
| **`ADMIN`** | `/staff/tickets` (**Admin Finance & Operations**) | Defaults to **`Ready for Refund` (`TO_BE_REFUNDED`)**; columns: Refund (`₹`), Razorpay ID; full pipeline visibility | None — full operational, GST, and audit visibility | Stage transitions (`LODGED → WAREHOUSE_PENDING/REJECTED`, `WAREHOUSE_PENDING → TO_BE_REFUNDED`) + exclusive **Issue Refund** (`CLOSED`) |

---

### 4.3 Types, Utilities, Hooks & API Services

- **`src/types/index.ts`:** Shared TypeScript interfaces for `Order`, `OrderLine`, `Ticket`, `RefundLine`, `TicketAuditEntry`, `CourierRatesResponse`, `StaffRole`, `TicketStatus`, and `ApiErrorEnvelope`.
- **`src/utils/format.ts`:** `formatPaise()` (`129900` → `₹1,299.00`), `formatShortDate()`, and `createUuid()`.
- **`src/utils/gst.ts`:** `roundHalfUpDiv()` and `previewLineRefund()` — exact JavaScript integer-paise mirror of `Kotubakend/app/services/money.py` so client previews match server calculations down to the paisa.
- **`src/utils/session.ts`:** `getStoredSession()`, `setStoredSession()`, `clearStoredSession()` persisting `{token, mode, role, label}` in `localStorage`.
- **`src/hooks/useAuthSession.ts`:** Enforces `CUSTOMER` vs `STAFF` mode separation on every protected page and redirects mismatched sessions cleanly.
- **`src/services/http.ts`:** Central `apiRequest<T>()` wrapper that attaches bearer tokens, maps network drops to `NETWORK_ERROR`, parses backend `{"error": {"code", "message"}}` messages into `ApiError`, and clears local credentials automatically on `401 UNAUTHENTICATED`.
- **`src/services/{auth,orders,tickets,staff}.ts`:** Typed endpoint clients passing `Idempotency-Key` headers on ticket creation and refund execution.

---

### 4.4 Reusable Components

- **`common/AppShell.tsx`:** Sticky navy navigation header displaying app brand, role badge, user label, sign-out button, `max-w-6xl` responsive body container, and return-policy footer.
- **`common/ErrorBanner.tsx` & `common/LoadingCard.tsx`:** Accessible `role="alert"` banners with retry callbacks and animated pulse skeleton placeholders.
- **`common/StatusBadge.tsx`:** Visual status pills mapping backend enums (`LODGED`, `WAREHOUSE_PENDING`, `TO_BE_REFUNDED`, `CLOSED`, `REJECTED`).
- **`orders/OrderCard.tsx`:** Renders order summary (`#KOTU...`, delivered/in-transit state, province + pincode), item rows with SKU and `Returnable: X/Y`, contextual ineligibility messages (`Not delivered yet`, `15-day window closed`, `All units returned`), and return trigger button.
- **`returns/GstBreakdownCard.tsx`:** Displays item-level GST rates (`5%` or `18%`), taxable values, `CGST + SGST` vs `IGST` breakdown, and total refund in rupees.
- **`returns/StatusTimeline.tsx`:** 4-stage progression stepper (`Return Lodged` → `Warehouse Review` → `Approved for Refund` → `Refunded & Closed`) or red rejection card showing staff `transition_note`.
- **`staff/ReturnedItemsCard.tsx`:** Lists uniform SKUs, product types, returned quantities, total unit count, and parcel weight (`500g × total_units`).
- **`staff/AuditHistoryCard.tsx`:** Displays immutable role transition entries with actor role, actor identity, timestamp, and notes.
- **`staff/CourierRatesPanel.tsx`:** Runs live rate comparison, badges the lowest-cost quote as **`Cheapest`**, and lists any `TIMEOUT`/`ERROR` couriers in an amber notice.
- **`staff/TicketActionsPanel.tsx`:** Conditionally renders only actions permitted for the signed-in `role` and current `ticket.status`, including mandatory-note validation state for rejecting tickets and loading state on payouts.

---

### 4.5 Pages & User Journeys

- **`/` (`app/page.tsx`):** Smart entry router sending guests to `/login`, parents to `/orders`, and staff to `/staff/tickets`.
- **`/login` (`app/login/page.tsx`):** Two-step OTP sign-in supporting any Indian phone format, change-number toggle, test OTP helper (`123456`), and navigation to `/staff/login`.
- **`/orders` (`app/orders/page.tsx`):** Parallel-loaded **`My Uniform Orders`** and **`My Returns`** tabs with `Refresh`, loading/empty states, and 1-column mobile / 2-column desktop grids.
- **`/orders/[orderId]/return` (`app/orders/[orderId]/return/page.tsx`):** Step-by-step return form with bounded `+`/`-` unit steppers, reason pills, optional note, live sticky `GstBreakdownCard`, and double-tap protection via `idempotencyKeyRef` (kept stable during submit retries and rotated whenever selections change).
- **`/tickets/[id]` (`app/tickets/[id]/page.tsx`):** Parent tracking page displaying timeline, returned items, GST breakdown, optional rejection note, Razorpay `refund_id` badge when `CLOSED`, and live `Refresh`.
- **`/staff/login` (`app/staff/login/page.tsx`):** Staff email/password login featuring one-click **Quick-Fill Role Accounts** (`Support`, `Warehouse`, `Admin`).
- **`/staff/tickets` (`app/staff/tickets/page.tsx`):** Role-tailored queue with clickable stage count cards, literal search (`#KOTU` or phone), pagination, and distinct mobile card + desktop table layouts per role.
- **`/staff/tickets/[id]` (`app/staff/tickets/[id]/page.tsx`):** Full staff operations screen pairing `Pickup & Parcel Specifications` (for `WAREHOUSE`), `StatusTimeline`, `ReturnedItemsCard`, `GstBreakdownCard` (hidden for `WAREHOUSE`), `AuditHistoryCard`, and `TicketActionsPanel` (rotates `refundIdempotencyRef` cleanly on `REFUND_FAILED` for safe retries).

---

## 5. Testing & Verification

Full commands are in [RUN_COMMANDS.md](./RUN_COMMANDS.md):

| Suite | Scope Covered | Command |
|---|---|---|
| **Backend Unit & API Edge Cases** (`26 tests`) | GST paise rounding, ₹2,500 exact boundary, discounts, Indian phone normalization, HMAC/malformed JSON/duplicate webhooks, 15-day window & validation precedence, partial & concurrent returns, RBAC matrix, literal `%`/`_`/`'` search, courier timeout/ties, Razorpay failure/retry/concurrent double-payout prevention, production OTP lockout | `Kotubakend/.venv/bin/pytest -v Kotubakend/tests` |
| **Candidate-Kit Acceptance Suite** (`5 tests`) | Contract smoke suite against running backend (`:8000`) & mock server (`:9100`) | `cd candidate-kit/public_tests && CANDIDATE_URL=http://localhost:8000 MOCK_URL=http://localhost:9100 ../../Kotubakend/.venv/bin/pytest -q` |
| **Frontend Static Checks** | ESLint, strict TypeScript typecheck, and Next.js production build | `cd KotuFrontend && npm run lint && npx tsc --noEmit && npm run build` |

---

## 6. Key Engineering Decisions & Out of Scope

### Key Decisions
1. **Exact Integer-Paise Accounting:** Both backend (`calculate_line_refund`) and frontend (`previewLineRefund`) avoid binary floating-point math completely, ensuring half-up rounding parity between live UI previews and persisted Razorpay refund totals.
2. **Defense-in-Depth Concurrency:** Order row locking (`SELECT ... FOR UPDATE`), atomic status updates (`WHERE status = :expected`), and two-phase refund locks (`refund_in_progress`) prevent double returns, conflicting staff updates, and duplicate Razorpay payouts under simultaneous clicks.
3. **Backward-Compatible Portal Metadata:** Extra fields (`shipping_address`, `line_items`, `package_weight_grams`, staff-only `status_history`) and `GET /api/me/tickets` enrich the UI while preserving every field, status code, and error envelope required by [API_CONTRACT.md](./candidate-kit/API_CONTRACT.md).
4. **Security & Privacy Isolation:** Unauthenticated requests return `401 UNAUTHENTICATED`, cross-customer lookups return `404 TICKET_NOT_FOUND` / `ORDER_NOT_FOUND`, and `status_history` is withheld from customer responses.

### Out of Scope
- **Exchanges & Courier Pickup Booking:** Only `RETURN` tickets and parallel courier `/rates` comparisons are implemented per [API_CONTRACT.md](./candidate-kit/API_CONTRACT.md); `/pickup` and `/fynd` inventory endpoints are omitted.
- **External SMS Gateway:** `APP_ENV=test` uses OTP `123456`; non-test mode persists random 6-digit OTPs with expiry & 5-attempt lockout without an external SMS vendor.
- **Photo Uploads:** Omitted to keep the mobile `360px` parent return flow fast and focused.
