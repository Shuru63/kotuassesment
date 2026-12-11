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
            "JWT_SECRET": "test-jwt-secret-at-least-32-bytes-long!",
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
        _m_out, m_err = mock_proc.communicate(timeout=3)
        _a_out, a_err = app_proc.communicate(timeout=3)
        raise RuntimeError(f"Servers failed to start in time. last_err={last_err}\nmock={m_err}\napp={a_err}")

    try:
        yield {"api": base_url, "mock": mock_url}
    finally:
        app_proc.terminate()
        mock_proc.terminate()
        app_proc.wait(timeout=5)
        mock_proc.wait(timeout=5)


def _send_order(api_url: str, order: dict, webhook_id: str | None = None, secret: str = "kotu_test_secret"):
    raw = json.dumps(order, separators=(",", ":")).encode()
    return httpx.post(
        f"{api_url}/api/webhooks/shopify/orders",
        content=raw,
        headers={
            "Content-Type": "application/json",
            "X-Shopify-Hmac-Sha256": _sign(raw, secret=secret),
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


def _make_order(oid: int, phone: str, delivered_days_ago: float | None = 2.0, province: str = "DL", lines=None):
    now = dt.datetime.now(dt.timezone.utc)
    return {
        "id": oid,
        "name": f"#KOTU{oid % 100000}",
        "phone": phone,
        "email": f"p{oid}@example.com",
        "created_at": _iso(now - dt.timedelta(days=5)),
        "delivered_at": None if delivered_days_ago is None else _iso(now - dt.timedelta(days=delivered_days_ago)),
        "razorpay_payment_id": f"pay_{oid}",
        "shipping_address": {"province_code": province, "city": "City", "zip": "110017"},
        "line_items": lines
        or [
            {
                "id": oid * 10 + 1,
                "sku": "SNS-SHIRT-WHT-32",
                "title": "SNS Shirt White - 32",
                "product_type": "SHIRT",
                "quantity": 2,
                "price": "1299.00",
                "total_discount": "0.00",
            }
        ],
    }


def test_phone_formats_and_auth_edge_cases(servers):
    api = servers["api"]

    # Invalid Indian mobile numbers
    for bad_phone in ["12345", "5987654321", "987654321", "", "not-a-phone"]:
        r1 = httpx.post(f"{api}/api/auth/otp/request", json={"phone": bad_phone}, timeout=5)
        assert r1.status_code == 422 and r1.json()["error"]["code"] == "INVALID_PHONE"
        r2 = httpx.post(f"{api}/api/auth/otp/verify", json={"phone": bad_phone, "otp": "123456"}, timeout=5)
        assert r2.status_code == 422 and r2.json()["error"]["code"] == "INVALID_PHONE"

    # Wrong OTP -> 401 INVALID_OTP, then valid 123456 still succeeds
    assert httpx.post(f"{api}/api/auth/otp/request", json={"phone": "9810001001"}).status_code == 200
    for bad_otp in ["000000", ""]:
        bad_verify = httpx.post(f"{api}/api/auth/otp/verify", json={"phone": "9810001001", "otp": bad_otp})
        assert bad_verify.status_code == 401 and bad_verify.json()["error"]["code"] == "INVALID_OTP"
    assert httpx.post(f"{api}/api/auth/otp/verify", json={"phone": "09810001001", "otp": "123456"}).status_code == 200

    # Order saved as '+91 98100-01002' is visible when logging in as '919810001002'
    oid = 990000102
    assert _send_order(api, _make_order(oid, "+91 98100-01002")).status_code == 200
    tok = _customer_token(api, "919810001002")
    orders = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {tok}"}).json()["orders"]
    assert [o["order_id"] for o in orders] == [oid]

    # Staff auth: case-insensitive email, wrong password / email -> 401 INVALID_CREDENTIALS
    ok_staff = httpx.post(
        f"{api}/api/auth/staff/login",
        json={"email": "Support@Kotu.Test", "password": "Support@123"},
    )
    assert ok_staff.status_code == 200 and ok_staff.json()["role"] == "SUPPORT"
    assert "password" not in json.dumps(ok_staff.json()).lower()

    for email, pw in [("support@kotu.test", "wrong"), ("nobody@kotu.test", "Support@123")]:
        bad = httpx.post(f"{api}/api/auth/staff/login", json={"email": email, "password": pw})
        assert bad.status_code == 401 and bad.json()["error"]["code"] == "INVALID_CREDENTIALS"

    # Malformed / missing / tampered tokens -> 401 UNAUTHENTICATED
    for hdr in [{}, {"Authorization": "Basic abc"}, {"Authorization": "Bearer"}, {"Authorization": "Bearer invalid.jwt.tok"}]:
        r = httpx.get(f"{api}/api/me/orders", headers=hdr)
        assert r.status_code == 401 and r.json()["error"]["code"] == "UNAUTHENTICATED"


def test_webhook_hmac_dedup_upsert_and_invalid_payloads(servers):
    api = servers["api"]
    oid = 990001001
    order = _make_order(oid, "09811112222", delivered_days_ago=None, province="HR")

    # Missing or wrong HMAC
    raw = json.dumps(order).encode()
    assert httpx.post(f"{api}/api/webhooks/shopify/orders", content=raw).json()["error"]["code"] == "INVALID_SIGNATURE"
    assert _send_order(api, order, secret="wrong_secret").status_code == 401

    # Malformed JSON with valid HMAC -> 400 INVALID_PAYLOAD
    bad_raw = b"{not-json"
    bad_json_resp = httpx.post(
        f"{api}/api/webhooks/shopify/orders",
        content=bad_raw,
        headers={"X-Shopify-Hmac-Sha256": _sign(bad_raw), "X-Shopify-Webhook-Id": "wh-bad-json"},
    )
    assert bad_json_resp.status_code == 400 and bad_json_resp.json()["error"]["code"] == "INVALID_PAYLOAD"

    # Invalid domain fields (empty lines, bad phone, discount > total) -> 400 INVALID_PAYLOAD
    bad_empty_lines = {**order, "line_items": []}
    assert _send_order(api, bad_empty_lines).status_code == 400
    bad_phone_order = {**order, "phone": "5555555555"}
    assert _send_order(api, bad_phone_order).status_code == 400
    bad_discount_order = {**order, "line_items": [{**order["line_items"][0], "total_discount": "99999.00"}]}
    assert _send_order(api, bad_discount_order).status_code == 400

    # Null total_discount defaults cleanly to 0
    null_disc_order = _make_order(
        990001009,
        "9811112229",
        lines=[{
            "id": 9900010091,
            "sku": "SNS-TIE-STD",
            "title": "SNS Tie",
            "product_type": "TIE",
            "quantity": 1,
            "price": "200.00",
            "total_discount": None,
        }],
    )
    assert _send_order(api, null_disc_order).status_code == 200

    # First delivery + duplicate delivery + update upsert
    r1 = _send_order(api, order, webhook_id="wh-dedup-1")
    assert r1.status_code == 200 and r1.json() == {"order_id": oid, "duplicate": False}

    r2 = _send_order(api, order, webhook_id="wh-dedup-1")
    assert r2.status_code == 200 and r2.json() == {"order_id": oid, "duplicate": True}

    tok = _customer_token(api, "+91 98111 12222")
    orders = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {tok}"}).json()["orders"]
    assert orders[0]["lines"][0]["ineligible_reason"] == "NOT_DELIVERED"

    order["delivered_at"] = _iso(dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=1))
    r3 = _send_order(api, order, webhook_id="wh-update-2")
    assert r3.status_code == 200 and r3.json() == {"order_id": oid, "duplicate": False}
    orders2 = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {tok}"}).json()["orders"]
    assert orders2[0]["lines"][0]["eligible"] is True


def test_customer_isolation_windows_partial_returns_and_idempotency(servers):
    api = servers["api"]

    # Owner A has 3 orders: not delivered, outside 15-day window (15.1d), and eligible with qty 3 (14.9d)
    oid_nd = 990002101
    oid_old = 990002102
    oid_ok = 990002103
    assert _send_order(api, _make_order(oid_nd, "9820001111", delivered_days_ago=None)).status_code == 200
    assert _send_order(api, _make_order(oid_old, "9820001111", delivered_days_ago=15.1)).status_code == 200
    order_ok = _make_order(
        oid_ok,
        "9820001111",
        delivered_days_ago=14.9,
        lines=[
            {
                "id": 771031,
                "sku": "SNS-SHIRT-WHT-32",
                "title": "SNS Shirt White - 32",
                "product_type": "SHIRT",
                "quantity": 3,
                "price": "1000.00",
                "total_discount": "0.00",
            }
        ],
    )
    assert _send_order(api, order_ok).status_code == 200

    tok_a = _customer_token(api, "9820001111")
    tok_b = _customer_token(api, "9820002222")

    # Missing Idempotency-Key -> 400 IDEMPOTENCY_KEY_REQUIRED
    r_no_key = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"order_id": oid_ok, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 771031, "quantity": 1}]},
    )
    assert r_no_key.status_code == 400 and r_no_key.json()["error"]["code"] == "IDEMPOTENCY_KEY_REQUIRED"

    # Bad enums, empty items, qty 0, unknown line -> 422 VALIDATION_ERROR
    bad_bodies = [
        {"order_id": oid_ok, "type": "EXCHANGE", "reason": "WRONG_SIZE", "items": [{"line_item_id": 771031, "quantity": 1}]},
        {"order_id": oid_ok, "type": "RETURN", "reason": "BAD_REASON", "items": [{"line_item_id": 771031, "quantity": 1}]},
        {"order_id": oid_ok, "type": "RETURN", "reason": "WRONG_SIZE", "items": []},
        {"order_id": oid_ok, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 771031, "quantity": 0}]},
        {"order_id": oid_ok, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 999999, "quantity": 1}]},
    ]
    for payload in bad_bodies:
        rb = httpx.post(
            f"{api}/api/tickets",
            headers={"Authorization": f"Bearer {tok_a}", "Idempotency-Key": str(uuid.uuid4())},
            json=payload,
        )
        assert rb.status_code == 422 and rb.json()["error"]["code"] == "VALIDATION_ERROR"

    # Customer B trying to access Customer A's order -> 404 ORDER_NOT_FOUND
    r_other_order = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_b}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid_ok, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 771031, "quantity": 1}]},
    )
    assert r_other_order.status_code == 404 and r_other_order.json()["error"]["code"] == "ORDER_NOT_FOUND"

    # Not delivered / outside window
    r_nd = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_a}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid_nd, "type": "RETURN", "reason": "OTHER", "items": [{"line_item_id": oid_nd * 10 + 1, "quantity": 1}]},
    )
    assert r_nd.status_code == 422 and r_nd.json()["error"]["code"] == "NOT_DELIVERED"

    r_old = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_a}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid_old, "type": "RETURN", "reason": "OTHER", "items": [{"line_item_id": oid_old * 10 + 1, "quantity": 1}]},
    )
    assert r_old.status_code == 422 and r_old.json()["error"]["code"] == "OUTSIDE_RETURN_WINDOW"

    # Partial return 1 of 3 with same Idempotency-Key retry
    idem = str(uuid.uuid4())
    t1 = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_a}", "Idempotency-Key": idem},
        json={"order_id": oid_ok, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 771031, "quantity": 1}]},
    )
    assert t1.status_code == 201
    t1_retry = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_a}", "Idempotency-Key": idem},
        json={"order_id": oid_ok, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 771031, "quantity": 1}]},
    )
    assert t1_retry.status_code in (200, 201) and t1_retry.json()["id"] == t1.json()["id"]

    # Customer B reading Customer A's ticket -> 404 TICKET_NOT_FOUND
    r_other_ticket = httpx.get(f"{api}/api/tickets/{t1.json()['id']}", headers={"Authorization": f"Bearer {tok_b}"})
    assert r_other_ticket.status_code == 404 and r_other_ticket.json()["error"]["code"] == "TICKET_NOT_FOUND"

    # Return remaining 2 units -> succeeds, then 1 more -> 422 QUANTITY_EXCEEDS_RETURNABLE & FULLY_RETURNED in /me/orders
    t2 = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_a}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid_ok, "type": "RETURN", "reason": "DEFECTIVE", "items": [{"line_item_id": 771031, "quantity": 2}]},
    )
    assert t2.status_code == 201

    t3 = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_a}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid_ok, "type": "RETURN", "reason": "OTHER", "items": [{"line_item_id": 771031, "quantity": 1}]},
    )
    assert t3.status_code == 422 and t3.json()["error"]["code"] == "QUANTITY_EXCEEDS_RETURNABLE"

    orders_a = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {tok_a}"}).json()["orders"]
    ok_line = next(o for o in orders_a if o["order_id"] == oid_ok)["lines"][0]
    assert ok_line["returnable_quantity"] == 0
    assert ok_line["eligible"] is False
    assert ok_line["ineligible_reason"] == "FULLY_RETURNED"


