import { ConvexError, v } from "convex/values";
import { internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireEditorRole, requireMember } from "./lib/auth";
import { COMPANY_CONTEXT_LIMITS } from "./lib/company_context";
import { cleanText } from "./lib/validation";
import { sopStatus, sopVisibility } from "./schema/sops";

export const SOP_LIMITS = { maxSops: 200, title: 120, department: 100, body: 20000 } as const;

const sopFields = {
  title: v.string(),
  department: v.optional(v.string()),
  status: sopStatus,
  visibility: v.optional(sopVisibility),
  body: v.string(),
};

function cleanFields(args: {
  title: string;
  department?: string;
  status: "draft" | "active";
  visibility?: "internal" | "external";
  body: string;
}) {
  const department = cleanText(args.department ?? "", "Department", { max: SOP_LIMITS.department });
  return {
    title: cleanText(args.title, "Title", { min: 1, max: SOP_LIMITS.title }),
    department: department || undefined,
    status: args.status,
    ...(args.visibility !== undefined ? { visibility: args.visibility } : {}),
    body: cleanText(args.body, "Procedure", { max: SOP_LIMITS.body }),
  };
}

async function requireSop(ctx: MutationCtx, id: Id<"sops">): Promise<Doc<"sops">> {
  const sop = await ctx.db.get("sops", id);
  if (!sop) throw new ConvexError({ code: "NOT_FOUND", message: "SOP not found" });
  await requireEditorRole(ctx, sop.workspaceId);
  return sop;
}

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("sops")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(SOP_LIMITS.maxSops);
  },
});

export const create = mutation({
  args: { workspaceId: v.id("workspaces"), ...sopFields },
  handler: async (ctx, args): Promise<Id<"sops">> => {
    await requireEditorRole(ctx, args.workspaceId);
    return await ctx.db.insert("sops", { workspaceId: args.workspaceId, ...cleanFields(args) });
  },
});

export const update = mutation({
  args: { id: v.id("sops"), ...sopFields },
  handler: async (ctx, args) => {
    await requireSop(ctx, args.id);
    await ctx.db.patch("sops", args.id, cleanFields(args));
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("sops") },
  handler: async (ctx, args) => {
    await requireSop(ctx, args.id);
    await ctx.db.delete("sops", args.id);
    return null;
  },
});

export const setVisibility = mutation({
  args: { id: v.id("sops"), visibility: sopVisibility },
  handler: async (ctx, args) => {
    await requireSop(ctx, args.id);
    await ctx.db.patch("sops", args.id, { visibility: args.visibility });
    return null;
  },
});

/** Reads active SOPs for a running agent; draft SOPs are never exposed. */
export const runLookup = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    query: v.string(),
    audience: v.optional(v.union(v.literal("internal"), v.literal("external"))),
  },
  handler: async (ctx, args): Promise<string> => {
    const rawQuery = args.query.trim().slice(0, 300).toLowerCase();
    if (!rawQuery) return "Provide a search query or SOP title.";

    const all = await ctx.db
      .query("sops")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(SOP_LIMITS.maxSops);
    const active = all.filter(
      (s) => s.status === "active" && (args.audience !== "external" || s.visibility === "external"),
    );
    if (active.length === 0) return "No active SOPs found for this company.";

    const tokens = rawQuery.split(/\s+/).filter((t) => t.length >= 2);
    const terms = tokens.length > 0 ? tokens : [rawQuery];

    const scored = active
      .map((sop) => {
        const title = sop.title.toLowerCase();
        const dept = (sop.department ?? "").toLowerCase();
        const body = sop.body.toLowerCase();
        let score = 0;
        for (const term of terms) {
          if (title.includes(term)) score += 3;
          if (dept.includes(term)) score += 2;
          if (body.includes(term)) score += 1;
        }
        return { sop, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);

    if (scored.length === 0) return "No matching active SOP found.";

    return scored
      .map(({ sop }) => {
        const dept = sop.department ? ` (${sop.department})` : "";
        const body = sop.body.trim().slice(0, COMPANY_CONTEXT_LIMITS.sopBodyMax) || "(No procedure steps recorded yet.)";
        return `### Active SOP: ${sop.title}${dept}\n${body}`;
      })
      .join("\n\n");
  },
});
