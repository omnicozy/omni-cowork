import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Quote } from "lucide-react";
import { useOptionalWorkspaceEditorBridge } from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";

type ActiveQuoteCandidate = {
  text: string;
  sourceLabel: string;
  x: number;
  y: number;
  isInput: boolean;
  inputEl?: HTMLTextAreaElement | HTMLInputElement;
};

function findQuoteSourceLabel(node: Node | null): string | null {
  let el: Element | null =
    node instanceof Element ? node : (node?.parentElement ?? null);
  if (!el) return null;
  if (el.closest("[data-chat-composer]") || el.closest("[data-quote-overlay]")) {
    return null;
  }
  const sourceEl = el.closest("[data-quote-source]");
  if (!sourceEl) return null;
  const label = sourceEl.getAttribute("data-quote-source")?.trim();
  return label || "Selection";
}

function getIsMac(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export default function SelectionQuoteOverlay() {
  const bridge = useOptionalWorkspaceEditorBridge();
  const [candidate, setCandidate] = useState<ActiveQuoteCandidate | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const isMac = getIsMac();

  const readCurrentSelection = useCallback((): ActiveQuoteCandidate | null => {
    const activeEl = document.activeElement;

    // 1. Textarea / Input selection
    if (
      activeEl instanceof HTMLTextAreaElement ||
      (activeEl instanceof HTMLInputElement &&
        (!activeEl.type ||
          ["text", "search", "url", "email", "tel"].includes(activeEl.type)))
    ) {
      const start = activeEl.selectionStart ?? 0;
      const end = activeEl.selectionEnd ?? 0;
      if (start !== end) {
        const text = activeEl.value.slice(start, end).trim();
        const sourceLabel = findQuoteSourceLabel(activeEl);
        if (text && sourceLabel) {
          const rect = activeEl.getBoundingClientRect();
          const ptr = lastPointerRef.current;
          const ptrInside =
            ptr &&
            ptr.x >= rect.left - 20 &&
            ptr.x <= rect.right + 20 &&
            ptr.y >= rect.top - 20 &&
            ptr.y <= rect.bottom + 20;
          const x = ptrInside ? ptr.x : rect.left + rect.width / 2;
          const y = ptrInside ? ptr.y + 8 : rect.bottom;
          return { text, sourceLabel, x, y, isInput: true, inputEl: activeEl };
        }
      }
      return null;
    }

    // 2. Normal DOM text selection
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const text = sel.toString().trim();
    if (!text) return null;

    const range = sel.getRangeAt(0);
    const sourceLabel =
      findQuoteSourceLabel(range.commonAncestorContainer) ??
      findQuoteSourceLabel(range.startContainer) ??
      findQuoteSourceLabel(range.endContainer);
    if (!sourceLabel) return null;

    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;

    // Anchor at the end (bottom) of the selection so large scrolled selections stay reachable.
    const clientRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 0 || r.height > 0,
    );
    const endRect = clientRects.length > 0 ? clientRects[clientRects.length - 1] : rect;
    const ptr = lastPointerRef.current;
    const ptrNearEnd =
      ptr &&
      ptr.x >= endRect.left - 40 &&
      ptr.x <= endRect.right + 40 &&
      ptr.y >= endRect.top - 24 &&
      ptr.y <= endRect.bottom + 24;

    return {
      text,
      sourceLabel,
      x: ptrNearEnd ? ptr.x : endRect.left + endRect.width / 2,
      y: endRect.bottom,
      isInput: false,
    };
  }, []);

  const commitQuote = useCallback(
    (target: ActiveQuoteCandidate) => {
      if (!bridge) return;
      bridge.addQuote({ sourceLabel: target.sourceLabel, text: target.text });
      if (target.isInput && target.inputEl) {
        const end = target.inputEl.selectionEnd ?? target.inputEl.value.length;
        try {
          target.inputEl.setSelectionRange(end, end);
        } catch {
          // Ignore inputs that disallow setSelectionRange
        }
      } else {
        window.getSelection()?.removeAllRanges();
      }
      setCandidate(null);
    },
    [bridge],
  );

  useEffect(() => {
    if (!bridge) return;

    let timerId: number | null = null;
    const update = () => {
      const next = readCurrentSelection();
      setCandidate(next);
    };

    const scheduleUpdate = () => {
      requestAnimationFrame(update);
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(update, 0);
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("[data-quote-overlay]")) {
        return;
      }
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      scheduleUpdate();
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("[data-quote-overlay]")) {
        return;
      }
      // Preserve current selection/quote overlay when Shift-clicking or Ctrl/Cmd-clicking to extend/modify selection.
      if (e.shiftKey || e.ctrlKey || e.metaKey) return;
      setCandidate(null);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCandidate(null);
        return;
      }
      if (
        e.shiftKey ||
        e.key === "Shift" ||
        e.key.startsWith("Arrow") ||
        e.key === "a" ||
        e.key === "A"
      ) {
        scheduleUpdate();
      }
    };

    const handleSelectionChange = () => {
      const next = readCurrentSelection();
      if (!next) {
        setCandidate(null);
      } else {
        setCandidate(next);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        const current = readCurrentSelection();
        if (!current) return;
        e.preventDefault();
        commitQuote(current);
      }
    };

    const handleScrollOrResize = () => {
      scheduleUpdate();
    };

    document.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keyup", handleKeyUp);
    document.addEventListener("selectionchange", handleSelectionChange);
    document.addEventListener("select", scheduleUpdate, true);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keyup", handleKeyUp);
      document.removeEventListener("selectionchange", handleSelectionChange);
      document.removeEventListener("select", scheduleUpdate, true);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [bridge, readCurrentSelection, commitQuote]);

  if (!bridge || !candidate || typeof document === "undefined") {
    return null;
  }

  const pillWidth = 128;
  const pillHeight = 32;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;

  const clampedLeft = Math.max(
    12,
    Math.min(candidate.x - pillWidth / 2, vw - pillWidth - 12),
  );
  // Prefer placing the pill right below the end (bottom) of the selection; clamp inside viewport.
  let top = candidate.y + 8;
  if (top > vh - pillHeight - 12) {
    top = Math.max(12, Math.min(candidate.y - pillHeight - 12, vh - pillHeight - 12));
  }
  top = Math.max(12, Math.min(top, vh - pillHeight - 12));

  return createPortal(
    <div
      data-quote-overlay
      style={{ left: clampedLeft, top }}
      className="fixed z-50 animate-in fade-in-0 zoom-in-95 duration-100"
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => commitQuote(candidate)}
        className="flex cursor-pointer items-center gap-1.5 rounded-full border border-zinc-700/70 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-50 shadow-lg transition-transform hover:scale-[1.02] hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:border-zinc-300/70 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
      >
        <Quote className="size-3 shrink-0 opacity-80" />
        <span>Quote</span>
        <kbd className="rounded bg-white/15 px-1 py-0.5 font-mono text-[10px] leading-none text-zinc-200 dark:bg-black/10 dark:text-zinc-700">
          {isMac ? "⌘L" : "Ctrl+L"}
        </kbd>
      </button>
    </div>,
    document.body,
  );
}
