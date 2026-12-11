from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import ensure_utc, iso_utc
from app.core.errors import AppError
from app.models import Order, Ticket

RETURN_WINDOW = timedelta(days=15)

VALID_TICKET_TYPES = {"RETURN"}
VALID_TICKET_REASONS = {"WRONG_SIZE", "DEFECTIVE", "QUALITY_ISSUE", "OTHER"}
VALID_TICKET_STATUSES = {"LODGED", "WAREHOUSE_PENDING", "TO_BE_REFUNDED", "CLOSED", "REJECTED"}


def parse_ticket_id(raw_id: str) -> int:
    if not raw_id.isdigit():
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")
    tid = int(raw_id)
    if tid <= 0:
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")
    return tid


def compute_non_rejected_quantities(tickets: list[Ticket]) -> dict[int, int]:
    used: dict[int, int] = defaultdict(int)
    for ticket in tickets:
        if ticket.status != "REJECTED":
            for item in ticket.items:
                used[item.line_item_id] += item.quantity
    return used


def compute_line_eligibility(
    *,
    order_delivered_at: datetime | None,
    line_quantity: int,
    used_quantity: int,
    now: datetime | None = None,
) -> tuple[int, bool, str | None]:
    current_time = now or datetime.now(timezone.utc)
    returnable_quantity = max(0, line_quantity - used_quantity)

    if order_delivered_at is None:
        return returnable_quantity, False, "NOT_DELIVERED"

    delivered_utc = ensure_utc(order_delivered_at)
    assert delivered_utc is not None
    if (current_time - delivered_utc) > RETURN_WINDOW:
        return returnable_quantity, False, "OUTSIDE_RETURN_WINDOW"

    if returnable_quantity <= 0:
        return 0, False, "FULLY_RETURNED"

    return returnable_quantity, True, None


def serialize_ticket(
    ticket: Ticket,
    order: Order | None = None,
    *,
    include_staff_details: bool = False,
) -> dict[str, Any]:
    total_units = sum(item.quantity for item in ticket.items)
    lines_by_id = {ln.id: ln for ln in order.lines} if order is not None else {}

    line_items_out = []
    for item in ticket.items:
        ln = lines_by_id.get(item.line_item_id)
        line_items_out.append(
            {
                "line_item_id": item.line_item_id,
                "sku": ln.sku if ln else None,
                "title": ln.title if ln else f"Item #{item.line_item_id}",
                "product_type": ln.product_type if ln else None,
                "quantity": item.quantity,
            }
        )

    data: dict[str, Any] = {
        "id": ticket.id,
        "order_id": ticket.order_id,
        "type": ticket.type,
        "reason": ticket.reason,
        "status": ticket.status,
        "items": [
            {"line_item_id": item.line_item_id, "quantity": item.quantity}
            for item in ticket.items
        ],
        "line_items": line_items_out,
        "total_units": total_units,
        "package_weight_grams": 500 * total_units,
        "refund": {
            "amount_paise": ticket.refund_amount_paise,
            "lines": ticket.refund_lines_json,
        },
        "refund_id": ticket.refund_id,
        "created_at": iso_utc(ticket.created_at),
        "updated_at": iso_utc(ticket.updated_at),
        "note": ticket.note,
        "transition_note": ticket.transition_note,
        "customer_phone": ticket.customer_phone,
    }
    if order is not None:
        data["order_name"] = order.name
        data["shipping_address"] = {
            "province_code": order.shipping_province_code,
            "city": order.shipping_city,
            "zip": order.shipping_zip,
        }
    if include_staff_details:
        data["status_history"] = [
            {
                "from_status": h.from_status,
                "to_status": h.to_status,
                "actor_role": h.actor_role,
                "actor_id": h.actor_id,
                "note": h.note,
                "created_at": iso_utc(h.created_at),
            }
            for h in ticket.history
        ]
    return data


async def load_ticket_with_relations(session: AsyncSession, ticket_id: int) -> Ticket | None:
    stmt = (
        select(Ticket)
        .options(
            selectinload(Ticket.items),
            selectinload(Ticket.history),
            selectinload(Ticket.order).selectinload(Order.lines),
        )
        .where(Ticket.id == ticket_id)
    )
    return await session.scalar(stmt)
