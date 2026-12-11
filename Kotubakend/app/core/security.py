from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, Request

from app.core.config import get_settings
from app.core.errors import AppError

STAFF_ROLES = {"SUPPORT", "WAREHOUSE", "ADMIN"}
CUSTOMER_ROLE = "CUSTOMER"


@dataclass(frozen=True)
class Principal:
    subject: str
    role: str
    phone: str | None = None
    email: str | None = None

    @property
    def is_customer(self) -> bool:
        return self.role == CUSTOMER_ROLE

    @property
    def is_staff(self) -> bool:
        return self.role in STAFF_ROLES


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def create_access_token(
    *,
    subject: str,
    role: str,
    phone: str | None = None,
    email: str | None = None,
) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": subject,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_expire_minutes)).timestamp()),
    }
    if phone is not None:
        payload["phone"] = phone
    if email is not None:
        payload["email"] = email
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> Principal:
    settings = get_settings()
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise AppError(401, "UNAUTHENTICATED", "Invalid or expired token") from exc

    sub = payload.get("sub")
    role = payload.get("role")
    if not isinstance(sub, str) or not sub or not isinstance(role, str) or not role:
        raise AppError(401, "UNAUTHENTICATED", "Malformed token claims")
    if role != CUSTOMER_ROLE and role not in STAFF_ROLES:
        raise AppError(401, "UNAUTHENTICATED", "Unknown token role")
    return Principal(
        subject=sub,
        role=role,
        phone=payload.get("phone"),
        email=payload.get("email"),
    )


async def get_current_principal(request: Request) -> Principal:
    auth_header = request.headers.get("Authorization")
    if not auth_header:
        raise AppError(401, "UNAUTHENTICATED", "Missing Authorization header")
    parts = auth_header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise AppError(401, "UNAUTHENTICATED", "Invalid Authorization header format")
    return decode_access_token(parts[1].strip())


async def require_customer(principal: Principal = Depends(get_current_principal)) -> Principal:
    if not principal.is_customer or not principal.phone:
        raise AppError(403, "FORBIDDEN", "Customer access required")
    return principal


async def require_staff(principal: Principal = Depends(get_current_principal)) -> Principal:
    if not principal.is_staff:
        raise AppError(403, "FORBIDDEN", "Staff access required")
    return principal


async def require_admin(principal: Principal = Depends(require_staff)) -> Principal:
    if principal.role != "ADMIN":
        raise AppError(403, "FORBIDDEN", "Only ADMIN can perform this action")
    return principal


async def require_idempotency_key(request: Request) -> str:
    key = (request.headers.get("Idempotency-Key") or "").strip()
    if not key:
        raise AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key header is required")
    return key
