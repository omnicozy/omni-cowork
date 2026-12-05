import { ConvexError, v } from "convex/values";
import { action } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { saasIntervalValidator } from "./schema";
import { detectGatewayProvider } from "./secrets";
import { validateAppRedirectUrl } from "../lib/validation";

export const startOnlineCheckout = action({
  args: {
    workspaceId: v.id("workspaces"),
    kind: v.union(v.literal("plan"), v.literal("credit_pack")),
    planSlug: v.optional(v.string()),
    interval: v.optional(saasIntervalValidator),
    creditPackId: v.optional(v.id("saasCreditPacks")),
    returnUrl: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<
    | {
        mode: "sandbox";
        orderId: Id<"saasOrders">;
        amountCents: number;
        currency: string;
        description: string;
      }
    | {
        mode: "redirect";
        provider: "stripe" | "midtrans";
        orderId: Id<"saasOrders">;
        checkoutUrl: string;
      }
  > => {
    const secret = await ctx.runQuery(internal.saas.secrets.getResolvedSecret, {
      key: "PAYMENT_SECRET_KEY",
    });
    const provider = detectGatewayProvider(secret);
    if (provider === "none" || !secret) {
      throw new ConvexError({
        code: "FAILED_PRECONDITION",
        message:
          "Online card & e-wallet checkout is currently unavailable. Please use Manual Bank Transfer or contact support.",
      });
    }

    const created = await ctx.runMutation(internal.saas.orders.createGatewayOrder, {
      workspaceId: args.workspaceId,
      kind: args.kind,
      planSlug: args.planSlug,
      interval: args.interval,
      creditPackId: args.creditPackId,
    });

    if (provider === "sandbox") {
      return {
        mode: "sandbox",
        orderId: created.orderId,
        amountCents: created.amountCents,
        currency: created.currency,
        description: created.description,
      };
    }

    const baseReturnUrl = validateAppRedirectUrl(args.returnUrl);

    if (provider === "stripe") {
      const body = new URLSearchParams({
        mode: "payment",
        success_url: `${baseReturnUrl}${baseReturnUrl.includes("?") ? "&" : "?"}payment=success&order=${created.orderId}`,
        cancel_url: `${baseReturnUrl}${baseReturnUrl.includes("?") ? "&" : "?"}payment=cancelled&order=${created.orderId}`,
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": created.currency.toLowerCase(),
        "line_items[0][price_data][unit_amount]": String(created.amountCents),
        "line_items[0][price_data][product_data][name]": created.description,
        "metadata[orderId]": created.orderId,
      });
      if (created.customerEmail) {
        body.set("customer_email", created.customerEmail);
      }

      const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
      });
      const json = (await res.json()) as { url?: string; error?: { message?: string } };
      if (!res.ok || !json.url) {
        throw new ConvexError({
          code: "BAD_GATEWAY",
          message: json.error?.message || "Stripe checkout session could not be created.",
        });
      }
      return {
        mode: "redirect",
        provider: "stripe",
        orderId: created.orderId,
        checkoutUrl: json.url,
      };
    }

    // Midtrans Snap API (IDR uses whole rupiah; USD/others convert cents -> unit).
    const isSandbox = secret.startsWith("SB-Mid-server-");
    const snapUrl = isSandbox
      ? "https://app.sandbox.midtrans.com/snap/v1/transactions"
      : "https://app.midtrans.com/snap/v1/transactions";
    const grossAmount =
      created.currency.toUpperCase() === "IDR"
        ? Math.max(1000, Math.round(created.amountCents / 100))
        : Math.max(1, Math.round(created.amountCents / 100));

    const authHeader = `Basic ${btoa(`${secret}:`)}`;
    const res = await fetch(snapUrl, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        transaction_details: {
          order_id: created.orderId,
          gross_amount: grossAmount,
        },
        item_details: [
          {
            id: created.orderId,
            price: grossAmount,
            quantity: 1,
            name: created.description.slice(0, 50),
          },
        ],
        customer_details: {
          first_name: created.customerName || "Customer",
          email: created.customerEmail,
        },
        callbacks: {
          finish: baseReturnUrl,
        },
      }),
    });
    const json = (await res.json()) as { redirect_url?: string; error_messages?: string[] };
    if (!res.ok || !json.redirect_url) {
      throw new ConvexError({
        code: "BAD_GATEWAY",
        message: json.error_messages?.[0] || "Midtrans checkout session could not be created.",
      });
    }
    return {
      mode: "redirect",
      provider: "midtrans",
      orderId: created.orderId,
      checkoutUrl: json.redirect_url,
    };
  },
});
