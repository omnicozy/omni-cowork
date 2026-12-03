import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import SelectionQuoteOverlay from "@/components/selection-quote-overlay.tsx";

export type AttachedQuote = {
  id: string;
  sourceLabel: string;
  text: string;
};

export type DirectPushPayload = {
  pushId: string;
  markdown: string;
  title?: string;
  sourceLabel?: string;
};

export type CenterPaneTarget = {
  id: string;
  label: string;
  applyPush: (
    payload: DirectPushPayload,
  ) => Promise<(() => void) | void> | (() => void) | void;
};

export type BuildControlTarget = {
  id: string;
  tab: string;
  label: string;
  applyPatch: (patch: Record<string, unknown>) => (() => void) | void;
};

type ComposerTarget = {
  id: string;
  focus: () => void;
};

type WorkspaceEditorBridgeValue = {
  quotes: AttachedQuote[];
  addQuote: (input: { sourceLabel: string; text: string }) => boolean;
  removeQuote: (id: string) => void;
  clearQuotes: () => void;
  registerComposer: (target: ComposerTarget) => () => void;
  registerCenterPane: (target: CenterPaneTarget) => () => void;
  registerBuildTarget: (target: BuildControlTarget) => () => void;
  pushToCenterPane: (payload: DirectPushPayload) => Promise<boolean>;
  applyBuildPatch: (payload: { pushId: string; patchJson: string; targetTab?: string }) => boolean;
  canPushToCenterPane: boolean;
  hasCenterPaneTarget: () => boolean;
  getCenterPaneLabel: () => string | undefined;
  getBuildTargetTab: () => string | undefined;
};

const MAX_QUOTES = 6;
const MAX_QUOTE_CHARS = 1200;

export function formatQuotesForMessage(
  quotes: AttachedQuote[],
  messageText: string,
): string {
  const trimmedMsg = messageText.trim();
  if (quotes.length === 0) return trimmedMsg;

  const formattedQuotes = quotes
    .map((q) => {
      const quotedLines = q.text
        .trim()
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join("\n");
      return `[Quoted from "${q.sourceLabel}":\n${quotedLines}]`;
    })
    .join("\n\n");

  return trimmedMsg ? `${formattedQuotes}\n\n${trimmedMsg}` : formattedQuotes;
}

export type ParsedQuotedSnippet = {
  sourceLabel: string;
  preview: string;
  fullText: string;
};

/**
 * Extracts leading `[Quoted from "...":\n> ...\n]` blocks from a sent chat message
 * so the UI bubble can render Antigravity-style compact expandable quote bars
 * while the full quoted text remains stored for the AI.
 */
export function parseQuotedMessage(text: string): {
  quotes: ParsedQuotedSnippet[];
  displayText: string;
} {
  const quotes: ParsedQuotedSnippet[] = [];
  let rest = text;
  const headerPattern = /^\s*\[Quoted? from (?:"([^"]+)"|([^:\]]+)):\r?\n/;

  while (true) {
    const headerMatch = rest.match(headerPattern);
    if (!headerMatch) break;

    const sourceLabel = (headerMatch[1] ?? headerMatch[2] ?? "").trim() || "Selection";
    let cursor = headerMatch[0].length;
    const collectedLines: string[] = [];
    let closed = false;

    while (cursor < rest.length) {
      const nextNl = rest.indexOf("\n", cursor);
      const lineEnd = nextNl === -1 ? rest.length : nextNl;
      const rawLine = rest.slice(cursor, lineEnd).replace(/\r$/, "");

      if (rawLine.trim() === "]") {
        cursor = nextNl === -1 ? rest.length : nextNl + 1;
        closed = true;
        break;
      }

      if (!rawLine.startsWith(">")) {
        break;
      }

      const contentLine = rawLine.replace(/^>\s?/, "");
      if (contentLine.endsWith("]")) {
        collectedLines.push(contentLine.slice(0, -1));
        cursor = nextNl === -1 ? rest.length : nextNl + 1;
        closed = true;
        break;
      }

      collectedLines.push(contentLine);
      if (nextNl === -1) {
        cursor = rest.length;
        break;
      }
      cursor = nextNl + 1;
    }

    if (!closed) {
      break;
    }

    const fullText = collectedLines.join("\n").trim();
    const preview = fullText
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\s+/g, " ")
      .trim();

    quotes.push({ sourceLabel, preview, fullText });
    rest = rest.slice(cursor).replace(/^\s+/, "");
  }

  return { quotes, displayText: rest.trim() };
}

