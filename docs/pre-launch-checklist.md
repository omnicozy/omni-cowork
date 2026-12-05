# OMNI-COWORK Pre-Launch Checklist

Items to complete before opening OMNI-COWORK publicly to real customers.

## 1. Authentication & Account Security (`convex/auth.ts`)
- [ ] **Enable Email Verification:** Turn on email verification for Password sign-ups so users must confirm ownership of their email address before gaining access.
- [x] **Tighten or Remove Auto-Linking by Email:** Once imported accounts are claimed or verified, disable unverified auto-linking in `convex/auth.ts` (`createOrUpdateUser`) so a new sign-up can never claim an existing email account without proof.
- [x] **Add Password Reset Flow:** Enable password reset emails so users who forget their password can recover their account without manual admin help.
- [ ] **Optional — Social Login:** Add "Continue with Google" (or other OAuth providers supported by `@convex-dev/auth`) if desired.

## 2. Billing & Plan Upgrades
- [x] **Disable Preview Checkout:** Turn off or gate `api.billing.changePlan` (`convex/billing.ts`) and preview checkout in `src/components/pricing/checkout-dialog.tsx` so workspaces can only upgrade through verified payment orders (`convex/saas/orders.ts` / `convex/saas/gateway.ts`).

## 3. Clean Up Dev Helpers & Environment Secrets
- [x] **Remove Dev Quick Sign-In Helpers:** Remove the `import.meta.env.DEV` one-click sign-in buttons and hardcoded dev credentials from `src/components/ui/signin.tsx` and `src/pages/workspace/layout.tsx` before shipping or sharing the repo widely.
- [ ] **Set Production Secrets & Allowed Origins:**
  - Set `WA_GATEWAY_SECRET` on both Convex and `whatsapp-gateway` so webhooks and gateway endpoints reject unsigned requests.
  - Set `BROWSER_GATEWAY_SECRET` if deploying `browser-gateway` on a non-loopback host, and configure `SITE_URL` / `ALLOWED_ORIGIN`.
  - Verify `JWT_PRIVATE_KEY`, `JWKS`, `OPENAI_API_KEY`, Google OAuth credentials (if used), and payment gateway keys in production Convex env.

## 4. Optional Polish
- [x] **Complete `xlsx` → `read-excel-file` code migration:** Verify `src/lib/document-parser.ts` and `src/components/document-upload-dialog.tsx` are updated and run `osv-scanner` + full tests.
- [x] **Silence React 19 `<script>` Console Warning:** Replace `next-themes` (`src/components/providers/theme.tsx`) with a lightweight custom React theme provider if you want a completely clean browser console.
- [ ] **Trim Unused Legacy Code (Optional):** Decide later whether to prune legacy `convex/meeting.ts` mutations or unused UI starter components in `src/components/ui/`.
