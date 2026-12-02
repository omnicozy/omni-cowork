import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireUser } from "../lib/auth";

export function parseEnvAdminEmails(): string[] {
  const raw = process.env.PLATFORM_ADMIN_EMAILS ?? "";
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export async function isPlatformAdminUser(ctx: QueryCtx, user: Doc<"users">): Promise<boolean> {
  const email = user.email?.trim().toLowerCase();
  if (!email) return false;
  if (parseEnvAdminEmails().includes(email)) return true;
  const row = await ctx.db
    .query("saasPlatformAdmins")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();
  return row !== null;
}

/** Strict server-side authorization gate for all /admin platform operations. */
export async function requirePlatformAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  const ok = await isPlatformAdminUser(ctx, user);
  if (!ok) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Platform Super Admin access required.",
    });
  }
  return user;
}

export async function logPlatformAudit(
  ctx: MutationCtx,
  entry: {
    actor: Doc<"users">;
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
  },
) {
  await ctx.db.insert("saasAuditLogs", {
    actorUserId: entry.actor._id,
    actorEmail: entry.actor.email ?? entry.actor.name ?? "admin",
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    summary: entry.summary,
    createdAt: new Date().toISOString(),
  });
}
