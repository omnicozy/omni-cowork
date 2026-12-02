---
name: saas-layer-model
description: >-
  Reusable multi-tenant SaaS Admin & Tenant Layer architecture blueprint
  (dual /admin and /app portals, Merchant -> Business isolation, hybrid plan +
  consumable quotas, manual & gateway billing approvals, affiliates, and 12-tab
  application settings). Use when designing, building, or auditing SaaS
  multi-tenancy, billing, or platform admin controls.
---

# SaaS Layer Model — Reusable Multi-Tenant Architecture Blueprint

> **Reference Source**: Analyzed from **Growth CRM** (`https://app.growthteam.id/admin`, powered by WhatsCRM Hub).  
> **Purpose**: A reusable **SaaS Admin & Multi-Tenant Layer** blueprint we can drop into any future app Om Nico builds—keeping the SaaS control plane clean, consistent, and ready for subscriptions, quotas, billing, and customer support.

---

## 1. Dual-Portal Architecture

Every SaaS app built on this model separates **Platform Operations** from **Customer Work**:

| Area | Route | Who Uses It | Purpose |
| :--- | :--- | :--- | :--- |
| **SaaS Admin Panel** | `/admin` (`/admin/login`) | Platform Super Admin (You) | Manage plans, pricing, merchants, businesses, billing approvals, affiliates, and global platform settings. |
| **Tenant / App Panel** | `/app` (`/login`) | Customers (Merchants & their teams) | Day-to-day product workspace, strictly isolated to their own business data. |

- **Bridge Controls**:
  - **`App Panel` button** in the Admin top bar to jump into the product workspace.
  - **`Sign-In` (Impersonation)** on any Merchant row in `/admin/merchants` so you can troubleshoot a customer's account without asking for their password.

---

## 2. Multi-Tenant Hierarchy & Isolation Rules

```text
Platform Super Admin (/admin)
 └── Merchant (Owner Account: name, email, phone, password)
      └── Business (Isolated Workspace /app — subscriptions & quotas bind HERE)
           ├── Team Members / Roles
           ├── Domain Data (isolated per Business)
           └── Connected Channels / Integrations & Add-On Balances
```

### Key Rules (Never Violate)
1. **Subscriptions Bind to the Business, Not the User/Merchant**: A single Merchant who owns 2 Businesses needs 2 separate active subscriptions.
2. **Strict Data Isolation**: Data in Business A (customers, tasks, files, logs) is never visible to Business B.
3. **Hybrid Quota Model (Plan Limits + Top-Up Balances)**:
   - **Plan Limits (Reset/Enforced by Plan)**: Seats/agents, connected channels/projects, feature toggles.
   - **Consumable / Add-On Balances**:
     - **AI Credit**: Consumed per AI action; pauses automatically at zero until topped up.
     - **Usage / Active Quota (e.g., MUA)**: Monthly active entities/events interacted with.
     - **Storage**: Media/document capacity (e.g., 1 GB, 5 GB, 10 GB, 50 GB tiers).

---

## 3. SaaS Admin Modules (`/admin`)

### A. Home — Dashboard (`/admin`)
Designed as a single-glance command center with:
1. **Platform Overview**: Total merchants, total businesses, active businesses, total users, active AI agents/resources.
2. **Revenue This Month**: Current month vs. last month, **MRR**, **ARR**, Avg / business, Yearly total, and breakdown by source (`Plan`, `AI Credit Top-up`, `Usage/MUA`, `Storage`).
3. **Customers**: New merchants, active subscriptions, expiring soon, churn rate.
4. **Daily Trend Charts**: Daily revenue by source, cumulative customer growth, daily core-feature activity, daily AI credit consumption.
5. **Usage & Retention**: Feature usage counters, renewal/retention rate, and **Conversion Funnel** (`Registered → Business Created → Trialing → Paid`).
6. **Needs Attention (`Perlu Perhatian`)**: Actionable tabs for `Expiring`, `No plan`, `Pending` (awaiting payment/approval), and `New merchants`.
7. **Top 10 Businesses** (by total spend) & **Recent Activity** logs (messaging, email, background jobs).

