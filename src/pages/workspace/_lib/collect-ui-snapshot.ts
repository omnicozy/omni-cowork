export const UI_SNAPSHOT_MAX_CHARS = 12_000;
export const UI_SNAPSHOT_MAX_ELEMENTS = 80;

export const SENSITIVE_DOM_PATTERN =
  /passw|pwd|secret|token|api.?key|bearer|private.?key|webhook|card|cc-|credit|cvv|cvc|ssn|pin\b|otp|2fa|mfa|auth/i;

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{4,}/i,
  /\bpk_(?:live|test)_[A-Za-z0-9_-]{4,}/i,
  /\bwhsec_[A-Za-z0-9_-]{4,}/i,
  /\bxox[baprs]?-[A-Za-z0-9-]{4,}/i,
  /\bAIza[0-9A-Za-z_-]{4,}/,
  /\bBearer\s+\S+/i,
  /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/,
  /\bgh[pousr]_[A-Za-z0-9]{8,}/,
  /\bAKIA[0-9A-Z]{12,}/,
];

const INTERACTIVE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "textarea",
  "select",
  "summary",
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="combobox"]',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[contenteditable="plaintext-only"]',
].join(", ");

const EXCLUDED_ANCESTOR_SELECTOR =
  '[data-right-pane], [data-omni-cursor-overlay], [aria-hidden="true"], [hidden], [inert]';

const SIDEBAR_SELECTOR = '[data-sidebar="sidebar"], [data-omni-region="sidebar"]';

export type UiSnapshotRegion = "sidebar" | "main";

export type UiSnapshotElement = {
  uiId: string;
  region: UiSnapshotRegion;
  role: string;
  label: string;
  type?: string;
  currentValue?: string;
  checked?: boolean;
  disabled?: boolean;
};

export type WorkspaceUiSnapshot = {
  url: string;
  heading: string;
  visibleTextExcerpt: string;
  elements: UiSnapshotElement[];
};

