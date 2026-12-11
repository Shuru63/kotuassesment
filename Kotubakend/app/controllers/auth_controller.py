import hmac
import secrets
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import ensure_utc, utcnow
from app.core.errors import AppError
from app.core.security import CUSTOMER_ROLE, create_access_token, verify_password
from app.models import OtpCode, StaffUser
from app.schemas.auth import OtpRequestBody, OtpVerifyBody, StaffLoginBody
from app.services.phone import normalize_indian_phone

MAX_OTP_ATTEMPTS = 5
_otp_failures: dict[str, int] = {}


async def request_otp(body: OtpRequestBody, db: AsyncSession) -> dict[str, bool]:
    phone = normalize_indian_phone(body.phone)
    if phone is None:
        raise AppError(422, "INVALID_PHONE", "Enter a valid 10-digit Indian mobile number")

    settings = get_settings()
    code = "123456" if settings.app_env == "test" else f"{secrets.randbelow(1_000_000):06d}"
    now = utcnow()
    expires_at = now + timedelta(minutes=10)

    existing = await db.scalar(select(OtpCode).where(OtpCode.phone == phone))
    if existing is None:
        db.add(OtpCode(phone=phone, code=code, expires_at=expires_at, updated_at=now))
    else:
        existing.code = code
        existing.expires_at = expires_at
        existing.updated_at = now

    _otp_failures.pop(phone, None)
    await db.commit()
    return {"sent": True}


async def verify_otp(body: OtpVerifyBody, db: AsyncSession) -> dict[str, str]:
    phone = normalize_indian_phone(body.phone)
    if phone is None:
        raise AppError(422, "INVALID_PHONE", "Enter a valid 10-digit Indian mobile number")

    settings = get_settings()
    submitted_otp = body.otp.strip()

    if settings.app_env == "test":
        if not hmac.compare_digest(submitted_otp, "123456"):
            raise AppError(401, "INVALID_OTP", "Invalid OTP code")
    else:
        record = await db.scalar(select(OtpCode).where(OtpCode.phone == phone))
        now = utcnow()
        if record is None or ensure_utc(record.expires_at) < now or not hmac.compare_digest(record.code, submitted_otp):
            attempts = _otp_failures.get(phone, 0) + 1
            _otp_failures[phone] = attempts
            if attempts >= MAX_OTP_ATTEMPTS:
                await db.execute(delete(OtpCode).where(OtpCode.phone == phone))
                await db.commit()
                _otp_failures.pop(phone, None)
            raise AppError(401, "INVALID_OTP", "Invalid or expired OTP code")
        _otp_failures.pop(phone, None)
        await db.execute(delete(OtpCode).where(OtpCode.phone == phone))
        await db.commit()

    token = create_access_token(subject=phone, role=CUSTOMER_ROLE, phone=phone)
    return {"token": token}


async def staff_login(body: StaffLoginBody, db: AsyncSession) -> dict[str, str]:
    email = body.email.strip().lower()
    user = await db.scalar(select(StaffUser).where(StaffUser.email == email))
    if user is None or not verify_password(body.password, user.password_hash):
        raise AppError(401, "INVALID_CREDENTIALS", "Invalid email or password")

    token = create_access_token(subject=str(user.id), role=user.role, email=user.email)
    return {"token": token, "role": user.role}
