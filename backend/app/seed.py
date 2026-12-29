from datetime import date, timedelta
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.models import Customer, Feedback, Organization, Product, Quotation, QuotationItem, Sale, SaleItem, SegmentConfig, User


def ensure_organizations(db: Session) -> None:
    if db.scalar(select(Organization.id).where(Organization.id == 1)) is None:
        db.add(Organization(id=1, name="My Business Workspace", is_demo=False, currency="INR"))
    if db.scalar(select(Organization.id).where(Organization.id == 2)) is None:
        db.add(Organization(id=2, name="Demo Workspace (Bharat Retail & Tech)", is_demo=True, currency="INR"))
    db.commit()


def seed_initial_data(db: Session) -> None:
    ensure_organizations(db)
    if db.scalar(select(User.id).limit(1)) is not None:
        return

    admin = User(
        full_name="System Admin",
        email="admin@smartsales.local",
        password_hash=hash_password("Admin@123"),
        role="admin",
        is_active=True,
    )
    sales_user = User(
        full_name="Sarah Jenkins",
        email="sales@smartsales.local",
        password_hash=hash_password("Sales@123"),
        role="sales",
        is_active=True,
    )
    marketing_user = User(
        full_name="Marcus Vance",
        email="marketing@smartsales.local",
        password_hash=hash_password("Marketing@123"),
        role="marketing",
        is_active=True,
    )
    db.add_all([admin, sales_user, marketing_user])
    db.flush()

    c1 = Customer(
        name="Elena Rostova",
        email="elena@novatech.io",
        phone="+1-555-0142",
        company="NovaTech Solutions",
        address="450 Market St, San Francisco, CA",
        notes="Enterprise hardware buyer",
        created_by=sales_user.id,
    )
    c2 = Customer(
        name="David Kim",
        email="dkim@apexretail.com",
        phone="+1-555-0188",
        company="Apex Retail Group",
        address="880 Congress Ave, Austin, TX",
        notes="Prefers quarterly bulk orders",
        created_by=sales_user.id,
    )
    c3 = Customer(
        name="Priya Patel",
        email="priya@horizonedu.org",
        phone="+1-555-0194",
        company="Horizon Education",
        address="210 Peachtree St, Atlanta, GA",
        created_by=sales_user.id,
    )
    db.add_all([c1, c2, c3])
    db.flush()

    p1 = Product(
        sku="LAP-PRO-15",
        name="ProBook 15 Business Laptop",
        category="Laptops",
        unit_price=1150.00,
        stock_qty=24,
        description="15.6-inch FHD, 16GB RAM, 512GB NVMe SSD",
    )
    p2 = Product(
        sku="PRT-LASER-400",
        name="LaserJet Pro M404 Printer",
        category="Printers",
        unit_price=320.00,
        stock_qty=18,
        description="High-speed monochrome office laser printer",
    )
    p3 = Product(
        sku="INK-TONER-58A",
        name="58A Black Laser Toner Cartridge",
        category="Accessories",
        unit_price=85.00,
        stock_qty=65,
        description="Compatible with LaserJet Pro M404",
    )
    p4 = Product(
        sku="MON-27-4K",
        name="UltraSharp 27 4K Monitor",
        category="Monitors",
        unit_price=480.00,
        stock_qty=14,
        description="27-inch IPS 4K USB-C display",
    )
    db.add_all([p1, p2, p3, p4])
    db.flush()

    sale1 = Sale(
        sale_number="SAL-20261220-DEMO01",
        customer_id=c1.id,
        sale_date=date.today() - timedelta(days=5),
        total_amount=2300.00,
        payment_status="Paid",
        notes="Initial Q4 laptop order",
        created_by=sales_user.id,
        items=[
            SaleItem(
                product_id=p1.id,
                product_name=p1.name,
                quantity=2,
                unit_price=1150.00,
                line_total=2300.00,
            )
        ],
    )
    sale2 = Sale(
        sale_number="SAL-20261222-DEMO02",
        customer_id=c2.id,
        sale_date=date.today() - timedelta(days=2),
        total_amount=490.00,
        payment_status="Pending",
        notes="Printer and spare toner",
        created_by=sales_user.id,
        items=[
            SaleItem(
                product_id=p2.id,
                product_name=p2.name,
                quantity=1,
                unit_price=320.00,
                line_total=320.00,
            ),
            SaleItem(
                product_id=p3.id,
                product_name=p3.name,
                quantity=2,
                unit_price=85.00,
                line_total=170.00,
            ),
        ],
    )
    db.add_all([sale1, sale2])

    q1 = Quotation(
        quote_number="QT-20261224-DEMO01",
        customer_id=c3.id,
        status="Pending",
        subtotal=1920.00,
        discount_percent=5.0,
        discount_amount=96.00,
        total_amount=1824.00,
        valid_until=date.today() + timedelta(days=14),
        follow_up_date=date.today(),
        follow_up_notes="Call Priya to confirm monitor quantities for lab",
        notes="5% educational discount applied",
        created_by=sales_user.id,
        items=[
            QuotationItem(
                product_id=p4.id,
                product_name=p4.name,
                quantity=4,
                unit_price=480.00,
                discount_percent=0.0,
                line_total=1920.00,
            )
        ],
    )
    q2 = Quotation(
        quote_number="QT-20261218-DEMO02",
        customer_id=c2.id,
        status="Pending",
        subtotal=1150.00,
        discount_percent=0.0,
        discount_amount=0.0,
        total_amount=1150.00,
        valid_until=date.today() + timedelta(days=7),
        follow_up_date=date.today() - timedelta(days=1),
        follow_up_notes="Overdue: check if PO was approved",
        created_by=sales_user.id,
        items=[
            QuotationItem(
                product_id=p1.id,
                product_name=p1.name,
                quantity=1,
                unit_price=1150.00,
                discount_percent=0.0,
                line_total=1150.00,
            )
        ],
    )
    db.add_all([q1, q2])

    # Historical sales across prior months for forecasting & co-purchase patterns
    sale3 = Sale(
        sale_number="SAL-20260915-DEMO03",
        customer_id=c1.id,
        sale_date=date.today() - timedelta(days=95),
        total_amount=2780.00,
        payment_status="Paid",
        notes="Q3 workstation refresh",
        created_by=sales_user.id,
        items=[
            SaleItem(product_id=p1.id, product_name=p1.name, quantity=2, unit_price=1150.00, line_total=2300.00),
            SaleItem(product_id=p4.id, product_name=p4.name, quantity=1, unit_price=480.00, line_total=480.00),
        ],
    )
    sale4 = Sale(
        sale_number="SAL-20261018-DEMO04",
        customer_id=c2.id,
        sale_date=date.today() - timedelta(days=65),
        total_amount=800.00,
        payment_status="Paid",
        notes="Office printer & monitor",
        created_by=sales_user.id,
        items=[
            SaleItem(product_id=p2.id, product_name=p2.name, quantity=1, unit_price=320.00, line_total=320.00),
            SaleItem(product_id=p4.id, product_name=p4.name, quantity=1, unit_price=480.00, line_total=480.00),
        ],
    )
    sale5 = Sale(
        sale_number="SAL-20261114-DEMO05",
        customer_id=c1.id,
        sale_date=date.today() - timedelta(days=38),
        total_amount=1470.00,
        payment_status="Paid",
        notes="Printer + laptop bundle",
        created_by=sales_user.id,
        items=[
            SaleItem(product_id=p1.id, product_name=p1.name, quantity=1, unit_price=1150.00, line_total=1150.00),
            SaleItem(product_id=p2.id, product_name=p2.name, quantity=1, unit_price=320.00, line_total=320.00),
        ],
    )
    db.add_all([sale3, sale4, sale5])

    db.add(SegmentConfig())

    db.add_all(
        [
            Feedback(
                customer_id=c1.id,
                customer_name=c1.name,
                product_id=p1.id,
                rating=5,
                comment="Great laptop performance and very fast delivery!",
                predicted_sentiment="Positive",
                confidence=0.95,
                final_sentiment="Positive",
                needs_review=False,
            ),
            Feedback(
                customer_id=c2.id,
                customer_name=c2.name,
                product_id=p2.id,
                rating=2,
                comment="Delivery was delayed and the setup guide was confusing.",
                predicted_sentiment="Negative",
                confidence=0.92,
                final_sentiment="Negative",
                needs_review=False,
            ),
            Feedback(
                customer_id=c3.id,
                customer_name=c3.name,
                product_id=p4.id,
                rating=3,
                comment="Good screen quality, though the stand adjustment feels a bit slow.",
                predicted_sentiment="Uncertain",
                confidence=0.50,
                final_sentiment="Uncertain",
                needs_review=True,
            ),
        ]
    )
    db.commit()