let monotonicUiIdCounter = 0;

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function redactSensitiveValue(value: string): string {
  let out = value;
  for (const pattern of SECRET_VALUE_PATTERNS) {
    out = out.replace(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`), "[REDACTED]");
  }
  return out;
}

export function hasSecretValuePattern(value: string): boolean {
  return SECRET_VALUE_PATTERNS.some((pattern) => pattern.test(value));
}

function getAssociatedLabelText(el: Element): string {
  const doc = el.ownerDocument;
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => doc.getElementById(id)?.textContent ?? "")
      .map(normalizeWhitespace)
      .filter(Boolean);
    if (parts.length > 0) return parts.join(" ");
  }

  const id = el.id;
  if (id) {
    const labelEl = doc.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (labelEl) {
      const text = normalizeWhitespace(labelEl.textContent ?? "");
      if (text) return text;
    }
  }

  const wrappingLabel = el.closest("label");
  if (wrappingLabel) {
    const text = normalizeWhitespace(wrappingLabel.textContent ?? "");
    if (text) return text;
  }

  return "";
}

export function extractElementLabel(el: Element): string {
  const ariaLabel = el.getAttribute("aria-label");
  if (ariaLabel?.trim()) return normalizeWhitespace(ariaLabel).slice(0, 120);

  const associated = getAssociatedLabelText(el);
  if (associated) return associated.slice(0, 120);

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.placeholder?.trim()) return normalizeWhitespace(el.placeholder).slice(0, 120);
  }

  if (el instanceof HTMLSelectElement) {
    const firstOpt = el.options[el.selectedIndex] ?? el.options[0];
    if (firstOpt?.textContent?.trim()) {
      return normalizeWhitespace(firstOpt.textContent).slice(0, 120);
    }
  }

  const text = normalizeWhitespace(el.textContent ?? "");
  if (text) return text.slice(0, 120);

  const title = el.getAttribute("title");
  if (title?.trim()) return normalizeWhitespace(title).slice(0, 120);

  const name = el.getAttribute("name");
  if (name?.trim()) return normalizeWhitespace(name).slice(0, 120);

  const testId = el.getAttribute("data-testid");
  if (testId?.trim()) return normalizeWhitespace(testId).slice(0, 120);

  return "";
}

export function isSensitiveElement(el: Element, precomputedLabel?: string): boolean {
  if (el.hasAttribute("data-sensitive") || el.closest("[data-sensitive]")) {
    return true;
  }

  if (el instanceof HTMLInputElement) {
    const inputType = (el.getAttribute("type") ?? el.type ?? "text").toLowerCase();
    if (inputType === "password" || inputType === "hidden") {
      return true;
    }
  }

  const autocomplete = (el.getAttribute("autocomplete") ?? "").trim().toLowerCase();
  if (
    autocomplete &&
    (autocomplete.includes("password") ||
      autocomplete.includes("cc-") ||
      autocomplete === "one-time-code")
  ) {
    return true;
  }

  const candidates = [
    precomputedLabel,
    el.getAttribute("aria-label"),
    el.getAttribute("name"),
    el.id,
    el.getAttribute("placeholder"),
    el.getAttribute("data-testid"),
    getAssociatedLabelText(el),
  ];

  for (const candidate of candidates) {
    if (candidate && SENSITIVE_DOM_PATTERN.test(candidate)) {
      return true;
    }
  }

  return false;
}

function isHiddenByStyle(el: Element, stopAt: Element | null): boolean {
  let current: Element | null = el;
  while (current) {
    if (current.matches(EXCLUDED_ANCESTOR_SELECTOR)) {
      return true;
    }
    const win = current.ownerDocument.defaultView;
    if (win) {
      const style = win.getComputedStyle(current);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
        return true;
      }
    }
    if (current === stopAt) break;
    current = current.parentElement;
  }
  return false;
}

function hasZeroBox(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width <= 0 || rect.height <= 0;
}

function detectMeasuredLayout(roots: Element[], candidates: Element[]): boolean {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent ?? "" : "";
  if (ua && !/jsdom/i.test(ua)) {
    return true;
  }
  for (const root of roots) {
    const r = root.getBoundingClientRect();
    if (r.width > 0 || r.height > 0) return true;
  }
  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 || r.height > 0) return true;
  }
  return false;
}

export function isElementInAllowedWorkspaceRegion(el: Element): boolean {
  if (el.closest(EXCLUDED_ANCESTOR_SELECTOR)) return false;
  if (!el.closest(`${SIDEBAR_SELECTOR}, #workspace-main-stage`)) return false;
  const label = extractElementLabel(el);
  if (isSensitiveElement(el, label)) return false;
  return true;
}

function inferRoleAndType(el: Element): { role: string; type?: string } {
  const explicitRole = el.getAttribute("role");
  const tag = el.tagName.toLowerCase();

  if (el instanceof HTMLInputElement) {
    const inputType = (el.getAttribute("type") ?? el.type ?? "text").toLowerCase();
    const role =
      explicitRole ??
      (inputType === "checkbox"
        ? "checkbox"
        : inputType === "radio"
          ? "radio"
          : inputType === "search"
            ? "searchbox"
            : inputType === "range"
              ? "slider"
              : inputType === "number"
                ? "spinbutton"
                : inputType === "submit" || inputType === "button" || inputType === "reset"
                  ? "button"
                  : "textbox");
    return { role, type: inputType };
  }

  if (el instanceof HTMLTextAreaElement) {
    return { role: explicitRole ?? "textbox", type: "textarea" };
  }

  if (el instanceof HTMLSelectElement) {
    return { role: explicitRole ?? "combobox", type: "select" };
  }

  if (tag === "a") {
    return { role: explicitRole ?? "link", type: "link" };
  }

  if (tag === "button") {
    return {
      role: explicitRole ?? "button",
      type: el.getAttribute("type")?.toLowerCase() ?? "button",
    };
  }

  if (el instanceof HTMLElement && el.isContentEditable) {
    return { role: explicitRole ?? "textbox", type: "contenteditable" };
  }

  return { role: explicitRole ?? tag, type: tag };
}

function readElementValue(el: Element): { currentValue?: string; checked?: boolean } {
  if (el instanceof HTMLInputElement) {
    const inputType = (el.getAttribute("type") ?? el.type ?? "text").toLowerCase();
    if (inputType === "checkbox" || inputType === "radio") {
      return { checked: el.checked };
    }
    const raw = el.value;
    if (!raw) return {};
    return {
      currentValue: hasSecretValuePattern(raw) ? "[REDACTED]" : raw.slice(0, 160),
    };
  }

  if (el instanceof HTMLTextAreaElement) {
    const raw = el.value;
    if (!raw) return {};
    return {
      currentValue: hasSecretValuePattern(raw) ? "[REDACTED]" : raw.slice(0, 160),
    };
  }

  if (el instanceof HTMLSelectElement) {
    const selected = el.options[el.selectedIndex];
    const raw = selected?.textContent?.trim() || el.value;
    if (!raw) return {};
    return {
      currentValue: hasSecretValuePattern(raw) ? "[REDACTED]" : raw.slice(0, 160),
    };
  }

  const ariaChecked = el.getAttribute("aria-checked");
  if (ariaChecked === "true" || ariaChecked === "false") {
    return { checked: ariaChecked === "true" };
  }

  if (el instanceof HTMLElement && el.isContentEditable) {
    const raw = normalizeWhitespace(el.textContent ?? "");
    if (!raw) return {};
    return {
      currentValue: hasSecretValuePattern(raw) ? "[REDACTED]" : raw.slice(0, 160),
    };
  }

  return {};
}

function syncCounterFromDom(doc: Document): void {
  const existing = doc.querySelectorAll("[data-omni-ui-id]");
  for (const el of existing) {
    const val = el.getAttribute("data-omni-ui-id");
    if (!val) continue;
    const match = /^ui-(\d+)$/.exec(val);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > monotonicUiIdCounter) {
        monotonicUiIdCounter = n;
      }
    }
  }
}

