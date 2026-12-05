import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import SelectionQuoteOverlay from "@/components/selection-quote-overlay.tsx";
import {
  WorkspaceEditorBridgeContext,
  type AttachedQuote,
  type BuildControlTarget,
  type CenterPaneTarget,
  type ComposerTarget,
  type DirectPushPayload,
  type UndoProviderTarget,
  type WorkspaceEditorBridgeValue,
} from "./workspace-editor-bridge-core.ts";

const MAX_QUOTES = 6;
const MAX_QUOTE_CHARS = 1200;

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
  const undoProvidersRef = useRef<UndoProviderTarget[]>([]);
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

  const registerUndoProvider = useCallback((target: UndoProviderTarget) => {
    undoProvidersRef.current = [
      ...undoProvidersRef.current.filter((u) => u.id !== target.id),
      target,
    ];
    return () => {
      undoProvidersRef.current = undoProvidersRef.current.filter(
        (u) => u.id !== target.id,
      );
    };
  }, []);

  const captureUndoHandlers = useCallback((): Array<() => void> => {
    const handlers: Array<() => void> = [];
    for (const provider of undoProvidersRef.current) {
      try {
        const restore = provider.captureUndo();
        if (typeof restore === "function") {
          handlers.push(restore);
        }
      } catch {
        // Ignore snapshot capture failure from unmounting providers.
      }
    }
    return handlers;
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
      registerUndoProvider,
      captureUndoHandlers,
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
      registerUndoProvider,
      captureUndoHandlers,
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
