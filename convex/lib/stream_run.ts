import { streamChat, type ChatMessage, type GatewayTool, type ToolCall, type ToolCallDelta, type ToolDefinition } from "./gateway";
import { loadSkillToolDefinition, LOAD_SKILL_TOOL, runLoadSkill, type SkillBody } from "./skills";
import { WEB_READ_TOOL, WEB_TOOL_DEFINITIONS, WEB_TOOL_NAMES, runWebTool } from "./web_tools";

// Flush streamed text to the database at most this often to bound write volume.
export const FLUSH_INTERVAL_MS = 250;
// Caps tool round trips (skills, web) so a confused model cannot loop.
export const MAX_SKILL_ROUNDS = 4;

export type StreamState = {
  content: string;
  startedAt: number;
  firstTokenMs?: number;
  promptTokens?: number;
  completionTokens?: number;
};

export function newStreamState(): StreamState {
  return { content: "", startedAt: Date.now() };
}

/** Merges streamed tool-call fragments (split across chunks by index) into complete calls. */
function collectToolCalls(acc: ToolCall[], fragments: ToolCallDelta[]) {
  for (const f of fragments) {
    const call = (acc[f.index] ??= {
      id: "",
      type: "function",
      function: { name: "", arguments: "" },
    });
    if (f.id) call.id = f.id;
    if (f.function?.name) call.function.name += f.function.name;
    if (f.function?.arguments) call.function.arguments += f.function.arguments;
  }
}

/**
 * Streams a reply into `state`, calling `onFlush` at most every FLUSH_INTERVAL_MS.
 * Returns false when `onFlush` asked to stop (the user pressed stop), true when the model finished.
 * `holdBack` can delay flushes while the text so far should not be shown yet.
 * When `skills` are given, the model may call load_skill; results are fed back and streaming continues.
 */
export async function streamReply({
  state,
  model,
  messages,
  onFlush,
  holdBack,
  skills = [],
  webEnabled = false,
  knowledge,
  integrations,
  apiKey,
}: {
  state: StreamState;
  model: string;
  messages: ChatMessage[];
  onFlush: () => Promise<boolean>;
  holdBack?: (content: string) => boolean;
  skills?: SkillBody[];
  webEnabled?: boolean;
  /** Workspace knowledge tools. `run` is called with a tool name and its raw JSON arguments. */
  knowledge?: { definitions: ToolDefinition[]; run: (name: string, rawArguments: string) => Promise<string> };
  /** Workspace integration tools (Google, Growth CRM, Notion, Trello, GitHub). */
  integrations?: { definitions: ToolDefinition[]; run: (name: string, rawArguments: string) => Promise<string> };
  apiKey?: string;
}): Promise<boolean> {
  let lastFlush = 0;
  const toolList: GatewayTool[] = [
    ...(skills.length > 0 ? [loadSkillToolDefinition(skills)] : []),
    ...(webEnabled
      ? [
          { type: "web_search" as const },
          ...WEB_TOOL_DEFINITIONS.filter((d) => d.function.name === WEB_READ_TOOL),
        ]
      : []),
    ...(knowledge?.definitions ?? []),
    ...(integrations?.definitions ?? []),
  ];
  const knowledgeNames = new Set(knowledge?.definitions.map((d) => d.function.name) ?? []);
  const integrationNames = new Set(integrations?.definitions.map((d) => d.function.name) ?? []);
  const tools = toolList.length > 0 ? toolList : undefined;
  const conversation = [...messages];

  for (let round = 0; round <= MAX_SKILL_ROUNDS; round++) {
    const toolCalls: ToolCall[] = [];
    let roundText = "";
    // Withhold tools on the last round so the model must answer.
    const roundTools = round < MAX_SKILL_ROUNDS ? tools : undefined;
    for await (const chunk of streamChat(model, conversation, roundTools, apiKey)) {
      const delta = chunk.choices?.[0]?.delta?.content ?? "";
      const fragments = chunk.choices?.[0]?.delta?.tool_calls;
      if (fragments) collectToolCalls(toolCalls, fragments);
      if (delta) {
        state.firstTokenMs ??= Date.now() - state.startedAt;
        state.content += delta;
        roundText += delta;
      }
      if (chunk.usage) {
        state.promptTokens = (state.promptTokens ?? 0) + (chunk.usage.prompt_tokens ?? 0);
        state.completionTokens = (state.completionTokens ?? 0) + (chunk.usage.completion_tokens ?? 0);
      }
      const due = delta && Date.now() - lastFlush >= FLUSH_INTERVAL_MS;
      if (due && !holdBack?.(state.content)) {
        lastFlush = Date.now();
        if (!(await onFlush())) return false;
      }
    }

    const calls = toolCalls.filter(
      (c) =>
        c.id &&
        (c.function.name === LOAD_SKILL_TOOL ||
          (webEnabled && WEB_TOOL_NAMES.includes(c.function.name)) ||
          knowledgeNames.has(c.function.name) ||
          integrationNames.has(c.function.name)),
    );
    if (calls.length === 0 || !tools) return true;
    conversation.push({ role: "assistant", content: roundText, tool_calls: calls });
    for (const call of calls) {
      let result: string;
      if (call.function.name === LOAD_SKILL_TOOL) result = runLoadSkill(skills, call.function.arguments);
      else if (knowledge && knowledgeNames.has(call.function.name)) {
        try {
          result = await knowledge.run(call.function.name, call.function.arguments);
        } catch {
          result = "That tool failed. Answer without it.";
        }
      } else if (integrations && integrationNames.has(call.function.name)) {
        try {
          result = await integrations.run(call.function.name, call.function.arguments);
        } catch {
          result = "That integration tool failed. Answer without it.";
        }
      } else result = await runWebTool(call.function.name, call.function.arguments);
      conversation.push({ role: "tool", tool_call_id: call.id, content: result });
    }
  }
  return true;
}
