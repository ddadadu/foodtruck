from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.auth import require_admin
from app.config import kst_now
from app.database import get_db
from app.models import Menu
from app.schemas import (
    MenuCreateRequest,
    MenuDeleteResponse,
    MenuResponse,
    MenuUpdateRequest,
    SoldOutUpdateRequest,
)

router = APIRouter(prefix="/menus", tags=["menus"])


@router.get("", response_model=list[MenuResponse])
def list_menus(db: Session = Depends(get_db)) -> list[Menu]:
    """List all menus ordered for display."""
    return db.query(Menu).order_by(Menu.sort_order.asc(), Menu.id.asc()).all()


@router.post("", response_model=MenuResponse, status_code=status.HTTP_201_CREATED)
def create_menu(
    payload: MenuCreateRequest,
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
) -> Menu:
    """Create a new menu item (operator only)."""
    name = payload.name.strip()
    if not name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="메뉴 이름은 비워둘 수 없습니다.",
        )

    existing = db.query(Menu).filter(Menu.name == name).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="이미 같은 이름의 메뉴가 존재합니다.",
        )

    description = payload.description.strip()
    emoji = payload.emoji.strip() or "🍽️"
    sort_order = payload.sort_order
    if sort_order is None:
        max_order = db.query(func.max(Menu.sort_order)).scalar() or 0
        sort_order = max_order + 1

    now = kst_now()
    menu = Menu(
        name=name,
        price=payload.price,
        description=description,
        emoji=emoji,
        is_sold_out=False,
        sort_order=sort_order,
        created_at=now,
        updated_at=now,
    )
    db.add(menu)
    db.commit()
    db.refresh(menu)
    return menu


@router.put("/{menu_id}", response_model=MenuResponse)
def update_menu(
    menu_id: int,
    payload: MenuUpdateRequest,
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
) -> Menu:
    """Update menu fields (operator only)."""
    menu = db.query(Menu).filter(Menu.id == menu_id).first()
    if not menu:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="메뉴를 찾을 수 없습니다.",
        )

    name = payload.name.strip()
    if not name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="메뉴 이름은 비워둘 수 없습니다.",
        )

    duplicate = db.query(Menu).filter(Menu.name == name, Menu.id != menu_id).first()
    if duplicate:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="이미 같은 이름의 메뉴가 존재합니다.",
        )

    menu.name = name
    menu.price = payload.price
    menu.description = payload.description.strip()
    menu.emoji = payload.emoji.strip() or "🍽️"
    menu.sort_order = payload.sort_order
    if payload.is_sold_out is not None:
        menu.is_sold_out = payload.is_sold_out
    menu.updated_at = kst_now()
    db.commit()
    db.refresh(menu)
    return menu


@router.delete("/{menu_id}", response_model=MenuDeleteResponse)
def delete_menu(
    menu_id: int,
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
) -> MenuDeleteResponse:
    """Delete a menu item while keeping historical order item snapshots intact."""
    menu = db.query(Menu).filter(Menu.id == menu_id).first()
    if not menu:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="메뉴를 찾을 수 없습니다.",
        )

    deleted_name = menu.name
    db.delete(menu)
    db.commit()
    return MenuDeleteResponse(deleted_id=menu_id, name=deleted_name)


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
