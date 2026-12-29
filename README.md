# Smart Sales System (All 8 Modules)

Implemented all 8 modules from `Smart_Sales_System_Project_Concept.docx`:
- **Module 01 — Login and Roles**: JWT authentication, HTTP-only cookie + Bearer token support, backend role-based access control (`admin`, `sales`, `marketing`), and Admin user/role management.
- **Module 02 — Customer and Sales Data**: Customer profiles, product catalog, sales transactions, search/filters, and Excel (`.xlsx`) / CSV (`.csv`) import with column/value/duplicate validation preview before commit.
- **Module 03 — Quotation and Follow-up**: Quotation builder with item and quote-level discounts, PDF export (`reportlab`), email sending (SMTP when configured, or simulated delivery log), status tracking (`Pending`, `Won`, `Lost`), follow-up date reminders (`overdue`, `due_today`, `upcoming`), and converting `Won` quotations into linked Sales.
- **Module 04 — Customer Segmentation**: Rule-based grouping (`High-value`, `Regular`, `New`, `Inactive`) using purchase recency, frequency, and total spend with configurable thresholds.
- **Module 05 — Product Recommendation**: Co-purchase pattern recommendations per customer with purchase-history evidence and popular-product fallback.
- **Module 06 — Email Campaigns**: Segment-targeted email campaigns, eligible recipient preview, open/click tracking endpoints, and unsubscribe exclusion.
- **Module 07 — Feedback Analysis**: Customer review collection, automated `Positive` / `Negative` / `Uncertain` sentiment classification, and manual review/correction.
- **Module 08 — Forecasting Dashboard**: Historical vs. predicted revenue & quantity charts, product demand estimates, date/product filters, data-sufficiency notes, and falling-sales alerts.

## Demo Accounts (Seeded Automatically)
| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@smartsales.local` | `Admin@123` |
| Sales | `sales@smartsales.local` | `Sales@123` |
| Marketing | `marketing@smartsales.local` | `Marketing@123` |

## Running Locally

### 1. Backend (FastAPI + SQLite/PostgreSQL)
```powershell
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
Set `DATABASE_URL` to use PostgreSQL instead of the default local SQLite (`sqlite:///./smart_sales.db`).

### 2. Frontend (Next.js)
```powershell
cd frontend
npm run dev
```
Open `http://localhost:3000`.
