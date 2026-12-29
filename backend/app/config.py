import os
from functools import lru_cache


class Settings:
    APP_NAME: str = "Smart Sales System"
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./smart_sales.db")
    JWT_SECRET: str = os.getenv("JWT_SECRET", "dev-smart-sales-secret-change-in-prod-2026")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "720"))
    CORS_ORIGINS: list[str] = [
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
        if origin.strip()
    ]
    SMTP_HOST: str = os.getenv("SMTP_HOST", "")
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER: str = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "")
    SMTP_FROM: str = os.getenv("SMTP_FROM", "sales@smartsales.local")


@lru_cache
def get_settings() -> Settings:
    return Settings()
