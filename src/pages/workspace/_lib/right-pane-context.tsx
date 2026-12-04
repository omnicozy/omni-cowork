import { useCallback, useState } from "react";
import {
  clampRightPaneWidth,
  DEFAULT_RIGHT_PANE_WIDTH,
  RightPaneContext,
  type AgentPaneTab,
} from "./use-right-pane.ts";

const WIDTH_STORAGE_KEY = "ga:right-pane-width";
const OPEN_STORAGE_KEY = "ga:right-pane-open";
const ACT_STORAGE_KEY = "ga:right-pane-act-enabled";

function readStoredWidth(): number {
  try {
    const raw = window.localStorage.getItem(WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_RIGHT_PANE_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_RIGHT_PANE_WIDTH;
    return clampRightPaneWidth(parsed);
  } catch {
    return DEFAULT_RIGHT_PANE_WIDTH;
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === "true";
  } catch {
    return fallback;
  }
}

export function RightPaneProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpenState] = useState<boolean>(() =>
    readStoredBool(OPEN_STORAGE_KEY, true),
  );
  const [actEnabled, setActEnabledState] = useState<boolean>(() =>
    readStoredBool(ACT_STORAGE_KEY, true),
  );
  const [agentTab, setAgentTab] = useState<AgentPaneTab>("test");
  const [width, setWidthState] = useState<number>(readStoredWidth);

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    try {
      window.localStorage.setItem(OPEN_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const toggle = useCallback(() => {
    setOpenState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(OPEN_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const setActEnabled = useCallback((next: boolean) => {
    setActEnabledState(next);
    try {
      window.localStorage.setItem(ACT_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const toggleAct = useCallback(() => {
    setActEnabledState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ACT_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const setWidth = useCallback((next: number) => {
    const clamped = clampRightPaneWidth(next);
    setWidthState(clamped);
    try {
      window.localStorage.setItem(WIDTH_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const resetWidth = useCallback(() => {
    setWidth(DEFAULT_RIGHT_PANE_WIDTH);
  }, [setWidth]);

  return (
    <RightPaneContext.Provider
      value={{
        open,
        setOpen,
        toggle,
        actEnabled,
        setActEnabled,
        toggleAct,
        agentTab,
        setAgentTab,
        width,
        setWidth,
        resetWidth,
      }}
    >
      {children}
    </RightPaneContext.Provider>
  );
}
