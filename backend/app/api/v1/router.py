from fastapi import APIRouter
from app.core.config import settings
from app.api.v1.endpoints import (
    auth,
    farm,
    poultry_house,
    flock,
    feed,
    production,
    health,
    sales,
    expenses,
    financial,
    kyc,
    documents,
    admin,
    institution,
)

from app.ilms.comms.router import router as comms_router
from app.ilms.gps import router as tracking_router
from app.ilms.hardware_api import router as hardware_router
from app.ilms.hardware_registry import router as hardware_registry_router
from app.ilms.health import router as health_operations_router
from app.ilms.identity import router as identity_router
from app.ilms.institutional import router as institutional_router
from app.ilms.public_market import router as public_market_router
from app.ilms.records import router as records_router
from app.ilms.trade import router as trade_router

api_router = APIRouter()


@api_router.get("/")
def api_root():
    return {
        "name": settings.PROJECT_NAME,
        "version": "0.1.0",
        "status": "online",
        "docs": "/docs",
        "openapi": "/api/v1/openapi.json",
        "health": "/health",
    }


# The ILMS Render service does not expose legacy poultry routes by default.
if settings.ENABLE_LEGACY_API is True or (
    settings.ENABLE_LEGACY_API is None and settings.ENVIRONMENT != "production"
):
    api_router.include_router(auth.router)
    api_router.include_router(farm.router)
    api_router.include_router(poultry_house.router)
    api_router.include_router(flock.router)
    api_router.include_router(feed.router)
    api_router.include_router(production.router)
    api_router.include_router(health.router)
    api_router.include_router(sales.router)
    api_router.include_router(expenses.router)
    api_router.include_router(financial.router)
    api_router.include_router(kyc.router)
    api_router.include_router(documents.router)
    api_router.include_router(admin.router)
    api_router.include_router(institution.router)


# Legacy endpoints retain their existing paths and authentication contracts.
api_router.include_router(identity_router)
ilms_router = APIRouter(prefix="/ilms")
for domain in (records_router, health_operations_router, trade_router, public_market_router, tracking_router, hardware_router, hardware_registry_router, comms_router, institutional_router):
    ilms_router.include_router(domain)
api_router.include_router(ilms_router)
