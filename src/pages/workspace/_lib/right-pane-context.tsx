import { useCallback, useState } from "react";
import { useParams } from "react-router-dom";
import {
  clampRightPaneWidth,
  DEFAULT_RIGHT_PANE_WIDTH,
  RightPaneContext,
  type AgentPaneTab,
} from "./use-right-pane.ts";

const WIDTH_STORAGE_KEY = "ga:right-pane-width";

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

export function RightPaneProvider({ children }: { children: React.ReactNode }) {
  const { roomId } = useParams();
  // Keep rooms collapsed by default unless the user explicitly toggles the assistant for rooms.
  const [companyOpen, setCompanyOpen] = useState(true);
  const [roomOpen, setRoomOpen] = useState(false);
  const [agentTab, setAgentTab] = useState<AgentPaneTab>("test");
  const [width, setWidthState] = useState<number>(readStoredWidth);

  const inRoom = Boolean(roomId);
  const open = inRoom ? roomOpen : companyOpen;
  const setOpen = (next: boolean) => {
    if (inRoom) setRoomOpen(next);
    else setCompanyOpen(next);
  };
  const toggle = () => setOpen(!open);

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
      value={{ open, setOpen, toggle, agentTab, setAgentTab, width, setWidth, resetWidth }}
    >
      {children}
    </RightPaneContext.Provider>
  );
}
