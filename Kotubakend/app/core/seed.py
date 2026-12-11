import asyncio

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session_factory
from app.core.security import hash_password
from app.models import StaffUser

SEED_STAFF = [
    ("support@kotu.test", "Support@123", "SUPPORT"),
    ("warehouse@kotu.test", "Warehouse@123", "WAREHOUSE"),
    ("admin@kotu.test", "Admin@123", "ADMIN"),
]


async def seed_staff_users(session: AsyncSession) -> None:
    for email, password, role in SEED_STAFF:
        normalized = email.lower()
        existing = await session.scalar(select(StaffUser).where(StaffUser.email == normalized))
        if existing is None:
            session.add(
                StaffUser(
                    email=normalized,
                    password_hash=hash_password(password),
                    role=role,
                )
            )
    await session.commit()


async def run_seed() -> None:
    factory = get_session_factory()
    async with factory() as session:
        await seed_staff_users(session)


if __name__ == "__main__":
    asyncio.run(run_seed())
