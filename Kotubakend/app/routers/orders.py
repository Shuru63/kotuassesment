from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.controllers import order_controller
from app.core.database import get_db
from app.core.security import Principal, require_customer

router = APIRouter(prefix="/api", tags=["orders"])


@router.get("/me/orders")
async def get_my_orders(
    principal: Principal = Depends(require_customer),
    db: AsyncSession = Depends(get_db),
) -> dict[str, list[dict[str, Any]]]:
    return await order_controller.list_customer_orders(principal, db)
