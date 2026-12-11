from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import iso_utc, utcnow
from app.core.security import Principal
from app.models import Order, Ticket
from app.services.ticket_rules import compute_line_eligibility, compute_non_rejected_quantities


async def list_customer_orders(principal: Principal, db: AsyncSession) -> dict[str, list[dict[str, Any]]]:
    stmt = (
        select(Order)
        .options(
            selectinload(Order.lines),
            selectinload(Order.tickets).selectinload(Ticket.items),
        )
        .where(Order.phone == principal.phone)
        .order_by(Order.created_at.desc(), Order.id.desc())
    )
    orders = (await db.scalars(stmt)).all()
    now = utcnow()

    result: list[dict[str, Any]] = []
    for order in orders:
        used = compute_non_rejected_quantities(order.tickets)
        lines_out: list[dict[str, Any]] = []
        for ln in order.lines:
            returnable_qty, eligible, reason = compute_line_eligibility(
                order_delivered_at=order.delivered_at,
                line_quantity=ln.quantity,
                used_quantity=used.get(ln.id, 0),
                now=now,
            )
            lines_out.append(
                {
                    "line_item_id": ln.id,
                    "sku": ln.sku,
                    "title": ln.title,
                    "product_type": ln.product_type,
                    "quantity": ln.quantity,
                    "price_paise": ln.price_paise,
                    "total_discount_paise": ln.total_discount_paise,
                    "returnable_quantity": returnable_qty,
                    "eligible": eligible,
                    "ineligible_reason": reason,
                }
            )
        result.append(
            {
                "order_id": order.id,
                "name": order.name,
                "created_at": iso_utc(order.created_at),
                "delivered_at": iso_utc(order.delivered_at),
                "shipping_address": {
                    "province_code": order.shipping_province_code,
                    "city": order.shipping_city,
                    "zip": order.shipping_zip,
                },
                "lines": lines_out,
            }
        )

    return {"orders": result}
