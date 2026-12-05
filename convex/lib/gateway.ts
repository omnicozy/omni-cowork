import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import type { AgentConfig } from "../schema/agents";

export const GATEWAY_URL = "https://api.openai.com/v1/responses";

export type ReasoningEffort = "none" | "low" | "medium" | "high";

export const MODEL_IDS = {
  lite: "gpt-6-luna",
  pro: "gpt-6-luna (pro)",
} as const satisfies Record<AgentConfig["model"], string>;

/** Resolves a stored model label into the OpenAI model ID and GPT-6 Luna reasoning effort. */
export function resolveModelConfig(spec: string): {
  model: string;
  reasoningEffort: ReasoningEffort;
} {
  if (spec === MODEL_IDS.pro || spec === "pro" || spec.includes("pro")) {
    return { model: "gpt-6-luna", reasoningEffort: "medium" };
  }
  return { model: "gpt-6-luna", reasoningEffort: "low" };
}

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string; imageDataUrl?: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ToolDefinition = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type GatewayTool = ToolDefinition | { type: "web_search" };

export type ToolCallDelta = {
  index: number;
  id?: string;
  function?: { name?: string; arguments?: string };
};

export type StreamChunk = {
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: ToolCallDelta[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
};

type ResponsesContentPart =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string };

type ResponsesInputItem =
  | { role: "user"; content: string | ResponsesContentPart[] }
  | { role: "assistant"; content: string }
  | { type: "function_call"; call_id: string; name: string; arguments: string }
  | { type: "function_call_output"; call_id: string; output: string };

type ResponsesApiEvent = {
  type?: string;
  delta?: string;
  output_index?: number;
  item?: {
    type?: string;
    call_id?: string;
    name?: string;
    arguments?: string;
  };
  response?: {
    usage?: { input_tokens?: number; output_tokens?: number } | null;
    error?: { message?: string } | null;
  };
  error?: { message?: string } | null;
  message?: string;
};

type ResponsesApiOutput = {
  output_text?: string;
  output?: {
    type?: string;
    content?: { type?: string; text?: string }[];
  }[];
};

export function requireApiKey(overrideKey?: string | null): string {
  const apiKey = overrideKey?.trim() || process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new ConvexError({
      code: "EXTERNAL_SERVICE_ERROR",
      message:
        "AI is not configured for this app (missing OPENAI_API_KEY — set it in /admin -> Platform Config or server env)",
    });
  }
  return apiKey;
}

/** Translates raw AI provider/network errors into clear user-facing messages. */
export function formatAiRunError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/api key|not configured|401|unauthorized/i.test(raw)) {
    return "No AI provider API key is configured yet, so the model could not respond. Add an OpenAI or OpenRouter key in Platform Config or environment settings.";
  }
  if (/tcp connect|os error 10013|error sending request|econnrefused|enotfound|etimedout|network/i.test(raw)) {
    return "Could not reach the AI provider because outbound network access was blocked or unavailable. If running locally, start Convex in a standard terminal with internet access.";
  }
  return "The model could not respond. Please try again.";
}

/** Resolves OPENAI_API_KEY from server env first, then falls back to /admin Platform Vault. */
export async function resolveOpenAiKey(ctx: {
  runQuery: ActionCtx["runQuery"];
}): Promise<string | undefined> {
  const envKey = process.env.OPENAI_API_KEY?.trim();
  if (envKey) return envKey;
  const vaultKey = await ctx.runQuery(internal.saas.secrets.getResolvedSecret, {
    key: "OPENAI_API_KEY",
  });
  return vaultKey?.trim() || undefined;
}

function buildResponsesInput(messages: ChatMessage[]): {
  instructions?: string;
  input: ResponsesInputItem[];
} {
  const systemParts: string[] = [];
  const input: ResponsesInputItem[] = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.content.trim()) systemParts.push(msg.content);
      continue;
    }
    if (msg.role === "user") {
      if (msg.imageDataUrl) {
        input.push({
          role: "user",
          content: [
            { type: "input_text", text: msg.content },
            { type: "input_image", image_url: msg.imageDataUrl },
          ],
        });
      } else {
        input.push({ role: "user", content: msg.content });
      }
      continue;
    }
    if (msg.role === "assistant") {
      if (msg.content) {
        input.push({ role: "assistant", content: msg.content });
      }
      if (msg.tool_calls) {
        for (const call of msg.tool_calls) {
          input.push({
            type: "function_call",
            call_id: call.id,
            name: call.function.name,
            arguments: call.function.arguments,
          });
        }
      }
      continue;
    }
    if (msg.role === "tool") {
      input.push({
        type: "function_call_output",
        call_id: msg.tool_call_id,
        output: msg.content,
      });
    }
  }

  return {
    instructions: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    input,
  };
}

/** Extracts plain text from an OpenAI Responses API JSON payload. */
export function extractResponseText(data: ResponsesApiOutput): string {
  if (typeof data.output_text === "string" && data.output_text.length > 0) {
    return data.output_text;
  }
  const parts: string[] = [];
  for (const item of data.output ?? []) {
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part.type === "output_text" && typeof part.text === "string") {
        parts.push(part.text);
      }
    }
  }
  return parts.join("");
}

