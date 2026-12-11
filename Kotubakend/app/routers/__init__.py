from fastapi import APIRouter

from app.routers import auth, health, orders, staff, tickets, webhooks

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(webhooks.router)
api_router.include_router(auth.router)
api_router.include_router(orders.router)
api_router.include_router(tickets.router)
api_router.include_router(staff.router)
