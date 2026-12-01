const SENSITIVE_FIELD_RE =
  /passw|pwd|secret|token|card|cc-|credit|cvv|cvc|ssn|social.?sec|pin\b|otp|2fa|mfa|auth/i;

const CRITICAL_ACTION_RE =
  /\b(pay|payment|checkout|purchase|buy now|place order|confirm order|send|submit|publish|post|delete|remove|trash|disconnect|revoke|cancel subscription|transfer|withdraw|approve|save changes|apply changes|wire|charge)\b/i;

export type BrowserFillAction = {
  type: "fill";
  fieldId: string;
  label: string;
  value: string;
  critical?: boolean;
};

export type BrowserSelectAction = {
  type: "select";
  fieldId: string;
  label: string;
  value: string;
  critical?: boolean;
};

export type BrowserClickAction = {
  type: "click";
  targetId: string;
  label: string;
  critical?: boolean;
  useRealClick?: boolean;
};

export type BrowserDragAction = {
  type: "drag";
  sourceId: string;
  targetId: string;
  label: string;
  critical?: boolean;
};

export type BrowserClickAtAction = {
  type: "click_at";
  x: number;
  y: number;
  label: string;
  critical?: boolean;
};

export type BrowserDrawAction = {
  type: "draw";
  strokes: { x: number; y: number }[][];
  label: string;
  critical?: boolean;
};

export type BrowserTypeTextAction = {
  type: "type_text";
  text: string;
  x?: number;
  y?: number;
  label: string;
  critical?: boolean;
};

export type BrowserPressKeyAction = {
  type: "press_key";
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  meta?: boolean;
  label: string;
  critical?: boolean;
};

export type BrowserPointerAction = {
  type: "hover" | "double_click" | "right_click";
  targetId?: string;
  x?: number;
  y?: number;
  label: string;
  critical?: boolean;
};

export type BrowserClipboardAction = {
  type: "clipboard";
  operation: "copy" | "paste" | "select_all";
  text?: string;
  label: string;
  critical?: boolean;
};

export type BrowserScrollAction = {
  type: "scroll";
  direction: "down" | "up" | "top" | "bottom";
  amount?: number;
  label: string;
  critical?: boolean;
};

export type BrowserNavigateAction = {
  type: "navigate";
  url: string;
  label: string;
  critical?: boolean;
};

export type BrowserSwitchTabAction = {
  type: "switch_tab";
  tabId: number;
  label: string;
  critical?: boolean;
};

export type BrowserWaitAction = {
  type: "wait";
  ms?: number;
  label: string;
  critical?: boolean;
};

export type BrowserAction =
  | BrowserFillAction
  | BrowserSelectAction
  | BrowserClickAction
  | BrowserClickAtAction
  | BrowserPointerAction
  | BrowserClipboardAction
  | BrowserTypeTextAction
  | BrowserPressKeyAction
  | BrowserDrawAction
  | BrowserDragAction
  | BrowserScrollAction
  | BrowserNavigateAction
  | BrowserSwitchTabAction
  | BrowserWaitAction;

export type ProposedBrowserAction = {
  summary: string;
  done: boolean;
  hasCritical: boolean;
  actions: BrowserAction[];
};

/** Deterministic code-level guardrail: flags any risky/irreversible action regardless of model output. */
export function isCriticalBrowserAction(action: BrowserAction): boolean {
  if (action.critical) return true;
  if (action.type === "click" || action.type === "click_at" || action.type === "navigate") {
    return CRITICAL_ACTION_RE.test(action.label);
  }
  return false;
}

export type QuickAction = {
  id: string;
  label: string;
  prompt: string;
};