function assignOrReuseUiId(el: Element, usedIds: Set<string>): string {
  const existing = el.getAttribute("data-omni-ui-id")?.trim();
  if (existing && !usedIds.has(existing)) {
    usedIds.add(existing);
    return existing;
  }
  monotonicUiIdCounter += 1;
  const nextId = `ui-${monotonicUiIdCounter}`;
  el.setAttribute("data-omni-ui-id", nextId);
  usedIds.add(nextId);
  return nextId;
}

function extractSafeVisibleText(root: Element, maxChars: number): string {
  const parts: string[] = [];
  let collectedLen = 0;

  const walk = (node: Node): void => {
    if (collectedLen >= maxChars) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = normalizeWhitespace(node.textContent ?? "");
      if (text) {
        parts.push(text);
        collectedLen += text.length + 1;
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE" || tag === "SVG") {
      return;
    }
    if (el.matches(`${EXCLUDED_ANCESTOR_SELECTOR}, [data-sensitive]`)) {
      return;
    }
    if (
      el instanceof HTMLInputElement &&
      ["password", "hidden"].includes((el.getAttribute("type") ?? el.type ?? "").toLowerCase())
    ) {
      return;
    }
    const win = el.ownerDocument.defaultView;
    if (win) {
      const style = win.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
        return;
      }
    }
    for (let i = 0; i < el.childNodes.length; i += 1) {
      walk(el.childNodes[i]!);
      if (collectedLen >= maxChars) break;
    }
  };

  walk(root);
  const combined = normalizeWhitespace(parts.join(" "));
  return redactSensitiveValue(combined).slice(0, maxChars);
}

function extractHeading(mainRoot: Element | null, doc: Document): string {
  if (mainRoot) {
    const headings = mainRoot.querySelectorAll('h1, h2, [role="heading"]');
    for (const h of headings) {
      if (h.closest(`${EXCLUDED_ANCESTOR_SELECTOR}, [data-sensitive]`)) continue;
      if (isHiddenByStyle(h, mainRoot)) continue;
      const text = normalizeWhitespace(h.textContent ?? "");
      if (text) return redactSensitiveValue(text).slice(0, 160);
    }
  }
  return redactSensitiveValue(normalizeWhitespace(doc.title ?? "")).slice(0, 160);
}

function collectRegionRoots(doc: Document): Array<{ region: UiSnapshotRegion; root: Element }> {
  const roots: Array<{ region: UiSnapshotRegion; root: Element }> = [];
  const sidebarCandidates = Array.from(doc.querySelectorAll(SIDEBAR_SELECTOR)).filter(
    (el) => !el.closest(EXCLUDED_ANCESTOR_SELECTOR),
  );

  // Deduplicate nested sidebar markers so elements are scanned once.
  for (const el of sidebarCandidates) {
    const isNested = sidebarCandidates.some((other) => other !== el && other.contains(el));
    if (!isNested) {
      roots.push({ region: "sidebar", root: el });
    }
  }

  const mainRoot = doc.getElementById("workspace-main-stage");
  if (mainRoot && !mainRoot.closest(EXCLUDED_ANCESTOR_SELECTOR)) {
    roots.push({ region: "main", root: mainRoot });
  }

  return roots;
}

