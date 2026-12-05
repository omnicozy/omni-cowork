import { ConvexError, v } from "convex/values";
import { action, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireMember } from "./lib/auth";
import { createResponse, MODEL_IDS, resolveOpenAiKey } from "./lib/gateway";

const MODEL = MODEL_IDS.lite;
const MAX_BODY = 20000;

export const assertAccess = internalQuery({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { workspaceId } = args;
    const workspace = await ctx.db.get("workspaces", workspaceId);
    await requireMember(ctx, workspaceId);
    return workspace?.name ?? "the company";
  },
});

/** Drafts an SOP from a title, department and optional notes. */
export const generate = action({
  args: {
    workspaceId: v.id("workspaces"),
    title: v.string(),
    department: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<string> => {
    const company: string = await ctx.runQuery(internal.sops_ai.assertAccess, {
      workspaceId: args.workspaceId,
    });
    const title = args.title.trim().slice(0, 120);
    if (!title) throw new ConvexError({ code: "BAD_REQUEST", message: "Enter a title first" });
    let text: string;
    try {
      const apiKey = await resolveOpenAiKey(ctx);
      text = (
        await createResponse({
          modelSpec: MODEL,
          apiKey,
          instructions:
            "Write a clear standard operating procedure in plain text with these headings: Purpose, Scope, Roles, Steps (numbered '1.' lines), Escalation, Review. Keep steps concrete and actionable. No markdown symbols other than '- ' bullets and numbered lines. Under 450 words.",
          input: `Company: ${company}\nProcedure: ${title}\nDepartment: ${args.department?.trim().slice(0, 100) || "(unspecified)"}\nNotes: ${args.notes?.trim().slice(0, 1500) || "(none)"}`,
        })
      ).trim();
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      console.error("SOP draft generation failed", error);
      throw new ConvexError({ code: "EXTERNAL_SERVICE_ERROR", message: "Could not draft the SOP right now" });
    }
    if (!text) {
      throw new ConvexError({ code: "EXTERNAL_SERVICE_ERROR", message: "The AI returned an empty draft" });
    }
    return text.slice(0, MAX_BODY);
  },
});