export const AGENCY_QUICK_ACTIONS: QuickAction[] = [
  {
    id: "draft-reply",
    label: "Draft Reply",
    prompt:
      "Draft a clear, professional reply to the message or email on this page, following our company SOPs and project context.",
  },
  {
    id: "summarize",
    label: "Summarize",
    prompt:
      "Summarize the key takeaways and concrete action items from this page in concise bullet points.",
  },
  {
    id: "check-sops",
    label: "Check SOPs",
    prompt:
      "Review the content on this page against our company rules, SOPs, and project brief, and highlight any gaps or risks.",
  },
  {
    id: "extract-info",
    label: "Extract Info",
    prompt:
      "Extract key structured details from this page (people, dates, prices, deliverables, and next steps).",
  },
];

const BLOCK_RE = /```browser-actions\s*([\s\S]*?)```/i;
const OPEN_BLOCK_RE = /```browser-actions[\s\S]*$/i;
const MAX_ACTIONS = 15;

/** Parses an optional `browser-actions` JSON block from a model reply and strips it from display text. */
export function parseBrowserActions(content: string): {
  displayContent: string;
  proposal: ProposedBrowserAction | null;
  pendingBlock?: boolean;
} {
  const match = BLOCK_RE.exec(content);
  if (!match) {
    if (OPEN_BLOCK_RE.test(content)) {
      return {
        displayContent: content.replace(OPEN_BLOCK_RE, "").trim(),
        proposal: null,
        pendingBlock: true,
      };
    }
    return { displayContent: content, proposal: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(match[1].trim());
  } catch {
    return { displayContent: content, proposal: null };
  }

  if (typeof parsed !== "object" || parsed === null || !("actions" in parsed)) {
    return { displayContent: content, proposal: null };
  }

  const rawActions = (parsed as { actions?: unknown }).actions;
  if (!Array.isArray(rawActions)) {
    return { displayContent: content, proposal: null };
  }

  const actions: BrowserAction[] = [];
  for (const item of rawActions) {
    if (actions.length >= MAX_ACTIONS) break;
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    const type = typeof rec.type === "string" ? rec.type.trim().toLowerCase() : "";
    const explicitCritical = rec.critical === true;

    if (type === "fill" || type === "select") {
      const fieldId = typeof rec.fieldId === "string" ? rec.fieldId.trim().slice(0, 24) : "";
      const label = typeof rec.label === "string" ? rec.label.trim().slice(0, 100) : fieldId;
      const value = typeof rec.value === "string" ? rec.value : "";
      if (!fieldId) continue;
      if (SENSITIVE_FIELD_RE.test(fieldId) || SENSITIVE_FIELD_RE.test(label)) continue;
      const act: BrowserAction = {
        type,
        fieldId,
        label: label || fieldId,
        value,
        critical: explicitCritical,
      };
      actions.push(act);
      continue;
    }

    if (type === "click") {
      const targetId = typeof rec.targetId === "string" ? rec.targetId.trim().slice(0, 24) : "";
      const label = typeof rec.label === "string" ? rec.label.trim().slice(0, 100) : targetId;
      if (!targetId) continue;
      if (SENSITIVE_FIELD_RE.test(targetId) || SENSITIVE_FIELD_RE.test(label)) continue;
      const act: BrowserClickAction = {
        type: "click",
        targetId,
        label: label || targetId,
        useRealClick: rec.useRealClick === true,
      };
      act.critical = explicitCritical || isCriticalBrowserAction(act);
      actions.push(act);
      continue;
    }

    if (type === "drag") {
      const sourceId = typeof rec.sourceId === "string" ? rec.sourceId.trim().slice(0, 24) : "";
      const targetId = typeof rec.targetId === "string" ? rec.targetId.trim().slice(0, 24) : "";
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Drag ${sourceId} to ${targetId}`;
      if (!sourceId || !targetId) continue;
      if (SENSITIVE_FIELD_RE.test(label)) continue;
      const act: BrowserDragAction = {
        type: "drag",
        sourceId,
        targetId,
        label,
        critical: explicitCritical,
      };
      actions.push(act);
      continue;
    }

    if (type === "click_at") {
      const x = typeof rec.x === "number" && Number.isFinite(rec.x) ? Math.max(0, Math.min(100, rec.x)) : NaN;
      const y = typeof rec.y === "number" && Number.isFinite(rec.y) ? Math.max(0, Math.min(100, rec.y)) : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Click (${Math.round(x)}%, ${Math.round(y)}%)`;
      if (SENSITIVE_FIELD_RE.test(label)) continue;
      const act: BrowserClickAtAction = { type: "click_at", x, y, label };
      act.critical = explicitCritical || isCriticalBrowserAction(act);
      actions.push(act);
      continue;
    }

    if (type === "draw") {
      const rawStrokes = Array.isArray(rec.strokes) ? rec.strokes : [];
      const strokes = rawStrokes
        .slice(0, 20)
        .map((s) =>
          Array.isArray(s)
            ? s
                .slice(0, 60)
                .filter(
                  (pt): pt is { x: number; y: number } =>
                    typeof pt === "object" &&
                    pt !== null &&
                    typeof (pt as { x?: unknown }).x === "number" &&
                    typeof (pt as { y?: unknown }).y === "number" &&
                    Number.isFinite((pt as { x: number }).x) &&
                    Number.isFinite((pt as { y: number }).y),
                )
                .map((pt) => ({
                  x: Math.max(0, Math.min(100, pt.x)),
                  y: Math.max(0, Math.min(100, pt.y)),
                }))
            : [],
        )
        .filter((s) => s.length >= 2);
      if (strokes.length === 0) continue;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : "Draw on canvas";
      actions.push({ type: "draw", strokes, label, critical: explicitCritical });
      continue;
    }

    if (type === "type_text") {
      const text = typeof rec.text === "string" ? rec.text : "";
      if (!text) continue;
      const x =
        typeof rec.x === "number" && Number.isFinite(rec.x)
          ? Math.max(0, Math.min(100, rec.x))
          : undefined;
      const y =
        typeof rec.y === "number" && Number.isFinite(rec.y)
          ? Math.max(0, Math.min(100, rec.y))
          : undefined;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Type "${text.slice(0, 24)}"`;
      if (SENSITIVE_FIELD_RE.test(label)) continue;
      actions.push({ type: "type_text", text, x, y, label, critical: explicitCritical });
      continue;
    }

    if (type === "press_key") {
      const key = typeof rec.key === "string" ? rec.key.trim().slice(0, 24) : "";
      if (!key) continue;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Press ${key}`;
      actions.push({
        type: "press_key",
        key,
        ctrl: rec.ctrl === true,
        shift: rec.shift === true,
        alt: rec.alt === true,
        meta: rec.meta === true,
        label,
        critical: explicitCritical,
      });
      continue;
    }

    if (type === "hover" || type === "double_click" || type === "right_click") {
      const targetId = typeof rec.targetId === "string" ? rec.targetId.trim().slice(0, 24) : undefined;
      const x =
        typeof rec.x === "number" && Number.isFinite(rec.x)
          ? Math.max(0, Math.min(100, rec.x))
          : undefined;
      const y =
        typeof rec.y === "number" && Number.isFinite(rec.y)
          ? Math.max(0, Math.min(100, rec.y))
          : undefined;
      if (!targetId && (x === undefined || y === undefined)) continue;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : type.replace("_", " ");
      if (SENSITIVE_FIELD_RE.test(label)) continue;
      actions.push({ type, targetId, x, y, label, critical: explicitCritical });
      continue;
    }

    if (type === "clipboard") {
      const op =
        rec.operation === "paste" || rec.operation === "select_all" ? rec.operation : "copy";
      const text = typeof rec.text === "string" ? rec.text : undefined;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Clipboard ${op}`;
      actions.push({ type: "clipboard", operation: op, text, label, critical: explicitCritical });
      continue;
    }

    if (type === "scroll") {
      const dir = rec.direction === "up" || rec.direction === "top" || rec.direction === "bottom" ? rec.direction : "down";
      const amount = typeof rec.amount === "number" && Number.isFinite(rec.amount) ? rec.amount : undefined;
      const label = typeof rec.label === "string" && rec.label.trim() ? rec.label.trim().slice(0, 100) : `Scroll ${dir}`;
      actions.push({ type: "scroll", direction: dir, amount, label, critical: explicitCritical });
      continue;
    }

    if (type === "navigate") {
      const url = typeof rec.url === "string" ? rec.url.trim().slice(0, 2000) : "";
      if (!/^https?:\/\//i.test(url)) continue;
      const label = typeof rec.label === "string" && rec.label.trim() ? rec.label.trim().slice(0, 100) : `Open ${url}`;
      const act: BrowserNavigateAction = { type: "navigate", url, label };
      act.critical = explicitCritical || isCriticalBrowserAction(act);
      actions.push(act);
      continue;
    }

    if (type === "drag") {
      const sourceId = typeof rec.sourceId === "string" ? rec.sourceId.trim().slice(0, 24) : "";
      const targetId = typeof rec.targetId === "string" ? rec.targetId.trim().slice(0, 24) : "";
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Drag ${sourceId} to ${targetId}`;
      if (!sourceId || !targetId) continue;
      if (SENSITIVE_FIELD_RE.test(label)) continue;
      const act: BrowserDragAction = {
        type: "drag",
        sourceId,
        targetId,
        label,
        critical: explicitCritical,
      };
      actions.push(act);
      continue;
    }

    if (type === "click_at") {
      const x = typeof rec.x === "number" && Number.isFinite(rec.x) ? Math.max(0, Math.min(100, rec.x)) : NaN;
      const y = typeof rec.y === "number" && Number.isFinite(rec.y) ? Math.max(0, Math.min(100, rec.y)) : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Click (${Math.round(x)}%, ${Math.round(y)}%)`;
      if (SENSITIVE_FIELD_RE.test(label)) continue;
      const act: BrowserClickAtAction = { type: "click_at", x, y, label };
      act.critical = explicitCritical || isCriticalBrowserAction(act);
      actions.push(act);
      continue;
    }

    if (type === "draw") {
      const rawStrokes = Array.isArray(rec.strokes) ? rec.strokes : [];
      const strokes = rawStrokes
        .slice(0, 20)
        .map((s) =>
          Array.isArray(s)
            ? s
                .slice(0, 60)
                .filter(
                  (pt): pt is { x: number; y: number } =>
                    typeof pt === "object" &&
                    pt !== null &&
                    typeof (pt as { x?: unknown }).x === "number" &&
                    typeof (pt as { y?: unknown }).y === "number" &&
                    Number.isFinite((pt as { x: number }).x) &&
                    Number.isFinite((pt as { y: number }).y),
                )
                .map((pt) => ({
                  x: Math.max(0, Math.min(100, pt.x)),
                  y: Math.max(0, Math.min(100, pt.y)),
                }))
            : [],
        )
        .filter((s) => s.length >= 2);
      if (strokes.length === 0) continue;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : "Draw on canvas";
      actions.push({ type: "draw", strokes, label, critical: explicitCritical });
      continue;
    }

    if (type === "type_text") {
      const text = typeof rec.text === "string" ? rec.text : "";
      if (!text) continue;
      const x =
        typeof rec.x === "number" && Number.isFinite(rec.x)
          ? Math.max(0, Math.min(100, rec.x))
          : undefined;
      const y =
        typeof rec.y === "number" && Number.isFinite(rec.y)
          ? Math.max(0, Math.min(100, rec.y))
          : undefined;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Type "${text.slice(0, 24)}"`;
      if (SENSITIVE_FIELD_RE.test(label)) continue;
      actions.push({ type: "type_text", text, x, y, label, critical: explicitCritical });
      continue;
    }

    if (type === "press_key") {
      const key = typeof rec.key === "string" ? rec.key.trim().slice(0, 24) : "";
      if (!key) continue;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Press ${key}`;
      actions.push({
        type: "press_key",
        key,
        ctrl: rec.ctrl === true,
        shift: rec.shift === true,
        alt: rec.alt === true,
        meta: rec.meta === true,
        label,
        critical: explicitCritical,
      });
      continue;
    }

    if (type === "hover" || type === "double_click" || type === "right_click") {
      const targetId = typeof rec.targetId === "string" ? rec.targetId.trim().slice(0, 24) : undefined;
      const x =
        typeof rec.x === "number" && Number.isFinite(rec.x)
          ? Math.max(0, Math.min(100, rec.x))
          : undefined;
      const y =
        typeof rec.y === "number" && Number.isFinite(rec.y)
          ? Math.max(0, Math.min(100, rec.y))
          : undefined;
      if (!targetId && (x === undefined || y === undefined)) continue;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : type.replace("_", " ");
      if (SENSITIVE_FIELD_RE.test(label)) continue;
      actions.push({ type, targetId, x, y, label, critical: explicitCritical });
      continue;
    }

    if (type === "clipboard") {
      const op =
        rec.operation === "paste" || rec.operation === "select_all" ? rec.operation : "copy";
      const text = typeof rec.text === "string" ? rec.text : undefined;
      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim().slice(0, 100)
          : `Clipboard ${op}`;
      actions.push({ type: "clipboard", operation: op, text, label, critical: explicitCritical });
      continue;
    }

    if (type === "switch_tab") {
      const tabId = typeof rec.tabId === "number" && Number.isFinite(rec.tabId) ? rec.tabId : NaN;
      if (!Number.isFinite(tabId)) continue;
      const label = typeof rec.label === "string" && rec.label.trim() ? rec.label.trim().slice(0, 100) : `Switch to tab ${tabId}`;
      actions.push({ type: "switch_tab", tabId, label, critical: explicitCritical });
      continue;
    }

    if (type === "wait") {
      const ms = typeof rec.ms === "number" && Number.isFinite(rec.ms) ? rec.ms : 700;
      const label = typeof rec.label === "string" && rec.label.trim() ? rec.label.trim().slice(0, 100) : "Wait for page";
      actions.push({ type: "wait", ms, label, critical: explicitCritical });
    }
  }

  if (actions.length === 0) {
    return { displayContent: content, proposal: null };
  }

  const rawSummary = (parsed as { summary?: unknown }).summary;
  const summary =
    typeof rawSummary === "string" && rawSummary.trim()
      ? rawSummary.trim().slice(0, 160)
      : `Run ${actions.length} browser action${actions.length === 1 ? "" : "s"} on this page`;
  const done = (parsed as { done?: unknown }).done !== false;
  const hasCritical = actions.some((a) => isCriticalBrowserAction(a));

  const displayContent = content.replace(BLOCK_RE, "").trim();
  return {
    displayContent,
    proposal: { summary, done, hasCritical, actions },
  };
}