### B. SaaS Master Data (`/admin/mastersaas/*` & `/admin/master/*`)
- **Subscription Plans**: Card-based catalog (`Add Plan`, `Edit`, `Delete`) with grouped limits:
  - *Identity & Billing* (name, price, duration in days, trial flag, published status)
  - *Users & Channels / Seats*
  - *Feature & Usage Quotas*
  - *Storage & AI Limits*
  - *Affiliate Commission Rules*
- **Add-On Storage Plans**: Standalone capacity upgrades with a `Show` visibility toggle for public pricing pages.
- **Domain Master Tables**: `Merchant Categories`, `Banks` (for manual bank transfers & payouts), and optional domain tables (e.g., `Couriers`).

### C. Merchants, Users & Affiliates
- **Merchants (`/admin/merchants`)**: Create/view/filter merchants, manage status, and use **Impersonation (`Sign-In`)** for support.
- **Businesses (`/admin/businesses`)**: Searchable cards showing each Business's active plan, expiry date, quota usage percentage, and days remaining.
- **Affiliates (`/admin/affiliates`)**: Referral codes, commission type (`One-time` or recurring), current balance, and payout management.

### D. Transactions & Hybrid Billing (`/admin/transactions/*`)
Supports both **automated Payment Gateways** and **Manual Bank Transfer Approval**:
- **Transaction Streams**:
  1. `Subscription`
  2. `AI Credit Top-up`
  3. `Storage Top-up`
  4. `Usage (MUA) Top-up`
  5. `Affiliate Commission` (auto-created when a paid subscription is approved; *trials do not earn commission*)
  6. `Affiliate Withdrawals` (approve with transfer proof or reject with reason)
- **Manual Approval Flow**:
  `Order Created (Awaiting Payment) → Customer Uploads Proof (Awaiting Confirmation) → Admin Verifies & Approves/Rejects → Features & Commissions Activate`

### E. Application Settings (`/admin/settings` — 12-Section Hub)
1. **General**: Brand name, contact info, tax %, currency & symbol position, Light/Dark logos, Favicon, Loader.
2. **Pricing**: Conversion rates for AI credits, usage units, and add-on tiers.
3. **Mail (SMTP)**: Required for registration OTPs, password resets, and invoices.
4. **AI**: Platform-level master AI key(s) & response behavior.
5. **Payment Gateway & OAuth**: Gateway credentials (e.g., Midtrans/Tripay/Xendit/Stripe) + Google/Meta OAuth.
6. **Domain Integrations**: Optional third-party APIs (e.g., shipping/ongkir).
7. **Affiliate**: Enable/disable program, minimum withdrawal, platform fee %, payout email footer.
8. **Localization**: Default timezone, language, phone country code, currency.
9. **Internal Notifier**: Automated WhatsApp/email sender for OTPs and billing alerts.
10. **Website (CMS)**: Public landing SEO, footer, and toggle for public signups (`/register`).
11. **Notification**: Event toggles & template mapping for registrations, payments, and expirations.
12. **Local API Key**: Internal service-to-service integration key.

---

## 4. How to Reuse This Model in Future Apps

When starting a new SaaS app for Om Nico, keep **Sections 1, 2, and 3** intact and only swap the **domain-specific quotas**:

| Reusable Backbone (Keep As-Is) | Domain-Specific Layer (Swap Per App) |
| :--- | :--- |
| `/admin` + `/app` dual portals & Impersonation | What a "Business" owns (e.g., Stores, Campaigns, Properties, Clinics) |
| `Merchant → Business` isolation | Plan feature flags & limits (e.g., Projects, Seats, Monthly Reports) |
| Hybrid Billing (Gateway + Manual Transfer Approval) | Add-on balance types (e.g., AI Credits, Storage, SMS/Email Credits) |
| Affiliate Program, Dashboard KPIs, 12-Tab Settings | Recent Activity log types & funnel milestones |
