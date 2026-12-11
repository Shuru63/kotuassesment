import datetime as dt
import json
import uuid

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.controllers import auth_controller
from app.core.config import Settings
from app.core.database import Base
from app.core.errors import AppError
from app.models import OtpCode
from app.schemas.auth import OtpRequestBody, OtpVerifyBody
from tests.test_api_edge_cases import (
    _customer_token,
    _make_order,
    _send_order,
    _sign,
    _staff_token,
    servers,  # noqa: F401
)


def test_malformed_json_and_invalid_ticket_ids_across_endpoints(servers):
    api = servers["api"]
    tok = _customer_token(api, "9850001001")
    sup = _staff_token(api, "support@kotu.test", "Support@123")
    adm = _staff_token(api, "admin@kotu.test", "Admin@123")

    # Malformed JSON on non-webhook endpoints must return 400 (never 500)
    bad_calls = [
        ("POST", "/api/auth/otp/request", {}),
        ("POST", "/api/auth/otp/verify", {}),
        ("POST", "/api/auth/staff/login", {}),
        ("POST", "/api/tickets", {"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())}),
        ("POST", "/api/staff/tickets/1/transition", {"Authorization": f"Bearer {sup}"}),
    ]
    for method, path, headers in bad_calls:
        r = httpx.request(
            method,
            f"{api}{path}",
            content=b"{broken-json",
            headers={"Content-Type": "application/json", **headers},
            timeout=5,
        )
        assert r.status_code == 400
        assert r.json()["error"]["code"] == "INVALID_JSON"

    # Non-numeric, zero, and negative ticket IDs return 404 TICKET_NOT_FOUND
    for bad_id in ["abc", "0", "-5"]:
        r_cust = httpx.get(f"{api}/api/tickets/{bad_id}", headers={"Authorization": f"Bearer {tok}"})
        assert r_cust.status_code == 404 and r_cust.json()["error"]["code"] == "TICKET_NOT_FOUND"

        r_tr = httpx.post(
            f"{api}/api/staff/tickets/{bad_id}/transition",
            headers={"Authorization": f"Bearer {sup}"},
            json={"to": "WAREHOUSE_PENDING"},
        )
        assert r_tr.status_code == 404 and r_tr.json()["error"]["code"] == "TICKET_NOT_FOUND"

        r_cr = httpx.get(f"{api}/api/staff/tickets/{bad_id}/courier-rates", headers={"Authorization": f"Bearer {sup}"})
        assert r_cr.status_code == 404 and r_cr.json()["error"]["code"] == "TICKET_NOT_FOUND"

        r_rf = httpx.post(
            f"{api}/api/staff/tickets/{bad_id}/refund",
            headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": str(uuid.uuid4())},
        )
        assert r_rf.status_code == 404 and r_rf.json()["error"]["code"] == "TICKET_NOT_FOUND"


def test_validation_precedence_and_15_day_window_boundaries(servers):
    api = servers["api"]
    phone = "9850002002"

    oid_nd = 995002001
    oid_expired = 995002002
    oid_within = 995002003

    assert _send_order(api, _make_order(oid_nd, phone, delivered_days_ago=None)).status_code == 200
    assert _send_order(api, _make_order(oid_expired, phone, delivered_days_ago=15.01)).status_code == 200
    assert _send_order(api, _make_order(oid_within, phone, delivered_days_ago=14.95)).status_code == 200

    tok = _customer_token(api, phone)

    # Rule 1 (unknown line_item_id -> 422 VALIDATION_ERROR) beats NOT_DELIVERED and OUTSIDE_RETURN_WINDOW
    for oid in (oid_nd, oid_expired):
        r = httpx.post(
            f"{api}/api/tickets",
            headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
            json={"order_id": oid, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": 9999999, "quantity": 1}]},
        )
        assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"

    # Rule 3 (OUTSIDE_RETURN_WINDOW) beats Rule 4 (QUANTITY_EXCEEDS_RETURNABLE)
    r_win_over_qty = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
        json={
            "order_id": oid_expired,
            "type": "RETURN",
            "reason": "WRONG_SIZE",
            "items": [{"line_item_id": oid_expired * 10 + 1, "quantity": 99}],
        },
    )
    assert r_win_over_qty.status_code == 422 and r_win_over_qty.json()["error"]["code"] == "OUTSIDE_RETURN_WINDOW"

    # Order delivered 14.95 days ago is inside the 15-day window -> succeeds
    r_inside = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
        json={
            "order_id": oid_within,
            "type": "RETURN",
            "reason": "OTHER",
            "items": [{"line_item_id": oid_within * 10 + 1, "quantity": 1}],
        },
    )
    assert r_inside.status_code == 201 and r_inside.json()["status"] == "LODGED"


def test_webhook_upsert_timezone_lowercase_belt_and_invalid_edge_cases(servers):
    api = servers["api"]
    mock = servers["mock"]
    httpx.post(f"{mock}/__control/reset", timeout=5).raise_for_status()

    oid = 995003001
    now_ist = (dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30))) - dt.timedelta(days=1)).isoformat()

    # Valid order with +05:30 timestamp, no X-Shopify-Webhook-Id header, lowercase "belt", and float/invalid payloads
    order = {
        "id": oid,
        "name": "#KOTU_WH_TEST",
        "phone": "9850003003",
        "email": "parent@kotu.test",
        "created_at": now_ist,
        "delivered_at": now_ist,
        "razorpay_payment_id": f"pay_{oid}",
        "shipping_address": {"province_code": "HR", "city": "Faridabad", "zip": "121002"},
        "line_items": [
            {
                "id": 99500301,
                "sku": "SNS-BELT-S",
                "title": "SNS Belt S",
                "product_type": " belt ",
                "quantity": 2,
                "price": "500.00",
                "total_discount": "0.00",
            },
            {
                "id": 99500302,
                "sku": "SNS-TIE-S",
                "title": "SNS Tie",
                "product_type": "TIE",
                "quantity": 1,
                "price": "200.00",
                "total_discount": "0.00",
            },
        ],
    }
    raw = json.dumps(order).encode()
    no_wid = httpx.post(
        f"{api}/api/webhooks/shopify/orders",
        content=raw,
        headers={"Content-Type": "application/json", "X-Shopify-Hmac-Sha256": _sign(raw)},
    )
    assert no_wid.status_code == 200 and no_wid.json() == {"order_id": oid, "duplicate": False}

    # Invalid signed webhook variants -> 400 INVALID_PAYLOAD (never 500)
    bad_variants = [
        b"[]",
        b"\xff\xfe",
        json.dumps({**order, "shipping_address": None}).encode(),
        json.dumps({**order, "line_items": [{**order["line_items"][0], "price": 500.5}]}).encode(),
        json.dumps({**order, "line_items": [{**order["line_items"][0], "price": "-10.00"}]}).encode(),
    ]
    for bad_raw in bad_variants:
        rb = httpx.post(
            f"{api}/api/webhooks/shopify/orders",
            content=bad_raw,
            headers={"Content-Type": "application/json", "X-Shopify-Hmac-Sha256": _sign(bad_raw)},
        )
        assert rb.status_code == 400 and rb.json()["error"]["code"] == "INVALID_PAYLOAD"

    tok = _customer_token(api, "9850003003")

    # Lodge ticket on Belt (1 unit -> 18% GST, HR CGST+SGST)
    t1 = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid, "type": "RETURN", "reason": "DEFECTIVE", "items": [{"line_item_id": 99500301, "quantity": 1}]},
    )
    assert t1.status_code == 201
    line1 = t1.json()["refund"]["lines"][0]
    assert line1["gst_rate"] == 18 and line1["igst_paise"] == 0 and line1["cgst_paise"] + line1["sgst_paise"] > 0

    # Upsert same order omitting line 99500301 (referenced by ticket) and changing province to DL -> safely keeps 99500301 and removes unused 99500302
    updated_order = {
        **order,
        "shipping_address": {"province_code": "DL", "city": "New Delhi", "zip": "110017"},
        "line_items": [
            {
                "id": 99500303,
                "sku": "SNS-SHIRT-34",
                "title": "SNS Shirt 34",
                "product_type": "SHIRT",
                "quantity": 1,
                "price": "1000.00",
                "total_discount": "0.00",
            }
        ],
    }
    assert _send_order(api, updated_order, webhook_id="wh-upsert-ref").status_code == 200

    t2 = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid, "type": "RETURN", "reason": "OTHER", "items": [{"line_item_id": 99500303, "quantity": 1}]},
    )
    assert t2.status_code == 201
    assert t2.json()["refund"]["lines"][0]["igst_paise"] > 0


