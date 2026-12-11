from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.controllers import auth_controller
from app.core.database import get_db
from app.schemas.auth import OtpRequestBody, OtpVerifyBody, StaffLoginBody

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/otp/request")
async def request_otp(
    body: OtpRequestBody,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    return await auth_controller.request_otp(body, db)


@router.post("/otp/verify")
async def verify_otp(
    body: OtpVerifyBody,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    return await auth_controller.verify_otp(body, db)


@router.post("/staff/login")
async def staff_login(
    body: StaffLoginBody,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    return await auth_controller.staff_login(body, db)
