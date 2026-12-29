import io
import os
import tempfile
from datetime import date

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import app
from app.seed import seed_initial_data


@pytest.fixture()
def client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    test_engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine, future=True)
    Base.metadata.create_all(bind=test_engine)

    db = TestingSessionLocal()
    seed_initial_data(db)
    db.close()

    def override_get_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    test_engine.dispose()
    if os.path.exists(db_path):
        os.remove(db_path)


def _login(client: TestClient, email: str, password: str) -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_rbac_and_auth(client: TestClient):
    # Unauthenticated blocked
    assert client.get("/api/customers").status_code == 401

    admin_headers = _login(client, "admin@smartsales.local", "Admin@123")
    sales_headers = _login(client, "sales@smartsales.local", "Sales@123")
    marketing_headers = _login(client, "marketing@smartsales.local", "Marketing@123")

    # Admin can list users; sales and marketing cannot
    assert client.get("/api/users", headers=admin_headers).status_code == 200
    assert client.get("/api/users", headers=sales_headers).status_code == 403
    assert client.get("/api/users", headers=marketing_headers).status_code == 403

    # Marketing can read customers/sales but cannot write or access quotations
    assert client.get("/api/customers", headers=marketing_headers).status_code == 200
    assert (
        client.post(
            "/api/customers",
            json={"name": "Blocked", "email": "blocked@example.com"},
            headers=marketing_headers,
        ).status_code
        == 403
    )
    assert client.get("/api/quotations", headers=marketing_headers).status_code == 403


