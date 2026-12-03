import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAdminRole, requireMember } from "./lib/auth";
import { isBlockedNetworkHost, validateAppRedirectUrl } from "./lib/validation";

export const CONNECTION_PROVIDERS = ["google", "growth_crm", "notion", "trello", "github"] as const;
export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];

const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/calendar.events",
].join(" ");

function validateProvider(provider: string): ConnectionProvider {
  if ((CONNECTION_PROVIDERS as readonly string[]).includes(provider)) {
    return provider as ConnectionProvider;
  }
  throw new ConvexError({ code: "BAD_REQUEST", message: `Unsupported connection provider: ${provider}` });
}

function cleanBaseUrl(raw: string | undefined): string | undefined {
  if (!raw?.trim()) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new ConvexError({ code: "BAD_REQUEST", message: "Enter a valid https:// URL." });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ConvexError({ code: "BAD_REQUEST", message: "Only http/https URLs are supported." });
  }
  if (isBlockedNetworkHost(parsed.hostname)) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "Local or private network URLs are not allowed.",
    });
  }
  return parsed.origin;
}

/** Lists workspace connections (and optional per-agent overrides) without ever exposing secrets. */
export const list = query({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const agent = args.agentId ? await ctx.db.get("agents", args.agentId) : null;
    const isProjectAgent = agent?.scope === "project";
    const rows = await ctx.db
      .query("workspaceConnections")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    return rows
      .filter((r) =>
        isProjectAgent
          ? r.agentId === args.agentId
          : !r.agentId || (args.agentId && r.agentId === args.agentId),
      )
      .map((r) => ({
        _id: r._id,
        provider: r.provider,
        agentId: r.agentId,
        status: r.status,
        accountLabel: r.accountLabel,
        baseUrl: r.baseUrl,
        updatedAt: r.updatedAt,
      }));
  },
});

async function findConnectionRow(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  provider: string,
  agentId: Id<"agents"> | undefined,
) {
  return await ctx.db
    .query("workspaceConnections")
    .withIndex("by_workspace_agent_provider", (q) =>
      q.eq("workspaceId", workspaceId).eq("agentId", agentId).eq("provider", provider),
    )
    .unique();
}

/** Saves or updates an API-key / token connection for a workspace or specific agent override. */
export const saveApiKeyConnection = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
    provider: v.string(),
    accountLabel: v.string(),
    baseUrl: v.optional(v.string()),
    accessToken: v.string(),
    secondarySecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireAdminRole(ctx, args.workspaceId);
    const provider = validateProvider(args.provider);
    if (provider === "google") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Use Connect Google for Google accounts." });
    }
    const token = args.accessToken.trim();
    if (!token || token.length < 6) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Enter a valid API key or token." });
    }
    const secondary = args.secondarySecret?.trim() || undefined;
    if (provider === "trello" && !secondary) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Trello requires both an API Key and an API Token." });
    }
    const baseUrl = cleanBaseUrl(args.baseUrl);
    if (provider === "growth_crm" && !baseUrl) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Growth CRM requires your CRM base URL (e.g. https://app.growthteam.id).",
      });
    }
    const label = args.accountLabel.trim().slice(0, 80) || provider;
    const now = Date.now();

    const existing = await findConnectionRow(ctx, args.workspaceId, provider, args.agentId);

    if (existing) {
      await ctx.db.patch("workspaceConnections", existing._id, {
        status: "connected",
        accountLabel: label,
        baseUrl,
        accessToken: token,
        secondarySecret: secondary,
        connectedBy: user._id,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("workspaceConnections", {
        workspaceId: args.workspaceId,
        agentId: args.agentId,
        provider,
        status: "connected",
        accountLabel: label,
        baseUrl,
        accessToken: token,
        secondarySecret: secondary,
        connectedBy: user._id,
        updatedAt: now,
      });
    }
    return { ok: true };
  },
});

/** Removes a workspace connection or an individual agent's override. */
export const disconnect = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
    provider: v.string(),
  },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    const provider = validateProvider(args.provider);
    const existing = await findConnectionRow(ctx, args.workspaceId, provider, args.agentId);
    if (existing) {
      await ctx.db.delete("workspaceConnections", existing._id);
    }
    return { ok: true };
  },
});

/** Generates a CSRF-protected Google OAuth consent URL for 1-click user login. */
export const createGoogleAuthUrl = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
    redirectAfter: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireAdminRole(ctx, args.workspaceId);
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      throw new ConvexError({
        code: "NOT_CONFIGURED",
        message:
          "Google OAuth is not configured on this server yet (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).",
      });
    }

    const state = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
    const safeRedirect = validateAppRedirectUrl(args.redirectAfter);

    await ctx.db.insert("oauthStates", {
      state,
      workspaceId: args.workspaceId,
      agentId: args.agentId,
      userId: user._id,
      provider: "google",
      redirectAfter: safeRedirect,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    const siteUrl = (process.env.CONVEX_SITE_URL || "http://127.0.0.1:3211").replace(/\/$/, "");
    const callbackUrl = `${siteUrl}/oauth/google/callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: "code",
      scope: GOOGLE_SCOPES,
      access_type: "offline",
      prompt: "consent",
      state,
    });

    return {
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    };
  },
});

/** Internal lookup for agent tool execution (server-side only). */
export const getAllForWorkspaceInternal = internalQuery({
  args: { workspaceId: v.id("workspaces"), agentId: v.optional(v.id("agents")) },
  handler: async (ctx, args) => {
    const agent = args.agentId ? await ctx.db.get("agents", args.agentId) : null;
    const isProjectAgent = agent?.scope === "project";
    const rows = await ctx.db
      .query("workspaceConnections")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    return isProjectAgent ? rows.filter((r) => r.agentId === args.agentId) : rows;
  },
});

export const consumeOAuthStateInternal = internalMutation({
  args: { state: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("oauthStates")
      .withIndex("by_state", (q) => q.eq("state", args.state))
      .unique();
    if (!row) return null;
    await ctx.db.delete("oauthStates", row._id);
    if (row.expiresAt < Date.now()) return null;
    return row;
  },
});

export const upsertOAuthConnectionInternal = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
    userId: v.id("users"),
    provider: v.string(),
    accountLabel: v.string(),
    accessToken: v.string(),
    refreshToken: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    scopes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await findConnectionRow(ctx, args.workspaceId, args.provider, args.agentId);
    const now = Date.now();
    if (existing) {
      await ctx.db.patch("workspaceConnections", existing._id, {
        status: "connected",
        accountLabel: args.accountLabel,
        accessToken: args.accessToken,
        refreshToken: args.refreshToken ?? existing.refreshToken,
        expiresAt: args.expiresAt,
        scopes: args.scopes,
        connectedBy: args.userId,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("workspaceConnections", {
        workspaceId: args.workspaceId,
        agentId: args.agentId,
        provider: args.provider,
        status: "connected",
        accountLabel: args.accountLabel,
        accessToken: args.accessToken,
        refreshToken: args.refreshToken,
        expiresAt: args.expiresAt,
        scopes: args.scopes,
        connectedBy: args.userId,
        updatedAt: now,
      });
    }
  },
});

export const updateAccessTokenInternal = internalMutation({
  args: {
    connectionId: v.id("workspaceConnections"),
    accessToken: v.string(),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch("workspaceConnections", args.connectionId, {
      accessToken: args.accessToken,
      expiresAt: args.expiresAt,
      status: "connected",
      updatedAt: Date.now(),
    });
  },
});
