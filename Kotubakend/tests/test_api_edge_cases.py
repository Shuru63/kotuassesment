import asyncio
import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import subprocess
import sys
import time
import uuid

import httpx
import pytest


def _sign(body: bytes, secret: str = "kotu_test_secret") -> str:
    return base64.b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()


def _iso(t: dt.datetime) -> str:
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@pytest.fixture(scope="module")
def servers(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("kotu_e2e")
    db_path = tmp / "test.db"
    mock_port = 9199
    app_port = 8199

    mock_script = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "candidate-kit", "mocks", "mock_server.py")
    )
    backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

    env = os.environ.copy()
    env.update(
        {
            "APP_ENV": "test",
            "DATABASE_URL": f"sqlite+aiosqlite:///{db_path}",
            "SHOPIFY_WEBHOOK_SECRET": "kotu_test_secret",
            "COURIER_ITHINK_URL": f"http://127.0.0.1:{mock_port}/ithink",
            "COURIER_SHIPDELIGHT_URL": f"http://127.0.0.1:{mock_port}/shipdelight",
            "RAZORPAY_API_URL": f"http://127.0.0.1:{mock_port}/razorpay",
            "JWT_SECRET": "test-jwt-secret",
        }
    )

    mock_proc = subprocess.Popen(
        [sys.executable, mock_script, "--host", "127.0.0.1", "--port", str(mock_port)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    app_proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(app_port)],
        cwd=backend_dir,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    base_url = f"http://127.0.0.1:{app_port}"
    mock_url = f"http://127.0.0.1:{mock_port}"

    last_err = None
    deadline = time.time() + 15
    while time.time() < deadline:
        try:
            r1 = httpx.get(f"{base_url}/api/health", timeout=1)
            r2 = httpx.get(f"{mock_url}/health", timeout=1)
            if r1.status_code == 200 and r2.status_code == 200:
                break
        except Exception as exc:
            last_err = repr(exc)
            time.sleep(0.15)
    else:
        mock_proc.terminate()
        app_proc.terminate()
        m_out, m_err = mock_proc.communicate(timeout=3)
        a_out, a_err = app_proc.communicate(timeout=3)
        raise RuntimeError(f"Servers failed to start in time. last_err={last_err}\nmock={m_err}\napp={a_err}")

    try:
        yield {"api": base_url, "mock": mock_url}
    finally:
        app_proc.terminate()
        mock_proc.terminate()
        app_proc.wait(timeout=5)
        mock_proc.wait(timeout=5)


def _send_order(api_url: str, order: dict, webhook_id: str | None = None):
    raw = json.dumps(order, separators=(",", ":")).encode()
    return httpx.post(
        f"{api_url}/api/webhooks/shopify/orders",
        content=raw,
        headers={
            "Content-Type": "application/json",
            "X-Shopify-Hmac-Sha256": _sign(raw),
            "X-Shopify-Webhook-Id": webhook_id or str(uuid.uuid4()),
        },
        timeout=5,
    )


def _customer_token(api_url: str, phone: str) -> str:
    r = httpx.post(f"{api_url}/api/auth/otp/request", json={"phone": phone}, timeout=5)
    assert r.status_code == 200
    r = httpx.post(f"{api_url}/api/auth/otp/verify", json={"phone": phone, "otp": "123456"}, timeout=5)
    assert r.status_code == 200
    return r.json()["token"]


def _staff_token(api_url: str, email: str, password: str) -> str:
    r = httpx.post(f"{api_url}/api/auth/staff/login", json={"email": email, "password": password}, timeout=5)
    assert r.status_code == 200
    return r.json()["token"]


def test_webhook_hmac_and_dedup_and_upsert(servers):
    api = servers["api"]
    oid = 990001001
    now = dt.datetime.now(dt.timezone.utc)
    order = {
        "id": oid,
        "name": "#KOTU9001",
        "phone": "09811112222",
        "email": "p@example.com",
        "created_at": _iso(now - dt.timedelta(days=5)),
        "delivered_at": None,
        "razorpay_payment_id": "pay_test_1",
        "shipping_address": {"province_code": "HR", "city": "Faridabad", "zip": "121002"},
        "line_items": [
            {
                "id": 88001,
                "sku": "SNS-SHIRT-WHT-30",
                "title": "SNS Shirt White - 30",
                "product_type": "SHIRT",
                "quantity": 2,
                "price": "1299.00",
                "total_discount": "0.00",
            }
        ],
    }

    # Tampered signature
    raw = json.dumps(order).encode()
    bad = httpx.post(
        f"{api}/api/webhooks/shopify/orders",
        content=raw,
        headers={"X-Shopify-Hmac-Sha256": "bad", "X-Shopify-Webhook-Id": "wh-1"},
    )
    assert bad.status_code == 401
    assert bad.json()["error"]["code"] == "INVALID_SIGNATURE"

    # First delivery
    r1 = _send_order(api, order, webhook_id="wh-dedup-1")
    assert r1.status_code == 200
    assert r1.json() == {"order_id": oid, "duplicate": False}

    # Same webhook id -> duplicate
    r2 = _send_order(api, order, webhook_id="wh-dedup-1")
    assert r2.status_code == 200
    assert r2.json() == {"order_id": oid, "duplicate": True}

    # Customer sees NOT_DELIVERED
    tok = _customer_token(api, "+91 98111 12222")
    orders = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {tok}"}).json()["orders"]
    assert orders[0]["lines"][0]["eligible"] is False
    assert orders[0]["lines"][0]["ineligible_reason"] == "NOT_DELIVERED"

    # Upsert with delivered_at and new webhook id
    order["delivered_at"] = _iso(now - dt.timedelta(days=1))
    r3 = _send_order(api, order, webhook_id="wh-update-2")
    assert r3.status_code == 200
    assert r3.json() == {"order_id": oid, "duplicate": False}

    orders2 = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {tok}"}).json()["orders"]
    assert orders2[0]["lines"][0]["eligible"] is True


def test_bad_json_and_auth_errors(servers):
    api = servers["api"]

    # Bad JSON returns 400, never 500
    r = httpx.post(f"{api}/api/auth/otp/request", content=b"{bad json", headers={"Content-Type": "application/json"})
    assert r.status_code == 400
    assert "error" in r.json()

    # Missing auth -> 401 UNAUTHENTICATED
    r = httpx.get(f"{api}/api/me/orders")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "UNAUTHENTICATED"

    # Staff accessing customer route -> 403 FORBIDDEN
    sup = _staff_token(api, "support@kotu.test", "Support@123")
    r = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {sup}"})
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "FORBIDDEN"

    # Non-numeric ticket id -> 404 TICKET_NOT_FOUND
    r = httpx.get(f"{api}/api/tickets/not-a-number", headers={"Authorization": f"Bearer {sup}"})
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "TICKET_NOT_FOUND"


def test_special_chars_search_and_rejection_restores_quantity(servers):
    api = servers["api"]
    now = dt.datetime.now(dt.timezone.utc)
    oid = 990002002
    order = {
        "id": oid,
        "name": "#KOTU_100%'TEST",
        "phone": "9822223333",
        "created_at": _iso(now - dt.timedelta(days=4)),
        "delivered_at": _iso(now - dt.timedelta(days=2)),
        "razorpay_payment_id": "pay_test_2",
        "shipping_address": {"province_code": "HR", "city": "Faridabad", "zip": "121002"},
        "line_items": [
            {
                "id": 88002,
                "sku": "SNS-BELT-BLK-M",
                "title": "SNS Belt Black - M",
                "product_type": "BELT",
                "quantity": 1,
                "price": "500.00",
                "total_discount": "0.00",
            }
        ],
    }
    assert _send_order(api, order).status_code == 200
    tok = _customer_token(api, "9822223333")
    sup = _staff_token(api, "support@kotu.test", "Support@123")

    t = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid, "type": "RETURN", "reason": "DEFECTIVE", "items": [{"line_item_id": 88002, "quantity": 1}]},
    )
    assert t.status_code == 201
    tid = t.json()["id"]

    # Literal search with %, _, '
    for q in ["100%", "_100%", "'"]:
        sr = httpx.get(f"{api}/api/staff/tickets", headers={"Authorization": f"Bearer {sup}"}, params={"q": q})
        assert sr.status_code == 200
        assert any(item["id"] == tid for item in sr.json()["items"])

    # Reject without note -> 422 NOTE_REQUIRED
    rej_bad = httpx.post(
        f"{api}/api/staff/tickets/{tid}/transition",
        headers={"Authorization": f"Bearer {sup}"},
        json={"to": "REJECTED"},
    )
    assert rej_bad.status_code == 422
    assert rej_bad.json()["error"]["code"] == "NOTE_REQUIRED"

    # Reject with note -> 200 REJECTED, unit becomes returnable again
    rej_ok = httpx.post(
        f"{api}/api/staff/tickets/{tid}/transition",
        headers={"Authorization": f"Bearer {sup}"},
        json={"to": "REJECTED", "note": "Tag missing"},
    )
    assert rej_ok.status_code == 200
    assert rej_ok.json()["status"] == "REJECTED"

    orders = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {tok}"}).json()["orders"]
    assert orders[0]["lines"][0]["returnable_quantity"] == 1
    assert orders[0]["lines"][0]["eligible"] is True


