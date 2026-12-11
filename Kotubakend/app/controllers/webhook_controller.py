import base64
import hashlib
import hmac
import json
from datetime import datetime, timezone
from typing import Any

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import utcnow
from app.core.errors import AppError
from app.core.locks import KeyedLockMap
from app.models import Order, OrderLine, TicketItem, WebhookDelivery
from app.services.money import parse_rupees_to_paise
from app.services.phone import normalize_indian_phone

_webhook_order_locks = KeyedLockMap()


def _parse_iso_datetime(value: Any, field_name: str, *, allow_none: bool = False) -> datetime | None:
    if value is None:
        if allow_none:
            return None
        raise AppError(400, "INVALID_PAYLOAD", f"Missing {field_name}")
    if not isinstance(value, str) or not value.strip():
        raise AppError(400, "INVALID_PAYLOAD", f"Invalid {field_name}")
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise AppError(400, "INVALID_PAYLOAD", f"Invalid ISO datetime for {field_name}") from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _require_pos_int(value: Any, field_name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise AppError(400, "INVALID_PAYLOAD", f"Invalid {field_name}")
    return value


def _require_non_empty_str(value: Any, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise AppError(400, "INVALID_PAYLOAD", f"Invalid {field_name}")
    return value.strip()


def _verify_shopify_hmac(raw_body: bytes, header_sig: str | None, secret: str) -> None:
    if not header_sig:
        raise AppError(401, "INVALID_SIGNATURE", "Missing X-Shopify-Hmac-Sha256 header")
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).digest()
    expected = base64.b64encode(digest).decode("ascii")
    if not hmac.compare_digest(expected, header_sig.strip()):
        raise AppError(401, "INVALID_SIGNATURE", "Invalid Shopify webhook HMAC signature")


def _parse_order_payload(raw_body: bytes) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AppError(400, "INVALID_PAYLOAD", "Malformed JSON payload") from exc

    if not isinstance(payload, dict):
        raise AppError(400, "INVALID_PAYLOAD", "Webhook body must be a JSON object")

    order_id = _require_pos_int(payload.get("id"), "id")
    order_name = _require_non_empty_str(payload.get("name"), "name")
    phone = normalize_indian_phone(payload.get("phone"))
    if phone is None:
        raise AppError(400, "INVALID_PAYLOAD", "Invalid or missing Indian mobile phone")

    email = payload.get("email")
    if email is not None and not isinstance(email, str):
        raise AppError(400, "INVALID_PAYLOAD", "Invalid email")

    created_at = _parse_iso_datetime(payload.get("created_at"), "created_at", allow_none=False)
    assert created_at is not None
    delivered_at = _parse_iso_datetime(payload.get("delivered_at"), "delivered_at", allow_none=True)

    razorpay_payment_id = payload.get("razorpay_payment_id")
    if razorpay_payment_id is not None and not isinstance(razorpay_payment_id, str):
        raise AppError(400, "INVALID_PAYLOAD", "Invalid razorpay_payment_id")

    shipping = payload.get("shipping_address")
    if not isinstance(shipping, dict):
        raise AppError(400, "INVALID_PAYLOAD", "Missing or invalid shipping_address")
    province_code = _require_non_empty_str(shipping.get("province_code"), "shipping_address.province_code")
    zip_code = _require_non_empty_str(shipping.get("zip"), "shipping_address.zip")
    city = shipping.get("city")
    if city is not None and not isinstance(city, str):
        raise AppError(400, "INVALID_PAYLOAD", "Invalid shipping_address.city")

    raw_lines = payload.get("line_items")
    if not isinstance(raw_lines, list) or len(raw_lines) == 0:
        raise AppError(400, "INVALID_PAYLOAD", "line_items must be a non-empty list")

    parsed_lines: list[dict[str, Any]] = []
    seen_line_ids: set[int] = set()
    for idx, item in enumerate(raw_lines):
        if not isinstance(item, dict):
            raise AppError(400, "INVALID_PAYLOAD", f"line_items[{idx}] must be an object")
        line_id = _require_pos_int(item.get("id"), f"line_items[{idx}].id")
        if line_id in seen_line_ids:
            raise AppError(400, "INVALID_PAYLOAD", f"Duplicate line_item id {line_id}")
        seen_line_ids.add(line_id)

        sku = _require_non_empty_str(item.get("sku"), f"line_items[{idx}].sku")
        title = _require_non_empty_str(item.get("title"), f"line_items[{idx}].title")
        product_type = item.get("product_type")
        if product_type is None:
            product_type = ""
        elif not isinstance(product_type, str):
            raise AppError(400, "INVALID_PAYLOAD", f"Invalid line_items[{idx}].product_type")

        quantity = _require_pos_int(item.get("quantity"), f"line_items[{idx}].quantity")

        try:
            price_paise = parse_rupees_to_paise(item.get("price"))
            discount_raw = item.get("total_discount")
            discount_paise = parse_rupees_to_paise("0.00" if discount_raw is None else discount_raw)
        except ValueError as exc:
            raise AppError(400, "INVALID_PAYLOAD", f"Invalid money amount in line_items[{idx}]: {exc}") from exc

        if discount_paise > price_paise * quantity:
            raise AppError(400, "INVALID_PAYLOAD", f"Discount exceeds line total in line_items[{idx}]")

        parsed_lines.append(
            {
                "id": line_id,
                "sku": sku,
                "title": title,
                "product_type": product_type.strip(),
                "quantity": quantity,
                "price_paise": price_paise,
                "total_discount_paise": discount_paise,
            }
        )

    order_data = {
        "id": order_id,
        "name": order_name,
        "phone": phone,
        "email": email,
        "created_at": created_at,
        "delivered_at": delivered_at,
        "razorpay_payment_id": razorpay_payment_id,
        "shipping_province_code": province_code,
        "shipping_city": city,
        "shipping_zip": zip_code,
    }
    return order_data, parsed_lines


async def handle_shopify_order_webhook(request: Request, db: AsyncSession) -> dict[str, Any]:
    raw_body = await request.body()
    settings = get_settings()
    _verify_shopify_hmac(
        raw_body,
        request.headers.get("X-Shopify-Hmac-Sha256"),
        settings.shopify_webhook_secret,
    )

    order_data, parsed_lines = _parse_order_payload(raw_body)
    order_id = order_data["id"]

    webhook_id = request.headers.get("X-Shopify-Webhook-Id")
    webhook_id = webhook_id.strip() if webhook_id else None

    async with _webhook_order_locks.get(order_id):
        if webhook_id:
            existing_delivery = await db.scalar(
                select(WebhookDelivery).where(WebhookDelivery.webhook_id == webhook_id)
            )
            if existing_delivery is not None:
                return {"order_id": existing_delivery.order_id, "duplicate": True}

            db.add(WebhookDelivery(webhook_id=webhook_id, order_id=order_id, created_at=utcnow()))
            try:
                await db.flush()
            except IntegrityError:
                await db.rollback()
                existing_delivery = await db.scalar(
                    select(WebhookDelivery).where(WebhookDelivery.webhook_id == webhook_id)
                )
                return {
                    "order_id": existing_delivery.order_id if existing_delivery else order_id,
                    "duplicate": True,
                }

        existing_order = await db.scalar(
            select(Order).where(Order.id == order_id).with_for_update()
        )
        now = utcnow()

        if existing_order is None:
            db.add(Order(**order_data, updated_at=now))
            for line in parsed_lines:
                db.add(OrderLine(order_id=order_id, **line))
        else:
            for field, value in order_data.items():
                if field != "id":
                    setattr(existing_order, field, value)
            existing_order.updated_at = now

            existing_lines_res = await db.scalars(select(OrderLine).where(OrderLine.order_id == order_id))
            existing_lines = {ln.id: ln for ln in existing_lines_res.all()}

            for line_data in parsed_lines:
                lid = line_data["id"]
                if lid in existing_lines:
                    ln = existing_lines[lid]
                    ln.sku = line_data["sku"]
                    ln.title = line_data["title"]
                    ln.product_type = line_data["product_type"]
                    ln.quantity = line_data["quantity"]
                    ln.price_paise = line_data["price_paise"]
                    ln.total_discount_paise = line_data["total_discount_paise"]
                else:
                    db.add(OrderLine(order_id=order_id, **line_data))

            incoming_ids = {ln["id"] for ln in parsed_lines}
            for old_id, old_ln in existing_lines.items():
                if old_id not in incoming_ids:
                    referenced = await db.scalar(
                        select(TicketItem.id).where(TicketItem.line_item_id == old_id).limit(1)
                    )
                    if referenced is None:
                        await db.delete(old_ln)

        try:
            await db.commit()
        except IntegrityError as exc:
            await db.rollback()
            if webhook_id:
                existing_delivery = await db.scalar(
                    select(WebhookDelivery).where(WebhookDelivery.webhook_id == webhook_id)
                )
                if existing_delivery is not None:
                    return {"order_id": existing_delivery.order_id, "duplicate": True}
            raise AppError(400, "INVALID_PAYLOAD", "Failed to store order payload") from exc

    return {"order_id": order_id, "duplicate": False}
