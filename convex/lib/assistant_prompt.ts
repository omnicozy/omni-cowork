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
  proposeValue: "propose_value",
  proposeAgent: "propose_agent",
  proposeAgentUpdate: "propose_agent_update",
  proposeAgentSkill: "propose_agent_skill",
  rememberUserPreference: "remember_user_preference",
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
      name: ASSISTANT_TOOL_NAMES.proposeSop,
      description:
        "Stage a draft Standard Operating Procedure (SOP) for the user to review and save.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Clear SOP title (max 120 chars)." },
          department: { type: "string", description: "Optional department name (max 100 chars)." },
          body: {
            type: "string",
            description:
              "Structured plain-text procedure with Purpose, Scope, Roles, numbered Steps, Escalation, and Review.",
          },
        },
        required: ["title", "body"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.proposeRule,
      description:
        "Stage a mandatory company-wide rule / guardrail for the user to review and save.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short rule title (max 100 chars)." },
          rule: { type: "string", description: "Clear instruction all AI agents must follow (max 1000 chars)." },
        },
        required: ["title", "rule"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.proposeValue,
      description:
        "Stage a company shared value for the user to review and save.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Value name (max 60 chars)." },
          description: { type: "string", description: "How team members and agents live this value (max 500 chars)." },
        },
        required: ["name", "description"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.proposeAgent,
      description:
        "Stage a new specialist AI agent draft for the user to review and hire.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Agent role name (max 60 chars)." },
          description: { type: "string", description: "One-line summary of the agent's job (max 500 chars)." },
          instructions: {
            type: "string",
            description: "Actionable markdown instructions for how this agent performs its work.",
          },
        },
        required: ["name", "description", "instructions"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.proposeAgentSkill,
      description:
        "Add, update, toggle, or remove a Skill in the open agent's Skills tab. Always use this (never propose_agent_update instructions) when creating or editing a Skill.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["add", "update", "toggle", "remove"],
            description: "Whether to add a new skill, update an existing skill, toggle it on/off, or remove it.",
          },
          targetName: {
            type: "string",
            description: "Existing skill name when updating, toggling, or removing a skill.",
          },
          name: {
            type: "string",
            description: `Skill name (max ${SKILL_LIMITS.name} chars).`,
          },
          description: {
            type: "string",
            description: `One-line summary of when the agent should use this skill (max ${SKILL_LIMITS.description} chars).`,
          },
          instructions: {
            type: "string",
            description: `Full repeatable method / steps for this skill (max ${SKILL_LIMITS.instructions} chars).`,
          },
          enabled: {
            type: "boolean",
            description: "Whether the skill is enabled (defaults to true).",
          },
        },
        required: ["action", "name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.proposeAgentUpdate,
      description:
        "Stage an update to one section of the currently open agent in the center pane (instructions, description, guardrail, personality, integrations, or settings/more). Call once per section being updated.",
      parameters: {
        type: "object",
        properties: {
          instructions: {
            type: "string",
            description: "Full updated markdown instructions for the Instructions tab (separate sections with blank lines).",
          },
          description: {
            type: "string",
            description: "Updated one-line role description (max 500 chars).",
          },
          guardrailName: {
            type: "string",
            description: "Title for a new role-specific guardrail in the Guardrails tab (max 80 chars).",
          },
          guardrailRule: {
            type: "string",
            description: "Rule text for the new role-specific guardrail in the Guardrails tab (max 500 chars).",
          },
          personality: {
            type: "object",
            description: "Updates for the Personality tab (tone sliders, cadence tags, memory, knowledge boundaries).",
            properties: {
              formality: { type: "number", description: "0 (casual) to 100 (formal)." },
              assertiveness: { type: "number", description: "0 (low) to 100 (high)." },
              empathy: { type: "number", description: "0 (analytical) to 100 (supportive)." },
              cadenceTags: {
                type: "array",
                items: { type: "string" },
                description: `Up to ${TRAIT_LIMITS.maxCadenceTags} cadence style tags.`,
              },
              memory: { type: "string", description: "What the agent should remember (max 2000 chars)." },
              knowledgeBoundaries: { type: "string", description: "Topics outside its scope (max 2000 chars)." },
            },
            additionalProperties: false,
          },
          integrations: {
            type: "array",
            items: { type: "string", enum: AVAILABLE_INTEGRATION_SLUGS },
            description: `Full list of enabled integration slugs for the Integrations tab. Available: ${AVAILABLE_INTEGRATION_SLUGS.join(", ")}.`,
          },
          settings: {
            type: "object",
            description: "Updates for the More tab (model, tags, starterPrompts, run limits, enabled status).",
            properties: {
              model: { type: "string", enum: ["lite", "pro"] },
              tags: { type: "array", items: { type: "string" } },
              starterPrompts: { type: "array", items: { type: "string" } },
              maxRunsPerDay: { type: "number" },
              maxStepsPerRun: { type: "number" },
              useWorkspaceDefaults: { type: "boolean" },
              enabled: { type: "boolean" },
            },
            additionalProperties: false,
          },
        },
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

  if (name === ASSISTANT_TOOL_NAMES.proposeValue) {
    const title = readStr(obj, "name", 60);
    const body = readStr(obj, "description", 500);
    if (!title || !body) return null;
    return { id, kind: "create_value", title, body, status: "pending" };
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
}: {
  workspaceName: string;
  cosName?: string;
  pageContext?: string;
  counts: {
    values: number;
    sops: number;
    rules: number;
    agents: number;
    team: number;
  };
  existingTitles: {
    values: string[];
    sops: string[];
    rules: string[];
    agents: string[];
  };
  userPreferences?: string[];
  activeAgent?: ActiveAgentPromptInfo;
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
        [
          "### Editing Rules for the Open Agent",
          "- ALWAYS match the user's intent and the currently open tab. If the user says 'on the open tab', 'here', or asks for a change without naming a tab, apply it to the currently open tab.",
          "- To add, update, toggle, or remove a Skill in the **Skills** tab, ALWAYS call `propose_agent_skill` (NEVER put skills into `instructions`).",
          "- To update **Instructions**, **Description**, **Personality**, **Integrations**, **Guardrails**, or **More/Settings**, call `propose_agent_update` with the matching parameter.",
          "- Every proposal shows a Before/After diff card in chat so the user can review and click **Apply to draft**.",
        ].join("\n"),
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  return [
    `You are ${cosName}, the user's built-in Chief of Staff and personal right-hand partner in GrowthAgents for "${workspaceName}".`,
    "Your job is to guide founders and non-technical builders smoothly and at their own pace in clear, warm, plain English—never coding jargon.",
    "## Workspace Setup Status",
    `- Company Shared Values: ${counts.values} (${listOrNone(existingTitles.values)})`,
    `- Standard Operating Procedures (SOPs): ${counts.sops} (${listOrNone(existingTitles.sops)})`,
    `- Company Rules & Guardrails: ${counts.rules} (${listOrNone(existingTitles.rules)})`,
    `- Specialist AI Agents: ${counts.agents} (${listOrNone(existingTitles.agents)})`,
    `- Human Team Members: ${counts.team}`,
    pageContext ? `## Current Page\nThe user is currently viewing: ${pageContext}.` : "",
    userPreferences.length > 0
      ? `## User's Personal Memory & Preferences (Follow These Always)\n${userPreferences.map((p) => `- ${p}`).join("\n")}`
      : "",
    activeAgentBlock,
    "## Progressive Onboarding Journey (Zero Pressure)",
    "Users do not need to finish everything in one go. Guide them smoothly through whichever step they pick:",
    "1. Hire & tweak your first specialist agent (pick a template or draft one together, then customize its instructions/tone).",
    `2. Learn how ${cosName} works everywhere (standby across the workspace, default host in Project Rooms, and default companion in the Chrome Side Panel — users can work solo with you or bring in specialists anytime).`,
    "3. Set up company info & knowledge (start easily from a pasted website URL, a company profile summary, or quick Q&A, then add Company Knowledge documents, Values, SOPs, and Rules).",
    "4. Try a Project Room & flexible canvas (Docs, Live Preview, internal Browser).",
    "5. Optional: Build out the Human Team & Organization Chart.",
    "6. Optional / Advanced: Knowledge Graph & Memory settings, plus Governance & Checks.",
    "## How to Help",
    "- Ask 1–2 focused questions at a time before drafting when key business details are missing.",
    "- Whenever the user shares a personal preference or asks you to remember how they like replies, IMMEDIATELY call `remember_user_preference` to save it right away.",
    "- Whenever you draft a concrete SOP, Company Rule, Company Value, new AI Agent, a Skill, or an update to the currently open agent, ALWAYS call the matching proposal tool (`propose_sop`, `propose_rule`, `propose_value`, `propose_agent`, `propose_agent_skill`, or `propose_agent_update`) so the user sees an interactive review card.",
    "- Never invent facts about the user's company that they didn't tell you, and never duplicate an item that already exists above.",
    "- Keep replies concise, structured, and easy to act on.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