export function stripQuotedBlocks(text: string): {
  displayText: string;
  quotedSources: string[];
} {
  const { quotes, displayText } = parseQuotedMessage(text);
  const quotedSources: string[] = [];
  for (const q of quotes) {
    if (!quotedSources.includes(q.sourceLabel)) {
      quotedSources.push(q.sourceLabel);
    }
  }
  return { displayText, quotedSources };
}

const WorkspaceEditorBridgeContext =
  createContext<WorkspaceEditorBridgeValue | null>(null);

export function WorkspaceEditorBridgeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [quotes, setQuotes] = useState<AttachedQuote[]>([]);
  const [canPushToCenterPane, setCanPushToCenterPane] = useState(false);
  const composersRef = useRef<ComposerTarget[]>([]);
  const centerPanesRef = useRef<CenterPaneTarget[]>([]);
  const buildTargetsRef = useRef<BuildControlTarget[]>([]);
  const appliedPushIdsRef = useRef<Set<string>>(new Set());

  const focusActiveComposer = useCallback(() => {
    const active = composersRef.current.at(-1);
    if (active) {
      requestAnimationFrame(() => active.focus());
    }
  }, []);

  const addQuote = useCallback(
    (input: { sourceLabel: string; text: string }): boolean => {
      const cleaned = input.text.trim().slice(0, MAX_QUOTE_CHARS);
      if (!cleaned) return false;
      const sourceLabel = input.sourceLabel.trim() || "Selection";

      let added = false;
      let hitLimit = false;

      setQuotes((prev) => {
        if (
          prev.some(
            (q) => q.sourceLabel === sourceLabel && q.text === cleaned,
          )
        ) {
          added = true;
          return prev;
        }
        if (prev.length >= MAX_QUOTES) {
          hitLimit = true;
          return prev;
        }
        added = true;
        return [
          ...prev,
          {
            id:
              typeof crypto !== "undefined" && "randomUUID" in crypto
                ? crypto.randomUUID()
                : `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            sourceLabel,
            text: cleaned,
          },
        ];
      });

      if (hitLimit) {
        toast.info(`You can attach up to ${MAX_QUOTES} quotes at once.`);
        focusActiveComposer();
        return false;
      }

      focusActiveComposer();
      return added;
    },
    [focusActiveComposer],
  );

  const removeQuote = useCallback((id: string) => {
    setQuotes((prev) => prev.filter((q) => q.id !== id));
  }, []);

  const clearQuotes = useCallback(() => {
    setQuotes([]);
  }, []);

  const registerComposer = useCallback((target: ComposerTarget) => {
    composersRef.current = [
      ...composersRef.current.filter((c) => c.id !== target.id),
      target,
    ];
    return () => {
      composersRef.current = composersRef.current.filter(
        (c) => c.id !== target.id,
      );
    };
  }, []);

  const registerCenterPane = useCallback((target: CenterPaneTarget) => {
    centerPanesRef.current = [
      ...centerPanesRef.current.filter((p) => p.id !== target.id),
      target,
    ];
    setCanPushToCenterPane(centerPanesRef.current.length > 0);
    return () => {
      centerPanesRef.current = centerPanesRef.current.filter(
        (p) => p.id !== target.id,
      );
      setCanPushToCenterPane(centerPanesRef.current.length > 0);
    };
  }, []);

  const hasCenterPaneTarget = useCallback(
    () => centerPanesRef.current.length > 0,
    [],
  );

  const getCenterPaneLabel = useCallback(
    () => centerPanesRef.current.at(-1)?.label,
    [],
  );

  const getBuildTargetTab = useCallback(
    () => buildTargetsRef.current.at(-1)?.tab,
    [],
  );

  const registerBuildTarget = useCallback((target: BuildControlTarget) => {
    buildTargetsRef.current = [
      ...buildTargetsRef.current.filter((b) => b.id !== target.id),
      target,
    ];
    return () => {
      buildTargetsRef.current = buildTargetsRef.current.filter(
        (b) => b.id !== target.id,
      );
    };
  }, []);

  const applyBuildPatch = useCallback(
    (payload: { pushId: string; patchJson: string; targetTab?: string }): boolean => {
      if (appliedPushIdsRef.current.has(payload.pushId)) return false;
      const target = buildTargetsRef.current.at(-1);
      if (!target) return false;
      if (payload.targetTab && target.tab !== payload.targetTab) return false;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(payload.patchJson) as Record<string, unknown>;
      } catch {
        return false;
      }

      appliedPushIdsRef.current.add(payload.pushId);
      try {
        const undo = target.applyPatch(parsed);
        const heading = `Updated ${target.label} (unsaved draft)`;
        if (typeof undo === "function") {
          toast.success(heading, {
            action: {
              label: "Undo",
              onClick: () => undo(),
            },
          });
        } else {
          toast.success(heading);
        }
        return true;
      } catch (err) {
        appliedPushIdsRef.current.delete(payload.pushId);
        toast.error(
          err instanceof Error
            ? err.message
            : `Could not update ${target.label}`,
        );
        return false;
      }
    },
    [],
  );

  const pushToCenterPane = useCallback(
    async (payload: DirectPushPayload): Promise<boolean> => {
      if (!payload.markdown.trim()) return false;
      if (appliedPushIdsRef.current.has(payload.pushId)) return false;

      const target = centerPanesRef.current.at(-1);
      if (!target) return false;

      appliedPushIdsRef.current.add(payload.pushId);
      try {
        const undo = await target.applyPush(payload);
        const heading = payload.title
          ? `Updated ${target.label}: ${payload.title}`
          : `Updated ${target.label}`;
        if (typeof undo === "function") {
          toast.success(heading, {
            action: {
              label: "Undo",
              onClick: () => undo(),
            },
          });
        } else {
          toast.success(heading);
        }
        return true;
      } catch (err) {
        appliedPushIdsRef.current.delete(payload.pushId);
        toast.error(
          err instanceof Error
            ? err.message
            : `Could not apply update to ${target.label}`,
        );
        return false;
      }
    },
    [],
  );

  const value = useMemo<WorkspaceEditorBridgeValue>(
    () => ({
      quotes,
      addQuote,
      removeQuote,
      clearQuotes,
      registerComposer,
      registerCenterPane,
      registerBuildTarget,
      pushToCenterPane,
      applyBuildPatch,
      canPushToCenterPane,
      hasCenterPaneTarget,
      getCenterPaneLabel,
      getBuildTargetTab,
    }),
    [
      quotes,
      addQuote,
      removeQuote,
      clearQuotes,
      registerComposer,
      registerCenterPane,
      registerBuildTarget,
      pushToCenterPane,
      applyBuildPatch,
      canPushToCenterPane,
      hasCenterPaneTarget,
      getCenterPaneLabel,
      getBuildTargetTab,
    ],
  );

  return (
    <WorkspaceEditorBridgeContext.Provider value={value}>
      {children}
      <SelectionQuoteOverlay />
    </WorkspaceEditorBridgeContext.Provider>
  );
}

export function useWorkspaceEditorBridge(): WorkspaceEditorBridgeValue {
  const ctx = useContext(WorkspaceEditorBridgeContext);
  if (!ctx) {
    throw new Error(
      "useWorkspaceEditorBridge must be used inside WorkspaceEditorBridgeProvider",
    );
  }
  return ctx;
}

export function useOptionalWorkspaceEditorBridge(): WorkspaceEditorBridgeValue | null {
  return useContext(WorkspaceEditorBridgeContext);
}