@pytest.mark.asyncio
async def test_concurrent_ticket_creation_and_staff_transitions(servers):
    api = servers["api"]
    oid = 990002501
    order = _make_order(
        oid,
        "9825001111",
        lines=[{"id": 772501, "sku": "SNS-SHIRT-30", "title": "Shirt", "product_type": "SHIRT", "quantity": 1, "price": "1000.00", "total_discount": "0.00"}],
    )
    assert _send_order(api, order).status_code == 200
    tok = _customer_token(api, "9825001111")
    sup = _staff_token(api, "support@kotu.test", "Support@123")
    wh = _staff_token(api, "warehouse@kotu.test", "Warehouse@123")
    adm = _staff_token(api, "admin@kotu.test", "Admin@123")

    # Concurrent ticket creation for the single available unit -> one 201, one 422 QUANTITY_EXCEEDS_RETURNABLE
    body = {"order_id": oid, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 772501, "quantity": 1}]}
    async with httpx.AsyncClient(timeout=10) as client:
        r1, r2 = await asyncio.gather(
            client.post(f"{api}/api/tickets", headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())}, json=body),
            client.post(f"{api}/api/tickets", headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())}, json=body),
        )
    assert sorted([r1.status_code, r2.status_code]) == [201, 422]
    tid = r1.json()["id"] if r1.status_code == 201 else r2.json()["id"]

    # Wrong role transitions -> 403 FORBIDDEN
    assert httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {wh}"}, json={"to": "WAREHOUSE_PENDING"}).status_code == 403
    assert httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {wh}"}, json={"to": "REJECTED"}).status_code == 403
    assert httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {tok}"}, json={"to": "WAREHOUSE_PENDING"}).status_code == 403

    # Illegal transition from LODGED -> TO_BE_REFUNDED or CLOSED -> 409 INVALID_TRANSITION
    for bad_to in ["TO_BE_REFUNDED", "CLOSED", "LODGED"]:
        rt = httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {adm}"}, json={"to": bad_to})
        assert rt.status_code == 409 and rt.json()["error"]["code"] == "INVALID_TRANSITION"

    # Unknown target status -> 422 VALIDATION_ERROR
    assert httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {adm}"}, json={"to": "NO_SUCH_STATUS"}).status_code == 422

    # Concurrent LODGED -> WAREHOUSE_PENDING transitions -> one 200, one 409
    async with httpx.AsyncClient(timeout=10) as client:
        tr1, tr2 = await asyncio.gather(
            client.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {sup}"}, json={"to": "WAREHOUSE_PENDING"}),
            client.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {adm}"}, json={"to": "WAREHOUSE_PENDING"}),
        )
    assert sorted([tr1.status_code, tr2.status_code]) == [200, 409]

    # Staff list validation & page_size capping
    assert httpx.get(f"{api}/api/staff/tickets", headers={"Authorization": f"Bearer {sup}"}, params={"status": "BOGUS"}).status_code == 422
    assert httpx.get(f"{api}/api/staff/tickets", headers={"Authorization": f"Bearer {sup}"}, params={"page": 0}).status_code == 422
    capped = httpx.get(f"{api}/api/staff/tickets", headers={"Authorization": f"Bearer {sup}"}, params={"page_size": 500})
    assert capped.status_code == 200 and capped.json()["page_size"] == 100


