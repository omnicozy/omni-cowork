export type ActiveTabMeta = {
  id?: number | null;
  url: string;
  title: string;
  favIconUrl?: string;
  restricted?: boolean;
  isPreview?: boolean;
};

export type DetectedPageField = {
  id: string;
  label: string;
  kind: string;
  placeholder?: string;
};

export type DetectedPageElement = {
  id: string;
  kind: string;
  label: string;
};

export type PinnedTabInfo = {
  id: number;
  title: string;
  url: string;
  favIconUrl?: string;
  active?: boolean;
};

export type PinnedTabContext = {
  tabId: number;
  title: string;
  url: string;
  text?: string;
  fields?: DetectedPageField[];
  elements?: DetectedPageElement[];
};

export type CapturedPageContext = {
  url: string;
  title: string;
  selection?: string;
  text?: string;
  screenshotDataUrl?: string;
  fields?: DetectedPageField[];
  elements?: DetectedPageElement[];
  pinnedTabs?: PinnedTabContext[];
  canAct?: boolean;
};

type ChromeRuntimeLike = {
  id?: string;
  sendMessage: (message: unknown) => Promise<unknown>;
  onMessage?: {
    addListener: (fn: (message: unknown) => void) => void;
    removeListener: (fn: (message: unknown) => void) => void;
  };
};

type ChromeGlobal = {
  runtime?: ChromeRuntimeLike;
  tabs?: {
    create: (opts: { url: string }) => Promise<unknown>;
  };
};

function getChrome(): ChromeGlobal | undefined {
  return (globalThis as { chrome?: ChromeGlobal }).chrome;
}

export function isChromeExtension(): boolean {
  const c = getChrome();
  return Boolean(c?.runtime?.id && typeof c.runtime.sendMessage === "function");
}

export async function getActiveTabMeta(): Promise<ActiveTabMeta | null> {
  if (!isChromeExtension()) {
    return {
      url: window.location.href,
      title: document.title || "GrowthAgents Preview",
      restricted: false,
      isPreview: true,
    };
  }
  try {
    const res = (await getChrome()!.runtime!.sendMessage({
      type: "GET_ACTIVE_TAB_META",
    })) as { ok?: boolean; tab?: ActiveTabMeta } | undefined;
    return res?.ok && res.tab ? res.tab : null;
  } catch {
    return null;
  }
}

export async function extractPageContext(
  tabId?: number,
  allowedTabIds?: number[],
): Promise<{
  ok: boolean;
  pageContext?: CapturedPageContext;
  favIconUrl?: string;
  restricted?: boolean;
  error?: string;
}> {
  if (!isChromeExtension()) {
    const selection = (window.getSelection?.()?.toString() ?? "").trim().slice(0, 4000);
    return {
      ok: true,
      pageContext: {
        url: window.location.href,
        title: document.title || "GrowthAgents Side Panel Preview",
        selection: selection || undefined,
        text: "Running in local browser preview mode. Load dist-extension in Chrome to read any open website tab.",
        fields: [
          { id: "f1", label: "Subject", kind: "input", placeholder: "Email subject" },
          { id: "f2", label: "Message Body", kind: "textarea", placeholder: "Write your message..." },
        ],
        elements: [
          { id: "e1", kind: "button", label: "Save Draft" },
          { id: "e2", kind: "button", label: "Send Message" },
        ],
      },
    };
  }
  try {
    const res = (await getChrome()!.runtime!.sendMessage({
      type: "EXTRACT_PAGE_CONTEXT",
      tabId,
      allowedTabIds,
    })) as
      | {
          ok?: boolean;
          pageContext?: CapturedPageContext;
          favIconUrl?: string;
          restricted?: boolean;
          error?: string;
        }
      | undefined;
    if (!res?.ok || !res.pageContext) {
      return {
        ok: false,
        restricted: res?.restricted,
        error: res?.error ?? "Could not read this tab.",
      };
    }
    return {
      ok: true,
      pageContext: res.pageContext,
      favIconUrl: res.favIconUrl,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not read this tab.",
    };
  }
}

export async function captureTabScreenshot(): Promise<{
  ok: boolean;
  screenshotDataUrl?: string;
  error?: string;
}> {
  if (!isChromeExtension()) {
    return {
      ok: false,
      error: "Tab screenshots are available when loaded as a Chrome Extension.",
    };
  }
  try {
    const res = (await getChrome()!.runtime!.sendMessage({
      type: "CAPTURE_SCREENSHOT",
    })) as { ok?: boolean; screenshotDataUrl?: string; error?: string } | undefined;
    if (!res?.ok || !res.screenshotDataUrl) {
      return { ok: false, error: res?.error ?? "Could not capture tab screenshot." };
    }
    return { ok: true, screenshotDataUrl: res.screenshotDataUrl };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not capture tab screenshot.",
    };
  }
}

