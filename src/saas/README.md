# Lean AI-SaaS Core (`convex/saas` + `src/saas`)

Drop-in, business-bound multi-tenant SaaS module built for **OMNI** (**OMNI-COWORK** & future **OMNI-CRM**) and reusable across apps.

## Included Modules
- `convex/saas/schema.ts` — `saasPlans`, `saasCreditPacks`, `saasSubscriptions`, `saasCreditWallets`, `saasCreditLedger`, `saasOrders`, `saasPlatformSettings`, `saasPlatformAdmins`, `saasAuditLogs`.
- `convex/saas/auth.ts` — `requirePlatformAdmin` (backed by `PLATFORM_ADMIN_EMAILS` env var + `saasPlatformAdmins` table) and `logPlatformAudit`.
- `convex/saas/engine.ts` — Idempotent catalog seeder (`ensureSaasCatalog`) and atomic Universal Credit Wallet helper (`adjustCreditWallet`).
- `convex/saas/orders.ts` — Customer billing overview, credit pack / plan orders, and manual bank transfer proof upload.
- `convex/saas/admin.ts` — `/admin` backend (KPIs, Needs Attention, Plans & Credit Packs CRUD, Business overrides, Support View audit log, Order approval/rejection, 3-section Platform Config).
- `src/saas/components/admin-portal.tsx` — Super Admin portal mounted at `/admin`.
- `src/saas/components/customer-billing-addons.tsx` — Customer Credit Wallet, Top-Up Packs, and Manual Transfer Proof UI.

## 3-Step Drop-In Checklist for New Apps
1. Copy `convex/saas/` and `src/saas/` into the new repository.
2. Spread `...saasTables` inside `convex/schema.ts`.
3. Mount `<Route path="/admin" element={<SaasAdminPortal />} />` in `src/App.tsx` and render `<CustomerBillingAddons workspaceId={...} isOwner={...} />` in your workspace billing page.
