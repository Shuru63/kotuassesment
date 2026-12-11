# KOTU ReturnDesk — Complete Terminal & Run Commands

All commands below assume your root project directory is:
```bash
cd /Users/shubham/Desktop/Kotuassesment
```

---

## 1. Daily Local Run (3 Separate Terminals)

Use this setup to run the full application locally using the project virtual environment (`Kotubakend/.venv`) and Neon PostgreSQL (`Kotubakend/.env`).

### Terminal 1 — Mock Courier & Razorpay Server (Port `9100`)
```bash
cd /Users/shubham/Desktop/Kotuassesment
python3 candidate-kit/mocks/mock_server.py --port 9100
```

### Terminal 2 — FastAPI Backend (Port `8000`)
```bash
cd /Users/shubham/Desktop/Kotuassesment/Kotubakend
source .venv/bin/activate
alembic upgrade head
python -m app.core.seed
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### Terminal 3 — Next.js Frontend (Port `3000`)
```bash
cd /Users/shubham/Desktop/Kotuassesment/KotuFrontend
npm run dev
```

*(Optional production-mode frontend instead of `npm run dev`:)*
```bash
cd /Users/shubham/Desktop/Kotuassesment/KotuFrontend
npm run build
npm run start
```

---

## 2. Database Migration & Demo Data Commands

Run inside `Kotubakend` with `.venv` active:
```bash
cd /Users/shubham/Desktop/Kotuassesment/Kotubakend
source .venv/bin/activate

# Apply database migrations
alembic upgrade head

# Seed required staff accounts (support@kotu.test, warehouse@kotu.test, admin@kotu.test)
python -m app.core.seed

# Seed demo parent orders (#KOTU1042–#KOTU1061) and return tickets (idempotent, safe to re-run)
python -m app.core.seed_demo
```

---

## 3. One-Command Docker Compose Run (Submission / Evaluator Mode)

### Terminal 1 — Mock Services on Host Machine
```bash
cd /Users/shubham/Desktop/Kotuassesment
python3 candidate-kit/mocks/mock_server.py --port 9100
```

### Terminal 2 — Build & Start PostgreSQL + Backend + Frontend
```bash
cd /Users/shubham/Desktop/Kotuassesment
docker compose up --build
```

Stop Docker containers:
```bash
docker compose down
```

Stop containers and wipe Docker PostgreSQL volume (clean reset):
```bash
docker compose down -v
```

---

## 4. First-Time Setup on a Fresh Machine

### Backend Virtual Environment (Python 3.12)
```bash
cd /Users/shubham/Desktop/Kotuassesment/Kotubakend
python3.12 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
pip install -r ../candidate-kit/public_tests/requirements.txt
cp ../.env.example .env
```

### Frontend Dependencies
```bash
cd /Users/shubham/Desktop/Kotuassesment/KotuFrontend
npm install
```

---

## 5. All Test & Verification Commands

### Backend Unit & Edge-Case Tests (`pytest`)
```bash
cd /Users/shubham/Desktop/Kotuassesment
Kotubakend/.venv/bin/pytest -v Kotubakend/tests
```

### Candidate-Kit 5 Public Acceptance Smoke Tests
*(Requires Backend running on `:8000` and Mock Server running on `:9100`)*
```bash
cd /Users/shubham/Desktop/Kotuassesment/candidate-kit/public_tests
CANDIDATE_URL=http://localhost:8000 MOCK_URL=http://localhost:9100 ../../Kotubakend/.venv/bin/pytest -q
```

### Frontend Lint, Typecheck & Build
*(If `npm run dev` is currently running on port `3000`, stop it first before running `npm run build`, then restart `npm run dev` or `npm run start` so `.next` cache stays consistent.)*
```bash
cd /Users/shubham/Desktop/Kotuassesment/KotuFrontend
npm run lint
npx tsc --noEmit
npm run build
```

---

## 6. Live Demo Failure & Timeout Simulations (Mock Control)

Run these commands while Terminal 1 (`mock_server.py` on `:9100`) is running:

### Simulate Slow Courier (`ITHINK` hangs → triggers 2s timeout fallback)
```bash
curl -X POST http://localhost:9100/__control/config -d '{"couriers":{"ithink":{"mode":"slow"}}}'
```

### Simulate Razorpay Gateway Error (Refund fails safely → stays `TO_BE_REFUNDED`)
```bash
curl -X POST http://localhost:9100/__control/config -d '{"razorpay":{"mode":"error"}}'
```

### Reset All Mock Services Back to Normal
```bash
curl -X POST http://localhost:9100/__control/reset
```

### View Mock Server Call Logs
```bash
curl http://localhost:9100/__control/calls
```

---

## 7. Health Checks & Troubleshooting Commands

### Check Which Ports Are Running (`3000`, `8000`, `9100`)
```bash
lsof -i :3000 -i :8000 -i :9100
```

### Check Backend Health
```bash
curl http://localhost:8000/api/health
```

### Kill Stuck Processes on Ports `3000`, `8000`, or `9100`
```bash
kill $(lsof -ti :3000) 2>/dev/null || true
kill $(lsof -ti :8000) 2>/dev/null || true
kill $(lsof -ti :9100) 2>/dev/null || true
```

### Fix Next.js Build/Chunk Cache Error (e.g., `Cannot find module './xxx.js'`)
```bash
cd /Users/shubham/Desktop/Kotuassesment/KotuFrontend
rm -rf .next
npm run dev
```

---

## 8. Git & Private GitHub Submission Commands

### Check Status, Commit History & Tag
```bash
cd /Users/shubham/Desktop/Kotuassesment
git status
git log --oneline -n 10
git tag -l
```

### Connect Your Private GitHub Repo & Push Branch + Tag
```bash
cd /Users/shubham/Desktop/Kotuassesment
git remote add origin <YOUR_PRIVATE_GITHUB_REPO_URL>
git push -u origin main
git push origin v1-submission
```

### If You Add New Commits Before Final Submission
```bash
cd /Users/shubham/Desktop/Kotuassesment
git add -A
git commit -m "docs: add complete local run and demo commands"
git tag -f v1-submission
git push origin main
git push -f origin v1-submission
```

---

## 9. Quick Reference — URLs & Login Credentials

### URLs
- **Parent Portal Login:** `http://localhost:3000/login`
- **Parent Orders & Returns:** `http://localhost:3000/orders`
- **Staff Login:** `http://localhost:3000/staff/login`
- **Staff Desk:** `http://localhost:3000/staff/tickets`
- **Backend API & Swagger Docs:** `http://localhost:8000/docs`
- **Mock Services:** `http://localhost:9100`

### Parent Demo Phones (`APP_ENV=test` → OTP is always `123456`)
- **Primary Parent (8 orders covering all eligibility & lifecycle states):** `9876543210`
- **Additional State Parents:** `9811223344` (`MH`), `9822334455` (`KA`), `9833445566` (`UP`), `9844556677` (`HR`)

### Seeded Staff Accounts
- **Support:** `support@kotu.test` / `Support@123`
- **Warehouse:** `warehouse@kotu.test` / `Warehouse@123`
- **Admin:** `admin@kotu.test` / `Admin@123`
