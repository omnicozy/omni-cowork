import { getAgentBadgeClasses } from "@/lib/badge-styles.ts";
import { cn } from "@/lib/utils.ts";
import { useOptionalAgentCursor } from "../_lib/agent-cursor-context.tsx";

type AgentCursorPalette = {
  fill: string;
  ring: string;
  glow: string;
};

const CURSOR_PALETTES: Record<string, AgentCursorPalette> = {
  vermilion: {
    fill: "#f97316",
    ring: "border-orange-500/80 bg-orange-500/10",
    glow: "0 0 0 3px rgba(249, 115, 22, 0.28), 0 0 18px rgba(249, 115, 22, 0.4)",
  },
  teal: {
    fill: "#14b8a6",
    ring: "border-teal-500/80 bg-teal-500/10",
    glow: "0 0 0 3px rgba(20, 184, 166, 0.28), 0 0 18px rgba(20, 184, 166, 0.4)",
  },
  indigo: {
    fill: "#6366f1",
    ring: "border-indigo-500/80 bg-indigo-500/10",
    glow: "0 0 0 3px rgba(99, 102, 241, 0.28), 0 0 18px rgba(99, 102, 241, 0.4)",
  },
  amber: {
    fill: "#f59e0b",
    ring: "border-amber-500/80 bg-amber-500/10",
    glow: "0 0 0 3px rgba(245, 158, 11, 0.28), 0 0 18px rgba(245, 158, 11, 0.4)",
  },
  rose: {
    fill: "#f43f5e",
    ring: "border-rose-500/80 bg-rose-500/10",
    glow: "0 0 0 3px rgba(244, 63, 94, 0.28), 0 0 18px rgba(244, 63, 94, 0.4)",
  },
  olive: {
    fill: "#84cc16",
    ring: "border-lime-500/80 bg-lime-500/10",
    glow: "0 0 0 3px rgba(132, 204, 22, 0.28), 0 0 18px rgba(132, 204, 22, 0.4)",
  },
  chief_of_staff: {
    fill: "#3b82f6",
    ring: "border-blue-500/80 bg-blue-500/10",
    glow: "0 0 0 3px rgba(59, 130, 246, 0.28), 0 0 18px rgba(59, 130, 246, 0.4)",
  },
};

function getCursorPalette(agentColor: string, isChiefOfStaff: boolean): AgentCursorPalette {
  if (isChiefOfStaff) return CURSOR_PALETTES.chief_of_staff!;
  return CURSOR_PALETTES[agentColor] ?? CURSOR_PALETTES.vermilion!;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export default function AgentUiCursorOverlay() {
  const agentCursor = useOptionalAgentCursor();
  if (!agentCursor || !agentCursor.cursorState.visible) {
    return null;
  }

  const { x, y, agentName, agentColor, thought, targetRect } = agentCursor.cursorState;
  const isChiefOfStaff = agentName === "Chief of Staff";
  const palette = getCursorPalette(agentColor, isChiefOfStaff);
  const badgeClasses = getAgentBadgeClasses(agentColor, isChiefOfStaff);

  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const pillMaxWidth = Math.min(280, Math.max(160, vw - 24));
  const pillLeft = clamp(x + 18, 12, Math.max(12, vw - pillMaxWidth - 12));
  const pillTop = clamp(y + 20, 12, Math.max(12, vh - 48));

  return (
    <div
      data-omni-cursor-overlay
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[100] overflow-hidden"
    >
      {targetRect && (
        <div
          className={cn(
            "fixed rounded-lg border-2 transition-all duration-200",
            palette.ring,
          )}
          style={{
            left: Math.max(0, targetRect.left - 4),
            top: Math.max(0, targetRect.top - 4),
            width: targetRect.width + 8,
            height: targetRect.height + 8,
            boxShadow: palette.glow,
          }}
        />
      )}

      <div
        className="fixed top-0 left-0 drop-shadow-md"
        style={{
          transform: `translate3d(${x}px, ${y}px, 0)`,
          transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="-translate-x-0.5 -translate-y-0.5"
        >
          <path
            d="M4 3L20 11.5L12.5 13.8L9.8 21L4 3Z"
            fill={palette.fill}
            stroke="#ffffff"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      <div
        className={cn(
          "fixed flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-lg backdrop-blur-md",
          badgeClasses,
        )}
        style={{
          left: pillLeft,
          top: pillTop,
          maxWidth: pillMaxWidth,
          transition:
            "left 280ms cubic-bezier(0.22, 1, 0.36, 1), top 280ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <span className="truncate">
          {agentName} · {thought}
        </span>
      </div>
    </div>
  );
}
