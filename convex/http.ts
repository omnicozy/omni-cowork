import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { auth } from "./auth";

const http = httpRouter();

auth.addHttpRoutes(http);

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isAuthorizedGateway(req: Request): boolean {
  const expected = process.env.WA_GATEWAY_SECRET?.trim();
  if (!expected) return true;
  return req.headers.get("x-wa-gateway-secret") === expected;
}

http.route({
  path: "/webhooks/whatsapp/status",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    if (!isAuthorizedGateway(req)) return json({ error: "Unauthorized" }, 401);
    const body = (await req.json()) as {
      channelId?: string;
      agentId?: string;
      status?: "disconnected" | "qr_ready" | "connected" | "error";
      phoneNumber?: string;
      displayName?: string;
      qrDataUrl?: string;
      lastError?: string;
    };
    if ((!body.channelId && !body.agentId) || !body.status) {
      return json({ error: "Missing fields" }, 400);
    }
    await ctx.runMutation(internal.channels.syncGatewayStatus, {
      ...(body.channelId ? { channelId: body.channelId as Id<"whatsappChannels"> } : {}),
      ...(body.agentId ? { agentId: body.agentId as Id<"agents"> } : {}),
      status: body.status,
      phoneNumber: body.phoneNumber,
      displayName: body.displayName,
      qrDataUrl: body.qrDataUrl,
      lastError: body.lastError,
    });
    return json({ ok: true });
  }),
});

http.route({
  path: "/webhooks/whatsapp/inbound",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    if (!isAuthorizedGateway(req)) return json({ error: "Unauthorized" }, 401);
    const body = (await req.json()) as {
      channelId?: string;
      agentId?: string;
      remoteJid?: string;
      senderPhone?: string;
      isGroup?: boolean;
      senderName?: string;
      text?: string;
    };
    if ((!body.channelId && !body.agentId) || !body.remoteJid || !body.text) {
      return json({ error: "Missing fields" }, 400);
    }
    const result = await ctx.runAction(internal.channels.handleInboundMessage, {
      ...(body.channelId ? { channelId: body.channelId as Id<"whatsappChannels"> } : {}),
      ...(body.agentId ? { agentId: body.agentId as Id<"agents"> } : {}),
      remoteJid: body.remoteJid,
      ...(body.senderPhone ? { senderPhone: body.senderPhone } : {}),
      isGroup: Boolean(body.isGroup),
      senderName: body.senderName,
      text: body.text,
    });
    return json(result);
  }),
});

http.route({
  path: "/webhooks/whatsapp/outbox",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    if (!isAuthorizedGateway(req)) return json({ error: "Unauthorized" }, 401);
    const url = new URL(req.url);
    const rawLimit = Number(url.searchParams.get("limit") ?? "10");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(25, Math.max(1, Math.round(rawLimit)))
      : 10;
    const items = await ctx.runQuery(
      internal.crm_automations.listPendingWhatsappOutbox,
      { limit },
    );
    return json({ items });
  }),
});

http.route({
  path: "/webhooks/whatsapp/outbox/ack",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    if (!isAuthorizedGateway(req)) return json({ error: "Unauthorized" }, 401);
    const body = (await req.json()) as {
      id?: string;
      ok?: boolean;
      error?: string;
    };
    if (!body.id || typeof body.id !== "string") {
      return json({ error: "Missing outbox id" }, 400);
    }
    await ctx.runMutation(internal.crm_automations.ackWhatsappOutbox, {
      outboxId: body.id as Id<"crmWhatsappOutbox">,
      ok: Boolean(body.ok),
      ...(typeof body.error === "string" ? { error: body.error } : {}),
    });
    return json({ ok: true });
  }),
});

http.route({
  path: "/webhooks/whatsapp/message-status",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    if (!isAuthorizedGateway(req)) return json({ error: "Unauthorized" }, 401);
    const body = (await req.json()) as {
      crmMessageId?: string;
      externalMessageId?: string;
      status?: "queued" | "sent" | "delivered" | "read" | "failed";
      error?: string;
    };
    if ((!body.crmMessageId && !body.externalMessageId) || !body.status) {
      return json({ error: "Missing fields" }, 400);
    }
    const result = await ctx.runMutation(
      internal.crm.updateMessageDeliveryStatus,
      {
        ...(body.crmMessageId
          ? { crmMessageId: body.crmMessageId as Id<"crmMessages"> }
          : {}),
        ...(body.externalMessageId
          ? { externalMessageId: body.externalMessageId }
          : {}),
        status: body.status,
        ...(typeof body.error === "string" ? { error: body.error } : {}),
      },
    );
    return json({ ok: true, ...result });
  }),
});

