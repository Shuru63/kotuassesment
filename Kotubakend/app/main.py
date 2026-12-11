from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import Base, dispose_engine, get_engine, get_session_factory
from app.errors import register_exception_handlers
from app.routers import auth, customer, health, staff, webhooks
from app.seed import seed_staff_users


@asynccontextmanager
async def lifespan(_app: FastAPI):
    engine = get_engine()
    # Ensure tables exist if launched directly without entrypoint script (e.g. local tests)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with get_session_factory()() as session:
        await seed_staff_users(session)
    yield
    await dispose_engine()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="KOTU ReturnDesk API",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)

    app.include_router(health.router)
    app.include_router(webhooks.router)
    app.include_router(auth.router)
    app.include_router(customer.router)
    app.include_router(staff.router)

    return app


app = create_app()
