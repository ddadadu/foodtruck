from datetime import date, datetime
from zoneinfo import ZoneInfo
from pydantic_settings import BaseSettings

KST = ZoneInfo("Asia/Seoul")


def kst_now() -> datetime:
    """Return the current timezone-aware datetime in Asia/Seoul (KST)."""
    return datetime.now(KST)


def kst_today() -> date:
    """Return today's business date in Asia/Seoul (KST)."""
    return kst_now().date()


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    DATABASE_URL: str = "postgresql+psycopg://foodtruck:foodtruck_pass@db:5432/foodtruck"
    ADMIN_USERNAME: str = "admin"
    ADMIN_PASSWORD: str = "foodtruck1234"
    AUTH_SECRET: str = "change-this-secret-in-production"
    TOKEN_EXPIRE_HOURS: int = 24
    WEB_PRIORITY_WAIT_MINUTES: int = 10


settings = Settings()
