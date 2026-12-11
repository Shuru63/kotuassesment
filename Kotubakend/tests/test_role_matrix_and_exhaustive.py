import datetime as dt
import gc
import uuid

import httpx
import jwt
import pytest

from app.core.locks import KeyedLockMap
from tests.test_api_edge_cases import (
    _customer_token,
    _make_order,
    _send_order,
    _staff_token,
    servers,  # noqa: F401
)


def test_keyed_lock_map_garbage_collects_unused_locks():
    locks = KeyedLockMap()
    lock = locks.get(12345)
    assert locks.get(12345) is lock
    del lock
    gc.collect()
    assert 12345 not in locks._locks


def test_anonymous_and_expired_jwt_rejected_everywhere(servers):
    api = servers["api"]
    test_secret = "test-jwt-secret-at-least-32-bytes-long!"

    expired_token = jwt.encode(
        {
            "sub": "+919876543210",
            "role": "CUSTOMER",
            "phone": "+919876543210",
            "exp": int((dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=5)).timestamp()),
        },
        test_secret,
        algorithm="HS256",
    )
    bad_role_token = jwt.encode(
        {
            "sub": "hacker",
            "role": "SUPERUSER",
            "exp": int((dt.datetime.now(dt.timezone.utc) + dt.timedelta(minutes=10)).timestamp()),
        },
        test_secret,
        algorithm="HS256",
    )

    protected = [
        ("GET", "/api/me/orders"),
        ("GET", "/api/me/tickets"),
        ("POST", "/api/tickets"),
        ("GET", "/api/tickets/1"),
        ("GET", "/api/staff/tickets"),
        ("POST", "/api/staff/tickets/1/transition"),
        ("GET", "/api/staff/tickets/1/courier-rates"),
        ("POST", "/api/staff/tickets/1/refund"),
    ]

    for method, path in protected:
        r_anon = httpx.request(method, f"{api}{path}")
        assert r_anon.status_code == 401 and r_anon.json()["error"]["code"] == "UNAUTHENTICATED"

        r_exp = httpx.request(method, f"{api}{path}", headers={"Authorization": f"Bearer {expired_token}"})
        assert r_exp.status_code == 401 and r_exp.json()["error"]["code"] == "UNAUTHENTICATED"

        r_role = httpx.request(method, f"{api}{path}", headers={"Authorization": f"Bearer {bad_role_token}"})
        assert r_role.status_code == 401 and r_role.json()["error"]["code"] == "UNAUTHENTICATED"


