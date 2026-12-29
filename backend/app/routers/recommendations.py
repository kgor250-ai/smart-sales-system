from collections import Counter, defaultdict
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import get_active_org_id, get_current_user
from app.database import get_db
from app.models import Customer, Product, Sale, User
from app.schemas import CustomerRecommendationsOut, RecommendedProductOut

router = APIRouter(prefix="/api/recommendations", tags=["Recommendations"])


def _compute_recommendations_for_customer(
    db: Session, customer: Customer, org_id: int, limit: int = 5
) -> CustomerRecommendationsOut:
    products = {
        p.id: p
        for p in db.scalars(
            select(Product).where(Product.organization_id == org_id, Product.is_active.is_(True))
        ).all()
    }
    all_sales = list(
        db.scalars(
            select(Sale).where(Sale.organization_id == org_id).options(selectinload(Sale.items))
        )
        .unique()
        .all()
    )

    # Products already bought by this customer
    customer_product_ids: set[int] = set()
    purchased_names: list[str] = []
    seen_names: set[str] = set()

    # Track co-purchases across all orders and per-customer product baskets
    customer_baskets: dict[int, set[int]] = defaultdict(set)
    popularity_qty: Counter[int] = Counter()

    for sale in all_sales:
        sale_pids: set[int] = set()
        for item in sale.items:
            if item.product_id and item.product_id in products:
                sale_pids.add(item.product_id)
                popularity_qty[item.product_id] += item.quantity
                customer_baskets[sale.customer_id].add(item.product_id)
                if sale.customer_id == customer.id:
                    customer_product_ids.add(item.product_id)
                    if item.product_name not in seen_names:
                        seen_names.add(item.product_name)
                        purchased_names.append(item.product_name)

    # Co-purchase score: how often other customers who bought X also bought Y
    co_scores: Counter[int] = Counter()
    co_evidence: dict[int, Counter[int]] = defaultdict(Counter)

    for cid, basket in customer_baskets.items():
        if cid == customer.id:
            continue
        overlap = basket & customer_product_ids
        if not overlap:
            continue
        for candidate_pid in basket - customer_product_ids:
            co_scores[candidate_pid] += len(overlap)
            for owned_pid in overlap:
                co_evidence[candidate_pid][owned_pid] += 1

    # Also check same-order co-purchases (even if customer bought X in one order)
    for sale in all_sales:
        pids = {i.product_id for i in sale.items if i.product_id and i.product_id in products}
        overlap = pids & customer_product_ids
        if not overlap:
            continue
        for candidate_pid in pids - customer_product_ids:
            co_scores[candidate_pid] += len(overlap)
            for owned_pid in overlap:
                co_evidence[candidate_pid][owned_pid] += 1

    recommendations: list[RecommendedProductOut] = []
    added_ids: set[int] = set()

    for pid, score in co_scores.most_common(limit):
        prod = products[pid]
        top_owned_pid, count = co_evidence[pid].most_common(1)[0]
        owned_name = products[top_owned_pid].name
        recommendations.append(
            RecommendedProductOut(
                product_id=prod.id,
                sku=prod.sku,
                name=prod.name,
                category=prod.category,
                unit_price=prod.unit_price,
                score=float(score),
                source="co-purchase",
                evidence=f"Frequently bought with {owned_name} ({count} co-purchase signal{'s' if count > 1 else ''})",
            )
        )
        added_ids.add(pid)

    # Popular-product fallback when history is limited or fewer than limit recommendations
    if len(recommendations) < limit:
        for pid, qty in popularity_qty.most_common():
            if pid in added_ids or pid in customer_product_ids:
                continue
            prod = products[pid]
            recommendations.append(
                RecommendedProductOut(
                    product_id=prod.id,
                    sku=prod.sku,
                    name=prod.name,
                    category=prod.category,
                    unit_price=prod.unit_price,
                    score=float(qty),
                    source="popular-fallback",
                    evidence=f"Popular product fallback ({qty} units sold across orders)",
                )
            )
            added_ids.add(pid)
            if len(recommendations) >= limit:
                break

    # If still fewer than limit (e.g., products with 0 sales yet)
    if len(recommendations) < limit:
        for pid, prod in products.items():
            if pid in added_ids or pid in customer_product_ids:
                continue
            recommendations.append(
                RecommendedProductOut(
                    product_id=prod.id,
                    sku=prod.sku,
                    name=prod.name,
                    category=prod.category,
                    unit_price=prod.unit_price,
                    score=0.0,
                    source="popular-fallback",
                    evidence="Catalog product fallback (no sales history yet)",
                )
            )
            added_ids.add(pid)
            if len(recommendations) >= limit:
                break

    return CustomerRecommendationsOut(
        customer_id=customer.id,
        customer_name=customer.name,
        purchased_products=purchased_names,
        recommendations=recommendations,
    )


@router.get("/customer/{customer_id}", response_model=CustomerRecommendationsOut)
def get_customer_recommendations(
    customer_id: int,
    limit: int = Query(default=5, ge=1, le=20),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    customer = db.scalar(
        select(Customer).where(Customer.id == customer_id, Customer.organization_id == org_id)
    )
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
    return _compute_recommendations_for_customer(db, customer, org_id=org_id, limit=limit)


@router.get("/popular", response_model=list[RecommendedProductOut])
def get_popular_products(
    limit: int = Query(default=6, ge=1, le=20),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    products = {
        p.id: p
        for p in db.scalars(
            select(Product).where(Product.organization_id == org_id, Product.is_active.is_(True))
        ).all()
    }
    popularity_qty: Counter[int] = Counter()
    for sale in (
        db.scalars(select(Sale).where(Sale.organization_id == org_id).options(selectinload(Sale.items)))
        .unique()
        .all()
    ):
        for item in sale.items:
            if item.product_id and item.product_id in products:
                popularity_qty[item.product_id] += item.quantity

    results: list[RecommendedProductOut] = []
    for pid, qty in popularity_qty.most_common(limit):
        prod = products[pid]
        results.append(
            RecommendedProductOut(
                product_id=prod.id,
                sku=prod.sku,
                name=prod.name,
                category=prod.category,
                unit_price=prod.unit_price,
                score=float(qty),
                source="popular-fallback",
                evidence=f"{qty} units sold across historical orders",
            )
        )
    return results
