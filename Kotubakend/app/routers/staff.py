import asyncio
from collections import defaultdict
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db, get_session_factory
from app.errors import AppError
from app.models import IdempotencyRecord, Order, Ticket, TicketStatusHistory, utcnow
from app.security import Principal, require_staff
from app.services.courier import compare_courier_rates
from app.services.razorpay import create_razorpay_refund
from app.services.tickets import (
    VALID_TICKET_STATUSES,
    load_ticket_with_relations,
    serialize_ticket,
)

router = APIRouter(prefix="/api/staff", tags=["staff"])

_ticket_locks: dict[int, asyncio.Lock] = defaultdict(asyncio.Lock)

ALLOWED_TRANSITIONS: dict[tuple[str, str], set[str]] = {
    ("LODGED", "WAREHOUSE_PENDING"): {"SUPPORT", "ADMIN"},
    ("LODGED", "REJECTED"): {"SUPPORT", "ADMIN"},
    ("WAREHOUSE_PENDING", "TO_BE_REFUNDED"): {"WAREHOUSE", "ADMIN"},
}


class TransitionBody(BaseModel):
    to: str
    note: str | None = None


def _parse_ticket_id(raw_id: str) -> int:
    if not raw_id.isdigit():
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")
    tid = int(raw_id)
    if tid <= 0:
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")
    return tid


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/tickets")
async def list_staff_tickets(
    status: str | None = None,
    q: str | None = None,
    page: int = 1,
    page_size: int = 20,
    _principal: Principal = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    if status is not None and status != "" and status not in VALID_TICKET_STATUSES:
        raise AppError(422, "VALIDATION_ERROR", f"Invalid status filter: {status}")
    if page < 1 or page_size < 1:
        raise AppError(422, "VALIDATION_ERROR", "page and page_size must be >= 1")

    capped_page_size = min(page_size, 100)

    filters = []
    if status:
        filters.append(Ticket.status == status)
    if q is not None and q != "":
        pattern = f"%{_escape_like(q)}%"
        filters.append(
            or_(
                Order.name.ilike(pattern, escape="\\"),
                Ticket.customer_phone.ilike(pattern, escape="\\"),
            )
        )

    count_stmt = select(func.count(Ticket.id)).join(Order, Ticket.order_id == Order.id)
    if filters:
        count_stmt = count_stmt.where(*filters)
    total = (await db.scalar(count_stmt)) or 0

    list_stmt = (
        select(Ticket)
        .join(Order, Ticket.order_id == Order.id)
        .options(selectinload(Ticket.items), selectinload(Ticket.order))
        .order_by(Ticket.created_at.desc(), Ticket.id.desc())
        .offset((page - 1) * capped_page_size)
        .limit(capped_page_size)
    )
    if filters:
        list_stmt = list_stmt.where(*filters)

    tickets = (await db.scalars(list_stmt)).all()
    return {
        "items": [serialize_ticket(t, t.order) for t in tickets],
        "page": page,
        "page_size": capped_page_size,
        "total": total,
    }


@router.post("/tickets/{ticket_id}/transition")
async def transition_ticket(
    ticket_id: str,
    body: TransitionBody,
    principal: Principal = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    if body.to not in VALID_TICKET_STATUSES:
        raise AppError(422, "VALIDATION_ERROR", f"Unknown target status: {body.to}")

    tid = _parse_ticket_id(ticket_id)

    async with _ticket_locks[tid]:
        ticket = await load_ticket_with_relations(db, tid)
        if ticket is None:
            raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")

        transition_key = (ticket.status, body.to)
        allowed_roles = ALLOWED_TRANSITIONS.get(transition_key)
        if allowed_roles is None:
            raise AppError(
                409,
                "INVALID_TRANSITION",
                f"Cannot transition from {ticket.status} to {body.to}",
            )

        if principal.role not in allowed_roles:
            raise AppError(403, "FORBIDDEN", f"Role {principal.role} cannot perform {ticket.status} -> {body.to}")

        if body.to == "REJECTED" and (body.note is None or not body.note.strip()):
            raise AppError(422, "NOTE_REQUIRED", "A note is required when rejecting a ticket")

        now = utcnow()
        update_stmt = (
            update(Ticket)
            .where(Ticket.id == tid, Ticket.status == ticket.status)
            .values(status=body.to, transition_note=body.note, updated_at=now)
        )
        res = await db.execute(update_stmt)
        if res.rowcount != 1:
            await db.rollback()
            raise AppError(409, "INVALID_TRANSITION", "Ticket status changed concurrently")

        db.add(
            TicketStatusHistory(
                ticket_id=tid,
                from_status=ticket.status,
                to_status=body.to,
                actor_role=principal.role,
                actor_id=principal.email or principal.subject,
                note=body.note,
                created_at=now,
            )
        )
        await db.commit()

        db.expire_all()
        updated = await load_ticket_with_relations(db, tid)
        assert updated is not None
        return serialize_ticket(updated, updated.order)


@router.get("/tickets/{ticket_id}/courier-rates")
async def get_courier_rates(
    ticket_id: str,
    _principal: Principal = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tid = _parse_ticket_id(ticket_id)
    ticket = await load_ticket_with_relations(db, tid)
    if ticket is None:
        raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")

    if ticket.status != "WAREHOUSE_PENDING":
        raise AppError(
            409,
            "INVALID_STATE",
            f"Courier rates are only available in WAREHOUSE_PENDING state (current: {ticket.status})",
        )

    total_units = sum(item.quantity for item in ticket.items)
    return await compare_courier_rates(ticket.order.shipping_zip, total_units)


@router.post("/tickets/{ticket_id}/refund")
async def issue_refund(
    ticket_id: str,
    request: Request,
    principal: Principal = Depends(require_staff),
) -> JSONResponse:
    if principal.role != "ADMIN":
        raise AppError(403, "FORBIDDEN", "Only ADMIN can issue refunds")

    idempotency_key = (request.headers.get("Idempotency-Key") or "").strip()
    if not idempotency_key:
        raise AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key header is required")

    tid = _parse_ticket_id(ticket_id)
    actor_scope_id = f"ticket:{tid}"
    factory = get_session_factory()

    payment_id: str | None = None
    amount_paise: int = 0

    async with _ticket_locks[tid]:
        async with factory() as db:
            existing_idem = await db.scalar(
                select(IdempotencyRecord).where(
                    IdempotencyRecord.scope == "refund",
                    IdempotencyRecord.actor_id == actor_scope_id,
                    IdempotencyRecord.key == idempotency_key,
                )
            )
            if existing_idem is not None:
                return JSONResponse(status_code=existing_idem.status_code, content=existing_idem.response_json)

            ticket = await load_ticket_with_relations(db, tid)
            if ticket is None:
                raise AppError(404, "TICKET_NOT_FOUND", "Ticket not found")

            current_status = ticket.status
            now = utcnow()
            claim_stmt = (
                update(Ticket)
                .where(
                    Ticket.id == tid,
                    Ticket.status == "TO_BE_REFUNDED",
                    Ticket.refund_in_progress.is_(False),
                )
                .values(refund_in_progress=True, updated_at=now)
            )
            claim_res = await db.execute(claim_stmt)
            if claim_res.rowcount != 1:
                await db.rollback()
                raise AppError(
                    409,
                    "INVALID_STATE",
                    f"Ticket cannot be refunded (current status: {current_status})",
                )

            payment_id = ticket.order.razorpay_payment_id
            amount_paise = ticket.refund_amount_paise
            await db.commit()

    try:
        refund_id = await create_razorpay_refund(payment_id, amount_paise, tid)
    except AppError:
        async with _ticket_locks[tid]:
            async with factory() as db:
                await db.execute(
                    update(Ticket)
                    .where(Ticket.id == tid)
                    .values(refund_in_progress=False, updated_at=utcnow())
                )
                await db.commit()
        raise
    except Exception as exc:
        async with _ticket_locks[tid]:
            async with factory() as db:
                await db.execute(
                    update(Ticket)
                    .where(Ticket.id == tid)
                    .values(refund_in_progress=False, updated_at=utcnow())
                )
                await db.commit()
        raise AppError(502, "REFUND_FAILED", f"Unexpected Razorpay error: {exc}") from exc

    async with _ticket_locks[tid]:
        async with factory() as db:
            now = utcnow()
            await db.execute(
                update(Ticket)
                .where(Ticket.id == tid)
                .values(
                    status="CLOSED",
                    refund_id=refund_id,
                    refund_in_progress=False,
                    updated_at=now,
                )
            )
            db.add(
                TicketStatusHistory(
                    ticket_id=tid,
                    from_status="TO_BE_REFUNDED",
                    to_status="CLOSED",
                    actor_role=principal.role,
                    actor_id=principal.email or principal.subject,
                    note=f"Razorpay refund {refund_id}",
                    created_at=now,
                )
            )
            await db.flush()

            updated = await load_ticket_with_relations(db, tid)
            assert updated is not None
            ticket_payload = serialize_ticket(updated, updated.order)

            db.add(
                IdempotencyRecord(
                    scope="refund",
                    actor_id=actor_scope_id,
                    key=idempotency_key,
                    status_code=200,
                    response_json=ticket_payload,
                    created_at=now,
                )
            )
            await db.commit()
            return JSONResponse(status_code=200, content=ticket_payload)
