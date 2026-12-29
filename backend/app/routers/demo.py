import random
import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.auth import get_current_user, hash_password, require_roles
from app.database import get_db
from app.models import (
    ActivityLog,
    Campaign,
    CampaignRecipient,
    Customer,
    Feedback,
    Notification,
    Organization,
    Product,
    Quotation,
    QuotationItem,
    Sale,
    SaleItem,
    SegmentConfig,
    User,
)
from app.schemas import DemoStatusOut
from app.services.events import event_bus, record_activity

router = APIRouter(prefix="/api/demo", tags=["Demo Workspace"])

FIRST_NAMES = [
    "Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan", "Krishna", "Ishaan",
    "Ananya", "Diya", "Saanvi", "Aadhya", "Kiara", "Myra", "Pari", "Riya", "Meera", "Kavya",
    "Rohan", "Siddharth", "Karan", "Nikhil", "Rahul", "Vikram", "Suresh", "Rajesh", "Amit", "Manish",
    "Priya", "Neha", "Pooja", "Sneha", "Shruti", "Nandini", "Tanvi", "Divya", "Swati", "Komal",
]
LAST_NAMES = [
    "Sharma", "Verma", "Patel", "Gupta", "Mehta", "Iyer", "Nair", "Reddy", "Kulkarni", "Joshi",
    "Deshmukh", "Bansal", "Agarwal", "Malhotra", "Chopra", "Kapoor", "Menon", "Pillai", "Rao", "Singh",
]
CITIES = [
    "Ahmedabad, GJ", "Vadodara, GJ", "Surat, GJ", "Mumbai, MH", "Pune, MH",
    "Delhi, DL", "Bengaluru, KA", "Hyderabad, TS", "Chennai, TN", "Rajkot, GJ",
]
COMPANY_SUFFIXES = [
    "Enterprises", "Traders", "Solutions", "Systems", "Retail Pvt Ltd", "Distributors", "Industries", "Tech",
]

CATEGORIES_15 = [
    ("Laptops", "Business Laptop", 42000, 82000),
    ("Desktops", "Workstation PC", 32000, 68000),
    ("Monitors", "IPS Display Monitor", 11500, 34000),
    ("Printers", "Laser Office Printer", 14000, 29000),
    ("Consumables", "Toner Cartridge", 1600, 4200),
    ("Networking", "Gigabit Router", 2400, 7800),
    ("POS Hardware", "Barcode Scanner", 2800, 6500),
    ("Power & UPS", "Line-Interactive UPS", 3500, 8400),
    ("Storage", "NVMe External SSD", 3200, 7900),
    ("Audio & Video", "Conference Webcam", 2200, 6800),
    ("Smart Office", "Wireless Presenter", 1400, 3900),
    ("Cables & Adapters", "USB-C Multiport Hub", 1800, 4800),
    ("Security", "Biometric Access Reader", 4500, 8200),
    ("Software Licenses", "Office Suite Annual", 2500, 6900),
    ("Accessories", "Wireless Keyboard & Mouse", 1200, 3600),
]

FOLLOW_UP_NOTES = [
    "Customer requested a revised quotation.",
    "Confirm purchase order approval.",
    "Discuss bulk purchase discount.",
    "Follow up regarding payment terms.",
    "Schedule product demonstration.",
    "Confirm delivery requirements.",
    "Customer approved the quotation.",
    "Customer selected another supplier.",
]

CAMPAIGN_TITLES = [
    "Diwali Special Offers",
    "New Year Sale",
    "Customer Loyalty Rewards",
    "Inactive Customer Re-engagement",
    "New Product Launch",
    "Festival Discounts",
    "Bulk Purchase Offers",
    "Q4 Enterprise Upgrade",
    "Monsoon Tech Refresh",
    "GST Input Credit Saver",
]

POS_COMMENTS = [
    "Excellent product quality and prompt delivery.",
    "Great value for money and very helpful customer support.",
    "Smooth packaging and fast shipping across India.",
    "Pricing is competitive and after-sales service was quick.",
]
NEG_COMMENTS = [
    "Delivery experience was delayed and packaging was damaged.",
    "Poor after-sales service and product availability issue.",
    "High pricing compared to alternatives and slow support.",
]
UNC_COMMENTS = [
    "Product works as expected; arrived this afternoon.",
    "Average packaging, though product quality is decent.",
    "Testing the unit now; delivery was standard.",
]


