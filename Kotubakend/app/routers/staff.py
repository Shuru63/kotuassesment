from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.controllers import staff_controller
from app.core.database import get_db
from app.core.security import Principal, require_admin, require_idempotency_key, require_staff
from app.schemas.staff import TransitionBody

router = APIRouter(prefix="/api/staff", tags=["staff"])


@router.get("/tickets")
async def list_staff_tickets(
    status: str | None = None,
    q: str | None = None,
    page: int = 1,
    page_size: int = 20,
    _principal: Principal = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await staff_controller.list_staff_tickets(
        status=status,
        q=q,
        page=page,
        page_size=page_size,
        db=db,
    )


@router.post("/tickets/{ticket_id}/transition")
async def transition_ticket(
    ticket_id: str,
    body: TransitionBody,
    principal: Principal = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await staff_controller.transition_ticket(ticket_id, body, principal, db)


@router.get("/tickets/{ticket_id}/courier-rates")
async def get_courier_rates(
    ticket_id: str,
    _principal: Principal = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await staff_controller.get_ticket_courier_rates(ticket_id, db)


@router.post("/tickets/{ticket_id}/refund")
async def issue_refund(
    ticket_id: str,
    principal: Principal = Depends(require_admin),
    idempotency_key: str = Depends(require_idempotency_key),
) -> JSONResponse:
    return await staff_controller.issue_ticket_refund(ticket_id, idempotency_key, principal)
