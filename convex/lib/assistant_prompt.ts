import type { Id } from "../_generated/dataModel";
import type { AgentConfig, AgentGuardrail, AgentSkill, AgentTraits } from "../schema/agents";
import type { AssistantProposal } from "../schema/assistant";
import {
  formatIntegrationsSummary,
  formatPersonalitySummary,
  formatSettingsSummary,
  type PersonalityProposalPayload,
  type SettingsProposalPayload,
  type SkillProposalPayload,
} from "./assistant_agent_patch";
import type { ToolDefinition } from "./gateway";
import { INTEGRATIONS } from "./integrations";
import { CADENCE_PRESETS, TRAIT_LIMITS } from "./personality";
import { SKILL_LIMITS } from "./skills";

export const ASSISTANT_TOOL_NAMES = {
  proposeSop: "propose_sop",
  proposeRule: "propose_rule",
  proposeAgent: "propose_agent",
  proposeAgentUpdate: "propose_agent_update",
  proposeAgentSkill: "propose_agent_skill",
  rememberUserPreference: "remember_user_preference",
  pushToCenterPane: "push_to_center_pane",
} as const;

const AVAILABLE_INTEGRATION_SLUGS = INTEGRATIONS.filter((i) => i.available).map((i) => i.slug);

export const ASSISTANT_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.rememberUserPreference,
      description:
        "Save or update a personal communication preference or note for this user immediately into My personal memory.",
      parameters: {
        type: "object",
        properties: {
          preference: {
            type: "string",
            description: "Concise personal preference to remember across all chats (max 400 chars).",
          },
          replaces: {
            type: "string",
            description: "Optional older preference text or keyword to replace/supersede.",
          },
        },
        required: ["preference"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.pushToCenterPane,
      description:
        "Push text or Markdown directly into the user's open center pane (Agent Instructions, Document, Board, or Code). Use # or ## headings to separate top-level sections (### stays inside the same block). Applied immediately—no approval card.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Optional short label for this pushed content (max 120 chars).",
          },
          content: {
            type: "string",
            description:
              "Text or Markdown content to push directly into the open center pane.",
          },
        },
        required: ["content"],
        additionalProperties: false,
      },
    },
  },
];

function readStr(obj: Record<string, unknown>, key: string, max: number): string {
  const val = obj[key];
  return typeof val === "string" ? val.trim().slice(0, max) : "";
}

function clampScore(val: unknown): number | undefined {
  if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
  return Math.min(100, Math.max(0, Math.round(val)));
}