/** Runs a single non-streaming OpenAI Responses API request (plain text or strict JSON schema). */
export async function createResponse({
  modelSpec,
  instructions,
  input,
  maxOutputTokens = 2000,
  jsonSchema,
  apiKey,
}: {
  modelSpec: string;
  instructions: string;
  input: string | ChatMessage[];
  maxOutputTokens?: number;
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  apiKey?: string;
}): Promise<string> {
  const { model, reasoningEffort } = resolveModelConfig(modelSpec);
  const formattedInput = Array.isArray(input) ? buildResponsesInput(input).input : input;
  const response = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${requireApiKey(apiKey)}`,
    },
    body: JSON.stringify({
      model,
      instructions,
      input: formattedInput,
      reasoning: { effort: reasoningEffort },
      max_output_tokens: maxOutputTokens,
      ...(jsonSchema
        ? {
            text: {
              format: {
                type: "json_schema",
                name: jsonSchema.name,
                strict: true,
                schema: jsonSchema.schema,
              },
            },
          }
        : {}),
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`OpenAI Responses API responded with ${response.status}: ${detail.slice(0, 300)}`);
  }
  const data = (await response.json()) as ResponsesApiOutput;
  return extractResponseText(data);
}

/** Parses complete server-sent-event lines from the Responses API stream. */
export function parseSseEvents(buffer: string): { events: ResponsesApiEvent[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: ResponsesApiEvent[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      events.push(JSON.parse(data) as ResponsesApiEvent);
    } catch {
      // Skip malformed keep-alive or partial frames rather than failing the run.
    }
  }
  return { events, rest };
}

/** Streams a reply from OpenAI's Responses API using plain fetch (no SDK). */
export async function* streamChat(
  modelSpec: string,
  messages: ChatMessage[],
  tools?: GatewayTool[],
  apiKey?: string,
): AsyncGenerator<StreamChunk> {
  const { model, reasoningEffort } = resolveModelConfig(modelSpec);
  const { instructions, input } = buildResponsesInput(messages);
  const flatTools =
    tools && tools.length > 0
      ? tools.map((t) =>
          t.type === "web_search"
            ? { type: "web_search" as const }
            : {
                type: "function" as const,
                name: t.function.name,
                description: t.function.description,
                parameters: t.function.parameters,
              },
        )
      : undefined;

  const response = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${requireApiKey(apiKey)}`,
    },
    body: JSON.stringify({
      model,
      ...(instructions ? { instructions } : {}),
      input,
      ...(flatTools ? { tools: flatTools } : {}),
      reasoning: { effort: reasoningEffort },
      max_output_tokens: 8000,
      stream: true,
    }),
  });

  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    throw new Error(`OpenAI Responses API responded with ${response.status}: ${detail.slice(0, 300)}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const outputToToolIndex = new Map<number, number>();
  let nextToolIndex = 0;

  const mapEvent = (event: ResponsesApiEvent): StreamChunk | null => {
    switch (event.type) {
      case "response.output_text.delta": {
        if (!event.delta) return null;
        return { choices: [{ delta: { content: event.delta } }] };
      }
      case "response.output_item.added": {
        if (event.item?.type !== "function_call" || event.output_index === undefined) return null;
        const toolIndex = nextToolIndex++;
        outputToToolIndex.set(event.output_index, toolIndex);
        return {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: toolIndex,
                    id: event.item.call_id ?? "",
                    function: {
                      name: event.item.name ?? "",
                      arguments: event.item.arguments ?? "",
                    },
                  },
                ],
              },
            },
          ],
        };
      }
      case "response.function_call_arguments.delta": {
        if (!event.delta || event.output_index === undefined) return null;
        const toolIndex = outputToToolIndex.get(event.output_index);
        if (toolIndex === undefined) return null;
        return {
          choices: [
            {
              delta: {
                tool_calls: [{ index: toolIndex, function: { arguments: event.delta } }],
              },
            },
          ],
        };
      }
      case "response.completed": {
        const usage = event.response?.usage;
        if (!usage) return null;
        return {
          usage: {
            prompt_tokens: usage.input_tokens ?? 0,
            completion_tokens: usage.output_tokens ?? 0,
          },
        };
      }
      case "response.failed":
      case "error": {
        const msg = event.response?.error?.message ?? event.error?.message ?? event.message ?? "Unknown stream error";
        throw new Error(`OpenAI Responses API stream failed: ${msg}`);
      }
      default:
        return null;
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSseEvents(buffer);
    buffer = rest;
    for (const event of events) {
      const chunk = mapEvent(event);
      if (chunk) yield chunk;
    }
  }
  const { events } = parseSseEvents(`${buffer}\n`);
  for (const event of events) {
    const chunk = mapEvent(event);
    if (chunk) yield chunk;
  }
}
