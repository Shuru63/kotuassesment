import asyncio
from datetime import timedelta
from typing import Any

from fastapi.responses import JSONResponse
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_session_factory, utcnow
from app.core.errors import AppError
from app.core.locks import KeyedLockMap
from app.core.security import Principal
from app.models import IdempotencyRecord, Order, Ticket, TicketStatusHistory
from app.schemas.staff import TransitionBody
from app.services.courier import compare_courier_rates
from app.services.razorpay import create_razorpay_refund
from app.services.ticket_rules import (
    VALID_TICKET_STATUSES,
    load_ticket_with_relations,
    parse_ticket_id,
    serialize_ticket,
)

_ticket_locks = KeyedLockMap()
_inflight_refunds: dict[tuple[int, str], asyncio.Event] = {}
STALE_REFUND_LOCK_WINDOW = timedelta(seconds=60)

ALLOWED_TRANSITIONS: dict[tuple[str, str], set[str]] = {
    ("LODGED", "WAREHOUSE_PENDING"): {"SUPPORT", "ADMIN"},
    ("LODGED", "REJECTED"): {"SUPPORT", "ADMIN"},
    ("WAREHOUSE_PENDING", "TO_BE_REFUNDED"): {"WAREHOUSE", "ADMIN"},
}


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def list_staff_tickets(
    *,
    status: str | None,
    q: str | None,
    page: int,
    page_size: int,
    db: AsyncSession,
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
        .options(
            selectinload(Ticket.items),
            selectinload(Ticket.history),
            selectinload(Ticket.order).selectinload(Order.lines),
        )
        .order_by(Ticket.created_at.desc(), Ticket.id.desc())
        .offset((page - 1) * capped_page_size)
        .limit(capped_page_size)
    )
    if filters:
        list_stmt = list_stmt.where(*filters)

    tickets = (await db.scalars(list_stmt)).all()
    return {
        "items": [serialize_ticket(t, t.order, include_staff_details=True) for t in tickets],
        "page": page,
        "page_size": capped_page_size,
        "total": total,
    }


async def transition_ticket(
    ticket_id: str,
    body: TransitionBody,
    principal: Principal,
    db: AsyncSession,
) -> dict[str, Any]:
    if body.to not in VALID_TICKET_STATUSES:
        raise AppError(422, "VALIDATION_ERROR", f"Unknown target status: {body.to}")

    tid = parse_ticket_id(ticket_id)

    async with _ticket_locks.get(tid):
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
            .execution_options(synchronize_session=False)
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
        return serialize_ticket(updated, updated.order, include_staff_details=True)


async def get_ticket_courier_rates(ticket_id: str, db: AsyncSession) -> dict[str, Any]:
    tid = parse_ticket_id(ticket_id)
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


async def _release_refund_lock(tid: int) -> None:
    factory = get_session_factory()
    async with _ticket_locks.get(tid):
        async with factory() as db:
            await db.execute(
                update(Ticket)
                .where(Ticket.id == tid)
                .values(refund_in_progress=False, updated_at=utcnow())
            )
            await db.commit()


async def issue_ticket_refund(
    ticket_id: str,
    idempotency_key: str,
    principal: Principal,
) -> JSONResponse:
    tid = parse_ticket_id(ticket_id)
    actor_scope_id = f"ticket:{tid}"
    inflight_key = (tid, idempotency_key)
    factory = get_session_factory()

    payment_id: str | None = None
    amount_paise: int = 0
    done_event = asyncio.Event()

    while True:
        wait_event: asyncio.Event | None = None
        async with _ticket_locks.get(tid):
            wait_event = _inflight_refunds.get(inflight_key)
            if wait_event is None:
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
                    stale_cutoff = now - STALE_REFUND_LOCK_WINDOW
                    claim_stmt = (
                        update(Ticket)
                        .where(
                            Ticket.id == tid,
                            Ticket.status == "TO_BE_REFUNDED",
                            or_(
                                Ticket.refund_in_progress.is_(False),
                                Ticket.updated_at < stale_cutoff,
                            ),
                        )
                        .values(refund_in_progress=True, updated_at=now)
                        .execution_options(synchronize_session=False)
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
                    _inflight_refunds[inflight_key] = done_event
                    await db.commit()
                    break

        try:
            await asyncio.wait_for(wait_event.wait(), timeout=12.0)
        except asyncio.TimeoutError:
            raise AppError(409, "INVALID_STATE", "Refund request is still processing")

    try:
        try:
            refund_id = await create_razorpay_refund(payment_id, amount_paise, tid)
        except AppError:
            await _release_refund_lock(tid)
            raise
        except Exception as exc:
            await _release_refund_lock(tid)
            raise AppError(502, "REFUND_FAILED", f"Unexpected Razorpay error: {exc}") from exc

        async with _ticket_locks.get(tid):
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
                ticket_payload = serialize_ticket(updated, updated.order, include_staff_details=True)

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
    finally:
        _inflight_refunds.pop(inflight_key, None)
        done_event.set()
