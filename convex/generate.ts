import { ConvexError, v } from "convex/values";
import { action, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireAgentAccess } from "./lib/auth";
import { createResponse, MODEL_IDS, resolveOpenAiKey } from "./lib/gateway";

const MODEL = MODEL_IDS.lite;

export const getForGeneration = internalQuery({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    return {
      name: agent.name,
      description: agent.description,
      instructions: agent.instructions.slice(0, 4000),
    };
  },
});

/** Suggests starter prompts from the agent's brief using the OpenAI Responses API. */
export const starterPrompts = action({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args): Promise<string[]> => {
    const agent: { name: string; description: string; instructions: string } =
      await ctx.runQuery(internal.generate.getForGeneration, args);
    let content: string;
    try {
      const apiKey = await resolveOpenAiKey(ctx);
      content = await createResponse({
        modelSpec: MODEL,
        apiKey,
        instructions:
          "Write 4 short starter prompts (under 80 characters each) a user might send to this AI agent. Make them specific and actionable.",
        input: `Agent: ${agent.name}\nDescription: ${agent.description || "(none)"}\nInstructions: ${agent.instructions || "(none)"}`,
        jsonSchema: {
          name: "starter_prompts",
          schema: {
            type: "object",
            properties: {
              prompts: { type: "array", items: { type: "string" } },
            },
            required: ["prompts"],
            additionalProperties: false,
          },
        },
      });
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      console.error("Starter prompt generation failed", error);
      throw new ConvexError({
        code: "EXTERNAL_SERVICE_ERROR",
        message: "Could not generate prompts right now",
      });
    }
    const parsed: unknown = JSON.parse(content || "{}");
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("prompts" in parsed) ||
      !Array.isArray(parsed.prompts)
    ) {
      return [];
    }
    return parsed.prompts
      .filter((p): p is string => typeof p === "string")
      .map((p) => p.trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 4);
  },
});
