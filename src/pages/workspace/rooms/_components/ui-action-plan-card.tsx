import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Compass,
  Keyboard,
  ListFilter,
  MousePointerClick,
  Play,
  ShieldAlert,
  Square,
  ToggleRight,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { UiActionPlan, UiActionType } from "@/convex/schema/rooms.ts";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getAgentBadgeClasses } from "@/lib/badge-styles.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import {
  type StepProgressStatus,
  useOptionalAgentCursor,
} from "@/pages/workspace/_lib/agent-cursor-context.tsx";

const ACTION_META: Record<
  UiActionType,
  { label: string; icon: typeof MousePointerClick }
> = {
  click: { label: "Click", icon: MousePointerClick },
  type: { label: "Type", icon: Keyboard },
  toggle: { label: "Toggle", icon: ToggleRight },
  select: { label: "Select", icon: ListFilter },
  scroll: { label: "Scroll", icon: ArrowDownUp },
  navigate: { label: "Navigate", icon: Compass },
};

const NEGATED_HIGH_RISK_RE =
  /\b(?:without|not|no|never|don'?t|do\s+not|skip|avoid)\s+(?:deleting|delete|trashing|trash|destroying|destroy|purging|purge|erasing|erase|removing|remove|sending|send|broadcasting|broadcast|dispatching|dispatch|paying|pay|charging|charge|refunding|refund|purchasing|purchase|buying|buy|transferring|transfer|subscribing|subscribe)\b/gi;

const BENIGN_UI_CHIP_REMOVAL_RE =
  /\b(?:remove|removing|removed)\s+(?:[\w'-]+\s+){0,5}(?:tag|tags|chip|chips|pill|pills|label|labels|prompt|prompts|item|items|filter|filters|badge|badges|option|options|selection|field|fields|block|blocks|attachment|attachments)\b/gi;

const HIGH_RISK_ACTION_PATTERN =
  /\b(?:delete|deleting|deleted|trash|trashing|destroy|destroying|purge|purging|erase|erasing|remove|removing|removed|send|sending|sent|broadcast|broadcasting|dispatch|dispatching|pay|paying|paid|payment|checkout|purchase|purchasing|buy|buying|charge|charging|refund|refunding|transfer|transferring|subscribe|subscribing|upgrade\s+plan)\b/i;

function textRequiresApproval(text: string | undefined): boolean {
  if (!text) return false;
  const cleaned = text
    .replace(NEGATED_HIGH_RISK_RE, " ")
    .replace(BENIGN_UI_CHIP_REMOVAL_RE, " ");
  return HIGH_RISK_ACTION_PATTERN.test(cleaned);
}

function isDestructivePlan(plan: UiActionPlan): boolean {
  if (plan.steps.some((step) => step.destructive)) return true;
  if (textRequiresApproval(plan.summary)) return true;
  return plan.steps.some(
    (step) => textRequiresApproval(step.targetLabel) || textRequiresApproval(step.thought),
  );
}

function deriveStepStatus(
  plan: UiActionPlan,
  stepId: string,
  index: number,
  liveStepStatuses: Record<string, StepProgressStatus> | undefined,
): StepProgressStatus {
  if (liveStepStatuses?.[stepId]) {
    return liveStepStatuses[stepId]!;
  }
  if (plan.status === "completed") return "done";
  if (plan.status === "stopped") {
    const doneCount = plan.completedSteps ?? 0;
    return index < doneCount ? "done" : "stopped";
  }
  if (plan.status === "cancelled") {
    return "stopped";
  }
  return "pending";
}

function StepStatusIcon({ status }: { status: StepProgressStatus }) {
  switch (status) {
    case "active":
      return <Spinner className="size-3.5 shrink-0 text-primary" />;
    case "done":
      return <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />;
    case "stopped":
      return <XCircle className="size-3.5 shrink-0 text-muted-foreground" />;
    case "error":
      return <AlertTriangle className="size-3.5 shrink-0 text-destructive" />;
    default:
      return <Circle className="size-3.5 shrink-0 text-muted-foreground/60" />;
  }
}

function PlanStepsList({
  plan,
  liveStepStatuses,
  compact = false,
}: {
  plan: UiActionPlan;
  liveStepStatuses: Record<string, StepProgressStatus> | undefined;
  compact?: boolean;
}) {
  return (
    <ol className={cn("space-y-1", compact ? "mt-2" : "mt-2.5 space-y-1.5")}>
      {plan.steps.map((step, index) => {
        const meta = ACTION_META[step.action];
        const ActionIcon = meta.icon;
        const stepStatus = deriveStepStatus(plan, step.id, index, liveStepStatuses);
        const previewDetail =
          step.action === "navigate"
            ? step.path
            : step.value !== undefined
              ? step.value
              : undefined;

        return (
          <li
            key={step.id}
            className={cn(
              "flex items-start gap-2 rounded-md border px-2 transition-colors",
              compact ? "py-1" : "py-1.5",
              stepStatus === "active"
                ? "border-primary/40 bg-primary/8"
                : stepStatus === "error"
                  ? "border-destructive/40 bg-destructive/8"
                  : "border-border/50 bg-muted/20",
            )}
          >
            <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
              <StepStatusIcon status={stepStatus} />
              <span className="w-4 text-[10px] font-medium text-muted-foreground">
                {index + 1}.
              </span>
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground ring-1 ring-border">
                  <ActionIcon className="size-2.5 text-primary" />
                  {meta.label}
                </span>
                <span className="font-medium text-foreground">{step.targetLabel}</span>
                {previewDetail && (
                  <span className="max-w-[180px] truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {previewDetail}
                  </span>
                )}
                {step.destructive && (
                  <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                    Destructive
                  </span>
                )}
              </div>
              {step.thought && (
                <p className="text-[11px] text-muted-foreground">{step.thought}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function UiActionPlanCard({
  messageId,
  plan,
  getPageContext,
}: {
  messageId: Id<"roomMessages">;
  plan: UiActionPlan;
  getPageContext?: () => string;
}) {
  const { workspaceId } = useParams();
  const resolveUiActionPlan = useMutation(api.rooms.resolveUiActionPlan);
  const agentCursor = useOptionalAgentCursor();
  const [submitting, setSubmitting] = useState<"approve" | "cancel" | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const liveProgress = agentCursor?.activePlanProgress[messageId];
  const isUndone = Boolean(agentCursor?.undonePlanIds[messageId]);
  const isActivelyRunning = liveProgress?.status === "running";
  const canUndoPlan = Boolean(agentCursor?.canUndo(messageId)) && !isActivelyRunning;
  const isWaitingToRun =
    plan.status === "approved" &&
    !isActivelyRunning &&
    liveProgress?.status !== "completed" &&
    liveProgress?.status !== "stopped" &&
    liveProgress?.status !== "error" &&
    !plan.executedAt &&
    !plan.resolvedAt;
  const displayError = liveProgress?.error ?? plan.error;
  const agentBadgeClasses = getAgentBadgeClasses(
    plan.agentColor,
    plan.agentName === "Chief of Staff",
  );

  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    if (!isActivelyRunning) return;
    const startedAt = Date.now();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [isActivelyRunning]);

  const recordedSeconds =
    plan.createdAt && plan.executedAt
      ? Math.max(0, Math.round((Date.parse(plan.executedAt) - plan.createdAt) / 1000))
      : null;

  const handleRunApprovedPlan = () => {
    if (!agentCursor || !workspaceId || isActivelyRunning) return;
    void agentCursor.runPlan({
      messageId,
      workspaceId: workspaceId as Id<"workspaces">,
      plan: { ...plan, status: "approved" },
      ...(getPageContext ? { getPageContext } : {}),
    });
  };

  const handleApproveAndRun = async () => {
    if (submitting) return;
    setSubmitting("approve");
    try {
      await resolveUiActionPlan({
        messageId,
        ...(workspaceId ? { workspaceId: workspaceId as Id<"workspaces"> } : {}),
        planId: plan.id,
        status: "approved",
      });
      if (agentCursor && workspaceId) {
        void agentCursor.runPlan({
          messageId,
          workspaceId: workspaceId as Id<"workspaces">,
          plan: { ...plan, status: "approved" },
          ...(getPageContext ? { getPageContext } : {}),
        });
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not approve UI action plan"));
    } finally {
      setSubmitting(null);
    }
  };

  const handleCancel = async () => {
    if (submitting) return;
    setSubmitting("cancel");
    try {
      await resolveUiActionPlan({
        messageId,
        ...(workspaceId ? { workspaceId: workspaceId as Id<"workspaces"> } : {}),
        planId: plan.id,
        status: "cancelled",
      });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not cancel UI action plan"));
    } finally {
      setSubmitting(null);
    }
  };

  if (plan.status === "proposed") {
    const destructive = isDestructivePlan(plan);
    const pauseReason = destructive
      ? "Needs approval before Delete, Send, or Pay"
      : "Act is paused — approve to run";

    return (
      <div className="mt-2 rounded-lg border border-amber-500/35 bg-card p-3 text-xs shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {plan.agentName && (
                <span
                  className={cn(
                    "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium",
                    agentBadgeClasses,
                  )}
                >
                  {plan.agentName}
                </span>
              )}
              <span className="font-semibold text-foreground">{plan.summary}</span>
            </div>
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              <ShieldAlert className="size-3.5 shrink-0" />
              <span>{pauseReason}</span>
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
            Approval required
          </span>
        </div>

        <PlanStepsList plan={plan} liveStepStatuses={liveProgress?.stepStatuses} />

        {displayError && (
          <p className="mt-2 flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>{displayError}</span>
          </p>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            className="h-7 cursor-pointer gap-1 text-xs"
            disabled={submitting !== null}
            onClick={() => void handleApproveAndRun()}
          >
            {submitting === "approve" ? (
              <Spinner className="size-3" />
            ) : (
              <Play className="size-3 fill-current" />
            )}
            Approve &amp; Run
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 cursor-pointer gap-1 text-xs text-muted-foreground"
            disabled={submitting !== null}
            onClick={() => void handleCancel()}
          >
            <X className="size-3" />
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  const activeStep = plan.steps.find(
    (step) => liveProgress?.stepStatuses?.[step.id] === "active",
  );
  const activeThought = activeStep?.thought?.trim() || activeStep?.targetLabel || plan.summary;

  const isCompleted =
    !isActivelyRunning &&
    (plan.status === "completed" || liveProgress?.status === "completed") &&
    !displayError;
  const isCancelled = !isActivelyRunning && plan.status === "cancelled";

  const doneCount =
    liveProgress?.completedSteps ??
    plan.completedSteps ??
    (isCompleted ? plan.steps.length : 0);
  const stepWord = doneCount === 1 ? "step" : "steps";

  const handleUndoPlan = async () => {
    if (!agentCursor || undoing || !canUndoPlan) return;
    setUndoing(true);
    try {
      await agentCursor.undoPlan(messageId);
    } finally {
      setUndoing(false);
    }
  };

  const statusHeadline = isActivelyRunning
    ? activeThought
    : isUndone
      ? `Undone · ${plan.summary}`
      : isWaitingToRun
        ? `Ready: ${plan.summary}`
        : isCompleted
          ? `${plan.summary} (${doneCount} ${stepWord})`
          : isCancelled
            ? `Cancelled · ${plan.summary}`
            : displayError
              ? `${plan.summary} · failed`
              : `Stopped · ${plan.summary}`;

  const timingLabel = isActivelyRunning
    ? `${elapsedSec}s`
    : recordedSeconds !== null && recordedSeconds > 0
      ? `${recordedSeconds}s`
      : null;

  return (
    <div className="mt-1.5 text-xs">
      <div className="flex items-center gap-1.5 py-0.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="group flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-[11px] text-muted-foreground transition-colors hover:text-foreground"
        >
          {isActivelyRunning && (
            <span className="relative flex size-1.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500/70 opacity-75" />
              <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
            </span>
          )}
          <span
            className={cn(
              "min-w-0 truncate",
              isActivelyRunning ? "font-medium text-foreground/85" : "font-normal",
              displayError && !isActivelyRunning && "text-destructive/90",
            )}
          >
            {statusHeadline}
          </span>
          {timingLabel && (
            <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground/75">
              {timingLabel}
            </span>
          )}
          {expanded ? (
            <ChevronDown className="size-3 shrink-0 opacity-60 group-hover:opacity-100" />
          ) : (
            <ChevronRight className="size-3 shrink-0 opacity-60 group-hover:opacity-100" />
          )}
        </button>

        {isWaitingToRun && agentCursor && workspaceId && (
          <button
            type="button"
            onClick={handleRunApprovedPlan}
            className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10"
          >
            Run
          </button>
        )}

        {canUndoPlan && agentCursor && (
          <button
            type="button"
            disabled={undoing}
            onClick={() => void handleUndoPlan()}
            className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground disabled:opacity-50"
          >
            {undoing ? "Undoing…" : "Undo"}
          </button>
        )}

        {isActivelyRunning && agentCursor && (
          <button
            type="button"
            onClick={() => agentCursor.stopActivePlan()}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-destructive hover:bg-destructive/10"
          >
            <Square className="size-2 fill-current" />
            Stop
          </button>
        )}
      </div>

      {displayError && !expanded && (
        <p className="mt-0.5 pl-2 text-[11px] text-destructive">{displayError}</p>
      )}

      {expanded && (
        <div className="mt-1 space-y-1 border-l border-border/60 pl-2.5 text-[11px] text-muted-foreground">
          {plan.steps.map((step, index) => {
            const status = deriveStepStatus(plan, step.id, index, liveProgress?.stepStatuses);
            const meta = ACTION_META[step.action];
            const stepText = step.thought?.trim() || `${meta.label} ${step.targetLabel}`;
            return (
              <div key={step.id} className="flex items-start gap-1.5">
                <span className="mt-0.5 shrink-0">
                  <StepStatusIcon status={status} />
                </span>
                <span className={cn(status === "active" && "text-foreground")}>
                  {stepText}
                </span>
              </div>
            );
          })}

          {displayError && (
            <p className="pt-0.5 text-[11px] text-destructive">{displayError}</p>
          )}

          {plan.resolvedByName && !isActivelyRunning && !isWaitingToRun && (
            <p className="pt-0.5 text-[10px] text-muted-foreground/80">
              {plan.status === "cancelled"
                ? `Cancelled by ${plan.resolvedByName}`
                : plan.status === "stopped"
                  ? `Stopped (${doneCount}/${plan.steps.length})`
                  : `Done (${doneCount}/${plan.steps.length})`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
