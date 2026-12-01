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
      agentId?: string;
      status?: "disconnected" | "qr_ready" | "connected" | "error";
      phoneNumber?: string;
      displayName?: string;
      qrDataUrl?: string;
      lastError?: string;
    };
    if (!body.agentId || !body.status) return json({ error: "Missing fields" }, 400);
    await ctx.runMutation(internal.channels.syncGatewayStatus, {
      agentId: body.agentId as Id<"agents">,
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
      agentId?: string;
      remoteJid?: string;
      isGroup?: boolean;
      senderName?: string;
      text?: string;
    };
    if (!body.agentId || !body.remoteJid || !body.text) {
      return json({ error: "Missing fields" }, 400);
    }
    const result = await ctx.runAction(internal.channels.handleInboundMessage, {
      agentId: body.agentId as Id<"agents">,
      remoteJid: body.remoteJid,
      isGroup: Boolean(body.isGroup),
      senderName: body.senderName,
      text: body.text,
    });
    return json(result);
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

export default http;