def test_special_chars_search_and_rejection_restores_quantity(servers):
    api = servers["api"]
    oid = 990002002
    order = _make_order(
        oid,
        "9822223333",
        province="HR",
        lines=[{
            "id": 88002,
            "sku": "SNS-BELT-BLK-M",
            "title": "SNS Belt Black - M",
            "product_type": "BELT",
            "quantity": 1,
            "price": "500.00",
            "total_discount": "0.00",
        }],
    )
    order["name"] = "#KOTU_100%'TEST"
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

    # Reject without note / whitespace note -> 422 NOTE_REQUIRED
    for note_payload in [{"to": "REJECTED"}, {"to": "REJECTED", "note": "   "}]:
        rej_bad = httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {sup}"}, json=note_payload)
        assert rej_bad.status_code == 422 and rej_bad.json()["error"]["code"] == "NOTE_REQUIRED"

    # Reject with note -> 200 REJECTED, unit becomes returnable again
    rej_ok = httpx.post(
        f"{api}/api/staff/tickets/{tid}/transition",
        headers={"Authorization": f"Bearer {sup}"},
        json={"to": "REJECTED", "note": "Tag missing"},
    )
    assert rej_ok.status_code == 200 and rej_ok.json()["status"] == "REJECTED"

    orders = httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {tok}"}).json()["orders"]
    assert orders[0]["lines"][0]["returnable_quantity"] == 1
    assert orders[0]["lines"][0]["eligible"] is True


