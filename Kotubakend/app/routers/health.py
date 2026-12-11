from fastapi import APIRouter

from app.controllers import health_controller

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
async def health() -> dict[str, str]:
    return health_controller.get_health_status()