def test_staff_search_pagination_rejected_terminal_and_same_key_refund_recovery(servers):
    api = servers["api"]
    mock = servers["mock"]
    httpx.post(f"{mock}/__control/reset", timeout=5).raise_for_status()

    phone_1 = "9850004401"
    phone_2 = "9850004402"
    oid_1 = 995004401
    oid_2 = 995004402

    assert _send_order(api, _make_order(oid_1, phone_1, province="HR")).status_code == 200
    assert _send_order(api, _make_order(oid_2, phone_2, province="DL")).status_code == 200

    tok_1 = _customer_token(api, phone_1)
    tok_2 = _customer_token(api, phone_2)
    sup = _staff_token(api, "support@kotu.test", "Support@123")
    wh = _staff_token(api, "warehouse@kotu.test", "Warehouse@123")
    adm = _staff_token(api, "admin@kotu.test", "Admin@123")

    # Lodge partial ticket on oid_1 (qty 1 of 2) -> reject it -> customer can re-lodge full qty 2
    t_rej = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_1}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid_1, "type": "RETURN", "reason": "WRONG_SIZE", "items": [{"line_item_id": oid_1 * 10 + 1, "quantity": 1}]},
    ).json()
    tid_rej = t_rej["id"]

    httpx.post(
        f"{api}/api/staff/tickets/{tid_rej}/transition",
        headers={"Authorization": f"Bearer {sup}"},
        json={"to": "REJECTED", "note": "Blurry request"},
    ).raise_for_status()

    # REJECTED is terminal for all transitions, courier rates, and refund
    for target in ("LODGED", "WAREHOUSE_PENDING", "TO_BE_REFUNDED", "CLOSED"):
        assert httpx.post(
            f"{api}/api/staff/tickets/{tid_rej}/transition",
            headers={"Authorization": f"Bearer {adm}"},
            json={"to": target},
        ).status_code == 409
    assert httpx.get(f"{api}/api/staff/tickets/{tid_rej}/courier-rates", headers={"Authorization": f"Bearer {wh}"}).status_code == 409
    assert httpx.post(
        f"{api}/api/staff/tickets/{tid_rej}/refund",
        headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": str(uuid.uuid4())},
    ).status_code == 409

    # Customer 1 re-lodges full quantity 2 after rejection
    t_re = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_1}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid_1, "type": "RETURN", "reason": "QUALITY_ISSUE", "items": [{"line_item_id": oid_1 * 10 + 1, "quantity": 2}]},
    )
    assert t_re.status_code == 201 and t_re.json()["status"] == "LODGED"

    # Customer 2 lodges a newer ticket and advances to TO_BE_REFUNDED
    t2 = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {tok_2}", "Idempotency-Key": str(uuid.uuid4())},
        json={"order_id": oid_2, "type": "RETURN", "reason": "OTHER", "items": [{"line_item_id": oid_2 * 10 + 1, "quantity": 1}]},
    ).json()
    tid_2 = t2["id"]
    httpx.post(f"{api}/api/staff/tickets/{tid_2}/transition", headers={"Authorization": f"Bearer {sup}"}, json={"to": "WAREHOUSE_PENDING"}).raise_for_status()
    httpx.post(f"{api}/api/staff/tickets/{tid_2}/transition", headers={"Authorization": f"Bearer {wh}"}, json={"to": "TO_BE_REFUNDED"}).raise_for_status()

    # Search by customer phone substring and verify status filter + pagination + descending order
    q_phone = httpx.get(f"{api}/api/staff/tickets", headers={"Authorization": f"Bearer {sup}"}, params={"q": "9850004401"}).json()
    assert [item["id"] for item in q_phone["items"]] == [t_re.json()["id"], tid_rej]

    p1 = httpx.get(f"{api}/api/staff/tickets", headers={"Authorization": f"Bearer {adm}"}, params={"page": 1, "page_size": 2}).json()
    p2 = httpx.get(f"{api}/api/staff/tickets", headers={"Authorization": f"Bearer {adm}"}, params={"page": 2, "page_size": 2}).json()
    assert len(p1["items"]) == 2 and len(p2["items"]) >= 1
    assert set(i["id"] for i in p1["items"]).isdisjoint({i["id"] for i in p2["items"]})
    assert p1["items"][0]["id"] > p1["items"][1]["id"]

    # Same Idempotency-Key recovery after 502 REFUND_FAILED
    httpx.post(f"{mock}/__control/config", json={"razorpay": {"mode": "error"}}, timeout=5).raise_for_status()
    same_recovery_key = str(uuid.uuid4())
    r_fail = httpx.post(
        f"{api}/api/staff/tickets/{tid_2}/refund",
        headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": same_recovery_key},
    )
    assert r_fail.status_code == 502 and r_fail.json()["error"]["code"] == "REFUND_FAILED"

    httpx.post(f"{mock}/__control/reset", timeout=5).raise_for_status()
    r_recover = httpx.post(
        f"{api}/api/staff/tickets/{tid_2}/refund",
        headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": same_recovery_key},
    )
    assert r_recover.status_code == 200
    assert r_recover.json()["status"] == "CLOSED"
    assert r_recover.json()["refund_id"].startswith("rfnd_")


