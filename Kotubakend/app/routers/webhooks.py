from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.controllers import webhook_controller
from app.core.database import get_db

router = APIRouter(prefix="/api/webhooks", tags=["webhooks"])


@router.post("/shopify/orders")
async def shopify_order_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await webhook_controller.handle_shopify_order_webhook(request, db)
