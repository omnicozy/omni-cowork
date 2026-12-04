import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  MessageSquareText,
  Pencil,
  Play,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import {
  AUTOMATION_TEMPLATES,
  buildAutomationStudioContextSummary,
  createBlankAutomationDraft,
  crmAutomationsApi,
  docToAutomationDraft,
  formatTimezoneLabel,
  formatTriggerSummary,
  parseTeamPhones,
  WEEKDAY_LABELS,
  type AutomationApprovalActionType,
  type AutomationConversationMode,
  type AutomationDraftState,
  type AutomationRunStatus,
  type AutomationSafetyMode,
  type AutomationScheduleFrequency,
  type AutomationStarterTemplate,
  type AutomationTriggerType,
  type CrmAutomationDoc,
  type CrmAutomationPendingApproval,
  type CrmAutomationRunDoc,
} from "./automation-studio-types.ts";

export interface AutomationsTabProps {
  workspaceId: Id<"workspaces">;
  view: "overview" | "editor";
  onViewChange: (view: "overview" | "editor") => void;
  draft: AutomationDraftState | null;
  onDraftChange: (next: AutomationDraftState | null) => void;
  dirty: boolean;
  onDirtyChange: (dirty: boolean) => void;
  aiNotice: string | null;
  onAiNoticeChange: (notice: string | null) => void;
  onStartInChat: (opts?: {
    prompt?: string;
    startNewChat?: boolean;
    openEditor?: boolean;
  }) => void;
  onStudioContextChange?: (summary: string | undefined) => void;
}

const APPROVAL_ACTION_LABELS: Record<AutomationApprovalActionType, string> = {
  send_whatsapp_reply: "Send WhatsApp Reply",
  move_stage: "Move Pipeline Stage",
  create_broadcast: "Create Broadcast",
};

const TIME_OPTIONS = Array.from({ length: 48 }, (_, index) => {
  const hour = Math.floor(index / 2);
  const minute = index % 2 === 0 ? "00" : "30";
  return `${String(hour).padStart(2, "0")}:${minute}`;
});

