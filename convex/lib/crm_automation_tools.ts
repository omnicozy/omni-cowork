import type { ToolDefinition } from "./gateway";

export type CrmAutomationTriggerType =
  | "schedule"
  | "new_lead"
  | "inbound_message"
  | "no_reply_hours"
  | "stage_changed";

export type CrmAutomationFrequency =
  | "hourly"
  | "daily"
  | "weekly"
  | "custom_hours";

export type CrmAutomationConversationMode = "new" | "same";
export type CrmAutomationSafetyMode = "approval" | "auto";

export const DEFAULT_AUTOMATION_TIMEZONE_OFFSET_MINUTES = 420; // GMT+7

const VALID_TRIGGER_TYPES = new Set<CrmAutomationTriggerType>([
  "schedule",
  "new_lead",
  "inbound_message",
  "no_reply_hours",
  "stage_changed",
]);

const VALID_FREQUENCIES = new Set<CrmAutomationFrequency>([
  "hourly",
  "daily",
  "weekly",
  "custom_hours",
]);

export function clampAutomationInt(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Normalizes "H:M" / "HH:MM" into a strict 24-hour "HH:MM" string. */
export function normalizeScheduleTime(raw?: string): string {
  if (!raw || typeof raw !== "string") return "09:00";
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(raw.trim());
  if (!match) return "09:00";
  const hour = Math.min(23, Math.max(0, Number(match[1])));
  const minute = Math.min(59, Math.max(0, Number(match[2])));
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Normalizes phone numbers to digits-only, deduplicated, max 20 entries. */
export function normalizeTeamPhones(phones: unknown): string[] {
  if (!Array.isArray(phones)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of phones) {
    if (typeof raw !== "string") continue;
    const digits = raw.replace(/\D/g, "").slice(0, 24);
    if (digits.length < 6 || seen.has(digits)) continue;
    seen.add(digits);
    out.push(digits);
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * Computes the next UTC ISO timestamp for a scheduled CRM automation in the
 * configured timezone offset (defaults to GMT+7 / 420 minutes).
 */
export function computeNextRunAtIso(opts: {
  scheduleFrequency?: CrmAutomationFrequency;
  scheduleTime?: string;
  scheduleWeekday?: number;
  scheduleEveryHours?: number;
  timezoneOffsetMinutes?: number;
  nowMs?: number;
}): string {
  const nowMs = opts.nowMs ?? Date.now();
  const tzOffset = clampAutomationInt(
    opts.timezoneOffsetMinutes,
    -720,
    840,
    DEFAULT_AUTOMATION_TIMEZONE_OFFSET_MINUTES,
  );
  const offsetMs = tzOffset * 60_000;
  const freq: CrmAutomationFrequency =
    opts.scheduleFrequency && VALID_FREQUENCIES.has(opts.scheduleFrequency)
      ? opts.scheduleFrequency
      : "daily";

  const [hourStr, minStr] = normalizeScheduleTime(opts.scheduleTime).split(":");
  const hour = Number(hourStr);
  const minute = Number(minStr);
  const localNow = new Date(nowMs + offsetMs);
  const year = localNow.getUTCFullYear();
  const month = localNow.getUTCMonth();
  const day = localNow.getUTCDate();

  if (freq === "custom_hours") {
    const everyHours = clampAutomationInt(opts.scheduleEveryHours, 1, 168, 4);
    return new Date(nowMs + everyHours * 3_600_000).toISOString();
  }

  if (freq === "hourly") {
    let candidate =
      Date.UTC(year, month, day, localNow.getUTCHours(), minute, 0, 0) - offsetMs;
    if (candidate <= nowMs) {
      candidate += 3_600_000;
    }
    return new Date(candidate).toISOString();
  }

  if (freq === "weekly") {
    const targetWeekday = clampAutomationInt(opts.scheduleWeekday, 0, 6, 1);
    const currentWeekday = localNow.getUTCDay();
    const daysAhead = (targetWeekday - currentWeekday + 7) % 7;
    let candidate =
      Date.UTC(year, month, day + daysAhead, hour, minute, 0, 0) - offsetMs;
    if (candidate <= nowMs) {
      candidate += 7 * 86_400_000;
    }
    return new Date(candidate).toISOString();
  }

  // "daily"
  let candidate = Date.UTC(year, month, day, hour, minute, 0, 0) - offsetMs;
  if (candidate <= nowMs) {
    candidate += 86_400_000;
  }
  return new Date(candidate).toISOString();
}

export const DESIGN_CRM_AUTOMATION_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "design_crm_automation",
    description:
      "Draft or save a CRM Automation in the Omni-Growth Automations Builder. Use action='draft' to update the live form in the center pane while collaborating, or action='save' once the user confirms name, trigger, and instructions.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["draft", "save"],
          description:
            "'draft' pushes live fields to the Center Pane Builder without saving to DB; 'save' persists to crmAutomations and updates the Center Pane.",
        },
        automationId: {
          type: "string",
          description: "Optional existing automation ID when editing.",
        },
        summary: {
          type: "string",
          description: "Short plain-English summary of this automation update.",
        },
        name: {
          type: "string",
          description: "Automation name (1-120 chars).",
        },
        enabled: {
          type: "boolean",
          description: "Whether the automation is active.",
        },
        agentId: {
          type: "string",
          description: "Optional workspace-scoped agent ID assigned to run this automation.",
        },
        conversationMode: {
          type: "string",
          enum: ["new", "same"],
          description: "'new' starts fresh each run; 'same' carries short memory forward.",
        },
        safetyMode: {
          type: "string",
          enum: ["approval", "auto"],
          description:
            "'approval' queues customer messages/stage moves/broadcasts for 1-click human approval; 'auto' executes them directly.",
        },
        triggerType: {
          type: "string",
          enum: [
            "schedule",
            "new_lead",
            "inbound_message",
            "no_reply_hours",
            "stage_changed",
          ],
        },
        scheduleFrequency: {
          type: "string",
          enum: ["hourly", "daily", "weekly", "custom_hours"],
        },
        scheduleTime: {
          type: "string",
          description: "24-hour HH:MM time (e.g. '09:00').",
        },
        scheduleWeekday: {
          type: "number",
          description: "0 (Sunday) through 6 (Saturday) for weekly schedules.",
        },
        scheduleEveryHours: {
          type: "number",
          description: "Interval in hours (1-168) for custom_hours schedules.",
        },
        noReplyHours: {
          type: "number",
          description: "Hours without a reply (1-720) for no_reply_hours trigger.",
        },
        targetStageId: {
          type: "string",
          description: "Optional pipeline stage ID filter for stage_changed trigger.",
        },
        postToRightChat: {
          type: "boolean",
          description: "Post a run summary into the Omni-Growth right-pane chat.",
        },
        sendTeamDigest: {
          type: "boolean",
          description: "Send a WhatsApp digest to teamPhones / device alert numbers.",
        },
        teamPhones: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of team WhatsApp numbers for digests.",
        },
        instructions: {
          type: "string",
          description: "Detailed instructions telling the AI what to inspect and do.",
        },
      },
      required: ["action"],
    },
  },
};