@pytest.mark.asyncio
async def test_prod_mode_random_otp_and_attempt_lockout(tmp_path, monkeypatch):
    db_file = tmp_path / "otp_prod.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    factory = async_sessionmaker(engine, expire_on_commit=False)
    prod_settings = Settings(app_env="production", jwt_secret="prod-test-secret-key-at-least-32-bytes!")
    monkeypatch.setattr(auth_controller, "get_settings", lambda: prod_settings)

    phone = "9850005555"
    async with factory() as db:
        assert await auth_controller.request_otp(OtpRequestBody(phone=phone), db) == {"sent": True}
        row = await db.scalar(select(OtpCode).where(OtpCode.phone == f"+91{phone}"))
        assert row is not None and len(row.code) == 6

        # 5 wrong attempts invalidate the stored OTP
        for _ in range(5):
            with pytest.raises(AppError) as exc:
                await auth_controller.verify_otp(OtpVerifyBody(phone=phone, otp="000000"), db)
            assert exc.value.status_code == 401 and exc.value.code == "INVALID_OTP"

        assert await db.scalar(select(OtpCode).where(OtpCode.phone == f"+91{phone}")) is None

        # Request fresh OTP, verify with the real DB code -> succeeds and consumes OTP
        await auth_controller.request_otp(OtpRequestBody(phone=phone), db)
        fresh = await db.scalar(select(OtpCode).where(OtpCode.phone == f"+91{phone}"))
        assert fresh is not None
        res = await auth_controller.verify_otp(OtpVerifyBody(phone=phone, otp=fresh.code), db)
        assert res["token"]
        assert await db.scalar(select(OtpCode).where(OtpCode.phone == f"+91{phone}")) is None

    await engine.dispose()
