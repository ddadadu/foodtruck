from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.auth import require_admin
from app.config import kst_now
from app.database import get_db
from app.models import Menu
from app.schemas import MenuResponse, SoldOutUpdateRequest

router = APIRouter(prefix="/menus", tags=["menus"])


@router.get("", response_model=list[MenuResponse])
def list_menus(db: Session = Depends(get_db)) -> list[Menu]:
    """List all menus ordered for display."""
    return db.query(Menu).order_by(Menu.sort_order.asc(), Menu.id.asc()).all()


@router.patch("/{menu_id}/sold-out", response_model=MenuResponse)
def update_sold_out(
    menu_id: int,
    payload: SoldOutUpdateRequest,
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
) -> Menu:
    """Toggle menu sold-out availability (operator only)."""
    menu = db.query(Menu).filter(Menu.id == menu_id).first()
    if not menu:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="메뉴를 찾을 수 없습니다.",
        )

    menu.is_sold_out = payload.is_sold_out
    menu.updated_at = kst_now()
    db.commit()
    db.refresh(menu)
    return menu