@pytest.mark.asyncio
async def test_courier_modes_and_refund_failures_retries_and_concurrency(servers):
    api = servers["api"]
    mock = servers["mock"]
    httpx.post(f"{mock}/__control/reset", timeout=5).raise_for_status()

    oid = 990003003
    order = _make_order(
        oid,
        "9833334444",
        lines=[
            {"id": 88003, "sku": "SNS-SHIRT-WHT-32", "title": "Shirt", "product_type": "SHIRT", "quantity": 2, "price": "1299.00", "total_discount": "0.00"},
            {"id": 88004, "sku": "SNS-BELT-S", "title": "Belt", "product_type": "BELT", "quantity": 1, "price": "400.00", "total_discount": "0.00"},
        ],
    )
    assert _send_order(api, order).status_code == 200
    tok = _customer_token(api, "9833334444")
    sup = _staff_token(api, "support@kotu.test", "Support@123")
    wh = _staff_token(api, "warehouse@kotu.test", "Warehouse@123")
    adm = _staff_token(api, "admin@kotu.test", "Admin@123")

    t = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
        json={
            "order_id": oid,
            "type": "RETURN",
            "reason": "WRONG_SIZE",
            "items": [{"line_item_id": 88003, "quantity": 2}, {"line_item_id": 88004, "quantity": 1}],
        },
    ).json()
    tid = t["id"]

    # Courier rates in LODGED -> 409 INVALID_STATE
    assert httpx.get(f"{api}/api/staff/tickets/{tid}/courier-rates", headers={"Authorization": f"Bearer {wh}"}).status_code == 409

    # Move to WAREHOUSE_PENDING
    httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {sup}"}, json={"to": "WAREHOUSE_PENDING"}).raise_for_status()

    # Equal rate tie-breaking (eta_days ascending) + weight_grams == 500 * 3 == 1500
    httpx.post(
        f"{mock}/__control/config",
        json={"couriers": {"ithink": {"rate_paise": 8000, "eta_days": 4}, "shipdelight": {"rate_paise": 8000, "eta_days": 2}}},
        timeout=5,
    ).raise_for_status()
    tied = httpx.get(f"{api}/api/staff/tickets/{tid}/courier-rates", headers={"Authorization": f"Bearer {wh}"}, timeout=5)
    assert tied.status_code == 200
    assert [r["courier"] for r in tied.json()["rates"]] == ["SHIPDELIGHT", "ITHINK"]
    calls = httpx.get(f"{mock}/__control/calls", timeout=5).json()["calls"]
    assert calls[-1]["body"]["weight_grams"] == 1500
    assert calls[-1]["body"]["delivery_pincode"] == "121001"

    # Both couriers slow -> returns within 3s with both in unavailable
    httpx.post(f"{mock}/__control/config", json={"couriers": {"ithink": {"mode": "slow"}, "shipdelight": {"mode": "slow"}}}, timeout=5).raise_for_status()
    t0 = time.monotonic()
    both_slow = httpx.get(f"{api}/api/staff/tickets/{tid}/courier-rates", headers={"Authorization": f"Bearer {wh}"}, timeout=5)
    assert time.monotonic() - t0 < 3.0
    assert both_slow.status_code == 200
    assert both_slow.json()["rates"] == []
    assert sorted([u["courier"] for u in both_slow.json()["unavailable"]]) == ["ITHINK", "SHIPDELIGHT"]

    # One error + one ok
    httpx.post(f"{mock}/__control/config", json={"couriers": {"ithink": {"mode": "ok"}, "shipdelight": {"mode": "error"}}}, timeout=5).raise_for_status()
    one_err = httpx.get(f"{api}/api/staff/tickets/{tid}/courier-rates", headers={"Authorization": f"Bearer {wh}"}, timeout=5).json()
    assert [r["courier"] for r in one_err["rates"]] == ["ITHINK"]
    assert one_err["unavailable"] == [{"courier": "SHIPDELIGHT", "reason": "ERROR"}]

    # Refund checks in wrong state and wrong roles
    assert httpx.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {sup}"}).status_code == 403
    assert httpx.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {wh}"}).status_code == 403
    assert httpx.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}"}).status_code == 400
    assert httpx.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": "k"}).status_code == 409

    # Advance to TO_BE_REFUNDED
    httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {wh}"}, json={"to": "TO_BE_REFUNDED"}).raise_for_status()

    # Razorpay error -> 502 REFUND_FAILED, ticket stays TO_BE_REFUNDED
    httpx.post(f"{mock}/__control/config", json={"razorpay": {"mode": "error"}}, timeout=5).raise_for_status()
    fail_key = str(uuid.uuid4())
    r_fail = httpx.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": fail_key}, timeout=5)
    assert r_fail.status_code == 502 and r_fail.json()["error"]["code"] == "REFUND_FAILED"
    assert httpx.get(f"{api}/api/tickets/{tid}", headers={"Authorization": f"Bearer {adm}"}).json()["status"] == "TO_BE_REFUNDED"

    # Reset Razorpay -> concurrent refund with two different keys -> exactly one 200, one 409, and 1 new Razorpay call
    httpx.post(f"{mock}/__control/reset", timeout=5).raise_for_status()
    key1 = str(uuid.uuid4())
    key2 = str(uuid.uuid4())
    async with httpx.AsyncClient(timeout=10) as client:
        r_a, r_b = await asyncio.gather(
            client.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": key1}),
            client.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": key2}),
        )
    assert sorted([r_a.status_code, r_b.status_code]) == [200, 409]
    winner_key = key1 if r_a.status_code == 200 else key2

    # Retry with winner's key -> 200 CLOSED, still only 1 Razorpay call since reset
    retry = httpx.post(
        f"{api}/api/staff/tickets/{tid}/refund",
        headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": winner_key},
        timeout=5,
    )
    assert retry.status_code == 200 and retry.json()["status"] == "CLOSED"
    rzp_calls = [c for c in httpx.get(f"{mock}/__control/calls", timeout=5).json()["calls"] if c["service"] == "razorpay.refund"]
    assert len(rzp_calls) == 1


