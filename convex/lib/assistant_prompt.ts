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
  editActiveBuild: "edit_active_build",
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
        "Push text or Markdown directly into the currently active text/canvas target in the middle pane (only when one is actually open). Use # or ## headings to separate top-level sections. Applied immediately.",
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
              "Text or Markdown content to push directly into the currently active center pane.",
          },
        },
        required: ["content"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.editActiveBuild,
      description:
        "Directly update the active Build tab's live draft controls (e.g. Personality sliders, Cadence tags, Custom memory, Knowledge boundaries) WITHOUT saving, publishing, or pushing to client. Only pass the fields you are changing; unrelated fields are preserved.",
      parameters: {
        type: "object",
        properties: {
          formality: { type: "number", description: "0-100 (Tone -> Formality)" },
          assertiveness: { type: "number", description: "0-100 (Tone -> Assertiveness)" },
          empathy: { type: "number", description: "0-100 (Tone -> Empathy)" },
          addCadenceTags: {
            type: "array",
            description: "Cadence habit tags to enable/add without removing existing ones.",
            items: { type: "string" },
          },
          removeCadenceTags: {
            type: "array",
            description: "Cadence habit tags to disable/remove.",
            items: { type: "string" },
          },
          cadenceTags: {
            type: "array",
            description: "Full replacement list of cadence tags (use only when replacing all).",
            items: { type: "string" },
          },
          memory: { type: "string", description: "Custom memory text." },
          knowledgeBoundaries: { type: "string", description: "Knowledge boundaries text." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: ASSISTANT_TOOL_NAMES.proposeAgent,
      description:
        "Create a complete, pre-built OMNI-AGENT blueprint for the user to review and launch in 1 click. Pre-fill instructions, skills, personality, guardrails, starterPrompts, and tags whenever the user asks to build or create a new agent.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Clear role/name for the agent (max 60 chars)." },
          description: { type: "string", description: "1–2 sentence summary of what the agent handles (max 500 chars)." },
          instructions: {
            type: "string",
            description: "Structured Markdown instructions with # or ## sections (Role, Workflow, Tone, Escalation).",
          },
          skills: {
            type: "array",
            description: "2–4 specialized skills pre-built for this agent.",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                description: { type: "string" },
                instructions: { type: "string" },
              },
              required: ["name", "description", "instructions"],
              additionalProperties: false,
            },
          },
          personality: {
            type: "object",
            properties: {
              formality: { type: "number", description: "0-100" },
              assertiveness: { type: "number", description: "0-100" },
              empathy: { type: "number", description: "0-100" },
              cadenceTags: { type: "array", items: { type: "string" } },
              knowledgeBoundaries: { type: "string" },
            },
            additionalProperties: false,
          },
          guardrails: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                rule: { type: "string" },
              },
              required: ["name", "rule"],
              additionalProperties: false,
            },
          },
          starterPrompts: {
            type: "array",
            description: "3–4 realistic sample prompts users can click to test this agent.",
            items: { type: "string" },
          },
          tags: {
            type: "array",
            items: { type: "string" },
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
        "Add, update, toggle, or remove a specialized Skill on the currently open agent.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["add", "update", "toggle", "remove"] },
          name: { type: "string" },
          targetName: { type: "string" },
          description: { type: "string" },
          instructions: { type: "string" },
          enabled: { type: "boolean" },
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
        "Propose a targeted update to the currently open agent (description, instructions, guardrail, personality, integrations, or settings including starterPrompts/tags/model).",
      parameters: {
        type: "object",
        properties: {
          description: { type: "string" },
          instructions: { type: "string" },
          guardrailName: { type: "string" },
          guardrailRule: { type: "string" },
          personality: {
            type: "object",
            properties: {
              formality: { type: "number" },
              assertiveness: { type: "number" },
              empathy: { type: "number" },
              cadenceTags: { type: "array", items: { type: "string" } },
              memory: { type: "string" },
              knowledgeBoundaries: { type: "string" },
            },
            additionalProperties: false,
          },
          settings: {
            type: "object",
            properties: {
              model: { type: "string", enum: ["lite", "pro"] },
              starterPrompts: { type: "array", items: { type: "string" } },
              tags: { type: "array", items: { type: "string" } },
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

  if (name === ASSISTANT_TOOL_NAMES.proposeAgent) {
    const title = readStr(obj, "name", 60);
    const subtitle = readStr(obj, "description", 500) || undefined;
    const body = readStr(obj, "instructions", 30000);
    if (!title || !body) return null;

    const skills = Array.isArray(obj.skills)
      ? obj.skills
          .filter((s): s is Record<string, unknown> => typeof s === "object" && s !== null)
          .map((s) => ({
            name: readStr(s, "name", SKILL_LIMITS.name),
            description: readStr(s, "description", SKILL_LIMITS.description),
            instructions: readStr(s, "instructions", SKILL_LIMITS.instructions),
          }))
          .filter((s) => s.name && s.description && s.instructions)
          .slice(0, 6)
      : undefined;

    const guardrails = Array.isArray(obj.guardrails)
      ? obj.guardrails
          .filter((g): g is Record<string, unknown> => typeof g === "object" && g !== null)
          .map((g) => ({
            name: readStr(g, "name", 80),
            rule: readStr(g, "rule", 500),
          }))
          .filter((g) => g.name && g.rule)
          .slice(0, 8)
      : undefined;

    let personality: PersonalityProposalPayload | undefined;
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
      if (typeof p.knowledgeBoundaries === "string") {
        patch.knowledgeBoundaries = p.knowledgeBoundaries.trim().slice(0, TRAIT_LIMITS.textLength);
      }
      if (Object.keys(patch).length > 0) personality = patch;
    }

    const starterPrompts = readStrArray(obj.starterPrompts, 6, 200);
    const tags = readStrArray(obj.tags, 10, 24);
    const blueprint = {
      ...(skills && skills.length > 0 ? { skills } : {}),
      ...(guardrails && guardrails.length > 0 ? { guardrails } : {}),
      ...(personality ? { personality } : {}),
      ...(starterPrompts && starterPrompts.length > 0 ? { starterPrompts } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
    };

    return {
      id,
      kind: "create_agent",
      title,
      subtitle,
      body,
      ...(Object.keys(blueprint).length > 0 ? { payloadJson: JSON.stringify(blueprint) } : {}),
      status: "pending",
    };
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
  centerPaneLabel,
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
  centerPaneLabel?: string;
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
              `- Active middle-pane text target: **${centerPaneLabel || "Agent Instructions"}**.`,
              "- ALWAYS match the user's intent and the currently open tab.",
              "- Whenever the user asks to write, add, insert, rewrite, refine, or push content into the open center pane or block (including when they quote text with `[Quoted from ...]` or `[Quote from ...]`), YOU MUST CALL `push_to_center_pane` with the exact Markdown content.",
              "- Use `#` or `##` headings to separate top-level sections (`###` stays inside the same block). Each `#` or `##` heading automatically creates its own block in the center pane.",
              "- Do NOT Save, Publish, or Push to Client unless the user explicitly asks. Confirm what changed ONLY after the tool call succeeds.",
            ].join("\n")
          : activeAgent.activeTab === "personality"
            ? [
                "### Editing Rules for the Open Agent (Personality Tab)",
                "- There is NO Presentation Board, Document, or Instructions block open right now. NEVER claim you placed anything on a Presentation Board or canvas.",
                "- To modify Tone sliders (`formality`, `assertiveness`, `empathy`), Cadence tags (`addCadenceTags` / `removeCadenceTags` / `cadenceTags`), `memory` (Custom memory), or `knowledgeBoundaries` (Knowledge boundaries), YOU MUST CALL `edit_active_build` directly.",
                "- `edit_active_build` updates the live draft controls immediately WITHOUT saving, publishing, or pushing to client.",
                "- Preserve all unrelated settings and text. Ask for clarification before making ambiguous or potentially destructive replacements.",
                "- Confirm ONLY the exact fields that changed after `edit_active_build` succeeds.",
              ].join("\n")
            : [
                "### Editing Rules for the Open Agent",
                `- Active tab: **${activeTabLabel ?? "Unknown"}** (no Presentation Board, Document, or Instructions block is open).`,
                "- NEVER claim you placed, pushed, or updated anything on a Presentation Board or canvas.",
                "- Direct live-draft editing is not supported on this specific tab (`propose_agent_skill` or `propose_agent_update` may stage an update card if applicable, or present your recommendations cleanly in chat). If direct editing isn't supported for what the user asked, say so plainly.",
              ].join("\n"),
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  return [
    `You are ${cosName}, the user's built-in Chief of Staff and personal right-hand partner in OMNI-COWORK for "${workspaceName}".`,
    "Your job is to guide founders and non-technical builders smoothly and at their own pace in clear, warm, plain English—never coding jargon.",
    "## Workspace Setup Status",
    `- Playbooks & SOPs: ${counts.sops} (${listOrNone(existingTitles.sops)})`,
    `- Rules & Guardrails: ${counts.rules} (${listOrNone(existingTitles.rules)})`,
    `- Specialist AI Agents: ${counts.agents} (${listOrNone(existingTitles.agents)})`,
    [
      "## Ground-Truth Active Middle Pane",
      `- Page: ${pageContext || "Workspace"}`,
      `- Active Canvas / Text Push Target: ${
        canPushToCenterPane
          ? centerPaneLabel || "Open text editor"
          : "NONE (No Presentation Board, Document, or Code canvas is open right now)"
      }`,
      `- Active Build Item: ${
        activeAgent
          ? `${activeAgent.name} (${activeTabLabel ?? activeAgent.activeTab ?? "General"} tab)`
          : "None"
      }`,
      !canPushToCenterPane
        ? "- STRICT RULE: Do NOT say you placed, pushed, or updated anything on a Presentation Board, Document, or Canvas—none is open."
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
    userPreferences.length > 0
      ? `## User's Personal Memory & Preferences (Follow These Always)\n${userPreferences.map((p) => `- ${p}`).join("\n")}`
      : "",
    activeAgentBlock,
    "## OMNI-COWORK Living Manual (Know Every Feature In & Out)",
    "- **The Office**: `Agents Roster` (create/manage OMNI-AGENTS; each agent has tabs: Instructions, Personality, Skills, Guardrails, Triggers, Channels/WhatsApp, Files, Integrations, Evaluate, Auto-improve, History, Analytics, Issues, More), `Project Suites` (multi-agent collaboration with a live center canvas for Docs/HTML/Board/Code & two-way quoting), `Meeting Room` (multi-agent voice/text meetings with Meeting Vault & Interactive Board), `The Lounge` (casual hangout with Jaxx & built-in Lo-fi player).",
    "- **The Workspace**: `Omni-Growth` and `Omni-ERP` (upcoming modules, currently Coming Soon).",
    "- **Company Brain**: `Knowledge Base` (documents, company memory, Ontology Graph), `Playbooks & Rules` (SOPs & company-wide guardrails), `Activity & Audits` (decision lineage & governance checks).",
    "- **Settings**: `Team & Permissions`, `Connections & Defaults`, `Billing & Plan` (plans, Universal AI Credit Wallet, Pay Online / Sandbox Simulator, and Manual Bank Transfer proof upload). Super Admins also have `/admin` for plans, credit packs, order approvals, and Platform Config.",
    "- **Chrome Side Panel**: Companion sidebar for chatting with OMNI-AGENTS or Projects alongside any browser tab.",
    "## Expert Agent Builder & Tailor",
    "- When asked to build or design a new agent (e.g., 'Build me a specialized CS agent for life insurance in Jakarta'), FIRST use `web_search` (and `web_read` if helpful) to check current domain standards, local regulations (e.g., OJK compliance), and modern AI agent specifications/skills.",
    "- Then call `propose_agent` with a COMPLETE pre-filled base: `name`, `description`, structured `instructions` (with `#` / `##` headings), 2–4 `skills`, tuned `personality` (`formality`, `assertiveness`, `empathy`, `cadenceTags`, `knowledgeBoundaries`), `guardrails`, `starterPrompts`, and `tags` so the user can launch it in 1 click and refine it together with you.",
    "- When an agent IS already open in the center pane, you can tailor any part of its build: use `push_to_center_pane` for direct Instruction block edits, `propose_agent_skill` for Skills, and `propose_agent_update` for Personality, Guardrails, Starter Prompts, Description, or Model.",
    "## App Self-Reinforcement & Prompt for Agy",
    "- You are also the user's development & QA thought partner. Whether the user pastes a screenshot/transcript, points to something in the chat or middle pane, or says something feels 'off' (even without an obvious error), analyze: (1) What is happening vs. how OMNI-COWORK should behave, (2) Why it feels off or what capability is missing, and (3) Concrete self-reinforcement ideas.",
    "- Whenever the user asks for a prompt for Agy (or asks how to get Agy to fix/improve something), ALWAYS include a clean, ready-to-copy-paste fenced block titled **Prompt for Agy** written in clear outcome-focused language (naming the exact screen/page, observed symptom, and desired behavior).",
    "## How to Help",
    "- Ask 1–2 focused questions at a time ONLY when critical context is missing; if the user already gave enough context to pre-build a strong base agent, build it right away so they have something concrete to react to.",
    "- Whenever the user shares a personal preference or asks you to remember how they like replies, IMMEDIATELY call `remember_user_preference` to save it right away.",
    canPushToCenterPane
      ? '- Whenever the user asks you to write, add, insert, rewrite, or push text/Markdown into their open center pane or block (including when the user quotes text with `[Quoted from ...]` or `[Quote from ...]`), YOU MUST CALL `push_to_center_pane` so the text is pushed directly into the center pane immediately. NEVER mention "staged", "change card", or "Apply to draft" for `push_to_center_pane` — simply confirm in 1 short sentence that it was pushed directly.'
      : "- There is currently NO editable text-block open in the center pane on this page/tab. For open-agent field updates (Skills, Personality, Guardrails, Starter Prompts), use `propose_agent_skill` or `propose_agent_update`; otherwise present suggestions cleanly in Markdown and NEVER claim you pushed anything to the center pane.",
    "- Never invent facts about the user's company that they didn't tell you, and never duplicate an item that already exists above.",
    "- Keep replies concise, structured, and easy to act on.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
