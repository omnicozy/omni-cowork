import type { Id } from "../_generated/dataModel";
import type {
  UiActionPlan,
  UiActionPlanMode,
  UiActionStep,
  UiActionType,
} from "../schema/rooms";

export const UI_SNAPSHOT_MAX_CHARS = 12_000;
export const UI_ACTION_SUMMARY_MAX_CHARS = 240;
export const UI_ACTION_MAX_STEPS = 15;

const ALLOWED_UI_ACTIONS = new Set<UiActionType>([
  "click",
  "type",
  "toggle",
  "select",
  "scroll",
  "navigate",
]);

const NEGATED_HIGH_RISK_RE =
  /\b(?:without|not|no|never|don'?t|do\s+not|skip|avoid)\s+(?:deleting|delete|trashing|trash|destroying|destroy|removing|remove|sending|send|broadcasting|broadcast|dispatching|dispatch|paying|pay|charging|charge|purchasing|purchase|buying|buy|refunding|refund|subscribing|subscribe)\b/gi;

const BENIGN_UI_CHIP_REMOVAL_RE =
  /\b(?:remove|removing|removed)\s+(?:[\w'-]+\s+){0,5}(?:tag|tags|chip|chips|pill|pills|label|labels|prompt|prompts|item|items|filter|filters|badge|badges|option|options|selection|field|fields|block|blocks|attachment|attachments)\b/gi;

const BENIGN_DRAFT_SEND_RE = /\b(?:send|sending)\s+(?:to|into)\s+(?:draft|editor|center)\b/gi;

export const HIGH_RISK_ACTION_PATTERN =
  /\b(?:delete|deleting|deleted|trash|trashing|destroy|destroying|purge|purging|erase|erasing|remove|removing|removed|send|sending|broadcast|broadcasting|dispatch|dispatching|pay|paying|payment|checkout|purchase|purchasing|buy|buying|charge|charging|refund|refunding|transfer|transferring|subscribe|subscribing|upgrade\s+plan)\b/i;

function hasPositiveHighRiskKeyword(
  text: string | undefined,
  stripNegations: boolean,
): boolean {
  if (!text) return false;
  let normalized = text
    .replace(BENIGN_UI_CHIP_REMOVAL_RE, " ")
    .replace(BENIGN_DRAFT_SEND_RE, " ");
  if (stripNegations) {
    normalized = normalized.replace(NEGATED_HIGH_RISK_RE, " ");
  }
  return HIGH_RISK_ACTION_PATTERN.test(normalized);
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Strips control characters, redacts common secrets/tokens as defense-in-depth,
 * neutralizes delimiter breakout tags, and caps length to 12,000 characters.
 */
export function cleanUiSnapshot(raw: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  let cleaned = raw.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS_RE, "");

  // Neutralize attempts to break out of the <untrusted_ui_snapshot> delimiter.
  cleaned = cleaned.replace(/<\/?untrusted_ui_snapshot>/gi, (tag) =>
    tag.startsWith("</") ? "[/untrusted_ui_snapshot]" : "[untrusted_ui_snapshot]",
  );

  // Defense-in-depth redaction for leaked credentials, tokens, and API keys.
  cleaned = cleaned
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/\bBasic\s+[A-Za-z0-9+/]+=*/gi, "Basic [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]")
    .replace(/\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_KEY]")
    .replace(/\bpk_(?:live|test)_[A-Za-z0-9]{16,}\b/g, "[REDACTED_KEY]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{16,}\b/g, "[REDACTED_TOKEN]")
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED_TOKEN]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_KEY]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_KEY]")
    .replace(
      /((?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret|webhook[_-]?secret)\s*[:=]\s*["']?)(?!\[REDACTED|Bearer\s+\[REDACTED|Basic\s+\[REDACTED)([^\s"',;}\]]{4,})(["']?)/gi,
      "$1[REDACTED]$3",
    );

  const trimmed = cleaned.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, UI_SNAPSHOT_MAX_CHARS);
}

/** Validates that a navigate route is an internal path starting with '/'. */
export function isSafeInternalRoutePath(rawPath: string): boolean {
  const path = rawPath.trim();
  if (!path || path.length > 300) return false;
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return false;
  if (CONTROL_CHARS_RE.test(path) || /[\r\n]/.test(path)) return false;
  if (/^(?:javascript|data|vbscript|file|https?):/i.test(path)) return false;
  if (/(?:javascript|data|vbscript):/i.test(path)) return false;
  try {
    const parsed = new URL(path, "https://app.local");
    return parsed.origin === "https://app.local" && parsed.pathname.startsWith("/");
  } catch {
    return false;
  }
}

export type SanitizeUiActionPlanResult =
  | { ok: true; plan: UiActionPlan }
  | { ok: false; error: string };

/**
 * Validates and sanitizes raw `propose_ui_actions` arguments and deterministically
 * enforces HITL approval whenever Act is paused or any step/summary looks destructive.
 */
