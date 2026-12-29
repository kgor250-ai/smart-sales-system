from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from sqlalchemy import func, select, text
from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.models import Customer
from app.routers import (
    auth,
    campaigns,
    customers,
    dashboard,
    demo,
    feedback,
    forecasting,
    imports,
    products,
    quotations,
    recommendations,
    sales,
    segments,
    users,
)
from app.routers.demo import _get_demo_org, _populate_demo_org
from app.seed import seed_initial_data

settings = get_settings()


def _ensure_sqlite_columns() -> None:
    if not settings.DATABASE_URL.startswith("sqlite"):
        return
    with engine.begin() as conn:
        cols = {row[1] for row in conn.execute(text("PRAGMA table_info(customers)")).fetchall()}
        if cols and "is_unsubscribed" not in cols:
            conn.execute(text("ALTER TABLE customers ADD COLUMN is_unsubscribed BOOLEAN NOT NULL DEFAULT 0"))
        if cols and "unsubscribed_at" not in cols:
            conn.execute(text("ALTER TABLE customers ADD COLUMN unsubscribed_at DATETIME"))
        for tbl in ("users", "customers", "products", "sales", "quotations", "segment_configs", "campaigns", "feedback"):
            tcols = {row[1] for row in conn.execute(text(f"PRAGMA table_info({tbl})")).fetchall()}
            if tcols and "organization_id" not in tcols:
                conn.execute(text(f"ALTER TABLE {tbl} ADD COLUMN organization_id INTEGER NOT NULL DEFAULT 1"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_columns()
    db = SessionLocal()
    try:
        seed_initial_data(db)
        demo_org = _get_demo_org(db)
        demo_cust_count = (
            db.scalar(select(func.count(Customer.id)).where(Customer.organization_id == demo_org.id)) or 0
        )
        if demo_cust_count == 0:
            _populate_demo_org(db, demo_org.id, None)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="2.0.0",
    description="All 8 Modules: Login & Roles, Customer & Sales Data, Quotation & Follow-up, Segmentation, Recommendations, Email Campaigns, Feedback Analysis, Forecasting Dashboard",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(customers.router)
app.include_router(products.router)
app.include_router(sales.router)
app.include_router(imports.router)
app.include_router(quotations.router)
app.include_router(segments.router)
app.include_router(recommendations.router)
app.include_router(campaigns.router)
app.include_router(feedback.router)
app.include_router(forecasting.router)
app.include_router(dashboard.router)
app.include_router(demo.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": settings.APP_NAME}
