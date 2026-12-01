import { useState } from "react";
import {
  Check,
  Loader2,
  MousePointerClick,
  ShieldAlert,
  Wand2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { isCriticalBrowserAction, type BrowserAction, type ProposedBrowserAction } from "./browser-actions.ts";
import { executeBrowserStep } from "./chrome-bridge.ts";

type ProposalStatus = "pending" | "applying" | "applied" | "cancelled";

function formatActionTitle(act: BrowserAction): string {
  switch (act.type) {
    case "click":
      return `Click "${act.label}"`;
    case "click_at":
      return `Click "${act.label}"`;
    case "hover":
      return `Hover "${act.label}"`;
    case "double_click":
      return `Double-click "${act.label}"`;
    case "right_click":
      return `Right-click "${act.label}"`;
    case "clipboard":
      return act.label || `Clipboard ${act.operation}`;
    case "type_text":
      return act.label || `Type "${act.text.slice(0, 24)}"`;
    case "press_key":
      return act.label || `Press ${act.key}`;
    case "draw":
      return `${act.label} (${act.strokes.length} stroke${act.strokes.length === 1 ? "" : "s"})`;
    case "drag":
      return act.label || `Drag ${act.sourceId} to ${act.targetId}`;
    case "fill":
      return `Fill ${act.label}`;
    case "select":
      return `Select ${act.label}`;
    case "scroll":
      return `Scroll ${act.direction}`;
    case "navigate":
      return `Open ${act.url}`;
    case "switch_tab":
      return act.label || `Switch to tab ${act.tabId}`;
    case "wait":
      return act.label || "Wait for page";
  }
}

export default function ProposedActionCard({
  proposal,
  agentName = "Gaia",
  allowedTabIds = [],
  autoCompleted,
}: {
  proposal: ProposedBrowserAction;
  agentName?: string;
  allowedTabIds?: number[];
  autoCompleted?: boolean;
}) {
  const [status, setStatus] = useState<ProposalStatus>("pending");
  const [appliedLabel, setAppliedLabel] = useState("");

  if (autoCompleted) {
    return (
      <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-400">
        <Check className="size-3.5 shrink-0" />
        <span>
          {proposal.summary} ({proposal.actions.length} step{proposal.actions.length === 1 ? "" : "s"} done)
        </span>
      </div>
    );
  }

  const handleApprove = async () => {
    setStatus("applying");
    try {
      let ran = 0;
      for (const act of proposal.actions) {
        const res = await executeBrowserStep({
          action: act as unknown as Record<string, unknown>,
          agentName,
          allowedTabIds,
        });
        if (!res.ok) {
          toast.error(res.error ?? `Failed on "${act.label}"`);
          setStatus("pending");
          return;
        }
        ran += 1;
      }
      const msg = `Completed ${ran} action${ran === 1 ? "" : "s"} on page`;
      setAppliedLabel(msg);
      setStatus("applied");
      toast.success(msg);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not run browser actions");
      setStatus("pending");
    }
  };

  if (status === "cancelled") {
    return (
      <div className="mt-2 rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground">
        Action cancelled — nothing was changed on the page.
      </div>
    );
  }

  return (
    <div
      className={
        proposal.hasCritical
          ? "mt-2 rounded-xl border border-amber-500/40 bg-card p-2.5 text-xs shadow-2xs"
          : "mt-2 rounded-xl border border-blue-500/30 bg-card p-2.5 text-xs shadow-2xs"
      }
    >
      <div className="flex items-start gap-2">
        <div
          className={
            proposal.hasCritical
              ? "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-amber-500"
              : "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-blue-500/15 text-blue-500"
          }
        >
          {proposal.hasCritical ? (
            <ShieldAlert className="size-3.5" />
          ) : (
            <Wand2 className="size-3" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold text-foreground">
            {proposal.hasCritical ? "Critical Action — Approval Required" : "Proposed Page Action"}
          </p>
          <p className="text-[11px] text-muted-foreground">{proposal.summary}</p>
        </div>
      </div>

      <div className="mt-2 space-y-1.5">
        {proposal.actions.map((act, idx) => {
          const critical = isCriticalBrowserAction(act);
          return (
            <div
              key={`${act.type}-${idx}-${act.label}`}
              className="rounded-lg border border-border bg-background/70 px-2 py-1.5"
            >
              <div className="flex items-center justify-between gap-1.5">
                <p className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                  <MousePointerClick className="size-2.5 text-blue-400" />
                  {formatActionTitle(act)}
                </p>
                {critical && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-400">
                    Critical
                  </span>
                )}
              </div>
              {"value" in act && act.value && (
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-foreground">
                  {act.value}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {status === "applied" ? (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-emerald-500">
          <Check className="size-3.5" />
          <span>{appliedLabel || "Completed on page"}</span>
        </div>
      ) : (
        <div className="mt-2.5 flex items-center gap-1.5">
          <button
            type="button"
            disabled={status === "applying"}
            onClick={() => void handleApprove()}
            className={
              proposal.hasCritical
                ? "inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-amber-500 disabled:opacity-60"
                : "inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-blue-500 disabled:opacity-60"
            }
          >
            {status === "applying" ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <Check className="size-3" />
            )}
            {status === "applying" ? "Running..." : "Approve & Run"}
          </button>
          <button
            type="button"
            disabled={status === "applying"}
            onClick={() => setStatus("cancelled")}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="size-3" />
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