function serializeWithCap(snapshot: WorkspaceUiSnapshot): string {
  let candidate: WorkspaceUiSnapshot = snapshot;
  let serialized = JSON.stringify(candidate);
  if (serialized.length <= UI_SNAPSHOT_MAX_CHARS) {
    return serialized;
  }

  for (const excerptBudget of [2400, 1200, 600, 0]) {
    candidate = {
      ...candidate,
      visibleTextExcerpt: candidate.visibleTextExcerpt.slice(0, excerptBudget),
    };
    serialized = JSON.stringify(candidate);
    if (serialized.length <= UI_SNAPSHOT_MAX_CHARS) {
      return serialized;
    }
  }

  const trimmedElements = [...candidate.elements];
  while (trimmedElements.length > 0 && serialized.length > UI_SNAPSHOT_MAX_CHARS) {
    trimmedElements.pop();
    candidate = { ...candidate, elements: trimmedElements };
    serialized = JSON.stringify(candidate);
  }

  if (serialized.length <= UI_SNAPSHOT_MAX_CHARS) {
    return serialized;
  }

  return JSON.stringify({
    url: candidate.url.slice(0, 200),
    heading: candidate.heading.slice(0, 100),
    visibleTextExcerpt: "",
    elements: [],
  }).slice(0, UI_SNAPSHOT_MAX_CHARS);
}

/**
 * Collects a sanitized, size-capped JSON snapshot of interactive UI elements
 * from ONLY the left sidebar and center main stage (never the right pane or overlays).
 */
export function collectWorkspaceUiSnapshot(doc: Document = document): string | undefined {
  if (typeof doc === "undefined") return undefined;

  const regionRoots = collectRegionRoots(doc);
  if (regionRoots.length === 0) return undefined;

  syncCounterFromDom(doc);

  const rawCandidates: Array<{ region: UiSnapshotRegion; root: Element; el: Element }> = [];
  const seenElements = new Set<Element>();

  for (const { region, root } of regionRoots) {
    if (isHiddenByStyle(root, doc.body)) continue;
    const matches = root.querySelectorAll(INTERACTIVE_SELECTOR);
    for (const el of matches) {
      if (seenElements.has(el)) continue;
      seenElements.add(el);
      rawCandidates.push({ region, root, el });
    }
  }

  const hasMeasuredLayout = detectMeasuredLayout(
    regionRoots.map((r) => r.root),
    rawCandidates.map((c) => c.el),
  );

  const elements: UiSnapshotElement[] = [];
  const usedIds = new Set<string>();

  for (const { region, root, el } of rawCandidates) {
    if (elements.length >= UI_SNAPSHOT_MAX_ELEMENTS) break;
    if (isHiddenByStyle(el, root)) continue;
    if (hasMeasuredLayout && hasZeroBox(el)) continue;

    const label = extractElementLabel(el);
    if (isSensitiveElement(el, label)) continue;

    const { role, type } = inferRoleAndType(el);
    const { currentValue, checked } = readElementValue(el);
    const disabled =
      el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";

    if (!label && currentValue === undefined && checked === undefined) {
      continue;
    }

    const uiId = assignOrReuseUiId(el, usedIds);
    const item: UiSnapshotElement = {
      uiId,
      region,
      role,
      label: redactSensitiveValue(label || role),
      ...(type ? { type } : {}),
      ...(currentValue !== undefined ? { currentValue } : {}),
      ...(checked !== undefined ? { checked } : {}),
      ...(disabled ? { disabled: true } : {}),
    };
    elements.push(item);
  }

  const mainRoot = regionRoots.find((r) => r.region === "main")?.root ?? null;
  const win = doc.defaultView;
  const url = win
    ? `${win.location.pathname}${win.location.search}`
    : "/";
  const heading = extractHeading(mainRoot, doc);
  const visibleTextExcerpt = mainRoot
    ? extractSafeVisibleText(mainRoot, 4_000)
    : "";

  const snapshot: WorkspaceUiSnapshot = {
    url,
    heading,
    visibleTextExcerpt,
    elements,
  };

  return serializeWithCap(snapshot);
}
