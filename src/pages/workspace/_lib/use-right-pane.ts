import { createContext, useContext } from "react";

export type AgentPaneTab = "test" | "assistant";

export const DEFAULT_RIGHT_PANE_WIDTH = 400;
export const MIN_RIGHT_PANE_WIDTH = 300;

export function clampRightPaneWidth(width: number): number {
  const maxWidth =
    typeof window !== "undefined"
      ? Math.max(460, Math.round(window.innerWidth * 0.6))
      : 760;
  return Math.min(maxWidth, Math.max(MIN_RIGHT_PANE_WIDTH, Math.round(width)));
}

export type RightPaneValue = {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  actEnabled: boolean;
  setActEnabled: (enabled: boolean) => void;
  toggleAct: () => void;
  agentTab: AgentPaneTab;
  setAgentTab: (tab: AgentPaneTab) => void;
  width: number;
  setWidth: (width: number) => void;
  resetWidth: () => void;
};

export const RightPaneContext = createContext<RightPaneValue | null>(null);

export function useRightPane(): RightPaneValue | null {
  return useContext(RightPaneContext);
}