@pytest.mark.asyncio
async def test_concurrent_same_key_refund_and_concurrent_new_order_webhook(servers):
    api = servers["api"]
    mock = servers["mock"]
    httpx.post(f"{mock}/__control/reset", timeout=5).raise_for_status()

    # Concurrent new-order webhooks with different webhook IDs for the same brand-new order_id
    oid = 990009009
    order = _make_order(oid, "9890009009")
    raw = json.dumps(order, separators=(",", ":")).encode()
    sig = _sign(raw)
    async with httpx.AsyncClient(timeout=10) as client:
        w1, w2 = await asyncio.gather(
            client.post(
                f"{api}/api/webhooks/shopify/orders",
                content=raw,
                headers={"Content-Type": "application/json", "X-Shopify-Hmac-Sha256": sig, "X-Shopify-Webhook-Id": str(uuid.uuid4())},
            ),
            client.post(
                f"{api}/api/webhooks/shopify/orders",
                content=raw,
                headers={"Content-Type": "application/json", "X-Shopify-Hmac-Sha256": sig, "X-Shopify-Webhook-Id": str(uuid.uuid4())},
            ),
        )
    assert w1.status_code == 200 and w2.status_code == 200

    tok = _customer_token(api, "9890009009")
    sup = _staff_token(api, "support@kotu.test", "Support@123")
    wh = _staff_token(api, "warehouse@kotu.test", "Warehouse@123")
    adm = _staff_token(api, "admin@kotu.test", "Admin@123")

    t = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": oid * 10 + 1, "quantity": 1}]},
    ).json()
    tid = t["id"]
    httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {sup}"}, json={"to": "WAREHOUSE_PENDING"}).raise_for_status()
    httpx.post(f"{api}/api/staff/tickets/{tid}/transition", headers={"Authorization": f"Bearer {wh}"}, json={"to": "TO_BE_REFUNDED"}).raise_for_status()

    # Concurrent refund retries carrying the SAME Idempotency-Key -> both return 200 CLOSED with 1 Razorpay call
    same_key = str(uuid.uuid4())
    async with httpx.AsyncClient(timeout=10) as client:
        r_a, r_b = await asyncio.gather(
            client.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": same_key}),
            client.post(f"{api}/api/staff/tickets/{tid}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": same_key}),
        )
    assert r_a.status_code == 200 and r_b.status_code == 200
    assert r_a.json()["refund_id"] == r_b.json()["refund_id"]
    rzp_calls = [c for c in httpx.get(f"{mock}/__control/calls", timeout=5).json()["calls"] if c["service"] == "razorpay.refund"]
    assert len(rzp_calls) == 1
