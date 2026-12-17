"""Integrated farm health and digital extension routes."""

from fastapi import APIRouter

from app.ilms.health.advisory_routes import router as advisory_router
from app.ilms.health.extension_routes import router as extension_router
from app.ilms.health.health_routes import router as health_router

router = APIRouter(tags=["ILMS health and extension"])
router.include_router(health_router)
router.include_router(advisory_router)
router.include_router(extension_router)