/** Formats a reply into a single-line project memory note capped at 280 characters. */
export function summarizeForMemory(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 280) return clean;
  return `${clean.slice(0, 277).trimEnd()}...`;
}

/**
 * Picks the last-used agent name for a Project Quick Action so only one agent replies:
 * checks recent messages (agent replies or @mentions) and falls back to the first enabled participant.
 */
export function resolveLastUsedAgentName(
  messages: { senderType: string; senderName: string; mentionedAgentIds?: string[] }[],
  participants: { _id: string; name: string; enabled: boolean }[],
): string | null {
  const enabled = participants.filter((p) => p.enabled);
  const pool = enabled.length > 0 ? enabled : participants;
  if (pool.length === 0) return null;

  const byId = new Map(pool.map((p) => [p._id, p.name]));
  const validNames = new Set(pool.map((p) => p.name));

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.senderType === "agent" && validNames.has(m.senderName)) {
      return m.senderName;
    }
    if (m.mentionedAgentIds && m.mentionedAgentIds.length > 0) {
      for (let j = m.mentionedAgentIds.length - 1; j >= 0; j -= 1) {
        const hit = byId.get(m.mentionedAgentIds[j]);
        if (hit) return hit;
      }
    }
  }

  return pool[0]?.name ?? null;
}