function formatRelativeTime(iso?: string): string {
  if (!iso) return "Never run";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.round(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function RunStatusBadge({ status }: { status?: AutomationRunStatus }) {
  if (!status) {
    return (
      <Badge variant="outline" className="gap-1 text-[11px] text-muted-foreground">
        <Clock className="size-3" />
        Never run
      </Badge>
    );
  }
  switch (status) {
    case "running":
      return (
        <Badge
          variant="outline"
          className="gap-1.5 border-sky-500/40 bg-sky-500/10 text-[11px] text-sky-600 dark:text-sky-300"
        >
          <Spinner className="size-3" />
          Running
        </Badge>
      );
    case "waiting_approval":
      return (
        <Badge
          variant="outline"
          className="gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-600 dark:text-amber-300"
        >
          <Clock className="size-3" />
          Waiting Approval
        </Badge>
      );
    case "completed":
      return (
        <Badge
          variant="outline"
          className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[11px] text-emerald-600 dark:text-emerald-300"
        >
          <CheckCircle2 className="size-3" />
          Completed
        </Badge>
      );
    case "failed":
      return (
        <Badge
          variant="outline"
          className="gap-1 border-destructive/40 bg-destructive/10 text-[11px] text-destructive"
        >
          <AlertCircle className="size-3" />
          Failed
        </Badge>
      );
  }
}

export default function AutomationsTab({
  workspaceId,
  view,
  onViewChange,
  draft,
  onDraftChange,
  dirty,
  onDirtyChange,
  aiNotice,
  onAiNoticeChange,
  onStartInChat,
  onStudioContextChange,
}: AutomationsTabProps) {
  const [runFilterId, setRunFilterId] = useState<string>("all");
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [busyRunId, setBusyRunId] = useState<string | null>(null);
  const [busyApprovalKey, setBusyApprovalKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const automations = useQuery(crmAutomationsApi.list, { workspaceId });
  const runs = useQuery(crmAutomationsApi.listRuns, {
    workspaceId,
    automationId: runFilterId === "all" ? undefined : runFilterId,
  });
  const agents = useQuery(api.agents.list, { workspaceId });
  const pipelines = useQuery(api.crm.listPipelines, { workspaceId });
  const crmSettings = useQuery(api.crm.getSettings, { workspaceId });

  const upsertAutomation = useMutation(crmAutomationsApi.upsertAutomation);
  const toggleAutomation = useMutation(crmAutomationsApi.toggleAutomation);
  const deleteAutomation = useMutation(crmAutomationsApi.deleteAutomation);
  const runNow = useMutation(crmAutomationsApi.runNow);
  const resolveRunApproval = useMutation(crmAutomationsApi.resolveRunApproval);

  const defaultAgentId = useMemo(() => {
    if (!agents || agents.length === 0) return "";
    const crmOrCos =
      agents.find((a) => a.systemRole === "chief_of_staff") ?? agents[0];
    return crmOrCos?._id ?? "";
  }, [agents]);

  const agentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const agent of agents ?? []) {
      map.set(agent._id, agent.name);
    }
    return map;
  }, [agents]);

  const flatStages = useMemo(() => {
    const out: Array<{ pipelineName: string; stageId: string; stageName: string }> = [];
    for (const pipeline of pipelines ?? []) {
      const sorted = [...pipeline.stages].sort((a, b) => a.order - b.order);
      for (const stage of sorted) {
        out.push({
          pipelineName: pipeline.name,
          stageId: stage.id,
          stageName: stage.name,
        });
      }
    }
    return out;
  }, [pipelines]);

  const stageNameMap = useMemo(
    () => new Map(flatStages.map((s) => [s.stageId, s.stageName])),
    [flatStages],
  );

  // Ensure a draft loaded without an agent (or referencing a removed agent) picks the workspace default cleanly
  useEffect(() => {
    if (view !== "editor" || !draft || !agents || agents.length === 0 || !defaultAgentId) {
      return;
    }
    const agentExists = draft.agentId
      ? agents.some((a) => a._id === draft.agentId)
      : false;
    if (!agentExists) {
      onDraftChange({ ...draft, agentId: defaultAgentId });
    }
  }, [view, draft, agents, defaultAgentId, onDraftChange]);

  // Keep live studio context synced for the Right-Pane AI Chat
  useEffect(() => {
    if (!onStudioContextChange) return;
    const summary = buildAutomationStudioContextSummary({
      viewMode: view,
      draft: view === "editor" ? draft : null,
      dirty,
      automations: automations ?? [],
      agents: (agents ?? []).map((a) => ({
        _id: a._id,
        name: a.name,
        systemRole: a.systemRole,
      })),
      stages: flatStages,
    });
    onStudioContextChange(summary);
  }, [onStudioContextChange, view, draft, dirty, automations, agents, flatStages]);

  const openBlankEditor = () => {
    onDraftChange(createBlankAutomationDraft(defaultAgentId));
    onDirtyChange(false);
    onAiNoticeChange(null);
    onViewChange("editor");
  };

  const openTemplateEditor = (tpl: AutomationStarterTemplate) => {
    onDraftChange({
      ...tpl.draft,
      agentId: defaultAgentId,
    });
    onDirtyChange(true);
    onAiNoticeChange(null);
    onViewChange("editor");
  };

  const openExistingEditor = (doc: CrmAutomationDoc) => {
    const next = docToAutomationDraft(doc);
    if (!next.agentId && defaultAgentId) {
      next.agentId = defaultAgentId;
    }
    onDraftChange(next);
    onDirtyChange(false);
    onAiNoticeChange(null);
    onViewChange("editor");
  };

  const handleToggle = async (doc: CrmAutomationDoc, nextEnabled: boolean) => {
    setBusyToggleId(doc._id);
    try {
      await toggleAutomation({
        automationId: doc._id,
        workspaceId,
        enabled: nextEnabled,
      });
      toast.success(
        nextEnabled ? `Enabled "${doc.name}"` : `Paused "${doc.name}"`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not update automation status"));
    } finally {
      setBusyToggleId(null);
    }
  };

  const handleDelete = async (doc: CrmAutomationDoc) => {
    try {
      await deleteAutomation({
        automationId: doc._id,
        workspaceId,
      });
      if (runFilterId === doc._id) {
        setRunFilterId("all");
      }
      toast.success(`Deleted "${doc.name}"`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not delete automation"));
    }
  };

  const handleRunNow = async (doc: CrmAutomationDoc) => {
    setBusyRunId(doc._id);
    try {
      await runNow({ automationId: doc._id, workspaceId });
      toast.success(`Started "${doc.name}"`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not run automation"));
    } finally {
      setBusyRunId(null);
    }
  };

  const handleResolveApproval = async (
    runId: string,
    approval: CrmAutomationPendingApproval,
    decision: "approved" | "dismissed",
  ) => {
    const key = `${runId}:${approval.id}`;
    setBusyApprovalKey(key);
    try {
      await resolveRunApproval({
        runId,
        approvalId: approval.id,
        decision,
        workspaceId,
      });
      toast.success(
        decision === "approved"
          ? `Approved & executed: ${approval.title}`
          : `Dismissed: ${approval.title}`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not resolve approval"));
    } finally {
      setBusyApprovalKey(null);
    }
  };

  const handleSaveDraft = async (currentDraft: AutomationDraftState) => {
    setSaving(true);
    try {
      const phones = parseTeamPhones(currentDraft.teamPhonesText);
      const isSchedule = currentDraft.triggerType === "schedule";
      await upsertAutomation({
        workspaceId,
        automationId: currentDraft.automationId,
        name: currentDraft.name.trim(),
        enabled: currentDraft.enabled,
        agentId: currentDraft.agentId || undefined,
        conversationMode: currentDraft.conversationMode,
        safetyMode: currentDraft.safetyMode,
        triggerType: currentDraft.triggerType,
        scheduleFrequency: isSchedule
          ? currentDraft.scheduleFrequency
          : undefined,
        scheduleTime:
          isSchedule &&
          (currentDraft.scheduleFrequency === "daily" ||
            currentDraft.scheduleFrequency === "weekly")
            ? currentDraft.scheduleTime
            : undefined,
        scheduleWeekday:
          isSchedule && currentDraft.scheduleFrequency === "weekly"
            ? currentDraft.scheduleWeekday
            : undefined,
        scheduleEveryHours:
          isSchedule && currentDraft.scheduleFrequency === "custom_hours"
            ? Math.max(1, currentDraft.scheduleEveryHours)
            : undefined,
        timezoneOffsetMinutes: isSchedule
          ? currentDraft.timezoneOffsetMinutes
          : undefined,
        noReplyHours:
          currentDraft.triggerType === "no_reply_hours"
            ? Math.max(1, currentDraft.noReplyHours)
            : undefined,
        targetStageId:
          currentDraft.triggerType === "stage_changed" &&
          currentDraft.targetStageId
            ? currentDraft.targetStageId
            : undefined,
        instructions: currentDraft.instructions.trim(),
        postToRightChat: currentDraft.postToRightChat,
        sendTeamDigest: currentDraft.sendTeamDigest,
        teamPhones:
          currentDraft.sendTeamDigest && phones.length > 0 ? phones : undefined,
      });
      toast.success(
        currentDraft.automationId
          ? `Saved "${currentDraft.name.trim()}"`
          : `Created automation "${currentDraft.name.trim()}"`,
      );
      onDirtyChange(false);
      onAiNoticeChange(null);
      onDraftChange(null);
      onViewChange("overview");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not save automation"));
    } finally {
      setSaving(false);
    }
  };

  if (view === "editor" && draft) {
    return (
      <AutomationEditor
        draft={draft}
        onChange={(next) => {
          onDraftChange(next);
          onDirtyChange(true);
        }}
        onCancel={() => {
          onDirtyChange(false);
          onAiNoticeChange(null);
          onDraftChange(null);
          onViewChange("overview");
        }}
        onSubmit={handleSaveDraft}
        saving={saving}
        aiNotice={aiNotice}
        onDismissAiNotice={() => onAiNoticeChange(null)}
        onRefineInChat={() => onStartInChat({ openEditor: true })}
        agents={agents ?? []}
        stages={flatStages}
        fallbackAlertPhones={crmSettings?.deviceAlertNumbers ?? []}
      />
    );
  }

  return (
    <AutomationOverview
      automations={automations}
      runs={runs}
      agentNameMap={agentNameMap}
      stageNameMap={stageNameMap}
      runFilterId={runFilterId}
      onRunFilterChange={setRunFilterId}
      busyToggleId={busyToggleId}
      busyRunId={busyRunId}
      busyApprovalKey={busyApprovalKey}
      onCreateBlank={openBlankEditor}
      onCreateWithPrompt={() => onStartInChat({ openEditor: true })}
      onSetupInChat={() =>
        onStartInChat({
          prompt: "Help me set up a new CRM automation",
          startNewChat: true,
        })
      }
      onSelectTemplate={openTemplateEditor}
      onEdit={openExistingEditor}
      onToggle={handleToggle}
      onDelete={handleDelete}
      onRunNow={handleRunNow}
      onResolveApproval={handleResolveApproval}
    />
  );
}

interface AutomationOverviewProps {
  automations: CrmAutomationDoc[] | undefined;
  runs: CrmAutomationRunDoc[] | undefined;
  agentNameMap: Map<string, string>;
  stageNameMap: Map<string, string>;
  runFilterId: string;
  onRunFilterChange: (id: string) => void;
  busyToggleId: string | null;
  busyRunId: string | null;
  busyApprovalKey: string | null;
  onCreateBlank: () => void;
  onCreateWithPrompt: () => void;
  onSetupInChat: () => void;
  onSelectTemplate: (tpl: AutomationStarterTemplate) => void;
  onEdit: (doc: CrmAutomationDoc) => void;
  onToggle: (doc: CrmAutomationDoc, enabled: boolean) => Promise<void>;
  onDelete: (doc: CrmAutomationDoc) => Promise<void>;
  onRunNow: (doc: CrmAutomationDoc) => Promise<void>;
  onResolveApproval: (
    runId: string,
    approval: CrmAutomationPendingApproval,
    decision: "approved" | "dismissed",
  ) => Promise<void>;
}

function AutomationOverview({
  automations,
  runs,
  agentNameMap,
  stageNameMap,
  runFilterId,
  onRunFilterChange,
  busyToggleId,
  busyRunId,
  busyApprovalKey,
  onCreateBlank,
  onCreateWithPrompt,
  onSetupInChat,
  onSelectTemplate,
  onEdit,
  onToggle,
  onDelete,
  onRunNow,
  onResolveApproval,
}: AutomationOverviewProps) {
  const pendingApprovalCount = useMemo(() => {
    let count = 0;
    for (const run of runs ?? []) {
      for (const approval of run.pendingApprovals ?? []) {
        if (approval.status === "pending") count += 1;
      }
    }
    return count;
  }, [runs]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Automations
          </h1>
          <p className="text-sm text-muted-foreground">
            Run scheduled CRM briefings or event-driven AI follow-ups with 1-click safety approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCreateWithPrompt}
            className="cursor-pointer gap-1.5"
          >
            <Sparkles className="size-3.5 text-teal-500" />
            <span>Create with Prompt</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onCreateBlank}
            className="cursor-pointer gap-1.5"
          >
            <Plus className="size-3.5" />
            <span>New</span>
          </Button>
        </div>
      </div>

      {/* Antigravity-inspired Chat Setup Banner */}
      <div className="relative overflow-hidden rounded-xl border border-teal-500/30 bg-gradient-to-r from-teal-500/12 via-emerald-500/6 to-background p-4 shadow-xs">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-teal-500/30 bg-teal-500/15 text-teal-600 dark:text-teal-300">
              <Bot className="size-5" />
            </div>
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-foreground">
                Set up or change a CRM automation in chat
              </h2>
              <p className="text-xs text-muted-foreground">
                Describe what should run and when — your AI team will ask any follow-up questions and configure the rule live.
              </p>
            </div>
          </div>

          <Button
            type="button"
            onClick={onSetupInChat}
            className="shrink-0 cursor-pointer gap-1.5 bg-teal-600 text-white hover:bg-teal-500 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
          >
            <MessageSquareText className="size-3.5" />
            <span>Set up in chat</span>
          </Button>
        </div>
      </div>

      {/* Quick Starter Templates */}
      <section aria-labelledby="starter-templates-heading" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="starter-templates-heading"
            className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          >
            Quick Starter Templates
          </h2>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {AUTOMATION_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onSelectTemplate(tpl)}
              className="group flex cursor-pointer flex-col items-start justify-between gap-2 rounded-xl border bg-card p-3.5 text-left transition hover:border-teal-500/40 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div className="space-y-1">
                <Badge
                  variant="secondary"
                  className="text-[10px] font-medium text-teal-700 dark:text-teal-300"
                >
                  {tpl.badge}
                </Badge>
                <p className="text-sm font-medium text-foreground group-hover:text-teal-600 dark:group-hover:text-teal-300">
                  {tpl.title}
                </p>
                <p className="line-clamp-2 text-xs text-muted-foreground">
                  {tpl.subtitle}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground group-hover:text-foreground">
                <Plus className="size-3" />
                Use template
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Saved Automations List */}
      <section aria-labelledby="saved-automations-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="saved-automations-heading"
            className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          >
            Saved Automations {automations ? `(${automations.length})` : ""}
          </h2>
        </div>

        {automations === undefined ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        ) : automations.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
              <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Zap className="size-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">No CRM automations yet</p>
                <p className="max-w-md text-xs text-muted-foreground">
                  Pick a starter template above, click <strong>Set up in chat</strong>, or create one manually with <strong>+ New</strong>.
                </p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2.5">
            {automations.map((doc) => {
              const agentName = doc.agentId
                ? agentNameMap.get(doc.agentId) ?? "Assigned Agent"
                : "Default CRM Agent";
              const triggerLabel = formatTriggerSummary(doc, stageNameMap);
              const toggling = busyToggleId === doc._id;
              const runningNow = busyRunId === doc._id || doc.lastRunStatus === "running";

              return (
                <Card
                  key={doc._id}
                  className={cn(
                    "transition-colors",
                    !doc.enabled && "opacity-75",
                  )}
                >
                  <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Switch
                          checked={doc.enabled}
                          disabled={toggling}
                          aria-label={`Toggle ${doc.name}`}
                          onCheckedChange={(checked) => void onToggle(doc, checked)}
                        />
                        <h3 className="truncate text-sm font-semibold text-foreground">
                          {doc.name}
                        </h3>
                        <RunStatusBadge status={doc.lastRunStatus} />
                        {doc.lastRunAt && (
                          <span className="text-[11px] text-muted-foreground">
                            Last run {formatRelativeTime(doc.lastRunAt)} · {doc.runCount} runs
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary" className="gap-1 text-[11px] font-normal">
                          <CalendarClock className="size-3 text-teal-500" />
                          {triggerLabel}
                        </Badge>
                        <Badge variant="outline" className="gap-1 text-[11px] font-normal">
                          <Bot className="size-3 text-muted-foreground" />
                          {agentName}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={cn(
                            "gap-1 text-[11px] font-normal",
                            doc.safetyMode === "approval"
                              ? "border-amber-500/35 text-amber-600 dark:text-amber-300"
                              : "border-emerald-500/35 text-emerald-600 dark:text-emerald-300",
                          )}
                        >
                          {doc.safetyMode === "approval" ? (
                            <>
                              <ShieldCheck className="size-3" />
                              Ask Approval
                            </>
                          ) : (
                            <>
                              <Zap className="size-3" />
                              Auto-Execute
                            </>
                          )}
                        </Badge>
                      </div>

                      {doc.lastRunSummary && (
                        <p className="line-clamp-1 text-xs text-muted-foreground">
                          {doc.lastRunSummary}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={runningNow}
                        onClick={() => void onRunNow(doc)}
                        className="h-8 cursor-pointer gap-1.5 text-xs"
                      >
                        {runningNow ? (
                          <Spinner className="size-3" />
                        ) : (
                          <Play className="size-3" />
                        )}
                        <span>Run Now</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => onEdit(doc)}
                        aria-label={`Edit ${doc.name}`}
                        className="h-8 cursor-pointer gap-1 px-2.5 text-xs"
                      >
                        <Pencil className="size-3.5" />
                        <span>Edit</span>
                      </Button>
                      <ConfirmDeleteButton
                        itemType="automation"
                        itemName={doc.name}
                        size="icon"
                        className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                        onConfirm={() => onDelete(doc)}
                      />
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Run History & 1-Click Approvals */}
      <RunHistorySection
        automations={automations ?? []}
        runs={runs}
        runFilterId={runFilterId}
        onRunFilterChange={onRunFilterChange}
        pendingApprovalCount={pendingApprovalCount}
        busyApprovalKey={busyApprovalKey}
        onResolveApproval={onResolveApproval}
      />
    </div>
  );
}

interface RunHistorySectionProps {
  automations: CrmAutomationDoc[];
  runs: CrmAutomationRunDoc[] | undefined;
  runFilterId: string;
  onRunFilterChange: (id: string) => void;
  pendingApprovalCount: number;
  busyApprovalKey: string | null;
  onResolveApproval: (
    runId: string,
    approval: CrmAutomationPendingApproval,
    decision: "approved" | "dismissed",
  ) => Promise<void>;
}

function RunHistorySection({
  automations,
  runs,
  runFilterId,
  onRunFilterChange,
  pendingApprovalCount,
  busyApprovalKey,
  onResolveApproval,
}: RunHistorySectionProps) {
  return (
    <section aria-labelledby="run-history-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2
            id="run-history-heading"
            className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          >
            Run History &amp; Approvals
          </h2>
          {pendingApprovalCount > 0 && (
            <Badge className="bg-amber-500/20 text-[11px] text-amber-700 hover:bg-amber-500/25 dark:text-amber-300">
              {pendingApprovalCount} pending
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Label htmlFor="automation-run-filter" className="sr-only">
            Filter runs by automation
          </Label>
          <Select value={runFilterId} onValueChange={onRunFilterChange}>
            <SelectTrigger id="automation-run-filter" className="h-8 w-52 text-xs">
              <SelectValue placeholder="All automations" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All automations</SelectItem>
              {automations.map((a) => (
                <SelectItem key={a._id} value={a._id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {runs === undefined ? (
        <div className="space-y-2.5">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ) : runs.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-xs text-muted-foreground">
            No automation runs recorded yet. Click <strong>Run Now</strong> on any rule to test it immediately.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {runs.map((run) => (
            <Card key={run._id}>
              <CardHeader className="space-y-1.5 p-4 pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-sm font-semibold">
                      {run.automationName}
                    </CardTitle>
                    <RunStatusBadge status={run.status} />
                    {run.agentName && (
                      <Badge variant="outline" className="gap-1 text-[11px] font-normal">
                        <Bot className="size-3" />
                        {run.agentName}
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {formatRelativeTime(run.createdAt)}
                  </span>
                </div>
                <CardDescription className="text-xs">
                  Trigger: {run.triggerReason}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3 p-4 pt-1">
                {run.summary && (
                  <p className="text-xs leading-relaxed text-foreground/90">
                    {run.summary}
                  </p>
                )}

                {run.actionsTaken.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {run.actionsTaken.map((action, index) => (
                      <Badge
                        key={`${run._id}-action-${index}`}
                        variant="secondary"
                        className="gap-1 text-[11px] font-normal"
                      >
                        {action.status === "failed" ? (
                          <AlertCircle className="size-3 text-destructive" />
                        ) : action.status === "queued_approval" ? (
                          <Clock className="size-3 text-amber-500" />
                        ) : action.status === "dismissed" ? (
                          <X className="size-3 text-muted-foreground" />
                        ) : (
                          <CheckCircle2 className="size-3 text-emerald-500" />
                        )}
                        <span>{action.label}</span>
                        {action.detail && (
                          <span className="text-muted-foreground">· {action.detail}</span>
                        )}
                      </Badge>
                    ))}
                  </div>
                )}

                {run.pendingApprovals && run.pendingApprovals.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {run.pendingApprovals.map((approval) => {
                      const busy = busyApprovalKey === `${run._id}:${approval.id}`;
                      const isPending = approval.status === "pending";
                      const isPositive =
                        approval.status === "approved" ||
                        approval.status === "executed";
                      const isFailed = approval.status === "failed";

                      return (
                        <div
                          key={approval.id}
                          className={cn(
                            "space-y-2 rounded-lg border p-3 text-xs",
                            isPending
                              ? "border-amber-500/40 bg-amber-500/5"
                              : isPositive
                                ? "border-emerald-500/35 bg-emerald-500/5"
                                : isFailed
                                  ? "border-destructive/40 bg-destructive/5"
                                  : "border-border bg-muted/30 opacity-80",
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="outline" className="gap-1 text-[10px]">
                                  <ShieldCheck className="size-2.5 text-primary" />
                                  {APPROVAL_ACTION_LABELS[approval.actionType]}
                                </Badge>
                                <span className="font-semibold text-foreground">
                                  {approval.title}
                                </span>
                              </div>
                              <p className="text-muted-foreground">{approval.summary}</p>
                              {approval.messageText && (
                                <p className="rounded border bg-background/70 px-2.5 py-1.5 text-[11px] italic text-foreground">
                                  &ldquo;{approval.messageText}&rdquo;
                                </p>
                              )}
                              {approval.error && (
                                <p className="text-[11px] text-destructive">
                                  {approval.error}
                                </p>
                              )}
                            </div>

                            {!isPending && (
                              <Badge
                                variant={
                                  isPositive
                                    ? "default"
                                    : isFailed
                                      ? "destructive"
                                      : "secondary"
                                }
                                className="shrink-0 capitalize"
                              >
                                {approval.status === "executed"
                                  ? "Executed"
                                  : approval.status === "approved"
                                    ? "Approved"
                                    : approval.status === "failed"
                                      ? "Failed"
                                      : "Dismissed"}
                              </Badge>
                            )}
                          </div>

                          {isPending && (
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                disabled={busy}
                                onClick={() =>
                                  void onResolveApproval(run._id, approval, "approved")
                                }
                                className="h-7 cursor-pointer gap-1 text-xs"
                              >
                                {busy ? (
                                  <Spinner className="size-3" />
                                ) : (
                                  <Check className="size-3" />
                                )}
                                <span>Approve &amp; Execute</span>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() =>
                                  void onResolveApproval(run._id, approval, "dismissed")
                                }
                                className="h-7 cursor-pointer gap-1 text-xs text-muted-foreground"
                              >
                                <X className="size-3" />
                                <span>Dismiss</span>
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

interface AutomationEditorProps {
  draft: AutomationDraftState;
  onChange: (next: AutomationDraftState) => void;
  onCancel: () => void;
  onSubmit: (draft: AutomationDraftState) => Promise<void>;
  saving: boolean;
  aiNotice: string | null;
  onDismissAiNotice: () => void;
  onRefineInChat: () => void;
  agents: Array<{ _id: string; name: string; systemRole?: string | null }>;
  stages: Array<{ pipelineName: string; stageId: string; stageName: string }>;
  fallbackAlertPhones: string[];
}

function AutomationEditor({
  draft,
  onChange,
  onCancel,
  onSubmit,
  saving,
  aiNotice,
  onDismissAiNotice,
  onRefineInChat,
  agents,
  stages,
  fallbackAlertPhones,
}: AutomationEditorProps) {
  const titleId = useId();
  const titleErrorId = useId();
  const instructionsId = useId();
  const instructionsErrorId = useId();
  const phonesId = useId();

  const titleInputRef = useRef<HTMLInputElement>(null);
  const instructionsRef = useRef<HTMLTextAreaElement>(null);

  const [touchedTitle, setTouchedTitle] = useState(false);
  const [touchedInstructions, setTouchedInstructions] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const titleBlank = draft.name.trim().length === 0;
  const instructionsBlank = draft.instructions.trim().length === 0;

  const showTitleError = (touchedTitle || submitAttempted) && titleBlank;
  const showInstructionsError =
    (touchedInstructions || submitAttempted) && instructionsBlank;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    if (titleBlank) {
      titleInputRef.current?.focus();
      return;
    }
    if (instructionsBlank) {
      instructionsRef.current?.focus();
      return;
    }
    void onSubmit(draft);
  };

  const isSchedule = draft.triggerType === "schedule";
  const tzLabel = formatTimezoneLabel(draft.timezoneOffsetMinutes);
  const timeOptions = useMemo(() => {
    if (
      !draft.scheduleTime ||
      !/^\d{2}:\d{2}$/.test(draft.scheduleTime) ||
      TIME_OPTIONS.includes(draft.scheduleTime)
    ) {
      return TIME_OPTIONS;
    }
    return [...TIME_OPTIONS, draft.scheduleTime].sort();
  }, [draft.scheduleTime]);

  return (
    <form
      onSubmit={handleFormSubmit}
      noValidate
      aria-label={draft.automationId ? "Edit CRM automation" : "Create CRM automation"}
      className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-6"
    >
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Back to Automations overview"
              onClick={onCancel}
              className="size-7 cursor-pointer text-muted-foreground"
            >
              <ArrowLeft className="size-4" />
            </Button>
            <span className="text-xs font-medium text-muted-foreground">
              {draft.automationId ? "Edit Automation" : "New Automation"}
            </span>
            {titleBlank && (
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-600 dark:text-amber-300"
              >
                • Required
              </Badge>
            )}
          </div>

          <div>
            <Label htmlFor={titleId} className="sr-only">
              Automation title
            </Label>
            <Input
              ref={titleInputRef}
              id={titleId}
              name="automationName"
              value={draft.name}
              required
              aria-invalid={showTitleError || undefined}
              aria-describedby={showTitleError ? titleErrorId : undefined}
              placeholder="Untitled"
              onBlur={() => setTouchedTitle(true)}
              onChange={(e) => onChange({ ...draft, name: e.target.value })}
              className="h-auto border-0 bg-transparent px-1 py-1 text-2xl font-semibold tracking-tight shadow-none placeholder:text-muted-foreground/50 focus-visible:ring-1"
            />
            {showTitleError && (
              <p
                id={titleErrorId}
                role="alert"
                className="mt-1 px-1 text-xs text-destructive"
              >
                Please give this automation a clear title.
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={onCancel}
            className="cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={saving}
            className="cursor-pointer gap-1.5"
          >
            {saving && <Spinner className="size-3.5" />}
            <span>{draft.automationId ? "Save Changes" : "Create"}</span>
          </Button>
        </div>
      </div>

      {/* Live Right-Pane Sync Banner */}
      {aiNotice && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-500/35 bg-teal-500/10 px-3 py-2 text-xs text-teal-700 dark:text-teal-200"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="size-3.5 shrink-0" />
            <span>
              <strong>Updated from Right-Pane Chat:</strong> {aiNotice}
            </span>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Dismiss AI update notice"
            onClick={onDismissAiNotice}
            className="size-6 cursor-pointer"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Top Config Pill Selectors Row */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border bg-card/60 p-3">
        <div className="flex items-center gap-1.5">
          <Label
            htmlFor="auto-agent-select"
            className="text-xs font-medium text-muted-foreground"
          >
            Agent
          </Label>
          <Select
            value={draft.agentId || "__default__"}
            onValueChange={(value) =>
              onChange({
                ...draft,
                agentId: value === "__default__" ? "" : value,
              })
            }
          >
            <SelectTrigger id="auto-agent-select" className="h-8 min-w-44 text-xs">
              <SelectValue placeholder="Choose AI agent" />
            </SelectTrigger>
            <SelectContent>
              {agents.length === 0 && (
                <SelectItem value="__default__">Default CRM Agent</SelectItem>
              )}
              {agents.map((agent) => (
                <SelectItem key={agent._id} value={agent._id}>
                  {agent.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1.5">
          <Label
            htmlFor="auto-memory-select"
            className="text-xs font-medium text-muted-foreground"
          >
            Memory
          </Label>
          <Select
            value={draft.conversationMode}
            onValueChange={(value) =>
              onChange({
                ...draft,
                conversationMode: value as AutomationConversationMode,
              })
            }
          >
            <SelectTrigger id="auto-memory-select" className="h-8 min-w-48 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="new">New conversation each run</SelectItem>
              <SelectItem value="same">Same conversation each run</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1.5">
          <Label
            htmlFor="auto-safety-select"
            className="text-xs font-medium text-muted-foreground"
          >
            Safety
          </Label>
          <Select
            value={draft.safetyMode}
            onValueChange={(value) =>
              onChange({
                ...draft,
                safetyMode: value as AutomationSafetyMode,
              })
            }
          >
            <SelectTrigger id="auto-safety-select" className="h-8 min-w-56 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="approval">
                Ask 1-click Approval (Recommended)
              </SelectItem>
              <SelectItem value="auto">Auto-Execute Actions</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Label
            htmlFor="auto-enabled-switch"
            className="cursor-pointer text-xs text-muted-foreground"
          >
            {draft.enabled ? "Active" : "Paused"}
          </Label>
          <Switch
            id="auto-enabled-switch"
            checked={draft.enabled}
            onCheckedChange={(enabled) => onChange({ ...draft, enabled })}
          />
        </div>
      </div>

      {/* Trigger Card */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-sm">
                <CalendarClock className="size-4 text-teal-500" />
                <span>Trigger</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Choose whether this automation runs on a schedule or reacts to a live CRM event.
              </CardDescription>
            </div>
            <Badge variant="secondary" className="text-[11px] font-normal">
              {formatTriggerSummary(
                draft,
                new Map(stages.map((s) => [s.stageId, s.stageName])),
              )}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="auto-trigger-type" className="text-xs">
                When should this run?
              </Label>
              <Select
                value={draft.triggerType}
                onValueChange={(value) =>
                  onChange({
                    ...draft,
                    triggerType: value as AutomationTriggerType,
                  })
                }
              >
                <SelectTrigger id="auto-trigger-type" className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="schedule">Scheduled (Recurring)</SelectItem>
                  <SelectItem value="new_lead">CRM Event: New Lead Created</SelectItem>
                  <SelectItem value="inbound_message">
                    CRM Event: Inbound WhatsApp Message
                  </SelectItem>
                  <SelectItem value="no_reply_hours">
                    CRM Event: No Customer Reply After X Hours
                  </SelectItem>
                  <SelectItem value="stage_changed">
                    CRM Event: Lead Moves Pipeline Stage
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {isSchedule && (
              <div className="space-y-1.5">
                <Label htmlFor="auto-schedule-freq" className="text-xs">
                  Frequency
                </Label>
                <Select
                  value={draft.scheduleFrequency}
                  onValueChange={(value) =>
                    onChange({
                      ...draft,
                      scheduleFrequency: value as AutomationScheduleFrequency,
                    })
                  }
                >
                  <SelectTrigger id="auto-schedule-freq" className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="hourly">Every hour</SelectItem>
                    <SelectItem value="daily">Every day</SelectItem>
                    <SelectItem value="weekly">Every week</SelectItem>
                    <SelectItem value="custom_hours">Every X hours</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {draft.triggerType === "no_reply_hours" && (
              <div className="space-y-1.5">
                <Label htmlFor="auto-noreply-hours" className="text-xs">
                  No customer reply after (hours)
                </Label>
                <Input
                  id="auto-noreply-hours"
                  type="number"
                  min={1}
                  max={720}
                  value={draft.noReplyHours}
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      noReplyHours: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="h-9 text-xs"
                />
              </div>
            )}

            {draft.triggerType === "stage_changed" && (
              <div className="space-y-1.5">
                <Label htmlFor="auto-stage-select" className="text-xs">
                  When a lead moves into stage
                </Label>
                <Select
                  value={draft.targetStageId || "__any__"}
                  onValueChange={(value) =>
                    onChange({
                      ...draft,
                      targetStageId: value === "__any__" ? "" : value,
                    })
                  }
                >
                  <SelectTrigger id="auto-stage-select" className="h-9 text-xs">
                    <SelectValue placeholder="Any stage" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__any__">Any stage</SelectItem>
                    {stages.map((s) => (
                      <SelectItem key={s.stageId} value={s.stageId}>
                        {s.pipelineName} · {s.stageName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {isSchedule && (
            <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/25 p-3">
              {(draft.scheduleFrequency === "daily" ||
                draft.scheduleFrequency === "weekly") && (
                <div className="space-y-1.5">
                  <Label htmlFor="auto-schedule-time" className="text-xs">
                    Run at time
                  </Label>
                  <Select
                    value={
                      timeOptions.includes(draft.scheduleTime)
                        ? draft.scheduleTime
                        : "09:00"
                    }
                    onValueChange={(value) =>
                      onChange({ ...draft, scheduleTime: value })
                    }
                  >
                    <SelectTrigger id="auto-schedule-time" className="h-8 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {timeOptions.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {draft.scheduleFrequency === "weekly" && (
                <div className="space-y-1.5">
                  <Label htmlFor="auto-schedule-weekday" className="text-xs">
                    On day
                  </Label>
                  <Select
                    value={String(draft.scheduleWeekday)}
                    onValueChange={(value) =>
                      onChange({
                        ...draft,
                        scheduleWeekday: Number(value) || 0,
                      })
                    }
                  >
                    <SelectTrigger
                      id="auto-schedule-weekday"
                      className="h-8 w-36 text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WEEKDAY_LABELS.map((day, idx) => (
                        <SelectItem key={day} value={String(idx)}>
                          {day}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {draft.scheduleFrequency === "custom_hours" && (
                <div className="space-y-1.5">
                  <Label htmlFor="auto-every-hours" className="text-xs">
                    Every X hours
                  </Label>
                  <Input
                    id="auto-every-hours"
                    type="number"
                    min={1}
                    max={168}
                    value={draft.scheduleEveryHours}
                    onChange={(e) =>
                      onChange({
                        ...draft,
                        scheduleEveryHours: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="h-8 w-24 text-xs"
                  />
                </div>
              )}

              <Badge variant="outline" className="h-8 px-2.5 text-xs font-normal">
                Timezone: {tzLabel}
              </Badge>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delivery & Notifications Row */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Send className="size-4 text-teal-500" />
            <span>Delivery &amp; Notifications</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="auto-post-chat" className="cursor-pointer text-xs font-medium">
                Post run summary to CRM Right-Pane Chat
              </Label>
              <p className="text-[11px] text-muted-foreground">
                Keeps your AI Team Chat informed with results and 1-click approval cards.
              </p>
            </div>
            <Switch
              id="auto-post-chat"
              checked={draft.postToRightChat}
              onCheckedChange={(checked) =>
                onChange({ ...draft, postToRightChat: checked })
              }
            />
          </div>

          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <Label
                  htmlFor="auto-team-digest"
                  className="cursor-pointer text-xs font-medium"
                >
                  Send WhatsApp digest to team
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Forward a concise briefing or hot-lead alert to your team&apos;s WhatsApp numbers.
                </p>
              </div>
              <Switch
                id="auto-team-digest"
                checked={draft.sendTeamDigest}
                onCheckedChange={(checked) =>
                  onChange({ ...draft, sendTeamDigest: checked })
                }
              />
            </div>

            {draft.sendTeamDigest && (
              <div className="space-y-1.5 border-t pt-3">
                <Label htmlFor={phonesId} className="text-xs">
                  Team Phone Numbers (comma-separated)
                </Label>
                <Input
                  id={phonesId}
                  name="teamPhones"
                  type="text"
                  value={draft.teamPhonesText}
                  placeholder={
                    fallbackAlertPhones.length > 0
                      ? `Leave blank to use CRM Alert numbers (${fallbackAlertPhones.join(", ")})`
                      : "+628123456789, +628987654321"
                  }
                  onChange={(e) =>
                    onChange({ ...draft, teamPhonesText: e.target.value })
                  }
                  className="h-9 text-xs"
                />
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Instructions Section */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Label htmlFor={instructionsId} className="text-sm font-medium">
              Instructions
            </Label>
            {instructionsBlank && (
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-600 dark:text-amber-300"
              >
                • Required
              </Badge>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRefineInChat}
            className="h-7 cursor-pointer gap-1 text-xs text-teal-600 hover:text-teal-500 dark:text-teal-300"
          >
            <Sparkles className="size-3" />
            <span>Refine in Right-Pane Chat</span>
          </Button>
        </div>

        <Textarea
          ref={instructionsRef}
          id={instructionsId}
          name="instructions"
          rows={7}
          required
          aria-invalid={showInstructionsError || undefined}
          aria-describedby={showInstructionsError ? instructionsErrorId : undefined}
          placeholder="Example: Check all leads who have not received a reply in the last 4 hours. Summarize their last question, suggest the right pipeline stage, and draft a warm Bahasa Indonesia / English WhatsApp follow-up for my approval."
          value={draft.instructions}
          onBlur={() => setTouchedInstructions(true)}
          onChange={(e) => onChange({ ...draft, instructions: e.target.value })}
          className="min-h-40 resize-y text-sm leading-relaxed"
        />
        {showInstructionsError && (
          <p
            id={instructionsErrorId}
            role="alert"
            className="text-xs text-destructive"
          >
            Describe what the AI should do when this automation runs.
          </p>
        )}
      </div>
    </form>
  );
}
