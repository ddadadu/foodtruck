from sqlalchemy.orm import Session
from app.config import kst_now
from app.models import Menu, Order, TruckSettings

INITIAL_MENUS = [
    {
        "name": "불고기 타코",
        "price": 7500,
        "description": "직화 불고기와 신선한 야채, 특제 사워크림",
        "emoji": "🌮",
        "sort_order": 1,
    },
    {
        "name": "치즈 폭탄 핫도그",
        "price": 6000,
        "description": "육즙 가득 소시지 위 체다·모짜렐라 치즈",
        "emoji": "🌭",
        "sort_order": 2,
    },
    {
        "name": "숯불 닭꼬치",
        "price": 5000,
        "description": "달콤 매콤 데리야끼 소스로 구운 닭다리살",
        "emoji": "🍢",
        "sort_order": 3,
    },
    {
        "name": "트러플 감자튀김",
        "price": 4500,
        "description": "갓 튀긴 바삭한 감자에 트러플 오일과 파마산",
        "emoji": "🍟",
        "sort_order": 4,
    },
    {
        "name": "수제 생레모네이드",
        "price": 4000,
        "description": "생레몬을 직접 짜서 만든 시원한 에이드",
        "emoji": "🍋",
        "sort_order": 5,
    },
]


def seed_menus(db: Session) -> None:
    """Seed 5 default foodtruck menus idempotently on first boot."""
    if db.query(Menu).count() > 0 or db.query(Order).count() > 0:
        return

    for item in INITIAL_MENUS:
        db.add(Menu(**item, is_sold_out=False))
    db.commit()


def get_or_create_settings(db: Session) -> TruckSettings:
    """Return singleton truck settings row, initializing defaults on first access."""
    cfg = db.query(TruckSettings).filter(TruckSettings.id == 1).first()
    if cfg is not None:
        return cfg

    cfg = TruckSettings(
        id=1,
        is_web_order_paused=False,
        max_active_orders=20,
        avg_prep_minutes=3,
        updated_at=kst_now(),
    )
    db.add(cfg)
    db.commit()
    db.refresh(cfg)
    return cfg
