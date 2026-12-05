import { useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckSquare,
  Clock,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  TrendingUp,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function isTaskOverdue(dueAt?: string): boolean {
  if (!dueAt) return false;
  const trimmed = dueAt.trim();
  if (!trimmed) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    const endOfDay = new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
    return endOfDay < Date.now();
  }
  const ts = Date.parse(trimmed);
  return !Number.isNaN(ts) && ts < Date.now();
}

function getStageDurationLabel(iso: string): { label: string; isStuck: boolean } {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return { label: "—", isStuck: false };
  const diffMs = Math.max(0, Date.now() - ts);
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days >= 1) {
    return { label: `${days}d in stage`, isStuck: diffMs > SEVEN_DAYS_MS };
  }
  const hours = Math.floor(diffMs / (60 * 60 * 1000));
  if (hours >= 1) return { label: `${hours}h in stage`, isStuck: false };
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  return { label: `${mins}m in stage`, isStuck: false };
}

export default function PipelineTab({
  workspaceId,
  onOpenChat,
  highlightContactId,
}: {
  workspaceId: Id<"workspaces">;
  onOpenChat: (contactId: Id<"crmContacts">) => void;
  highlightContactId?: string | null;
}) {
  const pipelines = useQuery(api.crm.listPipelines, { workspaceId });
  const membersData = useQuery(api.members.list, { workspaceId });
  const openTasks = useQuery(api.crm.listTasks, {
    workspaceId,
    includeCompleted: false,
  });
  const pendingSuggestions = useQuery(api.crm.listStageSuggestions, {
    workspaceId,
    status: "pending",
  });

  const [selectedPipelineId, setSelectedPipelineId] =
    useState<Id<"crmPipelines"> | null>(null);
  const [search, setSearch] = useState("");
  const [draggedContactId, setDraggedContactId] =
    useState<Id<"crmContacts"> | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);
  const [scanningSuggestions, setScanningSuggestions] = useState(false);
  const [resolvingSuggestionId, setResolvingSuggestionId] =
    useState<Id<"crmStageSuggestions"> | null>(null);

  // Add Lead Dialog
  const [addLeadOpen, setAddLeadOpen] = useState(false);
  const [leadName, setLeadName] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadCompany, setLeadCompany] = useState("");
  const [leadStageId, setLeadStageId] = useState("");
  const [leadValue, setLeadValue] = useState("");
  const [leadTags, setLeadTags] = useState("");
  const [leadOwnerId, setLeadOwnerId] = useState<string>("unassigned");
  const [leadNotes, setLeadNotes] = useState("");
  const [savingLead, setSavingLead] = useState(false);

  // Quick Add Task Dialog
  const [taskTargetContact, setTaskTargetContact] = useState<{
    id: Id<"crmContacts">;
    name: string;
  } | null>(null);
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskDue, setQuickTaskDue] = useState("");
  const [savingTask, setSavingTask] = useState(false);

  const createContact = useMutation(api.crm.createContact);
  const moveContactStage = useMutation(api.crm.moveContactStage);
  const createTask = useMutation(api.crm.createTask);
  const upsertPipeline = useMutation(api.crm.upsertPipeline);
  const [newPipelineOpen, setNewPipelineOpen] = useState(false);
  const [newPipelineName, setNewPipelineName] = useState("");
  const [savingPipeline, setSavingPipeline] = useState(false);
  const resolveStageSuggestion = useMutation(api.crm.resolveStageSuggestion);
  const scanStageSuggestions = useAction(api.crm_ai.scanStageSuggestions);

  const activePipeline = useMemo(() => {
    if (!pipelines || pipelines.length === 0) return null;
    if (selectedPipelineId) {
      const found = pipelines.find((p) => p._id === selectedPipelineId);
      if (found) return found;
    }
    return pipelines.find((p) => p.isDefault) ?? pipelines[0];
  }, [pipelines, selectedPipelineId]);

  const contacts = useQuery(
    api.crm.listContacts,
    activePipeline
      ? {
          workspaceId,
          pipelineId: activePipeline._id,
          search: search.trim() || undefined,
        }
      : "skip",
  );

  const memberNameMap = useMemo(() => {
    const map = new Map<Id<"users">, string>();
    for (const m of membersData?.members ?? []) {
      map.set(m.userId, m.name || m.email || "Member");
    }
    return map;
  }, [membersData]);

  const taskCountByContact = useMemo(() => {
    const map = new Map<Id<"crmContacts">, number>();
    for (const t of openTasks ?? []) {
      if (!t.contactId) continue;
      map.set(t.contactId, (map.get(t.contactId) ?? 0) + 1);
    }
    return map;
  }, [openTasks]);

  const sortedStages = useMemo(
    () =>
      (activePipeline?.stages ?? []).slice().sort((a, b) => a.order - b.order),
    [activePipeline],
  );

  const stageNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of pipelines ?? []) {
      for (const s of p.stages) {
        if (!map.has(s.id)) {
          map.set(s.id, s.name);
        }
      }
    }
    return map;
  }, [pipelines]);

  const stats = useMemo(() => {
    const list = contacts ?? [];
    const total = list.length;
    const wonCount = list.filter((c) => c.stageId === "won").length;
    const conversionPct = total > 0 ? Math.round((wonCount / total) * 100) : 0;
    const stuckCount = list.filter((c) => {
      if (c.stageId === "won" || c.stageId === "lost") return false;
      return getStageDurationLabel(c.updatedAt).isStuck;
    }).length;
    const overdueCount = (openTasks ?? []).filter((t) =>
      isTaskOverdue(t.dueAt),
    ).length;
    return {
      total,
      conversionPct,
      stuckCount,
      openTasksCount: (openTasks ?? []).length,
      overdueCount,
    };
  }, [contacts, openTasks]);

  const handleScanChats = async () => {
    setScanningSuggestions(true);
    try {
      const res = await scanStageSuggestions({ workspaceId });
      if (res.created > 0) {
        toast.success(
          `Found ${res.created} stage suggestion${res.created === 1 ? "" : "s"} from ${res.scanned} chat${res.scanned === 1 ? "" : "s"}`,
        );
      } else {
        toast.info(
          `Scanned ${res.scanned} chat${res.scanned === 1 ? "" : "s"} — no new stage changes suggested`,
        );
      }
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Could not scan chats for stage suggestions"),
      );
    } finally {
      setScanningSuggestions(false);
    }
  };

  const handleResolveSuggestion = async (
    suggestionId: Id<"crmStageSuggestions">,
    decision: "approved" | "dismissed",
  ) => {
    setResolvingSuggestionId(suggestionId);
    try {
      await resolveStageSuggestion({ suggestionId, decision, workspaceId });
      toast.success(
        decision === "approved"
          ? "Stage updated from AI suggestion"
          : "Suggestion dismissed",
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not resolve suggestion"));
    } finally {
      setResolvingSuggestionId(null);
    }
  };

  const handleMoveStage = async (
    contactId: Id<"crmContacts">,
    stageId: string,
  ) => {
    if (!activePipeline) return;
    try {
      await moveContactStage({
        contactId,
        stageId,
        pipelineId: activePipeline._id,
        workspaceId,
      });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not move lead"));
    }
  };

  const handleOpenAddLead = () => {
    setLeadName("");
    setLeadPhone("");
    setLeadEmail("");
    setLeadCompany("");
    setLeadStageId(sortedStages[0]?.id ?? "new_lead");
    setLeadValue("");
    setLeadTags("");
    setLeadOwnerId("unassigned");
    setLeadNotes("");
    setAddLeadOpen(true);
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadName.trim() || !activePipeline) return;
    setSavingLead(true);
    try {
      const parsedValue = leadValue.trim() ? Number(leadValue) : undefined;
      const tags = leadTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await createContact({
        workspaceId,
        name: leadName.trim(),
        phone: leadPhone.trim() || undefined,
        email: leadEmail.trim() || undefined,
        company: leadCompany.trim() || undefined,
        pipelineId: activePipeline._id,
        stageId: leadStageId || sortedStages[0]?.id,
        dealValue:
          parsedValue !== undefined && Number.isFinite(parsedValue)
            ? parsedValue
            : undefined,
        tags,
        assignedTo:
          leadOwnerId !== "unassigned"
            ? (leadOwnerId as Id<"users">)
            : undefined,
        notes: leadNotes.trim() || undefined,
        source: "manual",
      });
      toast.success("Lead added to pipeline");
      setAddLeadOpen(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not add lead"));
    } finally {
      setSavingLead(false);
    }
  };

  const handleCreateQuickTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTargetContact || !quickTaskTitle.trim()) return;
    setSavingTask(true);
    try {
      await createTask({
        workspaceId,
        contactId: taskTargetContact.id,
        title: quickTaskTitle.trim(),
        dueAt: quickTaskDue.trim() || undefined,
      });
      toast.success("Follow-up task added");
      setTaskTargetContact(null);
      setQuickTaskTitle("");
      setQuickTaskDue("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not add task"));
    } finally {
      setSavingTask(false);
    }
  };

  if (pipelines === undefined) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Toolbar & Summary Badges */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-background px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {pipelines.length >= 1 && activePipeline && (
            <div className="flex items-center gap-1.5">
              <Select
                value={activePipeline._id}
                onValueChange={(val) =>
                  setSelectedPipelineId(val as Id<"crmPipelines">)
                }
              >
                <SelectTrigger className="h-8 w-[180px] text-xs font-medium">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pipelines.map((p) => (
                    <SelectItem key={p._id} value={p._id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setNewPipelineOpen(true)}
                className="h-8 cursor-pointer gap-1 px-2 text-xs"
                title="Create a separate pipeline for another brand or client"
              >
                <Plus className="size-3.5" />
                <span className="hidden sm:inline">Pipeline</span>
              </Button>
            </div>
          )}

          <div className="relative w-56">
            <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter leads..."
              className="h-8 pl-8 text-xs"
            />
          </div>

          <Badge variant="outline" className="gap-1.5 py-1 text-xs font-normal">
            <TrendingUp className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Conversion: {stats.conversionPct}%</span>
          </Badge>

          <Badge
            variant="outline"
            className={`gap-1.5 py-1 text-xs font-normal ${
              stats.stuckCount > 0
                ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : ""
            }`}
          >
            <AlertCircle className="size-3.5" />
            <span>Stuck (&gt;7d): {stats.stuckCount}</span>
          </Badge>

          <Badge variant="outline" className="gap-1.5 py-1 text-xs font-normal">
            <CheckSquare className="size-3.5 text-primary" />
            <span>Tasks: {stats.openTasksCount}</span>
          </Badge>

          <Badge
            variant="outline"
            className={`gap-1.5 py-1 text-xs font-normal ${
              stats.overdueCount > 0
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : ""
            }`}
          >
            <Clock className="size-3.5" />
            <span>Overdue: {stats.overdueCount}</span>
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={scanningSuggestions}
            onClick={() => void handleScanChats()}
            className="cursor-pointer gap-1.5"
          >
            <Sparkles className="size-3.5 text-primary" />
            <span>{scanningSuggestions ? "Scanning..." : "Scan Chats"}</span>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={handleOpenAddLead}
            className="cursor-pointer gap-1.5"
          >
            <Plus className="size-3.5" />
            <span>Add Lead</span>
          </Button>
        </div>
      </div>

      {/* AI Stage Suggestions Strip */}
      {pendingSuggestions && pendingSuggestions.length > 0 && (
        <div className="border-b bg-primary/5 px-4 py-2.5">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Sparkles className="size-3.5" />
            <span>AI Stage Suggestions ({pendingSuggestions.length})</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingSuggestions.map((s) => {
              const isResolving = resolvingSuggestionId === s._id;
              const fromName = stageNameMap.get(s.fromStageId) ?? s.fromStageId;
              const toName = stageNameMap.get(s.toStageId) ?? s.toStageId;
              return (
                <div
                  key={s._id}
                  className="flex max-w-md items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2 text-xs shadow-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 font-medium">
                      <span className="truncate">
                        {s.contact?.name ?? "Unknown contact"}
                      </span>
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                        {fromName}
                      </Badge>
                      <ArrowRight className="size-3 text-muted-foreground" />
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                        {toName}
                      </Badge>
                    </div>
                    <p className="line-clamp-1 text-[11px] text-muted-foreground">
                      {s.reason}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      disabled={isResolving}
                      onClick={() =>
                        void handleResolveSuggestion(s._id, "approved")
                      }
                      className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                    >
                      <Check className="size-3" />
                      <span>Approve</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isResolving}
                      onClick={() =>
                        void handleResolveSuggestion(s._id, "dismissed")
                      }
                      className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                    >
                      <X className="size-3" />
                      <span>Dismiss</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Kanban Columns */}
      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden p-4">
        {contacts === undefined ? (
          <div className="flex h-full items-center justify-center">
            <Spinner className="size-6" />
          </div>
        ) : (
          <div className="flex h-full min-h-0 gap-3">
            {sortedStages.map((stage) => {
              const stageContacts = contacts.filter(
                (c) => c.stageId === stage.id,
              );
              const isDropTarget = dragOverStageId === stage.id;

              return (
                <div
                  key={stage.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverStageId !== stage.id) {
                      setDragOverStageId(stage.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverStageId === stage.id) {
                      setDragOverStageId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverStageId(null);
                    const droppedId = (e.dataTransfer.getData("text/plain") ||
                      draggedContactId) as Id<"crmContacts"> | null;
                    setDraggedContactId(null);
                    if (droppedId) {
                      void handleMoveStage(droppedId, stage.id);
                    }
                  }}
                  className={`flex h-full w-[290px] shrink-0 flex-col rounded-xl border bg-muted/30 transition-colors ${
                    isDropTarget ? "border-primary bg-primary/5" : ""
                  }`}
                >
                  {/* Stage Header */}
                  <div className="flex items-center justify-between border-b px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: stage.color }}
                      />
                      <span className="truncate text-xs font-semibold">
                        {stage.name}
                      </span>
                    </div>
                    <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
                      {stageContacts.length}
                    </Badge>
                  </div>

                  {/* Cards */}
                  <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
                    {stageContacts.length === 0 ? (
                      <div className="rounded-lg border border-dashed py-8 text-center text-[11px] text-muted-foreground">
                        Drop leads here
                      </div>
                    ) : (
                      stageContacts.map((contact) => {
                        const duration = getStageDurationLabel(
                          contact.updatedAt,
                        );
                        const isTerminal =
                          stage.id === "won" || stage.id === "lost";
                        const showStuck = duration.isStuck && !isTerminal;
                        const ownerName =
                          (contact.assignedTo
                            ? memberNameMap.get(contact.assignedTo)
                            : undefined) ?? contact.assignedOperatorName;
                        const openTaskCount =
                          taskCountByContact.get(contact._id) ?? 0;

                        const isHighlighted = highlightContactId === contact._id;
                        return (
                          <div
                            key={contact._id}
                            draggable
                            onDragStart={(e) => {
                              setDraggedContactId(contact._id);
                              e.dataTransfer.setData("text/plain", contact._id);
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            onDragEnd={() => {
                              setDraggedContactId(null);
                              setDragOverStageId(null);
                            }}
                            className={`cursor-grab space-y-2 rounded-lg border bg-background p-3 shadow-xs transition-shadow hover:shadow-sm active:cursor-grabbing ${
                              isHighlighted
                                ? "ring-2 ring-primary bg-primary/5"
                                : ""
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium">
                                  {contact.name}
                                </p>
                                {(contact.company || contact.phone) && (
                                  <p className="truncate text-xs text-muted-foreground">
                                    {[
                                      contact.company,
                                      contact.phone ? `+${contact.phone}` : null,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </p>
                                )}
                                {contact.notes && (
                                  <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground/90">
                                    {contact.notes}
                                  </p>
                                )}
                              </div>
                              {(contact.dealValue !== undefined || contact.isDemo) && (
                                <div className="flex shrink-0 items-center gap-1">
                                  {contact.isDemo && (
                                    <Badge
                                      variant="outline"
                                      className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                                    >
                                      Demo
                                    </Badge>
                                  )}
                                  {contact.dealValue !== undefined && (
                                    <Badge
                                      variant="outline"
                                      className="shrink-0 text-[10px] font-semibold"
                                    >
                                      {contact.currency ?? "USD"}{" "}
                                      {contact.dealValue.toLocaleString()}
                                    </Badge>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Owner & Tag pills */}
                            {(ownerName ||
                              contact.tags.length > 0 ||
                              openTaskCount > 0) && (
                              <div className="flex flex-wrap gap-1">
                                {ownerName && (
                                  <Badge
                                    variant="outline"
                                    className="gap-1 text-[10px] font-normal"
                                  >
                                    <User className="size-2.5" />
                                    <span className="max-w-[90px] truncate">
                                      {ownerName}
                                    </span>
                                  </Badge>
                                )}
                                {contact.tags.slice(0, 3).map((tag) => (
                                  <Badge
                                    key={tag}
                                    variant="secondary"
                                    className="text-[10px]"
                                  >
                                    {tag}
                                  </Badge>
                                ))}
                                {openTaskCount > 0 && (
                                  <Badge
                                    variant="outline"
                                    className="gap-1 text-[10px]"
                                  >
                                    <CheckSquare className="size-2.5" />
                                    <span>{openTaskCount}</span>
                                  </Badge>
                                )}
                              </div>
                            )}

                            {/* Time in stage */}
                            <div
                              className={`flex items-center gap-1 text-[11px] ${
                                showStuck
                                  ? "font-medium text-amber-600 dark:text-amber-400"
                                  : "text-muted-foreground"
                              }`}
                            >
                              <Clock className="size-3" />
                              <span>{duration.label}</span>
                            </div>

                            {/* Quick actions */}
                            <div className="flex items-center justify-between gap-1.5 border-t pt-2">
                              <Select
                                value={contact.stageId}
                                onValueChange={(nextStage) =>
                                  void handleMoveStage(contact._id, nextStage)
                                }
                              >
                                <SelectTrigger className="h-7 w-[115px] text-[11px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {sortedStages.map((s) => (
                                    <SelectItem key={s.id} value={s.id}>
                                      {s.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>

                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  title="Add Task"
                                  onClick={() => {
                                    setTaskTargetContact({
                                      id: contact._id,
                                      name: contact.name,
                                    });
                                    setQuickTaskTitle("");
                                    setQuickTaskDue("");
                                  }}
                                  className="h-7 cursor-pointer px-2 text-[11px]"
                                >
                                  <Plus className="mr-0.5 size-3" />
                                  Task
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => onOpenChat(contact._id)}
                                  className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                                >
                                  <MessageSquare className="size-3" />
                                  Chat
                                </Button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Lead Dialog */}
      <Dialog open={addLeadOpen} onOpenChange={setAddLeadOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Lead</DialogTitle>
            <DialogDescription>
              Create a contact and place them into your sales pipeline.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateLead(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="lead-name">Name *</Label>
              <Input
                id="lead-name"
                required
                value={leadName}
                onChange={(e) => setLeadName(e.target.value)}
                placeholder="e.g. Sarah Wijaya"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="lead-phone">Phone / WhatsApp</Label>
                <Input
                  id="lead-phone"
                  value={leadPhone}
                  onChange={(e) => setLeadPhone(e.target.value)}
                  placeholder="628123456789"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-company">Company</Label>
                <Input
                  id="lead-company"
                  value={leadCompany}
                  onChange={(e) => setLeadCompany(e.target.value)}
                  placeholder="Acme Corp"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="lead-email">Email</Label>
                <Input
                  id="lead-email"
                  type="email"
                  value={leadEmail}
                  onChange={(e) => setLeadEmail(e.target.value)}
                  placeholder="sarah@acme.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-value">Deal Value</Label>
                <Input
                  id="lead-value"
                  type="number"
                  min={0}
                  value={leadValue}
                  onChange={(e) => setLeadValue(e.target.value)}
                  placeholder="2500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Stage</Label>
                <Select value={leadStageId} onValueChange={setLeadStageId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sortedStages.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Owner</Label>
                <Select value={leadOwnerId} onValueChange={setLeadOwnerId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {(membersData?.members ?? []).map((m) => (
                      <SelectItem key={m.userId} value={m.userId}>
                        {m.name || m.email || "Member"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="lead-tags">Tags (comma-separated)</Label>
              <Input
                id="lead-tags"
                value={leadTags}
                onChange={(e) => setLeadTags(e.target.value)}
                placeholder="vip, inbound, q4"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="lead-notes">Notes</Label>
              <Textarea
                id="lead-notes"
                rows={2}
                value={leadNotes}
                onChange={(e) => setLeadNotes(e.target.value)}
                placeholder="Initial context..."
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddLeadOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingLead || !leadName.trim()}>
                {savingLead ? "Saving..." : "Add Lead"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick Add Task Dialog */}
      <Dialog
        open={Boolean(taskTargetContact)}
        onOpenChange={(open) => !open && setTaskTargetContact(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Follow-up Task</DialogTitle>
            <DialogDescription>
              Create a task for {taskTargetContact?.name}.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => void handleCreateQuickTask(e)}
            className="space-y-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="quick-task-title">Task *</Label>
              <Input
                id="quick-task-title"
                required
                value={quickTaskTitle}
                onChange={(e) => setQuickTaskTitle(e.target.value)}
                placeholder="e.g. Send revised proposal"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quick-task-due">Due Date &amp; Time (optional)</Label>
              <Input
                id="quick-task-due"
                type="datetime-local"
                value={quickTaskDue}
                onChange={(e) => setQuickTaskDue(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTaskTargetContact(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingTask || !quickTaskTitle.trim()}
              >
                {savingTask ? "Adding..." : "Add Task"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create New Pipeline Dialog */}
      <Dialog open={newPipelineOpen} onOpenChange={setNewPipelineOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>New Pipeline</DialogTitle>
            <DialogDescription>
              Create a separate funnel for a different client, property cluster, or product line.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newPipelineName.trim()) return;
              setSavingPipeline(true);
              try {
                const newId = await upsertPipeline({
                  workspaceId,
                  name: newPipelineName.trim(),
                  stages: [
                    { id: "new_lead", name: "New Lead", color: "#6366f1", order: 0 },
                    { id: "contacted", name: "Contacted", color: "#0ea5e9", order: 1 },
                    { id: "qualified", name: "Qualified", color: "#f59e0b", order: 2 },
                    { id: "proposal", name: "Proposal / Quote", color: "#8b5cf6", order: 3 },
                    { id: "won", name: "Won", color: "#10b981", order: 4 },
                    { id: "lost", name: "Lost", color: "#64748b", order: 5 },
                  ],
                });
                setSelectedPipelineId(newId);
                setNewPipelineName("");
                setNewPipelineOpen(false);
                toast.success("Pipeline created");
              } catch (error) {
                toast.error(getErrorMessage(error, "Could not create pipeline"));
              } finally {
                setSavingPipeline(false);
              }
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-pipeline-name">Pipeline Name</Label>
              <Input
                id="new-pipeline-name"
                required
                placeholder="e.g. Cluster Emerald / Client B"
                value={newPipelineName}
                onChange={(e) => setNewPipelineName(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewPipelineOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingPipeline || !newPipelineName.trim()}>
                {savingPipeline ? "Creating..." : "Create Pipeline"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
