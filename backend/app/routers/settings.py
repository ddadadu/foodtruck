from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.auth import require_admin
from app.config import kst_now
from app.database import get_db
from app.schemas import TruckSettingsResponse, TruckSettingsUpdateRequest
from app.seed import get_or_create_settings

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", response_model=TruckSettingsResponse)
def get_settings(db: Session = Depends(get_db)) -> TruckSettingsResponse:
    """Return current truck operational settings."""
    return get_or_create_settings(db)


@router.patch("", response_model=TruckSettingsResponse)
def update_settings(
    payload: TruckSettingsUpdateRequest,
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
) -> TruckSettingsResponse:
    """Update manual web-order pause, WIP cap, or average prep time (operator only)."""
    cfg = get_or_create_settings(db)
    if payload.is_web_order_paused is not None:
        cfg.is_web_order_paused = payload.is_web_order_paused
    if payload.max_active_orders is not None:
        cfg.max_active_orders = payload.max_active_orders
    if payload.avg_prep_minutes is not None:
        cfg.avg_prep_minutes = payload.avg_prep_minutes
    cfg.updated_at = kst_now()
    db.commit()
    db.refresh(cfg)
    return cfg