http.route({
  path: "/oauth/google/callback",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const error = url.searchParams.get("error");

    if (!state) {
      return new Response("Missing OAuth state.", { status: 400 });
    }
    const pending = await ctx.runMutation(internal.connections.consumeOAuthStateInternal, { state });
    if (!pending) {
      return new Response("OAuth session expired or invalid. Please try connecting again.", { status: 400 });
    }

    const redirectBase = pending.redirectAfter || "http://localhost:5173";
    const sep = redirectBase.includes("?") ? "&" : "?";

    if (error || !code) {
      return Response.redirect(`${redirectBase}${sep}oauthError=${encodeURIComponent(error || "cancelled")}`, 302);
    }

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return Response.redirect(`${redirectBase}${sep}oauthError=not_configured`, 302);
    }

    const siteUrl = (process.env.CONVEX_SITE_URL || "http://127.0.0.1:3211").replace(/\/$/, "");
    const callbackUrl = `${siteUrl}/oauth/google/callback`;

    const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callbackUrl,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenResp.ok) {
      return Response.redirect(`${redirectBase}${sep}oauthError=token_exchange_failed`, 302);
    }

    const tokens = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!tokens.access_token) {
      return Response.redirect(`${redirectBase}${sep}oauthError=missing_token`, 302);
    }

    let email = "Google Account";
    try {
      const userResp = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (userResp.ok) {
        const profile = (await userResp.json()) as { email?: string };
        if (profile.email) email = profile.email;
      }
    } catch {
      // Non-fatal; fallback label is fine.
    }

    await ctx.runMutation(internal.connections.upsertOAuthConnectionInternal, {
      workspaceId: pending.workspaceId,
      agentId: pending.agentId,
      userId: pending.userId,
      provider: "google",
      accountLabel: email,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
      scopes: tokens.scope,
    });

    return Response.redirect(`${redirectBase}${sep}connected=google`, 302);
  }),
});

async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha512Hex(payload: string): Promise<string> {
  const sig = await crypto.subtle.digest("SHA-512", new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

http.route({
  path: "/webhooks/saas/stripe",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const rawBody = await req.text();
    const webhookSecret = await ctx.runQuery(internal.saas.secrets.getResolvedSecret, {
      key: "PAYMENT_WEBHOOK_SECRET",
    });
    if (!webhookSecret) return json({ error: "Webhook secret not configured" }, 503);

    const sigHeader = req.headers.get("stripe-signature") ?? "";
    const parts = Object.fromEntries(sigHeader.split(",").map((p) => p.split("=")));
    if (!parts.t || !parts.v1) return json({ error: "Missing Stripe signature" }, 400);

    const expected = await hmacSha256Hex(webhookSecret, `${parts.t}.${rawBody}`);
    if (expected !== parts.v1) return json({ error: "Invalid signature" }, 401);

    const event = JSON.parse(rawBody) as {
      type?: string;
      data?: { object?: { metadata?: { orderId?: string }; payment_status?: string } };
    };
    const orderId = event.data?.object?.metadata?.orderId;
    if (!orderId) return json({ ok: true });

    if (event.type === "checkout.session.completed" && event.data?.object?.payment_status === "paid") {
      await ctx.runMutation(internal.saas.orders.fulfillGatewayOrder, {
        orderId: orderId as Id<"saasOrders">,
        outcome: "approved",
        reviewNote: "Paid via Stripe Checkout",
      });
    } else if (event.type === "checkout.session.expired") {
      await ctx.runMutation(internal.saas.orders.fulfillGatewayOrder, {
        orderId: orderId as Id<"saasOrders">,
        outcome: "rejected",
        reviewNote: "Stripe Checkout expired",
      });
    }
    return json({ ok: true });
  }),
});

http.route({
  path: "/webhooks/saas/midtrans",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const body = (await req.json()) as {
      order_id?: string;
      status_code?: string;
      gross_amount?: string;
      signature_key?: string;
      transaction_status?: string;
      payment_type?: string;
    };
    const serverKey = await ctx.runQuery(internal.saas.secrets.getResolvedSecret, {
      key: "PAYMENT_SECRET_KEY",
    });
    if (!serverKey) return json({ error: "Gateway key not configured" }, 503);
    if (!body.order_id || !body.status_code || !body.gross_amount || !body.signature_key) {
      return json({ error: "Missing fields" }, 400);
    }

    const expected = await sha512Hex(`${body.order_id}${body.status_code}${body.gross_amount}${serverKey}`);
    if (expected !== body.signature_key) return json({ error: "Invalid signature" }, 401);

    const status = body.transaction_status;
    if (status === "settlement" || status === "capture") {
      await ctx.runMutation(internal.saas.orders.fulfillGatewayOrder, {
        orderId: body.order_id as Id<"saasOrders">,
        outcome: "approved",
        reviewNote: `Paid via Midtrans (${body.payment_type ?? "online"})`,
      });
    } else if (status === "deny" || status === "cancel" || status === "expire") {
      await ctx.runMutation(internal.saas.orders.fulfillGatewayOrder, {
        orderId: body.order_id as Id<"saasOrders">,
        outcome: "rejected",
        reviewNote: `Midtrans ${status}`,
      });
    }
    return json({ ok: true });
  }),
});

export default http;