def test_customer_product_sale_and_import_flow(client: TestClient):
    sales_headers = _login(client, "sales@smartsales.local", "Sales@123")

    # CSV import preview with 1 valid, 1 invalid email, 1 duplicate
    csv_content = (
        "name,email,phone,company\n"
        "New Client,newclient@example.com,555-1111,TestCo\n"
        "Bad Row,not-an-email,555-2222,BadCo\n"
        "Dup Client,elena@novatech.io,555-3333,NovaTech\n"
    )
    preview = client.post(
        "/api/imports/preview?entity=customers",
        files={"file": ("customers.csv", csv_content.encode("utf-8"), "text/csv")},
        headers=sales_headers,
    )
    assert preview.status_code == 200
    data = preview.json()
    assert data["error_count"] == 1
    assert data["duplicate_count"] == 1
    assert data["valid_count"] == 2

    commit = client.post(
        "/api/imports/commit",
        json={"entity": "customers", "rows": data["valid_rows"], "duplicate_strategy": "skip"},
        headers=sales_headers,
    )
    assert commit.status_code == 200
    assert commit.json() == {"inserted": 1, "updated": 0, "skipped": 1}

    # XLSX import preview for products
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["sku", "name", "category", "unit_price", "stock_qty"])
    ws.append(["MOU-WL-01", "Wireless Mouse", "Accessories", 29.99, 50])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    xlsx_preview = client.post(
        "/api/imports/preview?entity=products",
        files={
            "file": (
                "products.xlsx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
        headers=sales_headers,
    )
    assert xlsx_preview.status_code == 200
    assert xlsx_preview.json()["valid_count"] == 1


def test_quotation_pdf_email_reminders_and_convert_to_sale(client: TestClient):
    sales_headers = _login(client, "sales@smartsales.local", "Sales@123")

    customers = client.get("/api/customers", headers=sales_headers).json()
    products = client.get("/api/products", headers=sales_headers).json()

    create_res = client.post(
        "/api/quotations",
        json={
            "customer_id": customers[0]["id"],
            "discount_percent": 10,
            "valid_until": date.today().isoformat(),
            "follow_up_date": date.today().isoformat(),
            "follow_up_notes": "Follow up after lunch",
            "items": [
                {"product_id": products[0]["id"], "quantity": 2, "discount_percent": 0}
            ],
        },
        headers=sales_headers,
    )
    assert create_res.status_code == 201
    quote = create_res.json()
    assert quote["status"] == "Pending"
    assert quote["discount_amount"] > 0

    # Reminders
    reminders = client.get("/api/quotations/reminders", headers=sales_headers)
    assert reminders.status_code == 200
    assert len(reminders.json()["due_today"]) >= 1

    # PDF
    pdf_res = client.get(f"/api/quotations/{quote['id']}/pdf", headers=sales_headers)
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.content.startswith(b"%PDF")

    # Send email (simulated)
    email_res = client.post(
        f"/api/quotations/{quote['id']}/send-email",
        json={"subject": "Your Quote"},
        headers=sales_headers,
    )
    assert email_res.status_code == 200
    assert len(email_res.json()["email_logs"]) == 1

    # Mark Won & convert to sale
    status_res = client.patch(
        f"/api/quotations/{quote['id']}/status",
        json={"status": "Won", "convert_to_sale": True, "payment_status": "Paid"},
        headers=sales_headers,
    )
    assert status_res.status_code == 200
    assert status_res.json()["status"] == "Won"
    assert status_res.json()["linked_sale_id"] is not None

    # Duplicate conversion prevented
    dup_conv = client.post(f"/api/quotations/{quote['id']}/convert-to-sale", headers=sales_headers)
    assert dup_conv.status_code == 409


def test_segmentation_recommendations_campaigns_feedback_and_forecasting(client: TestClient):
    marketing_headers = _login(client, "marketing@smartsales.local", "Marketing@123")
    sales_headers = _login(client, "sales@smartsales.local", "Sales@123")

    # Module 04: Segmentation & configurable thresholds
    seg = client.get("/api/segments", headers=marketing_headers)
    assert seg.status_code == 200
    assert seg.json()["counts"]["High-value"] >= 1

    upd_cfg = client.put(
        "/api/segments/config",
        json={"high_value_min_spend": 5000.0},
        headers=marketing_headers,
    )
    assert upd_cfg.status_code == 200
    assert upd_cfg.json()["high_value_min_spend"] == 5000.0

    # Module 05: Recommendations (co-purchase + popular fallback)
    customers = client.get("/api/customers", headers=marketing_headers).json()
    rec = client.get(f"/api/recommendations/customer/{customers[0]['id']}", headers=sales_headers)
    assert rec.status_code == 200
    assert len(rec.json()["recommendations"]) >= 1

    # Module 06: Email Campaigns + open/click tracking + unsubscribe exclusion
    camp = client.post(
        "/api/campaigns",
        json={
            "name": "Winter Promo",
            "subject": "20% Off Accessories",
            "message": "Check out our latest deals.",
            "target_segment": "All",
            "cta_url": "https://example.com/offer",
        },
        headers=marketing_headers,
    )
    assert camp.status_code == 201
    camp_id = camp.json()["id"]

    # Sales cannot create campaigns
    assert (
        client.post(
            "/api/campaigns",
            json={"name": "X", "subject": "Y", "message": "Z", "target_segment": "All"},
            headers=sales_headers,
        ).status_code
        == 403
    )

    sent = client.post(f"/api/campaigns/{camp_id}/send", headers=marketing_headers)
    assert sent.status_code == 200
    recipients = sent.json()["recipients"]
    assert len(recipients) == len(customers)

    token = recipients[0]["tracking_token"]
    assert client.get(f"/api/campaigns/track/open/{token}").status_code == 200
    assert client.get(f"/api/campaigns/track/click/{token}", follow_redirects=False).status_code in (302, 307)
    assert client.post(f"/api/campaigns/unsubscribe/{token}").status_code == 200

    # Verify unsubscribed customer is excluded in preview
    prev = client.get("/api/campaigns/preview?target_segment=All", headers=marketing_headers)
    assert prev.status_code == 200
    assert prev.json()["excluded_unsubscribed_count"] == 1
    assert prev.json()["eligible_count"] == len(customers) - 1

    # Module 07: Feedback Analysis & manual review
    fb_pos = client.post(
        "/api/feedback",
        json={"customer_name": "Alex", "rating": 5, "comment": "Excellent and fast service!"},
        headers=sales_headers,
    )
    assert fb_pos.status_code == 201
    assert fb_pos.json()["predicted_sentiment"] == "Positive"

    fb_unc = client.post(
        "/api/feedback",
        json={"customer_name": "Sam", "comment": "The package arrived today."},
        headers=sales_headers,
    )
    assert fb_unc.status_code == 201
    assert fb_unc.json()["predicted_sentiment"] == "Uncertain"
    assert fb_unc.json()["needs_review"] is True

    rev = client.patch(
        f"/api/feedback/{fb_unc.json()['id']}/review",
        json={"final_sentiment": "Positive"},
        headers=marketing_headers,
    )
    assert rev.status_code == 200
    assert rev.json()["needs_review"] is False
    assert rev.json()["final_sentiment"] == "Positive"

    # Module 08: Forecasting Dashboard
    fc = client.get("/api/forecasting?granularity=monthly&horizon=3", headers=marketing_headers)
    assert fc.status_code == 200
    fc_data = fc.json()
    assert fc_data["insufficient_data"] is False
    assert any(p["is_forecast"] is False for p in fc_data["series"])
    assert any(p["is_forecast"] is True for p in fc_data["series"])
    assert len(fc_data["product_demand"]) >= 1


def test_mandatory_17_step_scenario_and_demo_workspace(client: TestClient):
    admin_headers = _login(client, "admin@smartsales.local", "Admin@123")
    sales_headers = _login(client, "sales@smartsales.local", "Sales@123")

    # Step 1: Record current dashboard statistics
    d0 = client.get("/api/dashboard/summary", headers=admin_headers).json()
    init_rev = d0["total_revenue"]
    init_cust = d0["total_customers"]
    init_pending_val = d0["pending_quotation_value"]

    # Step 2 & 3: Add a new customer and verify count increases by 1
    c_res = client.post(
        "/api/customers",
        json={"name": "Vikram Sethi", "email": "vikram.sethi@testcorp.in", "company": "Sethi Retail"},
        headers=sales_headers,
    )
    assert c_res.status_code == 201
    cust_id = c_res.json()["id"]

    d1 = client.get("/api/dashboard/summary", headers=admin_headers).json()
    assert d1["total_customers"] == init_cust + 1

    # Step 4: Add a product priced at ₹5,000
    p_res = client.post(
        "/api/products",
        json={"sku": "TEST-5000", "name": "Enterprise Scanner", "category": "Hardware", "unit_price": 5000.0, "stock_qty": 10},
        headers=sales_headers,
    )
    assert p_res.status_code == 201
    prod_id = p_res.json()["id"]

    # Step 5 & 6: Create quotation for 2 units -> pending quotation value increases by ₹10,000
    q_res = client.post(
        "/api/quotations",
        json={
            "customer_id": cust_id,
            "discount_percent": 0,
            "items": [{"product_id": prod_id, "quantity": 2, "discount_percent": 0}],
        },
        headers=sales_headers,
    )
    assert q_res.status_code == 201
    quote_id = q_res.json()["id"]
    assert q_res.json()["total_amount"] == 10000.0

    d2 = client.get("/api/dashboard/summary", headers=admin_headers).json()
    assert d2["pending_quotation_value"] == init_pending_val + 10000.0

    # Step 7 & 8: Mark quotation Won and convert into completed sale
    st_res = client.patch(
        f"/api/quotations/{quote_id}/status",
        json={"status": "Won", "convert_to_sale": True, "payment_status": "Paid"},
        headers=sales_headers,
    )
    assert st_res.status_code == 200
    sale_id = st_res.json()["linked_sale_id"]
    assert sale_id is not None

    # Step 9, 10, 15: Verify revenue increases by ₹10,000, stock decrements, visible in second session
    d3 = client.get("/api/dashboard/summary", headers=admin_headers).json()
    assert d3["total_revenue"] == init_rev + 10000.0
    assert d3["pending_quotation_value"] == init_pending_val

    prods_after = client.get("/api/products", headers=admin_headers).json()
    scanner = next(p for p in prods_after if p["id"] == prod_id)
    assert scanner["stock_qty"] == 8

    cust_sales = client.get(f"/api/sales?customer_id={cust_id}", headers=admin_headers).json()
    assert len(cust_sales) == 1
    assert cust_sales[0]["total_amount"] == 10000.0

    # Step 16 & 17: Delete test sale and verify revenue reverts accurately
    assert client.delete(f"/api/sales/{sale_id}", headers=sales_headers).status_code == 204
    d4 = client.get("/api/dashboard/summary", headers=admin_headers).json()
    assert d4["total_revenue"] == init_rev

    # Demo Workspace: Load 250/100/15/1500/150/80/30/300/100/500/10 isolated from Production org
    demo_load = client.post("/api/demo/load", headers=admin_headers)
    assert demo_load.status_code == 200
    ds = demo_load.json()
    assert ds["customers"] == 250
    assert ds["products"] == 100
    assert ds["categories"] == 15
    assert ds["sales"] == 1500
    assert ds["quotations"] == 150
    assert ds["follow_ups"] == 80
    assert ds["campaigns"] == 30
    assert ds["feedback"] == 300
    assert ds["notifications"] == 100
    assert ds["activity_logs"] >= 500
    assert ds["team_members"] == 10

    # Verify Production org was untouched
    d_prod = client.get("/api/dashboard/summary", headers=admin_headers).json()
    assert d_prod["total_customers"] == init_cust + 1

    # Verify Demo org summary & exact segment distribution via X-Organization-Id header
    demo_hdrs = {**admin_headers, "X-Organization-Id": str(ds["demo_org_id"])}
    d_demo = client.get("/api/dashboard/summary", headers=demo_hdrs).json()
    assert d_demo["total_customers"] == 250
    assert d_demo["total_sales"] == 1500

    seg_demo = client.get("/api/segments", headers=demo_hdrs).json()
    assert seg_demo["counts"]["High-value"] == 50
    assert seg_demo["counts"]["Regular"] == 100
    assert seg_demo["counts"]["New"] == 60
    assert seg_demo["counts"]["Inactive"] == 40

    # Verify Follow-ups all 4 buckets populated
    rem_demo = client.get("/api/quotations/reminders", headers=demo_hdrs).json()
    assert len(rem_demo["overdue"]) == 12
    assert len(rem_demo["due_today"]) == 15
    assert len(rem_demo["upcoming"]) == 20

    # Verify Regenerate Dates works
    regen = client.post("/api/demo/regenerate-dates", headers=admin_headers)
    assert regen.status_code == 200

    # Clear demo data
    demo_clear = client.post("/api/demo/clear", headers=admin_headers)
    assert demo_clear.status_code == 200
    assert demo_clear.json()["customers"] == 0


def test_security_and_bug_fixes(client: TestClient):
    admin_headers = _login(client, "admin@smartsales.local", "Admin@123")
    sales_headers = _login(client, "sales@smartsales.local", "Sales@123")
    mkt_headers = _login(client, "marketing@smartsales.local", "Marketing@123")

    # 1. Security headers present
    health_res = client.get("/api/health")
    assert health_res.headers.get("x-content-type-options") == "nosniff"
    assert health_res.headers.get("x-frame-options") == "DENY"

    # 2. Open redirect / unsafe URL scheme blocked in campaigns
    bad_camp = client.post(
        "/api/campaigns",
        json={
            "name": "Bad URL",
            "subject": "Test",
            "message": "Test body",
            "target_segment": "All",
            "cta_url": "javascript:alert(1)",
        },
        headers=mkt_headers,
    )
    assert bad_camp.status_code == 422

    # 3. ReportLab XML escaping in PDF (ampersand & angle brackets must not crash)
    cust_res = client.post(
        "/api/customers",
        json={"name": "A & B <Enterprises>", "email": "ab.ent@example.com"},
        headers=sales_headers,
    )
    assert cust_res.status_code == 201
    prods = client.get("/api/products", headers=sales_headers).json()
    q_res = client.post(
        "/api/quotations",
        json={
            "customer_id": cust_res.json()["id"],
            "notes": "Terms & Conditions <Net 14>",
            "items": [{"product_id": prods[0]["id"], "quantity": 1}],
        },
        headers=sales_headers,
    )
    assert q_res.status_code == 201
    q_id = q_res.json()["id"]
    pdf_res = client.get(f"/api/quotations/{q_id}/pdf", headers=sales_headers)
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF")

    # 4. Cross-tenant isolation: demo user cannot access org 1 (production)
    demo_load = client.post("/api/demo/load", headers=admin_headers)
    assert demo_load.status_code == 200
    demo_sales_headers = _login(client, "rohan.sales@bharatdemo.in", "DemoTeam@123")
    cross_tenant = client.get(
        "/api/customers",
        headers={**demo_sales_headers, "X-Organization-Id": "1"},
    )
    assert cross_tenant.status_code == 403

    # 5. Cross-org IDOR blocked on quotation update/delete
    idor_patch = client.patch(
        f"/api/quotations/{q_id}",
        json={"notes": "Tampered"},
        headers=demo_sales_headers,
    )
    assert idor_patch.status_code == 404
