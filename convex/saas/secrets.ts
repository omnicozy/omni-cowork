import { ConvexError, v } from "convex/values";
import { internalQuery, mutation, query } from "../_generated/server";
import { cleanText } from "../lib/validation";
import { logPlatformAudit, requirePlatformAdmin } from "./auth";

export const SAAS_SECRET_CATALOG = [
  {
    key: "OPENAI_API_KEY",
    label: "AI Gateway Key (OpenAI / Compatible)",
    category: "AI",
    placeholder: "sk-...",
  },
  {
    key: "GEMINI_API_KEY",
    label: "Google Gemini API Key",
    category: "AI",
    placeholder: "AIza...",
  },
  {
    key: "PAYMENT_SECRET_KEY",
    label: "Payment Gateway Secret Key (Stripe / Midtrans / Sandbox)",
    category: "Payments",
    placeholder: "sandbox_test_1234, sk_test_..., or SB-Mid-server-...",
  },
  {
    key: "PAYMENT_WEBHOOK_SECRET",
    label: "Payment Webhook Signing Secret",
    category: "Payments",
    placeholder: "whsec_...",
  },
  {
    key: "RESEND_API_KEY",
    label: "Transactional Email Key (Resend / SMTP)",
    category: "Email",
    placeholder: "re_...",
  },
  {
    key: "MAIL_FROM_ADDRESS",
    label: "Sender Email Address",
    category: "Email",
    placeholder: "billing@yourdomain.com",
  },
] as const;

const ALLOWED_KEYS = new Set<string>(SAAS_SECRET_CATALOG.map((item) => item.key));

function maskSecret(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

/** Returns only connection status and a masked 4-char hint — NEVER returns raw secrets. */
export const getSecretStatuses = query({
  args: {},
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const saved = await ctx.db.query("saasPlatformSecrets").take(50);
    const savedMap = new Map(saved.map((row) => [row.key, row]));

    return SAAS_SECRET_CATALOG.map((item) => {
      const envVal = process.env[item.key]?.trim();
      const vaultRow = savedMap.get(item.key);
      if (envVal) {
        return {
          ...item,
          configured: true,
          source: "env" as const,
          maskedHint: maskSecret(envVal),
          updatedAt: null as string | null,
        };
      }
      if (vaultRow) {
        return {
          ...item,
          configured: true,
          source: "vault" as const,
          maskedHint: vaultRow.maskedHint,
          updatedAt: vaultRow.updatedAt,
        };
      }
      return {
        ...item,
        configured: false,
        source: "none" as const,
        maskedHint: null as string | null,
        updatedAt: null as string | null,
      };
    });
  },
});

/** Write-only setter for Platform Super Admins to configure keys from /admin without touching a terminal. */
export const setPlatformSecret = mutation({
  args: {
    key: v.string(),
    value: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    if (!ALLOWED_KEYS.has(args.key)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Unsupported secret key." });
    }
    const value = cleanText(args.value, "Secret value", { min: 1, max: 500 });
    const maskedHint = maskSecret(value);
    const now = new Date().toISOString();

    const existing = await ctx.db
      .query("saasPlatformSecrets")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();

    if (existing) {
      await ctx.db.patch("saasPlatformSecrets", existing._id, {
        value,
        maskedHint,
        updatedBy: actor._id,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("saasPlatformSecrets", {
        key: args.key,
        value,
        maskedHint,
        updatedBy: actor._id,
        updatedAt: now,
      });
    }

    await logPlatformAudit(ctx, {
      actor,
      action: "set_platform_secret",
      targetType: "saasPlatformSecret",
      targetId: args.key,
      summary: `Saved ${args.key} in Platform Vault (${maskedHint})`,
    });
    return { maskedHint };
  },
});

export const removePlatformSecret = mutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    if (!ALLOWED_KEYS.has(args.key)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Unsupported secret key." });
    }
    const existing = await ctx.db
      .query("saasPlatformSecrets")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    if (!existing) return null;
    await ctx.db.delete("saasPlatformSecrets", existing._id);
    await logPlatformAudit(ctx, {
      actor,
      action: "remove_platform_secret",
      targetType: "saasPlatformSecret",
      targetId: args.key,
      summary: `Removed ${args.key} from Platform Vault`,
    });
    return null;
  },
});

/** Detects which payment gateway provider a configured secret belongs to without exposing the secret. */
export function detectGatewayProvider(secret: string | null | undefined): "none" | "sandbox" | "stripe" | "midtrans" {
  const trimmed = secret?.trim();
  if (!trimmed) return "none";
  if (trimmed.startsWith("sk_test_") || trimmed.startsWith("sk_live_") || trimmed.startsWith("rk_")) {
    return "stripe";
  }
  if (trimmed.startsWith("SB-Mid-server-") || trimmed.startsWith("Mid-server-")) {
    return "midtrans";
  }
  return "sandbox";
}

/** Server-only helper for backend actions: checks process.env first, then the Platform Vault. */
export const getResolvedSecret = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const envVal = process.env[args.key]?.trim();
    if (envVal) return envVal;
    const row = await ctx.db
      .query("saasPlatformSecrets")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    return row?.value ?? null;
  },
});