export type SanitizedAutomationPatch = {
  action: "draft" | "save";
  automationId?: string;
  summary?: string;
  name?: string;
  enabled?: boolean;
  agentId?: string;
  conversationMode?: CrmAutomationConversationMode;
  safetyMode?: CrmAutomationSafetyMode;
  triggerType?: CrmAutomationTriggerType;
  scheduleFrequency?: CrmAutomationFrequency;
  scheduleTime?: string;
  scheduleWeekday?: number;
  scheduleEveryHours?: number;
  noReplyHours?: number;
  targetStageId?: string;
  postToRightChat?: boolean;
  sendTeamDigest?: boolean;
  teamPhones?: string[];
  instructions?: string;
};

/** Validates and clamps arguments from `design_crm_automation` tool calls. */
export function sanitizeDesignCrmAutomationArgs(
  raw: Record<string, unknown>,
): SanitizedAutomationPatch | null {
  if (!raw || typeof raw !== "object") return null;

  const action: "draft" | "save" = raw.action === "save" ? "save" : "draft";
  const patch: SanitizedAutomationPatch = { action };
  let hasField = false;

  if (typeof raw.automationId === "string" && raw.automationId.trim()) {
    patch.automationId = raw.automationId.trim().slice(0, 120);
    hasField = true;
  }
  if (typeof raw.summary === "string" && raw.summary.trim()) {
    patch.summary = raw.summary.trim().slice(0, 240);
    hasField = true;
  }
  if (typeof raw.name === "string" && raw.name.trim()) {
    patch.name = raw.name.trim().slice(0, 120);
    hasField = true;
  }
  if (typeof raw.enabled === "boolean") {
    patch.enabled = raw.enabled;
    hasField = true;
  }
  if (typeof raw.agentId === "string" && raw.agentId.trim()) {
    patch.agentId = raw.agentId.trim().slice(0, 120);
    hasField = true;
  }
  if (raw.conversationMode === "new" || raw.conversationMode === "same") {
    patch.conversationMode = raw.conversationMode;
    hasField = true;
  }
  if (raw.safetyMode === "approval" || raw.safetyMode === "auto") {
    patch.safetyMode = raw.safetyMode;
    hasField = true;
  }
  if (
    typeof raw.triggerType === "string" &&
    VALID_TRIGGER_TYPES.has(raw.triggerType as CrmAutomationTriggerType)
  ) {
    patch.triggerType = raw.triggerType as CrmAutomationTriggerType;
    hasField = true;
  }
  if (
    typeof raw.scheduleFrequency === "string" &&
    VALID_FREQUENCIES.has(raw.scheduleFrequency as CrmAutomationFrequency)
  ) {
    patch.scheduleFrequency = raw.scheduleFrequency as CrmAutomationFrequency;
    hasField = true;
  }
  if (typeof raw.scheduleTime === "string" && raw.scheduleTime.trim()) {
    patch.scheduleTime = normalizeScheduleTime(raw.scheduleTime);
    hasField = true;
  }
  if (typeof raw.scheduleWeekday === "number" && Number.isFinite(raw.scheduleWeekday)) {
    patch.scheduleWeekday = clampAutomationInt(raw.scheduleWeekday, 0, 6, 1);
    hasField = true;
  }
  if (typeof raw.scheduleEveryHours === "number" && Number.isFinite(raw.scheduleEveryHours)) {
    patch.scheduleEveryHours = clampAutomationInt(raw.scheduleEveryHours, 1, 168, 4);
    hasField = true;
  }
  if (typeof raw.noReplyHours === "number" && Number.isFinite(raw.noReplyHours)) {
    patch.noReplyHours = clampAutomationInt(raw.noReplyHours, 1, 720, 24);
    hasField = true;
  }
  if (typeof raw.targetStageId === "string" && raw.targetStageId.trim()) {
    patch.targetStageId = raw.targetStageId.trim().slice(0, 80);
    hasField = true;
  }
  if (typeof raw.postToRightChat === "boolean") {
    patch.postToRightChat = raw.postToRightChat;
    hasField = true;
  }
  if (typeof raw.sendTeamDigest === "boolean") {
    patch.sendTeamDigest = raw.sendTeamDigest;
    hasField = true;
  }
  if (Array.isArray(raw.teamPhones)) {
    patch.teamPhones = normalizeTeamPhones(raw.teamPhones);
    hasField = true;
  }
  if (typeof raw.instructions === "string" && raw.instructions.trim()) {
    patch.instructions = raw.instructions.trim().slice(0, 4000);
    hasField = true;
  }

  return hasField ? patch : null;
}
