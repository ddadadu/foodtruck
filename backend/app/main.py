from contextlib import asynccontextmanager
import time
from fastapi import FastAPI
from sqlalchemy import text
from app.database import Base, SessionLocal, engine
from app.routers import auth, health, menus, orders, settings as settings_router
from app.seed import get_or_create_settings, seed_menus


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Ensure DB connectivity, create tables, and seed initial menus on startup."""
    last_error: Exception | None = None
    for _ in range(10):
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            last_error = None
            break
        except Exception as exc:
            last_error = exc
            time.sleep(1)

    if last_error is not None:
        raise last_error

    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE order_items ALTER COLUMN menu_id DROP NOT NULL"))
        conn.execute(text("ALTER TABLE order_items DROP CONSTRAINT IF EXISTS order_items_menu_id_fkey"))
        conn.execute(
            text(
                "ALTER TABLE order_items ADD CONSTRAINT order_items_menu_id_fkey "
                "FOREIGN KEY (menu_id) REFERENCES menus(id) ON DELETE SET NULL"
            )
        )
        conn.execute(
            text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_nickname VARCHAR(40) NOT NULL DEFAULT ''")
        )
    db = SessionLocal()
    try:
        seed_menus(db)
        get_or_create_settings(db)
    finally:
        db.close()

    yield


app = FastAPI(
    title="Foodtruck Operations API",
    version="1.0.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

app.include_router(health.router, prefix="/api")
app.include_router(auth.router, prefix="/api")
app.include_router(menus.router, prefix="/api")
app.include_router(orders.router, prefix="/api")
app.include_router(settings_router.router, prefix="/api")