@pytest.mark.asyncio
async def test_courier_timeout_and_concurrent_refund_exactly_once(servers):
    api = servers["api"]
    mock = servers["mock"]
    httpx.post(f"{mock}/__control/reset", timeout=5).raise_for_status()

    now = dt.datetime.now(dt.timezone.utc)
    oid = 990003003
    order = {
        "id": oid,
        "name": "#KOTU9003",
        "phone": "9833334444",
        "created_at": _iso(now - dt.timedelta(days=4)),
        "delivered_at": _iso(now - dt.timedelta(days=2)),
        "razorpay_payment_id": "pay_test_3",
        "shipping_address": {"province_code": "DL", "city": "Delhi", "zip": "110017"},
        "line_items": [
            {
                "id": 88003,
                "sku": "SNS-SHIRT-WHT-32",
                "title": "SNS Shirt White - 32",
                "product_type": "SHIRT",
                "quantity": 1,
                "price": "1299.00",
                "total_discount": "0.00",
            }
        ],
    }
    assert _send_order(api, order).status_code == 200
    tok = _customer_token(api, "9833334444")
    sup = _staff_token(api, "support@kotu.test", "Support@123")
    wh = _staff_token(api, "warehouse@kotu.test", "Warehouse@123")
    adm = _staff_token(api, "admin@kotu.test", "Admin@123")

    t = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 88003, "quantity": 1}]},
    ).json()
    tid = t["id"]

    httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {sup}"}, json={"to": "WAREHOUSE_PENDING"}).raise_for_status()

    # Configure ithink slow (6s) and shipdelight ok -> must return within ~2.5s
    httpx.post(f"{mock}/__control/config", json={"couriers": {"ithink": {"mode": "slow"}}}, timeout=5).raise_for_status()
    t0 = time.monotonic()
    rates_resp = httpx.get(f"{api}/api/staff/tickets/{tid}/courier-rates", headers={"Authorization": f"Bearer {wh}"}, timeout=5)
    elapsed = time.monotonic() - t0
    assert rates_resp.status_code == 200
    assert elapsed < 3.0
    body = rates_resp.json()
    assert [r["courier"] for r in body["rates"]] == ["SHIPDELIGHT"]
    assert body["unavailable"] == [{"courier": "ITHINK", "reason": "TIMEOUT"}]

    # Advance to TO_BE_REFUNDED
    httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {wh}"}, json={"to": "TO_BE_REFUNDED"}).raise_for_status()

    # Concurrent refund with two different keys -> exactly one 200, one 409, and 1 Razorpay call
    key1 = str(uuid.uuid4())
    key2 = str(uuid.uuid4())
    async with httpx.AsyncClient(timeout=10) as client:
        r_a, r_b = await asyncio.gather(
            client.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": key1}),
            client.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": key2}),
        )

    statuses = sorted([r_a.status_code, r_b.status_code])
    assert statuses == [200, 409]
    winner_key = key1 if r_a.status_code == 200 else key2

    # Retry with winner's key -> 200, still only 1 Razorpay call
    retry = httpx.post(
        f"{api}/api/staff/tickets/{tid}/refund",
        headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": winner_key},
        timeout=5,
    )
    assert retry.status_code == 200
    assert retry.json()["status"] == "CLOSED"

    calls = httpx.get(f"{mock}/__control/calls", timeout=5).json()["calls"]
    rzp_calls = [c for c in calls if c["service"] == "razorpay.refund"]
    assert len(rzp_calls) == 1
