import asyncio
from collections import defaultdict
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import ensure_utc, get_db, iso_utc
from app.errors import AppError
from app.models import IdempotencyRecord, Order, Ticket, TicketItem, TicketStatusHistory, utcnow
from app.security import Principal, get_current_principal, require_customer
from app.services.money import calculate_line_refund
from app.services.tickets import (
    RETURN_WINDOW,
    VALID_TICKET_REASONS,
    VALID_TICKET_TYPES,
    compute_line_eligibility,
    compute_non_rejected_quantities,
    load_ticket_with_relations,
    serialize_ticket,
)

router = APIRouter(prefix="/api", tags=["customer"])

_order_locks: dict[int, asyncio.Lock] = defaultdict(asyncio.Lock)


class TicketItemInput(BaseModel):
    line_item_id: int
    quantity: int


class CreateTicketRequest(BaseModel):
    order_id: int
    type: str
    reason: str
    items: list[TicketItemInput]
    note: str | None = None


@router.get("/me/orders")
async def get_my_orders(
    principal: Principal = Depends(require_customer),
    db: AsyncSession = Depends(get_db),
) -> dict[str, list[dict[str, Any]]]:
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


@router.get("/me/tickets")
async def get_my_tickets(
    principal: Principal = Depends(require_customer),
    db: AsyncSession = Depends(get_db),
) -> dict[str, list[dict[str, Any]]]:
    stmt = (
        select(Ticket)
        .options(selectinload(Ticket.items), selectinload(Ticket.order))
        .where(Ticket.customer_phone == principal.phone)
        .order_by(Ticket.created_at.desc(), Ticket.id.desc())
    )
    tickets = (await db.scalars(stmt)).all()
    return {"items": [serialize_ticket(t, t.order) for t in tickets]}


@router.post("/tickets", status_code=201)
async def create_ticket(
    request: Request,
    body: CreateTicketRequest,
    principal: Principal = Depends(require_customer),
    db: AsyncSession = Depends(get_db),
) -> JSONResponse:
    idempotency_key = (request.headers.get("Idempotency-Key") or "").strip()
    if not idempotency_key:
        raise AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key header is required")

    if body.type not in VALID_TICKET_TYPES:
        raise AppError(422, "VALIDATION_ERROR", f"Unsupported ticket type: {body.type}")
    if body.reason not in VALID_TICKET_REASONS:
        raise AppError(422, "VALIDATION_ERROR", f"Invalid return reason: {body.reason}")
    if not body.items:
        raise AppError(422, "VALIDATION_ERROR", "items must be non-empty")

    aggregated_qty: dict[int, int] = {}
    for item in body.items:
        if item.quantity < 1:
            raise AppError(422, "VALIDATION_ERROR", "Item quantity must be at least 1")
        aggregated_qty[item.line_item_id] = aggregated_qty.get(item.line_item_id, 0) + item.quantity

    assert principal.phone is not None
    actor_phone = principal.phone

    async with _order_locks[body.order_id]:
        existing_idem = await db.scalar(
            select(IdempotencyRecord).where(
                IdempotencyRecord.scope == "create_ticket",
                IdempotencyRecord.actor_id == actor_phone,
                IdempotencyRecord.key == idempotency_key,
            )
        )
        if existing_idem is not None:
            return JSONResponse(status_code=200, content=existing_idem.response_json)

        order_stmt = (
            select(Order)
            .options(
                selectinload(Order.lines),
                selectinload(Order.tickets).selectinload(Ticket.items),
            )
            .where(Order.id == body.order_id, Order.phone == actor_phone)
            .with_for_update()
        )
        order = await db.scalar(order_stmt)
        if order is None:
            raise AppError(404, "ORDER_NOT_FOUND", "Order not found")

        lines_by_id = {ln.id: ln for ln in order.lines}
        for line_item_id in aggregated_qty:
            if line_item_id not in lines_by_id:
                raise AppError(422, "VALIDATION_ERROR", f"Unknown line_item_id {line_item_id}")

        if order.delivered_at is None:
            raise AppError(422, "NOT_DELIVERED", "Order has not been delivered yet")

        now = utcnow()
        delivered_utc = ensure_utc(order.delivered_at)
        assert delivered_utc is not None
        if (now - delivered_utc) > RETURN_WINDOW:
            raise AppError(422, "OUTSIDE_RETURN_WINDOW", "Order is outside the 15-day return window")

        used_qty = compute_non_rejected_quantities(order.tickets)
        for line_item_id, req_qty in aggregated_qty.items():
            line = lines_by_id[line_item_id]
            returnable = max(0, line.quantity - used_qty.get(line_item_id, 0))
            if req_qty > returnable:
                raise AppError(
                    422,
                    "QUANTITY_EXCEEDS_RETURNABLE",
                    f"Requested quantity {req_qty} exceeds returnable quantity {returnable}",
                )

        refund_lines: list[dict[str, Any]] = []
        total_refund_paise = 0
        for line_item_id, req_qty in aggregated_qty.items():
            line = lines_by_id[line_item_id]
            calc = calculate_line_refund(
                line_item_id=line.id,
                product_type=line.product_type,
                unit_price_paise=line.price_paise,
                line_quantity=line.quantity,
                total_discount_paise=line.total_discount_paise,
                return_quantity=req_qty,
                province_code=order.shipping_province_code,
            )
            refund_lines.append(calc.to_dict())
            total_refund_paise += calc.amount_paise

        ticket = Ticket(
            order_id=order.id,
            customer_phone=actor_phone,
            type=body.type,
            reason=body.reason,
            status="LODGED",
            note=body.note,
            refund_amount_paise=total_refund_paise,
            refund_lines_json=refund_lines,
            refund_id=None,
            refund_in_progress=False,
            created_at=now,
            updated_at=now,
        )
        db.add(ticket)
        await db.flush()

        for line_item_id, req_qty in aggregated_qty.items():
            db.add(TicketItem(ticket_id=ticket.id, line_item_id=line_item_id, quantity=req_qty))

        db.add(
            TicketStatusHistory(
                ticket_id=ticket.id,
                from_status=None,
                to_status="LODGED",
                actor_role="CUSTOMER",
                actor_id=actor_phone,
                note=body.note,
                created_at=now,
            )
        )
        await db.flush()

        loaded = await load_ticket_with_relations(db, ticket.id)
        assert loaded is not None
        ticket_payload = serialize_ticket(loaded, order)

        db.add(
            IdempotencyRecord(
                scope="create_ticket",
                actor_id=actor_phone,
                key=idempotency_key,
                status_code=201,
                response_json=ticket_payload,
                created_at=now,
            )
        )

        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            existing_idem = await db.scalar(
                select(IdempotencyRecord).where(
                    IdempotencyRecord.scope == "create_ticket",
                    IdempotencyRecord.actor_id == actor_phone,
                    IdempotencyRecord.key == idempotency_key,
                )
            )
            if existing_idem is not None:
                return JSONResponse(status_code=200, content=existing_idem.response_json)
            raise

        return JSONResponse(status_code=201, content=ticket_payload)


@router.get("/tickets/{ticket_id}")
async def get_ticket(
    ticket_id: str,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    if not ticket_id.isdigit():
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")
    tid = int(ticket_id)
    if tid <= 0:
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")

    ticket = await load_ticket_with_relations(db, tid)
    if ticket is None:
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")

    if principal.is_customer and ticket.customer_phone != principal.phone:
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")

    return serialize_ticket(ticket, ticket.order)
