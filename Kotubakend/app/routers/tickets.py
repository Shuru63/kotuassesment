from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.controllers import ticket_controller
from app.core.database import get_db
from app.core.security import Principal, get_current_principal, require_customer, require_idempotency_key
from app.schemas.ticket import CreateTicketRequest

router = APIRouter(prefix="/api", tags=["tickets"])


@router.get("/me/tickets")
async def get_my_tickets(
    principal: Principal = Depends(require_customer),
    db: AsyncSession = Depends(get_db),
) -> dict[str, list[dict[str, Any]]]:
    return await ticket_controller.list_customer_tickets(principal, db)


@router.post("/tickets", status_code=201)
async def create_ticket(
    body: CreateTicketRequest,
    principal: Principal = Depends(require_customer),
    idempotency_key: str = Depends(require_idempotency_key),
    db: AsyncSession = Depends(get_db),
) -> JSONResponse:
    return await ticket_controller.create_return_ticket(idempotency_key, body, principal, db)


@router.get("/tickets/{ticket_id}")
async def get_ticket(
    ticket_id: str,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await ticket_controller.get_ticket_detail(ticket_id, principal, db)