export async function insertTextIntoPage(text: string): Promise<{
  ok: boolean;
  targetLabel?: string;
  isPreview?: boolean;
  error?: string;
}> {
  if (!isChromeExtension()) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard may be unavailable in headless tests; continue preview success cleanly.
    }
    return { ok: true, targetLabel: "clipboard (preview mode)", isPreview: true };
  }
  try {
    const res = (await getChrome()!.runtime!.sendMessage({
      type: "INSERT_TEXT_INTO_PAGE",
      text,
    })) as { ok?: boolean; targetLabel?: string; error?: string } | undefined;
    if (!res?.ok) {
      return { ok: false, error: res?.error ?? "Could not insert text into this page." };
    }
    return { ok: true, targetLabel: res.targetLabel };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not insert text into this page.",
    };
  }
}

export async function applyBrowserActions(
  actions: { type: "fill"; fieldId: string; value: string }[],
): Promise<{
  ok: boolean;
  appliedCount?: number;
  skippedCount?: number;
  isPreview?: boolean;
  error?: string;
}> {
  if (!isChromeExtension()) {
    return { ok: true, appliedCount: actions.length, skippedCount: 0, isPreview: true };
  }
  try {
    const res = (await getChrome()!.runtime!.sendMessage({
      type: "APPLY_BROWSER_ACTIONS",
      actions,
    })) as
      | { ok?: boolean; appliedCount?: number; skippedCount?: number; error?: string }
      | undefined;
    if (!res?.ok) {
      return { ok: false, error: res?.error ?? "Could not apply actions on this page." };
    }
    return { ok: true, appliedCount: res.appliedCount, skippedCount: res.skippedCount };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not apply actions on this page.",
    };
  }
}

export async function listOpenTabs(): Promise<PinnedTabInfo[]> {
  if (!isChromeExtension()) return [];
  try {
    const res = (await getChrome()!.runtime!.sendMessage({
      type: "LIST_OPEN_TABS",
    })) as { ok?: boolean; tabs?: PinnedTabInfo[] } | undefined;
    return res?.ok && Array.isArray(res.tabs) ? res.tabs : [];
  } catch {
    return [];
  }
}

export async function executeBrowserStep(params: {
  action: Record<string, unknown>;
  agentName?: string;
  tabId?: number;
  allowedTabIds?: number[];
}): Promise<{ ok: boolean; detail?: string; error?: string; isPreview?: boolean }> {
  if (!isChromeExtension()) {
    return {
      ok: true,
      detail: `Preview: ${String(params.action.label || params.action.type)}`,
      isPreview: true,
    };
  }
  try {
    const res = (await getChrome()!.runtime!.sendMessage({
      type: "EXECUTE_BROWSER_STEP",
      action: params.action,
      agentName: params.agentName,
      tabId: params.tabId,
      allowedTabIds: params.allowedTabIds,
    })) as { ok?: boolean; detail?: string; error?: string } | undefined;
    if (!res?.ok) {
      return { ok: false, error: res?.error ?? "Could not run browser step." };
    }
    return { ok: true, detail: res.detail };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not run browser step.",
    };
  }
}

export async function setAgentOverlay(params: {
  agentName?: string;
  label: string;
  tabId?: number;
  allowedTabIds?: number[];
}): Promise<void> {
  if (!isChromeExtension()) return;
  try {
    await getChrome()!.runtime!.sendMessage({
      type: "SET_AGENT_OVERLAY",
      agentName: params.agentName,
      label: params.label,
      tabId: params.tabId,
      allowedTabIds: params.allowedTabIds,
    });
  } catch {
    // Ignore cleanly.
  }
}

export async function hideAgentCursor(tabId?: number, allowedTabIds?: number[]): Promise<void> {
  if (!isChromeExtension()) return;
  try {
    await getChrome()!.runtime!.sendMessage({
      type: "HIDE_AGENT_CURSOR",
      tabId,
      allowedTabIds,
    });
  } catch {
    // Ignore cleanly.
  }
}

export function subscribeToTabChanges(onChange: (tab: ActiveTabMeta) => void): () => void {
  if (!isChromeExtension()) return () => {};
  const runtime = getChrome()?.runtime;
  if (!runtime?.onMessage) return () => {};
  const listener = (message: unknown) => {
    const msg = message as { type?: string; tab?: ActiveTabMeta } | null;
    if (msg?.type === "ACTIVE_TAB_CHANGED" && msg.tab) {
      onChange(msg.tab);
    }
  };
  runtime.onMessage.addListener(listener);
  return () => runtime.onMessage?.removeListener(listener);
}

export function getMainWebAppBaseUrl(): string {
  const base = (import.meta.env.VITE_APP_URL as string | undefined) || "http://localhost:5173";
  return base.replace(/\/$/, "");
}

export function openMainWebApp(path = "") {
  const url = `${getMainWebAppBaseUrl()}${path}`;
  const c = getChrome();
  if (isChromeExtension() && c?.tabs?.create) {
    void c.tabs.create({ url });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