def _get_demo_org(db: Session) -> Organization:
    org = db.scalar(select(Organization).where(Organization.is_demo.is_(True)).limit(1))
    if not org:
        org = Organization(name="Demo Workspace (Bharat Retail & Tech)", is_demo=True, currency="INR")
        db.add(org)
        db.commit()
        db.refresh(org)
    return org


def _demo_counts(db: Session, demo_org_id: int) -> DemoStatusOut:
    cats = len(
        set(db.scalars(select(Product.category).where(Product.organization_id == demo_org_id)).all())
    )
    return DemoStatusOut(
        demo_org_id=demo_org_id,
        customers=db.scalar(select(func.count(Customer.id)).where(Customer.organization_id == demo_org_id)) or 0,
        products=db.scalar(select(func.count(Product.id)).where(Product.organization_id == demo_org_id)) or 0,
        categories=cats,
        sales=db.scalar(select(func.count(Sale.id)).where(Sale.organization_id == demo_org_id)) or 0,
        quotations=db.scalar(select(func.count(Quotation.id)).where(Quotation.organization_id == demo_org_id)) or 0,
        follow_ups=db.scalar(
            select(func.count(Quotation.id)).where(
                Quotation.organization_id == demo_org_id, Quotation.follow_up_date.is_not(None)
            )
        )
        or 0,
        campaigns=db.scalar(select(func.count(Campaign.id)).where(Campaign.organization_id == demo_org_id)) or 0,
        feedback=db.scalar(select(func.count(Feedback.id)).where(Feedback.organization_id == demo_org_id)) or 0,
        notifications=db.scalar(
            select(func.count(Notification.id)).where(Notification.organization_id == demo_org_id)
        )
        or 0,
        activity_logs=db.scalar(
            select(func.count(ActivityLog.id)).where(ActivityLog.organization_id == demo_org_id)
        )
        or 0,
        team_members=db.scalar(select(func.count(User.id)).where(User.organization_id == demo_org_id)) or 0,
    )


def _clear_demo_org(db: Session, demo_org_id: int) -> None:
    sale_ids = list(db.scalars(select(Sale.id).where(Sale.organization_id == demo_org_id)).all())
    if sale_ids:
        db.execute(delete(SaleItem).where(SaleItem.sale_id.in_(sale_ids)))
    db.execute(delete(Sale).where(Sale.organization_id == demo_org_id))

    quote_ids = list(db.scalars(select(Quotation.id).where(Quotation.organization_id == demo_org_id)).all())
    if quote_ids:
        db.execute(delete(QuotationItem).where(QuotationItem.quotation_id.in_(quote_ids)))
    db.execute(delete(Quotation).where(Quotation.organization_id == demo_org_id))

    camp_ids = list(db.scalars(select(Campaign.id).where(Campaign.organization_id == demo_org_id)).all())
    if camp_ids:
        db.execute(delete(CampaignRecipient).where(CampaignRecipient.campaign_id.in_(camp_ids)))
    db.execute(delete(Campaign).where(Campaign.organization_id == demo_org_id))

    db.execute(delete(Feedback).where(Feedback.organization_id == demo_org_id))
    db.execute(delete(Product).where(Product.organization_id == demo_org_id))
    db.execute(delete(Customer).where(Customer.organization_id == demo_org_id))
    db.execute(delete(Notification).where(Notification.organization_id == demo_org_id))
    db.execute(delete(ActivityLog).where(ActivityLog.organization_id == demo_org_id))
    db.execute(delete(User).where(User.organization_id == demo_org_id))
    db.commit()


