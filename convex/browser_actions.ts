import { ConvexError, v } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, type ActionCtx } from "./_generated/server";

export type BrowserInteractiveElement = {
  index: number;
  tag: string;
  type?: string;
  label: string;
  href?: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type BrowserSnapshot = {
  ok: boolean;
  url: string;
  title: string;
  text: string;
  interactiveElements: BrowserInteractiveElement[];
  screenshotDataUrl?: string;
  viewport?: { width: number; height: number };
  error?: string;
};

function gatewayUrl(): string {
  return (process.env.BROWSER_GATEWAY_URL?.trim() || "http://127.0.0.1:3216").replace(/\/+$/, "");
}

function gatewayHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const secret = process.env.BROWSER_GATEWAY_SECRET?.trim();
  if (secret) headers["x-browser-gateway-secret"] = secret;
  return headers;
}

export async function callBrowserGateway(
  path: string,
  body: Record<string, unknown>,
): Promise<BrowserSnapshot> {
  let res: Response;
  try {
    res = await fetch(`${gatewayUrl()}${path}`, {
      method: "POST",
      headers: gatewayHeaders(),
      body: JSON.stringify(body),
    });
  } catch (err) {
    return {
      ok: false,
      url: String(body.url ?? ""),
      title: "",
      text: "",
      interactiveElements: [],
      error: `Browser Gateway unavailable (${err instanceof Error ? err.message : "offline"}). Start it with: pnpm browser:gateway`,
    };
  }
  const data = (await res.json().catch(() => null)) as BrowserSnapshot | null;
  if (!res.ok || !data) {
    return {
      ok: false,
      url: String(body.url ?? ""),
      title: "",
      text: "",
      interactiveElements: [],
      error: data?.error || `Browser Gateway returned HTTP ${res.status}`,
    };
  }
  return data;
}

async function assertRoomMember(ctx: ActionCtx, roomId: Id<"rooms">) {
  const user = await ctx.runQuery(api.users.getCurrentUser, {});
  if (!user) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in first" });
  const allowed = await ctx.runQuery(internal.projects.assertMemberForWeb, {
    roomId,
    userId: user._id,
  });
  if (!allowed) throw new ConvexError({ code: "FORBIDDEN", message: "Access denied" });
}

async function assertRoomEditor(ctx: ActionCtx, roomId: Id<"rooms">) {
  const user = await ctx.runQuery(api.users.getCurrentUser, {});
  if (!user) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in first" });
  const allowed = await ctx.runQuery(internal.projects.assertEditorForRoomAction, {
    roomId,
    userId: user._id,
  });
  if (!allowed) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Viewers have read-only access and cannot control the live browser",
    });
  }
}

export function browserSessionId(roomId: string, itemId?: string): string {
  return itemId ? `${roomId}:${itemId}` : `${roomId}:default`;
}

export const navigate = action({
  args: {
    roomId: v.id("rooms"),
    itemId: v.optional(v.string()),
    url: v.string(),
  },
  handler: async (ctx, args): Promise<BrowserSnapshot> => {
    await assertRoomEditor(ctx, args.roomId);
    return await callBrowserGateway("/session/navigate", {
      sessionId: browserSessionId(args.roomId, args.itemId),
      url: args.url,
    });
  },
});

export const getState = action({
  args: {
    roomId: v.id("rooms"),
    itemId: v.optional(v.string()),
    url: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<BrowserSnapshot> => {
    await assertRoomMember(ctx, args.roomId);
    return await callBrowserGateway("/session/state", {
      sessionId: browserSessionId(args.roomId, args.itemId),
      ...(args.url ? { url: args.url } : {}),
    });
  },
});

export const act = action({
  args: {
    roomId: v.id("rooms"),
    itemId: v.optional(v.string()),
    action: v.union(
      v.literal("click"),
      v.literal("type"),
      v.literal("press"),
      v.literal("scroll"),
      v.literal("back"),
      v.literal("forward"),
      v.literal("reload"),
    ),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    elementIndex: v.optional(v.number()),
    selector: v.optional(v.string()),
    text: v.optional(v.string()),
    submit: v.optional(v.boolean()),
    key: v.optional(v.string()),
    deltaY: v.optional(v.number()),
    direction: v.optional(v.union(v.literal("up"), v.literal("down"))),
  },
  handler: async (ctx, args): Promise<BrowserSnapshot> => {
    await assertRoomEditor(ctx, args.roomId);
    return await callBrowserGateway("/session/act", {
      sessionId: browserSessionId(args.roomId, args.itemId),
      action: args.action,
      x: args.x,
      y: args.y,
      elementIndex: args.elementIndex,
      selector: args.selector,
      text: args.text,
      submit: args.submit,
      key: args.key,
      deltaY: args.deltaY,
      direction: args.direction,
    });
  },
});

export function formatSnapshotForAgent(snap: BrowserSnapshot): string {
  if (!snap.ok) {
    return `Browser error: ${snap.error || "Unknown error"}`;
  }
  const elementsList = snap.interactiveElements
    .slice(0, 25)
    .map((el) => `[${el.index}] <${el.tag}${el.type ? ` type=${el.type}` : ""}> "${el.label}"${el.href ? ` (${el.href})` : ""}`)
    .join("\n");
  return [
    `URL: ${snap.url}`,
    `Title: ${snap.title}`,
    `Visible Text:\n${snap.text.slice(0, 5000) || "(empty)"}`,
    elementsList ? `Interactive Elements:\n${elementsList}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