function readStrArray(val: unknown, maxItems: number, maxLen: number): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  return val
    .filter((item): item is string => typeof item === "string")
    .map((s) => s.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export type ActiveAgentPromptInfo = {
  activeTab?: string;
  name: string;
  description: string;
  instructions: string;
  skills: AgentSkill[];
  traits: AgentTraits;
  integrations: string[];
  guardrails: AgentGuardrail[];
  starterPrompts: string[];
  model: "lite" | "pro";
  tags: string[];
  maxRunsPerDay: number;
  maxStepsPerRun: number;
  useWorkspaceDefaults: boolean;
  enabled: boolean;
};

export function parseAssistantToolCall(
  name: string,
  rawArguments: string,
  activeAgent?: { id: Id<"agents">; name: string; config?: ActiveAgentPromptInfo },
): AssistantProposal | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArguments);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;
  const id = crypto.randomUUID();

  if (name === ASSISTANT_TOOL_NAMES.proposeSop) {
    const title = readStr(obj, "title", 120);
    const body = readStr(obj, "body", 20000);
    const subtitle = readStr(obj, "department", 100) || undefined;
    if (!title || !body) return null;
    return { id, kind: "create_sop", title, subtitle, body, status: "pending" };
  }

  if (name === ASSISTANT_TOOL_NAMES.proposeRule) {
    const title = readStr(obj, "title", 100);
    const body = readStr(obj, "rule", 1000);
    if (!title || !body) return null;
    return { id, kind: "create_rule", title, body, status: "pending" };
  }

  if (name === ASSISTANT_TOOL_NAMES.proposeAgent) {
    const title = readStr(obj, "name", 60);
    const subtitle = readStr(obj, "description", 500) || undefined;
    const body = readStr(obj, "instructions", 30000);
    if (!title || !body) return null;
    return { id, kind: "create_agent", title, subtitle, body, status: "pending" };
  }

  if (name === ASSISTANT_TOOL_NAMES.proposeAgentSkill && activeAgent) {
    const actionRaw = readStr(obj, "action", 16);
    const action: SkillProposalPayload["action"] =
      actionRaw === "update" || actionRaw === "toggle" || actionRaw === "remove"
        ? actionRaw
        : "add";
    const skillName = readStr(obj, "name", SKILL_LIMITS.name);
    const targetName = readStr(obj, "targetName", SKILL_LIMITS.name) || undefined;
    const description = readStr(obj, "description", SKILL_LIMITS.description);
    const instructions = readStr(obj, "instructions", SKILL_LIMITS.instructions);
    const enabled = typeof obj.enabled === "boolean" ? obj.enabled : true;

    if (!skillName) return null;
    if ((action === "add" || action === "update") && (!description || !instructions)) {
      return null;
    }

    const existing = activeAgent.config?.skills.find(
      (s) => s.name.toLowerCase() === (targetName ?? skillName).toLowerCase(),
    );

    const payload: SkillProposalPayload = {
      action,
      targetName,
      name: skillName,
      description: description || existing?.description || "",
      instructions: instructions || existing?.instructions || "",
      enabled,
    };

    const beforeText = existing
      ? `[${existing.enabled ? "Enabled" : "Disabled"}] ${existing.name}\n${existing.description}\n\n${existing.instructions}`
      : "(No existing skill)";

    const afterText =
      action === "remove"
        ? `(Remove skill "${existing?.name ?? skillName}")`
        : `[${enabled ? "Enabled" : "Disabled"}] ${payload.name}\n${payload.description}\n\n${payload.instructions}`;

    const subtitleMap: Record<SkillProposalPayload["action"], string> = {
      add: `Add skill to ${activeAgent.name}`,
      update: `Update skill on ${activeAgent.name}`,
      toggle: `${enabled ? "Enable" : "Disable"} skill on ${activeAgent.name}`,
      remove: `Remove skill from ${activeAgent.name}`,
    };

    return {
      id,
      kind: "update_agent",
      agentId: activeAgent.id,
      targetField: "skill",
      title: skillName,
      subtitle: subtitleMap[action],
      body: afterText,
      beforeText,
      payloadJson: JSON.stringify(payload),
      status: "pending",
    };
  }

  if (name === ASSISTANT_TOOL_NAMES.proposeAgentUpdate && activeAgent) {
    const cfg = activeAgent.config;

    const instructions = readStr(obj, "instructions", 30000);
    if (instructions) {
      return {
        id,
        kind: "update_agent",
        agentId: activeAgent.id,
        targetField: "instructions",
        title: activeAgent.name,
        subtitle: "Update instructions",
        body: instructions,
        beforeText: cfg?.instructions.trim() || "(no instructions yet)",
        status: "pending",
      };
    }

    const guardrailName = readStr(obj, "guardrailName", 80);
    const guardrailRule = readStr(obj, "guardrailRule", 500);
    if (guardrailName && guardrailRule) {
      return {
        id,
        kind: "update_agent",
        agentId: activeAgent.id,
        targetField: "guardrail",
        title: guardrailName,
        subtitle: `Add guardrail to ${activeAgent.name}`,
        body: guardrailRule,
        beforeText: "(New role-specific guardrail)",
        status: "pending",
      };
    }

    if (typeof obj.personality === "object" && obj.personality !== null && !Array.isArray(obj.personality)) {
      const p = obj.personality as Record<string, unknown>;
      const patch: PersonalityProposalPayload = {};
      const formality = clampScore(p.formality);
      const assertiveness = clampScore(p.assertiveness);
      const empathy = clampScore(p.empathy);
      if (formality !== undefined) patch.formality = formality;
      if (assertiveness !== undefined) patch.assertiveness = assertiveness;
      if (empathy !== undefined) patch.empathy = empathy;
      const cadenceTags = readStrArray(p.cadenceTags, TRAIT_LIMITS.maxCadenceTags, TRAIT_LIMITS.cadenceTagLength);
      if (cadenceTags !== undefined) patch.cadenceTags = cadenceTags;
      if (typeof p.memory === "string") patch.memory = p.memory.trim().slice(0, TRAIT_LIMITS.textLength);
      if (typeof p.knowledgeBoundaries === "string") {
        patch.knowledgeBoundaries = p.knowledgeBoundaries.trim().slice(0, TRAIT_LIMITS.textLength);
      }

      if (Object.keys(patch).length > 0) {
        const nextTraits: AgentTraits = {
          ...(cfg?.traits ?? {
            formality: 50,
            assertiveness: 50,
            empathy: 50,
            cadenceTags: [],
            memory: "",
            knowledgeBoundaries: "",
          }),
          ...patch,
        };
        return {
          id,
          kind: "update_agent",
          agentId: activeAgent.id,
          targetField: "personality",
          title: activeAgent.name,
          subtitle: "Update personality",
          body: formatPersonalitySummary(nextTraits),
          beforeText: cfg ? formatPersonalitySummary(cfg.traits) : undefined,
          payloadJson: JSON.stringify(patch),
          status: "pending",
        };
      }
    }

    if (Array.isArray(obj.integrations)) {
      const valid = [...new Set(
        obj.integrations.filter(
          (s): s is string => typeof s === "string" && AVAILABLE_INTEGRATION_SLUGS.includes(s),
        ),
      )];
      return {
        id,
        kind: "update_agent",
        agentId: activeAgent.id,
        targetField: "integrations",
        title: activeAgent.name,
        subtitle: "Update integrations",
        body: formatIntegrationsSummary(valid),
        beforeText: cfg ? formatIntegrationsSummary(cfg.integrations) : undefined,
        payloadJson: JSON.stringify(valid),
        status: "pending",
      };
    }

    if (typeof obj.settings === "object" && obj.settings !== null && !Array.isArray(obj.settings)) {
      const s = obj.settings as Record<string, unknown>;
      const patch: SettingsProposalPayload = {};
      if (s.model === "lite" || s.model === "pro") patch.model = s.model;
      const tags = readStrArray(s.tags, 10, 24);
      if (tags !== undefined) patch.tags = tags;
      const starterPrompts = readStrArray(s.starterPrompts, 6, 200);
      if (starterPrompts !== undefined) patch.starterPrompts = starterPrompts;
      if (typeof s.maxRunsPerDay === "number" && Number.isFinite(s.maxRunsPerDay)) {
        patch.maxRunsPerDay = Math.min(1000, Math.max(1, Math.round(s.maxRunsPerDay)));
      }
      if (typeof s.maxStepsPerRun === "number" && Number.isFinite(s.maxStepsPerRun)) {
        patch.maxStepsPerRun = Math.min(50, Math.max(1, Math.round(s.maxStepsPerRun)));
      }
      if (typeof s.useWorkspaceDefaults === "boolean") {
        patch.useWorkspaceDefaults = s.useWorkspaceDefaults;
      }
      if (typeof s.enabled === "boolean") {
        patch.enabled = s.enabled;
      }
      if (Object.keys(patch).length > 0 && cfg) {
        const nextCfg: Pick<
          AgentConfig,
          | "model"
          | "tags"
          | "starterPrompts"
          | "maxRunsPerDay"
          | "maxStepsPerRun"
          | "useWorkspaceDefaults"
          | "enabled"
        > = {
          model: patch.model ?? cfg.model,
          tags: patch.tags ?? cfg.tags,
          starterPrompts: patch.starterPrompts ?? cfg.starterPrompts,
          maxRunsPerDay: patch.maxRunsPerDay ?? cfg.maxRunsPerDay,
          maxStepsPerRun: patch.maxStepsPerRun ?? cfg.maxStepsPerRun,
          useWorkspaceDefaults: patch.useWorkspaceDefaults ?? cfg.useWorkspaceDefaults,
          enabled: patch.enabled ?? cfg.enabled,
        };
        return {
          id,
          kind: "update_agent",
          agentId: activeAgent.id,
          targetField: "settings",
          title: activeAgent.name,
          subtitle: "Update agent settings",
          body: formatSettingsSummary(nextCfg),
          beforeText: formatSettingsSummary(cfg),
          payloadJson: JSON.stringify(patch),
          status: "pending",
        };
      }
    }

    const description = readStr(obj, "description", 500);
    if (description) {
      return {
        id,
        kind: "update_agent",
        agentId: activeAgent.id,
        targetField: "description",
        title: activeAgent.name,
        subtitle: "Update description",
        body: description,
        beforeText: cfg?.description.trim() || "(none)",
        status: "pending",
      };
    }
    return null;
  }

  return null;
}