def _populate_demo_org(db: Session, demo_org_id: int, acting_user: User | None) -> None:
    rng = random.Random(2026)
    today = date.today()
    now = datetime.now(timezone.utc)

    if not db.scalar(select(SegmentConfig.id).where(SegmentConfig.organization_id == demo_org_id)):
        db.add(
            SegmentConfig(
                organization_id=demo_org_id,
                high_value_min_spend=100000.0,
                high_value_min_orders=4,
                regular_min_orders=2,
                inactive_days=60,
                new_customer_days=30,
            )
        )

    # 10 Demo Team Members (2 Admin, 5 Sales, 3 Marketing)
    demo_pw = hash_password("DemoTeam@123")
    team_specs = [
        ("Arvind Desai", "arvind.admin@bharatdemo.in", "admin"),
        ("Kavita Nair", "kavita.admin@bharatdemo.in", "admin"),
        ("Rohan Kulkarni", "rohan.sales@bharatdemo.in", "sales"),
        ("Priya Menon", "priya.sales@bharatdemo.in", "sales"),
        ("Siddharth Joshi", "siddharth.sales@bharatdemo.in", "sales"),
        ("Neha Patel", "neha.sales@bharatdemo.in", "sales"),
        ("Vikram Rao", "vikram.sales@bharatdemo.in", "sales"),
        ("Ananya Sharma", "ananya.mkt@bharatdemo.in", "marketing"),
        ("Karan Malhotra", "karan.mkt@bharatdemo.in", "marketing"),
        ("Meera Iyer", "meera.mkt@bharatdemo.in", "marketing"),
    ]
    team_users: list[User] = []
    for name, email, role in team_specs:
        u = User(
            organization_id=demo_org_id,
            full_name=name,
            email=email,
            password_hash=demo_pw,
            role=role,
            is_active=True,
        )
        team_users.append(u)
    db.add_all(team_users)
    db.flush()
    sales_reps = [u for u in team_users if u.role == "sales"]
    mkt_reps = [u for u in team_users if u.role == "marketing"]

    # 250 Customers across 10 Indian cities
    customers: list[Customer] = []
    for i in range(1, 251):
        fn = FIRST_NAMES[(i * 7) % len(FIRST_NAMES)]
        ln = LAST_NAMES[(i * 3 + i // 20) % len(LAST_NAMES)]
        city = CITIES[(i - 1) % len(CITIES)]
        comp = f"{ln} {COMPANY_SUFFIXES[i % len(COMPANY_SUFFIXES)]}"
        c = Customer(
            organization_id=demo_org_id,
            name=f"{fn} {ln}",
            email=f"{fn.lower()}.{ln.lower()}.{i}@bharatdemo.in",
            phone=f"+91-98{10000000 + i * 7919}"[:14],
            company=comp,
            address=f"Office {10 + i}, Commercial Hub, {city}",
            is_unsubscribed=(i % 25 == 0),
            created_by=sales_reps[i % len(sales_reps)].id,
        )
        customers.append(c)
    db.add_all(customers)
    db.flush()

    # 100 Products across 15 Categories
    products: list[Product] = []
    low_price_products: list[Product] = []
    high_price_products: list[Product] = []
    for i in range(1, 101):
        cat, base_name, pmin, pmax = CATEGORIES_15[(i - 1) % len(CATEGORIES_15)]
        variant = (i - 1) // len(CATEGORIES_15) + 1
        price = float(rng.randrange(pmin, pmax + 1, 200))
        p = Product(
            organization_id=demo_org_id,
            sku=f"IND-{cat[:3].upper()}-{i:03d}",
            name=f"{base_name} Series {variant}",
            category=cat,
            unit_price=price,
            stock_qty=rng.randint(30, 300),
            description=f"{cat} — {base_name} Series {variant} (GST compliant)",
        )
        products.append(p)
        if price <= 8500:
            low_price_products.append(p)
        else:
            high_price_products.append(p)
    db.add_all(products)
    db.flush()

    # Helper for creating a Sale
    sales_list: list[Sale] = []
    sale_counter = 1

    def add_sale(cust: Customer, s_date: date, chosen_prods: list[Product], qty_max: int = 2) -> None:
        nonlocal sale_counter
        s_items: list[SaleItem] = []
        total = 0.0
        for prod in chosen_prods:
            qty = rng.randint(1, qty_max)
            lt = round(prod.unit_price * qty, 2)
            total += lt
            s_items.append(
                SaleItem(
                    product_id=prod.id,
                    product_name=prod.name,
                    quantity=qty,
                    unit_price=prod.unit_price,
                    line_total=lt,
                )
            )
        sales_list.append(
            Sale(
                organization_id=demo_org_id,
                sale_number=f"DEMO-SAL-{sale_counter:04d}",
                customer_id=cust.id,
                sale_date=s_date,
                total_amount=round(total, 2),
                payment_status=rng.choices(["Paid", "Pending", "Partial"], weights=[82, 11, 7])[0],
                notes="Demo order",
                created_by=sales_reps[sale_counter % len(sales_reps)].id,
                items=s_items,
            )
        )
        sale_counter += 1

    # Engineered customer cohorts for exact segmentation:
    # 0..49 (50 High-Value): 6+ orders each over 24 months, with >=1 in last 45 days & high spend
    for cust in customers[0:50]:
        for k in range(10):
            d_ago = rng.randint(0, 45) if k < 4 else rng.randint(46, 720)
            chosen = rng.sample(high_price_products, rng.randint(1, 2))
            if k % 3 == 0:
                chosen.append(low_price_products[k % len(low_price_products)])
            add_sale(cust, today - timedelta(days=d_ago), chosen, qty_max=3)

    # 50..149 (100 Regular): 2-3 orders in last 55 days using low_price_products (total < 100k)
    for idx_c, cust in enumerate(customers[50:150]):
        num_ord = 2 if idx_c % 2 == 0 else 3
        for k in range(num_ord):
            d_ago = rng.randint(2, 55)
            # Co-purchase pairs on every 3rd order
            if k == 0 and idx_c % 3 == 0:
                chosen = [low_price_products[0], low_price_products[1]]
            else:
                chosen = [low_price_products[rng.randrange(0, len(low_price_products))]]
            add_sale(cust, today - timedelta(days=d_ago), chosen, qty_max=1)

    # 150..209 (60 New): 1 order in last 25 days using low_price_products (< 100k)
    for idx_c, cust in enumerate(customers[150:210]):
        d_ago = 0 if idx_c < 4 else (1 if idx_c < 8 else rng.randint(2, 25))
        chosen = [low_price_products[rng.randrange(0, len(low_price_products))]]
        add_sale(cust, today - timedelta(days=d_ago), chosen, qty_max=1)

    # 210..249 (40 Inactive): orders strictly 70..720 days ago (> 60d inactive threshold)
    for cust in customers[210:250]:
        for _ in range(2):
            d_ago = rng.randint(70, 720)
            chosen = [low_price_products[rng.randrange(0, len(low_price_products))]]
            add_sale(cust, today - timedelta(days=d_ago), chosen, qty_max=2)

    # Top up remaining sales to reach exactly 1,500 transactions across 24 months
    # Distributed on High-Value (0..49) & Inactive (210..249, >70d ago) so Regular & New counts stay exact!
    while len(sales_list) < 1500:
        if len(sales_list) % 5 == 0:
            cust = customers[rng.randrange(210, 250)]
            d_ago = rng.randint(75, 720)
            chosen = [low_price_products[rng.randrange(0, len(low_price_products))]]
        else:
            cust = customers[rng.randrange(0, 50)]
            d_ago = rng.randint(0, 720)
            # Ensure declining demand on products[80..99] in last 30 days by avoiding them recently
            pool = products[:80] if d_ago <= 30 else products
            chosen = rng.sample(pool, rng.randint(1, 2))
        add_sale(cust, today - timedelta(days=d_ago), chosen, qty_max=2)

    db.add_all(sales_list)

    # 150 Quotations: 50 Pending, 70 Won, 30 Lost
    # 80 Follow-ups: 12 Overdue, 15 Due Today, 20 Upcoming (all Pending), 33 Completed (Won/Lost)
    quotes_list: list[Quotation] = []
    q_idx = 1

    def make_quote(status_val: str, fu_date: date | None, fu_note: str | None) -> None:
        nonlocal q_idx
        cust = customers[rng.randrange(0, len(customers))]
        prod = products[rng.randrange(0, len(products))]
        qty = rng.randint(1, 4)
        sub = round(prod.unit_price * qty, 2)
        disc_pct = float(rng.choice([0, 0, 5, 10]))
        disc_amt = round(sub * (disc_pct / 100.0), 2)
        tot = round(sub - disc_amt, 2)
        created_days_ago = 0 if q_idx <= 12 else (1 if q_idx <= 22 else rng.randint(2, 180))
        q_created = now - timedelta(days=created_days_ago)
        quotes_list.append(
            Quotation(
                organization_id=demo_org_id,
                quote_number=f"DEMO-QT-{q_idx:04d}",
                customer_id=cust.id,
                status=status_val,
                subtotal=sub,
                discount_percent=disc_pct,
                discount_amount=disc_amt,
                total_amount=tot,
                valid_until=today + timedelta(days=rng.randint(5, 30)),
                follow_up_date=fu_date,
                follow_up_notes=fu_note,
                notes="GST extra as applicable. Standard 14-day validity.",
                created_by=sales_reps[q_idx % len(sales_reps)].id,
                created_at=q_created,
                updated_at=q_created,
                items=[
                    QuotationItem(
                        product_id=prod.id,
                        product_name=prod.name,
                        quantity=qty,
                        unit_price=prod.unit_price,
                        discount_percent=0.0,
                        line_total=sub,
                    )
                ],
            )
        )
        q_idx += 1

    # 50 Pending: 12 Overdue + 15 Due Today + 20 Upcoming + 3 no follow-up
    for i in range(12):
        make_quote("Pending", today - timedelta(days=rng.randint(1, 15)), FOLLOW_UP_NOTES[i % 6])
    for i in range(15):
        make_quote("Pending", today, FOLLOW_UP_NOTES[i % 6])
    for i in range(20):
        make_quote("Pending", today + timedelta(days=rng.randint(1, 30)), FOLLOW_UP_NOTES[i % 6])
    for _ in range(3):
        make_quote("Pending", None, None)

    # 70 Won (22 with completed follow-up) + 30 Lost (11 with completed follow-up) => 33 Completed follow-ups
    for i in range(70):
        fu_d = today - timedelta(days=rng.randint(1, 45)) if i < 22 else None
        fu_n = "Customer approved the quotation." if fu_d else None
        make_quote("Won", fu_d, fu_n)
    for i in range(30):
        fu_d = today - timedelta(days=rng.randint(1, 45)) if i < 11 else None
        fu_n = "Customer selected another supplier." if fu_d else None
        make_quote("Lost", fu_d, fu_n)

    db.add_all(quotes_list)

    # 30 Email Campaigns across Draft (5), Scheduled (5), Running (5), Completed (12), Cancelled (3)
    statuses_30 = (
        ["Draft"] * 5 + ["Scheduled"] * 5 + ["Running"] * 5 + ["Completed"] * 12 + ["Cancelled"] * 3
    )
    segments_cycle = ["All", "High-value", "Regular", "New", "Inactive"]
    for i, st_val in enumerate(statuses_30, start=1):
        seg_name = segments_cycle[(i - 1) % len(segments_cycle)]
        active_send = st_val in ("Running", "Completed")
        sent_cnt = rng.randint(25, 95) if active_send else 0
        open_cnt = rng.randint(10, sent_cnt) if active_send else 0
        click_cnt = rng.randint(2, open_cnt) if active_send else 0
        camp = Campaign(
            organization_id=demo_org_id,
            name=f"{CAMPAIGN_TITLES[(i - 1) % len(CAMPAIGN_TITLES)]} #{i}",
            subject=f"{CAMPAIGN_TITLES[(i - 1) % len(CAMPAIGN_TITLES)]} — Exclusive INR Pricing",
            message="Explore GST-ready enterprise hardware bundles and volume discounts.",
            target_segment=seg_name,
            status=st_val,
            sent_count=sent_cnt,
            open_count=open_cnt,
            click_count=click_cnt,
            sent_at=now - timedelta(days=i * 3) if active_send else None,
            created_by=mkt_reps[i % len(mkt_reps)].id,
        )
        if active_send:
            sample_custs = rng.sample(customers[:80], 5)
            for idx_c, sc in enumerate(sample_custs):
                camp.recipients.append(
                    CampaignRecipient(
                        customer_id=sc.id,
                        recipient_email=sc.email,
                        tracking_token=uuid.uuid4().hex,
                        delivery_status="demo_disabled",
                        opened_at=now - timedelta(days=i) if idx_c < 3 else None,
                        clicked_at=now - timedelta(days=i) if idx_c < 1 else None,
                    )
                )
        db.add(camp)

    # 300 Customer Feedback Records: 180 Positive, 75 Uncertain (Neutral), 45 Negative
    fb_list: list[Feedback] = []
    for i in range(300):
        cust = customers[i % len(customers)]
        prod = products[i % len(products)]
        if i < 180:
            comment = POS_COMMENTS[i % len(POS_COMMENTS)]
            pred, conf, rev, rating = "Positive", 0.93, False, rng.randint(4, 5)
        elif i < 255:
            comment = UNC_COMMENTS[i % len(UNC_COMMENTS)]
            pred, conf, rev, rating = "Uncertain", 0.54, True, 3
        else:
            comment = NEG_COMMENTS[i % len(NEG_COMMENTS)]
            pred, conf, rev, rating = "Negative", 0.89, False, rng.randint(1, 2)
        fb_list.append(
            Feedback(
                organization_id=demo_org_id,
                customer_id=cust.id,
                customer_name=cust.name,
                product_id=prod.id,
                rating=rating,
                comment=comment,
                predicted_sentiment=pred,
                confidence=conf,
                final_sentiment=pred,
                needs_review=rev,
            )
        )
    db.add_all(fb_list)

    # 100 Notifications
    notif_cats = [
        ("sale", "New Sale Recorded", "/data?tab=sales"),
        ("follow_up", "Upcoming Follow-up", "/quotations?view=followups"),
        ("overdue", "Overdue Quotation", "/quotations?view=followups"),
        ("won", "Quotation Won", "/quotations"),
        ("feedback", "Customer Feedback", "/feedback"),
        ("campaign", "Campaign Completed", "/campaigns"),
        ("alert", "Declining Product Demand", "/forecasting"),
        ("customer", "New Customer Registered", "/data?tab=customers"),
    ]
    notifs: list[Notification] = []
    for i in range(100):
        cat, title, link = notif_cats[i % len(notif_cats)]
        notifs.append(
            Notification(
                organization_id=demo_org_id,
                category=cat,
                title=f"{title} #{i + 1}",
                message=f"{title} for {customers[i % len(customers)].name} ({CITIES[i % len(CITIES)]})",
                link=link,
                is_read=(i >= 20),
                created_at=now - timedelta(hours=i * 3),
            )
        )
    db.add_all(notifs)

    # 500 Activity Logs
    act_types = [
        ("create", "sale", "Recorded sale transaction"),
        ("create", "quotation", "Created customer quotation"),
        ("status", "quotation", "Updated quotation status"),
        ("create", "customer", "Registered new customer"),
        ("update", "product", "Updated product inventory"),
        ("send", "campaign", "Processed email campaign"),
        ("review", "feedback", "Reviewed customer sentiment"),
    ]
    logs: list[ActivityLog] = []
    for i in range(500):
        act, ent, desc = act_types[i % len(act_types)]
        rep = team_users[i % len(team_users)]
        logs.append(
            ActivityLog(
                organization_id=demo_org_id,
                user_id=rep.id,
                user_name=rep.full_name,
                action=act,
                entity_type=ent,
                entity_id=(i % 50) + 1,
                summary=f"{desc} for {customers[i % len(customers)].company}",
                created_at=now - timedelta(hours=i * 2),
            )
        )
    db.add_all(logs)
    db.commit()

    record_activity(
        db,
        demo_org_id,
        acting_user,
        "load_demo",
        "demo",
        demo_org_id,
        "Populated Demo Workspace (250 customers, 100 products, 1,500 sales, 150 quotes, 80 follow-ups, 30 campaigns, 300 reviews)",
    )


@router.get("/status", response_model=DemoStatusOut)
def get_demo_status(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    demo_org = _get_demo_org(db)
    return _demo_counts(db, demo_org.id)


@router.post("/load", response_model=DemoStatusOut)
def load_demo_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    demo_org = _get_demo_org(db)
    counts = _demo_counts(db, demo_org.id)
    if counts.customers > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Demo workspace already contains data. Use Reset Demo Data to reload.",
        )
    _populate_demo_org(db, demo_org.id, current_user)
    return _demo_counts(db, demo_org.id)


@router.post("/reset", response_model=DemoStatusOut)
def reset_demo_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    demo_org = _get_demo_org(db)
    _clear_demo_org(db, demo_org.id)
    _populate_demo_org(db, demo_org.id, current_user)
    return _demo_counts(db, demo_org.id)


@router.post("/regenerate-dates", response_model=DemoStatusOut)
def regenerate_demo_dates(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    """Refresh Demo Workspace follow-up dates relative to today so Overdue/Due Today/Upcoming stay current."""
    demo_org = _get_demo_org(db)
    today = date.today()
    pending_fu = list(
        db.scalars(
            select(Quotation)
            .where(
                Quotation.organization_id == demo_org.id,
                Quotation.status == "Pending",
                Quotation.follow_up_date.is_not(None),
            )
            .order_by(Quotation.id.asc())
        ).all()
    )
    for idx, q in enumerate(pending_fu):
        if idx < 12:
            q.follow_up_date = today - timedelta(days=(idx % 15) + 1)
        elif idx < 27:
            q.follow_up_date = today
        else:
            q.follow_up_date = today + timedelta(days=(idx % 30) + 1)
    db.commit()
    record_activity(db, demo_org.id, current_user, "regenerate_dates", "demo", demo_org.id, "Regenerated Demo Workspace follow-up dates relative to today")
    return _demo_counts(db, demo_org.id)


@router.post("/clear", response_model=DemoStatusOut)
def clear_demo_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    demo_org = _get_demo_org(db)
    _clear_demo_org(db, demo_org.id)
    event_bus.publish("data_changed", {"organization_id": demo_org.id, "entity": "demo", "action": "clear"})
    return _demo_counts(db, demo_org.id)