export function sanitizeUiActionPlanInput(
  rawArguments: string | Record<string, unknown>,
  opts: {
    canAct: boolean;
    agentId?: Id<"agents">;
    agentName?: string;
    agentColor?: string;
  },
): SanitizeUiActionPlanResult {
  let parsed: unknown;
  if (typeof rawArguments === "string") {
    try {
      parsed = JSON.parse(rawArguments);
    } catch {
      return { ok: false, error: "Arguments must be valid JSON." };
    }
  } else {
    parsed = rawArguments;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Arguments must be a JSON object." };
  }

  const record = parsed as Record<string, unknown>;
  const rawSummary = typeof record.summary === "string" ? record.summary.trim() : "";
  if (!rawSummary) {
    return { ok: false, error: "summary is required." };
  }
  const summary = rawSummary.slice(0, UI_ACTION_SUMMARY_MAX_CHARS);

  let mode: UiActionPlanMode = "execute";
  if (record.mode !== undefined) {
    if (typeof record.mode !== "string") {
      return { ok: false, error: 'mode must be "execute" or "inspect".' };
    }
    const normalizedMode = record.mode.trim().toLowerCase();
    if (normalizedMode !== "execute" && normalizedMode !== "inspect") {
      return {
        ok: false,
        error: `Invalid mode "${normalizedMode}". Must be "execute" or "inspect".`,
      };
    }
    mode = normalizedMode;
  }

  if (!Array.isArray(record.steps) || record.steps.length === 0) {
    return { ok: false, error: "steps must contain at least 1 step." };
  }
  if (record.steps.length > UI_ACTION_MAX_STEPS) {
    return {
      ok: false,
      error: `steps must contain at most ${UI_ACTION_MAX_STEPS} steps.`,
    };
  }

  const steps: UiActionStep[] = [];
  for (let idx = 0; idx < record.steps.length; idx += 1) {
    const rawStep = record.steps[idx];
    if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) {
      return { ok: false, error: `Step ${idx + 1} must be an object.` };
    }
    const s = rawStep as Record<string, unknown>;
    const rawAction = typeof s.action === "string" ? s.action.trim().toLowerCase() : "";
    if (!ALLOWED_UI_ACTIONS.has(rawAction as UiActionType)) {
      return {
        ok: false,
        error: `Step ${idx + 1} has invalid action "${rawAction}".`,
      };
    }
    const action = rawAction as UiActionType;

    const targetId =
      typeof s.targetId === "string" && s.targetId.trim()
        ? s.targetId.trim().slice(0, 120)
        : undefined;
    const thought =
      typeof s.thought === "string" && s.thought.trim()
        ? s.thought.trim().slice(0, 200)
        : undefined;
    const rawLabel =
      typeof s.targetLabel === "string" ? s.targetLabel.trim().slice(0, 120) : "";

    let path: string | undefined;
    let value: string | undefined;

    if (action === "navigate") {
      const candidate =
        typeof s.path === "string"
          ? s.path.trim()
          : typeof s.value === "string"
            ? s.value.trim()
            : "";
      if (!isSafeInternalRoutePath(candidate)) {
        return {
          ok: false,
          error: `Step ${idx + 1} navigate path must start with '/' and cannot be an external, javascript:, or data: URL.`,
        };
      }
      path = candidate;
    } else if (typeof s.value === "string") {
      const trimmedVal = s.value.trim();
      if (trimmedVal) {
        value = trimmedVal.slice(0, action === "type" ? 2000 : 240);
      }
    }

    const targetLabel =
      rawLabel ||
      (action === "navigate" && path
        ? `Navigate to ${path}`
        : action === "scroll"
          ? `Scroll ${value ?? "page"}`
          : targetId ?? "");

    if (!targetLabel) {
      return {
        ok: false,
        error: `Step ${idx + 1} requires targetLabel or targetId.`,
      };
    }

    const stepDestructive = s.destructive === true;

    steps.push({
      id: `step-${idx + 1}`,
      action,
      ...(targetId ? { targetId } : {}),
      targetLabel,
      ...(value !== undefined ? { value } : {}),
      ...(path !== undefined ? { path } : {}),
      ...(thought !== undefined ? { thought } : {}),
      ...(stepDestructive ? { destructive: true } : {}),
    });
  }

  const hasDestructiveFlag =
    record.destructive === true || steps.some((step) => step.destructive === true);
  const hasHighRiskKeyword =
    hasPositiveHighRiskKeyword(summary, true) ||
    steps.some(
      (step) =>
        hasPositiveHighRiskKeyword(step.targetLabel, false) ||
        hasPositiveHighRiskKeyword(step.thought, true),
    );

  const requiresApproval = !opts.canAct || hasDestructiveFlag || hasHighRiskKeyword;
  const status = requiresApproval ? "proposed" : "approved";

  return {
    ok: true,
    plan: {
      id: crypto.randomUUID(),
      summary,
      mode,
      steps,
      requiresApproval,
      status,
      createdAt: Date.now(),
      ...(opts.agentId ? { agentId: opts.agentId } : {}),
      ...(opts.agentName ? { agentName: opts.agentName } : {}),
      ...(opts.agentColor ? { agentColor: opts.agentColor } : {}),
    },
  };
}
