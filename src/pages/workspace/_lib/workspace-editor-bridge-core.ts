import { createContext, useContext } from "react";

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

export type ComposerTarget = {
  id: string;
  focus: () => void;
};

export type UndoProviderTarget = {
  id: string;
  captureUndo: () => () => void;
};

export type WorkspaceEditorBridgeValue = {
  quotes: AttachedQuote[];
  addQuote: (input: { sourceLabel: string; text: string }) => boolean;
  removeQuote: (id: string) => void;
  clearQuotes: () => void;
  registerComposer: (target: ComposerTarget) => () => void;
  registerCenterPane: (target: CenterPaneTarget) => () => void;
  registerBuildTarget: (target: BuildControlTarget) => () => void;
  registerUndoProvider: (target: UndoProviderTarget) => () => void;
  captureUndoHandlers: () => Array<() => void>;
  pushToCenterPane: (payload: DirectPushPayload) => Promise<boolean>;
  applyBuildPatch: (payload: { pushId: string; patchJson: string; targetTab?: string }) => boolean;
  canPushToCenterPane: boolean;
  hasCenterPaneTarget: () => boolean;
  getCenterPaneLabel: () => string | undefined;
  getBuildTargetTab: () => string | undefined;
};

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

export const WorkspaceEditorBridgeContext =
  createContext<WorkspaceEditorBridgeValue | null>(null);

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