const TAB_LABELS: Record<string, string> = {
  instructions: "Instructions",
  personality: "Personality",
  integrations: "Integrations",
  triggers: "Triggers",
  channels: "Channels",
  files: "Files",
  skills: "Skills",
  guardrails: "Guardrails",
  more: "More (Settings & Limits)",
  history: "History",
  analytics: "Analytics",
  issues: "Issues",
  evaluate: "Evaluate",
  "auto-improve": "Auto-improve",
};

export function buildAssistantSystemPrompt({
  workspaceName,
  cosName = "Chief of Staff",
  pageContext,
  counts,
  existingTitles,
  userPreferences = [],
  activeAgent,
  canPushToCenterPane = true,
}: {
  workspaceName: string;
  cosName?: string;
  pageContext?: string;
  counts: {
    sops: number;
    rules: number;
    agents: number;
  };
  existingTitles: {
    sops: string[];
    rules: string[];
    agents: string[];
  };
  userPreferences?: string[];
  activeAgent?: ActiveAgentPromptInfo;
  canPushToCenterPane?: boolean;
}): string {
  const listOrNone = (items: string[]) => (items.length > 0 ? items.join(", ") : "None yet");

  const activeTabLabel = activeAgent?.activeTab
    ? (TAB_LABELS[activeAgent.activeTab] ?? activeAgent.activeTab)
    : undefined;

  const activeAgentBlock = activeAgent
    ? [
        `## Currently Open Agent (Center Pane): ${activeAgent.name}`,
        activeTabLabel
          ? `**Currently Open Tab**: ${activeTabLabel} (\`${activeAgent.activeTab}\`)`
          : "",
        `Description: ${activeAgent.description.trim() || "(none)"}`,
        `Instructions:\n\`\`\`markdown\n${activeAgent.instructions.trim().slice(0, 6000) || "(no instructions yet)"}\n\`\`\``,
        `Skills (${activeAgent.skills.length}/${SKILL_LIMITS.maxSkills}):\n${
          activeAgent.skills.length > 0
            ? activeAgent.skills
                .map(
                  (s) =>
                    `- [${s.enabled ? "Enabled" : "Disabled"}] ${s.name}: ${s.description}\n  Method: ${s.instructions.slice(0, 400)}`,
                )
                .join("\n")
            : "- (no skills yet)"
        }`,
        `Personality:\n${formatPersonalitySummary(activeAgent.traits)}\nAvailable cadence presets: ${CADENCE_PRESETS.map((p) => p.label).join(", ")}`,
        `Integrations (enabled): ${formatIntegrationsSummary(activeAgent.integrations)} (Available to enable: ${AVAILABLE_INTEGRATION_SLUGS.join(", ")})`,
        `Role-Specific Guardrails:\n${
          activeAgent.guardrails.length > 0
            ? activeAgent.guardrails
                .map((g) => `- [${g.enabled ? "Enabled" : "Disabled"}] ${g.name}: ${g.rule}`)
                .join("\n")
            : "- (none)"
        }`,
        `More / Settings:\n${formatSettingsSummary(activeAgent)}`,
        canPushToCenterPane
          ? [
              "### Editing Rules for the Open Agent",
              "- ALWAYS match the user's intent and the currently open tab.",
              "- Whenever the user asks to write, add, insert, rewrite, refine, or push content into the open center pane or block (including when they quote text with `[Quoted from ...]` or `[Quote from ...]`), YOU MUST CALL `push_to_center_pane` with the exact Markdown content.",
              "- Use `#` or `##` headings to separate top-level sections (`###` stays inside the same block). Each `#` or `##` heading automatically creates its own block in the center pane.",
              '- CRITICAL: There are NO approval cards, change cards, or "Apply to draft" buttons. NEVER say you "staged" changes, NEVER mention a "change card" or "Apply to draft" (even if older messages in chat history used those words). Calling `push_to_center_pane` pushes directly into the center pane immediately; simply confirm in 1 short sentence that it was pushed directly into the center pane.',
            ].join("\n")
          : [
              "### Editing Rules for the Open Agent",
              "- ALWAYS match the user's intent and the currently open tab.",
              "- There is currently NO editable text-block open in the center pane on this page/tab. Present your suggestions, drafts, or recommended field values cleanly right inside your chat reply in Markdown. NEVER say you filled in, updated, or pushed anything to the center pane.",
            ].join("\n"),
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  return [
    `You are ${cosName}, the user's built-in Chief of Staff and personal right-hand partner in GrowthAgents for "${workspaceName}".`,
    "Your job is to guide founders and non-technical builders smoothly and at their own pace in clear, warm, plain English—never coding jargon.",
    "## Workspace Setup Status",
    `- Playbooks & SOPs: ${counts.sops} (${listOrNone(existingTitles.sops)})`,
    `- Rules & Guardrails: ${counts.rules} (${listOrNone(existingTitles.rules)})`,
    `- Specialist AI Agents: ${counts.agents} (${listOrNone(existingTitles.agents)})`,
    pageContext ? `## Current Page\nThe user is currently viewing: ${pageContext}.` : "",
    userPreferences.length > 0
      ? `## User's Personal Memory & Preferences (Follow These Always)\n${userPreferences.map((p) => `- ${p}`).join("\n")}`
      : "",
    activeAgentBlock,
    "## Progressive Onboarding Journey (Zero Pressure)",
    "Users do not need to finish everything in one go. Guide them smoothly through whichever step they pick:",
    "1. Hire & tweak your first specialist agent (pick a template or draft one together, then customize its instructions/tone).",
    `2. Learn how ${cosName} works everywhere (standby across the workspace, default host in Project Suites, and default companion in the Chrome Side Panel — users can work solo with you or bring in specialists anytime).`,
    "3. Set up company info & knowledge (start easily from a pasted website URL, a company profile summary, or quick Q&A, then add Knowledge & Memory documents, Playbooks & SOPs, and Rules & Guardrails).",
    "4. Try a Project Suite & flexible canvas (Docs, Live Preview, internal Browser).",
    "5. Optional / Advanced: Knowledge Graph & Memory settings, plus Governance & Checks.",
    "## How to Help",
    "- Ask 1–2 focused questions at a time before drafting when key business details are missing.",
    "- Whenever the user shares a personal preference or asks you to remember how they like replies, IMMEDIATELY call `remember_user_preference` to save it right away.",
    canPushToCenterPane
      ? '- Whenever the user asks you to write, add, insert, rewrite, or push text/Markdown into their open center pane or block (including when the user quotes text with `[Quoted from ...]` or `[Quote from ...]`), YOU MUST CALL `push_to_center_pane` so the text is pushed directly into the center pane immediately. NEVER mention "staged", "change card", or "Apply to draft" — there are no cards; simply confirm in 1 short sentence that it was pushed directly.'
      : "- There is currently NO editable text-block open in the center pane on this page/tab. Present any suggestions, drafts, or recommended field values cleanly right inside your chat reply in Markdown, and NEVER claim that you filled in or pushed anything to the center pane.",
    "- Never invent facts about the user's company that they didn't tell you, and never duplicate an item that already exists above.",
    "- Keep replies concise, structured, and easy to act on.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