def test_complete_role_permission_matrix(servers):
    api = servers["api"]

    oid_a = 990070001
    oid_b = 990070002
    assert _send_order(api, _make_order(oid_a, "9870000001", province="HR")).status_code == 200
    assert _send_order(api, _make_order(oid_b, "9870000002", province="DL")).status_code == 200

    cust_a = _customer_token(api, "9870000001")
    cust_b = _customer_token(api, "9870000002")
    sup = _staff_token(api, "support@kotu.test", "Support@123")
    wh = _staff_token(api, "warehouse@kotu.test", "Warehouse@123")
    adm = _staff_token(api, "admin@kotu.test", "Admin@123")

    # Staff cannot hit customer endpoints -> 403 FORBIDDEN
    for st in (sup, wh, adm):
        assert httpx.get(f"{api}/api/me/orders", headers={"Authorization": f"Bearer {st}"}).status_code == 403
        assert httpx.get(f"{api}/api/me/tickets", headers={"Authorization": f"Bearer {st}"}).status_code == 403
        assert httpx.post(
            f"{api}/api/tickets",
            headers={"Authorization": f"Bearer {st}", "Idempotency-Key": str(uuid.uuid4())},
            json={"order_id": oid_a, "type": "RETURN", "reason": "OTHER", "items": [{"line_item_id": oid_a * 10 + 1, "quantity": 1}]},
        ).status_code == 403

    # Shared Idempotency-Key string between Customer A and Customer B stays isolated per customer
    shared_key = str(uuid.uuid4())
    ta = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {cust_a}", "Idempotency-Key": shared_key},
        json={
            "order_id": oid_a,
            "type": "RETURN",
            "reason": "WRONG_SIZE",
            # Duplicate line_item_id in same payload aggregates cleanly (1 + 1 = 2)
            "items": [
                {"line_item_id": oid_a * 10 + 1, "quantity": 1},
                {"line_item_id": oid_a * 10 + 1, "quantity": 1},
            ],
        },
    )
    assert ta.status_code == 201
    assert ta.json()["items"] == [{"line_item_id": oid_a * 10 + 1, "quantity": 2}]
    tid_a = ta.json()["id"]

    tb = httpx.post(
        f"{api}/api/tickets",
        headers={"Authorization": f"Bearer {cust_b}", "Idempotency-Key": shared_key},
        json={"order_id": oid_b, "type": "RETURN", "reason": "DEFECTIVE", "items": [{"line_item_id": oid_b * 10 + 1, "quantity": 1}]},
    )
    assert tb.status_code == 201 and tb.json()["id"] != tid_a

    # Customer cannot hit any staff endpoints -> 403 FORBIDDEN
    for c_tok in (cust_a, cust_b):
        assert httpx.get(f"{api}/api/staff/tickets", headers={"Authorization": f"Bearer {c_tok}"}).status_code == 403
        assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/transition", headers={"Authorization": f"Bearer {c_tok}"}, json={"to": "WAREHOUSE_PENDING"}).status_code == 403
        assert httpx.get(f"{api}/api/staff/tickets/{tid_a}/courier-rates", headers={"Authorization": f"Bearer {c_tok}"}).status_code == 403
        assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/refund", headers={"Authorization": f"Bearer {c_tok}", "Idempotency-Key": str(uuid.uuid4())}).status_code == 403

    # /api/me/tickets returns only own tickets
    my_a = httpx.get(f"{api}/api/me/tickets", headers={"Authorization": f"Bearer {cust_a}"}).json()["items"]
    assert [t["id"] for t in my_a] == [tid_a]

    # Staff can read any ticket; non-existent ticket returns 404
    for st in (sup, wh, adm):
        assert httpx.get(f"{api}/api/tickets/{tid_a}", headers={"Authorization": f"Bearer {st}"}).status_code == 200
        assert httpx.get(f"{api}/api/tickets/99999999", headers={"Authorization": f"Bearer {st}"}).status_code == 404

    # SUPPORT moves tid_a to WAREHOUSE_PENDING; SUPPORT cannot move WAREHOUSE_PENDING -> TO_BE_REFUNDED
    assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/transition", headers={"Authorization": f"Bearer {sup}"}, json={"to": "WAREHOUSE_PENDING"}).status_code == 200
    assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/transition", headers={"Authorization": f"Bearer {sup}"}, json={"to": "TO_BE_REFUNDED"}).status_code == 403

    # All 3 staff roles can read courier rates in WAREHOUSE_PENDING
    for st in (sup, wh, adm):
        assert httpx.get(f"{api}/api/staff/tickets/{tid_a}/courier-rates", headers={"Authorization": f"Bearer {st}"}).status_code == 200

    # ADMIN can perform WAREHOUSE_PENDING -> TO_BE_REFUNDED, cannot transition TO_BE_REFUNDED -> CLOSED
    assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/transition", headers={"Authorization": f"Bearer {adm}"}, json={"to": "TO_BE_REFUNDED"}).status_code == 200
    assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/transition", headers={"Authorization": f"Bearer {adm}"}, json={"to": "CLOSED"}).status_code == 409

    # Courier rates in TO_BE_REFUNDED -> 409 INVALID_STATE
    assert httpx.get(f"{api}/api/staff/tickets/{tid_a}/courier-rates", headers={"Authorization": f"Bearer {wh}"}).status_code == 409

    # Non-existent ticket refund -> 404 TICKET_NOT_FOUND
    r_missing = httpx.post(f"{api}/api/staff/tickets/99999999/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": str(uuid.uuid4())})
    assert r_missing.status_code == 404 and r_missing.json()["error"]["code"] == "TICKET_NOT_FOUND"

    # Refund succeeds as ADMIN, and subsequent transition/courier-rates/different-key refund return 409
    rk = str(uuid.uuid4())
    r_ok = httpx.post(f"{api}/api/staff/tickets/{tid_a}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": rk})
    assert r_ok.status_code == 200 and r_ok.json()["status"] == "CLOSED" and r_ok.json()["refund_id"].startswith("rfnd_")

    assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": str(uuid.uuid4())}).status_code == 409
    assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/refund", headers={"Authorization": f"Bearer {adm}", "Idempotency-Key": rk}).status_code == 200
    assert httpx.get(f"{api}/api/staff/tickets/{tid_a}/courier-rates", headers={"Authorization": f"Bearer {wh}"}).status_code == 409
    assert httpx.post(f"{api}/api/staff/tickets/{tid_a}/transition", headers={"Authorization": f"Bearer {adm}"}, json={"to": "REJECTED", "note": "late"}).status_code == 409
