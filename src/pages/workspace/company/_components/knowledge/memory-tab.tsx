import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Brain, Building2, Check, Eye, User, X } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { KNOWLEDGE_LIMITS } from "@/convex/lib/knowledge.ts";
import { MEMORY_KIND_LABELS, type MemoryKind } from "@/convex/lib/project_context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { useKnowledgeSettings } from "./use-knowledge-settings.ts";

export default function MemoryTab({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const { settings, update } = useKnowledgeSettings(workspaceId);
  const perms = useQuery(api.knowledge.getPermissions, { workspaceId });
  const isAdmin = perms?.isAdmin ?? false;
  const agents = useQuery(api.agents.list, { workspaceId });
  const [picked, setPicked] = useState<string | null>(null);
  const agentId = (picked ?? agents?.[0]?._id ?? null) as Id<"agents"> | null;
  const memories = useQuery(api.knowledge.listMemories, agentId ? { agentId } : "skip");
  const removeMemory = useMutation(api.knowledge.removeMemory);
  const clearMemories = useMutation(api.knowledge.clearMemories);

  const companyMemories = useQuery(api.knowledge.listCompanyMemories, { workspaceId });
  const removeCompanyMemory = useMutation(api.knowledge.removeCompanyMemory);
  const pendingPromotions = useQuery(api.projects.listPendingPromotions, { workspaceId });
  const reviewPromotion = useMutation(api.projects.reviewPromotion);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [previewReqId, setPreviewReqId] = useState<Id<"companyPromotionRequests"> | null>(null);

  const pendingList = pendingPromotions ?? [];
  const activeSelectedIds = selectedIds.filter((id) => pendingList.some((p) => p._id === id));
  const allSelected = pendingList.length > 0 && activeSelectedIds.length === pendingList.length;
  const previewReq = pendingList.find((p) => p._id === previewReqId) ?? null;

  const toggleSelect = (id: string, checked: boolean) => {
    setSelectedIds((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));
  };

  const toggleSelectAll = (checked: boolean) => {
    setSelectedIds(checked ? pendingList.map((p) => p._id) : []);
  };

  const handleBatchReview = async (decision: "approved" | "rejected") => {
    if (activeSelectedIds.length === 0) return;
    setBatchBusy(true);
    try {
      await Promise.all(
        activeSelectedIds.map((id) =>
          reviewPromotion({
            requestId: id as Id<"companyPromotionRequests">,
            decision,
          }),
        ),
      );
      toast.success(
        decision === "approved"
          ? `Approved ${activeSelectedIds.length} ${activeSelectedIds.length === 1 ? "item" : "items"} into Company Memory & Knowledge.`
          : `Rejected ${activeSelectedIds.length} ${activeSelectedIds.length === 1 ? "request" : "requests"}.`,
      );
      setSelectedIds([]);
    } catch (error) {
      toast.error(getErrorMessage(error, `Could not ${decision === "approved" ? "approve" : "reject"} selected items`));
    } finally {
      setBatchBusy(false);
    }
  };

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    try {
      await action();
    } catch (error) {
      toast.error(getErrorMessage(error, fallback));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <User className="size-3.5 text-primary" />
          Personal AI style &amp; preferences live in your personal Settings (separate from company memory).
        </span>
        <Link to={`/w/${workspaceId}/settings`} className="font-medium text-primary hover:underline">
          Open My Settings &rarr;
        </Link>
      </div>

      <section className="space-y-4 rounded-lg border bg-card p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="memory-enabled" className="text-sm font-semibold">
              Agent persistent memory (Company-wide)
            </Label>
            <p className="pt-1 text-sm text-muted-foreground">
              Each agent keeps short notes between conversations, such as company decisions and client facts.
              {!isAdmin && perms !== undefined && " (View only — Owners & Admins manage company settings.)"}
            </p>
          </div>
          <Switch
            id="memory-enabled"
            checked={settings?.memoryEnabled ?? true}
            disabled={!settings || !isAdmin}
            onCheckedChange={(memoryEnabled) => update({ memoryEnabled })}
            className="cursor-pointer"
          />
        </div>
        <div className="flex items-center gap-3">
          <Label htmlFor="max-memories" className="text-sm">
            Notes kept per agent
          </Label>
          <Select
            value={String(settings?.maxMemories ?? 50)}
            onValueChange={(v) => update({ maxMemories: Number(v) })}
            disabled={!settings || !isAdmin}
          >
            <SelectTrigger id="max-memories" className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KNOWLEDGE_LIMITS.maxMemoriesOptions.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">The oldest note is dropped when the limit is reached.</span>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="size-4 text-primary" />
            <div>
              <h2 className="text-sm font-semibold">Company shared memory &amp; decisions</h2>
              <p className="text-xs text-muted-foreground">
                Approved decisions and memories promoted from Internal / Department projects. Inherited automatically by Internal projects.
              </p>
            </div>
          </div>
        </div>

        {pendingPromotions && pendingPromotions.length > 0 && (
          <div className="space-y-2.5 rounded-md border border-primary/30 bg-primary/5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-primary">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={(checked) => toggleSelectAll(Boolean(checked))}
                  aria-label="Select all pending approvals"
                />
                <span>
                  Pending approval from Internal projects ({pendingPromotions.length})
                  {activeSelectedIds.length > 0 ? ` · ${activeSelectedIds.length} selected` : ""}
                </span>
              </label>

              {activeSelectedIds.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="default"
                    disabled={batchBusy}
                    className="h-7 cursor-pointer gap-1 px-2.5 text-xs"
                    onClick={() => void handleBatchReview("approved")}
                  >
                    <Check className="size-3" /> Approve Selected ({activeSelectedIds.length})
                  </Button>
                  <ConfirmDeleteButton
                    size="sm"
                    variant="outline"
                    disabled={batchBusy}
                    title={`Reject ${activeSelectedIds.length} pending ${activeSelectedIds.length === 1 ? "request" : "requests"}?`}
                    description="Rejected items will not be added to Company Shared Memory. This cannot be undone."
                    confirmLabel="Reject Selected"
                    className="h-7 cursor-pointer gap-1 border-destructive/40 px-2.5 text-xs text-destructive hover:bg-destructive/10"
                    onConfirm={() => handleBatchReview("rejected")}
                  >
                    <X className="size-3" /> Reject ({activeSelectedIds.length})
                  </ConfirmDeleteButton>
                </div>
              )}
            </div>

            {pendingPromotions.map((req) => {
              const checked = activeSelectedIds.includes(req._id);
              return (
                <div
                  key={req._id}
                  className="flex items-start justify-between gap-2.5 rounded-md border bg-background px-3 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(c) => toggleSelect(req._id, Boolean(c))}
                      aria-label={`Select ${req.title}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="line-clamp-2 font-medium leading-snug">
                        <Badge variant="outline" className="mr-1.5 text-[10px]">
                          {req.kind === "doc" ? "Document" : "Memory"}
                        </Badge>
                        {req.title}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        From &ldquo;{req.roomName}&rdquo; · requested by {req.requestedByName}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 cursor-pointer gap-1 px-2 text-xs"
                      onClick={() => setPreviewReqId(req._id)}
                    >
                      <Eye className="size-3" /> Preview
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy}
                      className="h-7 cursor-pointer gap-1 px-2.5 text-xs"
                      onClick={() =>
                        run(async () => {
                          await reviewPromotion({ requestId: req._id, decision: "approved" });
                          toast.success("Approved into Company Memory & Knowledge.");
                        }, "Could not approve promotion")
                      }
                    >
                      <Check className="size-3" /> Approve
                    </Button>
                    <ConfirmDeleteButton
                      itemName={req.title.slice(0, 60)}
                      title="Reject promotion request?"
                      description={`Are you sure you want to reject this item from "${req.roomName}"? It will not be added to Company Memory.`}
                      confirmLabel="Reject"
                      ariaLabel="Reject promotion"
                      disabled={batchBusy}
                      className="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
                      onConfirm={() =>
                        run(async () => {
                          await reviewPromotion({ requestId: req._id, decision: "rejected" });
                          toast.success("Promotion request rejected.");
                        }, "Could not reject promotion")
                      }
                    >
                      <X className="size-3.5" />
                    </ConfirmDeleteButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {companyMemories === undefined ? (
          <Skeleton className="h-12 w-full" />
        ) : companyMemories.length === 0 ? (
          <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
            No company shared memories yet. Decisions approved from Internal / Department projects appear here.
          </p>
        ) : (
          <ul className="space-y-2">
            {companyMemories.map((m) => (
              <li key={m._id} className="flex items-start gap-3 rounded-lg border bg-background p-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm">{m.text}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {m.kind && (
                      <Badge variant="outline" className="text-[10px]">
                        {MEMORY_KIND_LABELS[m.kind as MemoryKind] ?? m.kind}
                      </Badge>
                    )}
                    {m.sourceRoomName && (
                      <span className="text-[11px] text-muted-foreground">
                        From {m.sourceRoomName}
                      </span>
                    )}
                  </div>
                </div>
                <ConfirmDeleteButton
                  itemName={m.text.slice(0, 60)}
                  itemType="company memory"
                  ariaLabel="Remove company memory"
                  onConfirm={() =>
                    run(() => removeCompanyMemory({ memoryId: m._id }), "Could not remove company memory")
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">What agents remember</h2>
          {agents && agents.length > 0 && agentId && (
            <div className="flex items-center gap-2">
              <Select value={agentId} onValueChange={setPicked}>
                <SelectTrigger className="w-48" aria-label="Agent">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {agents.map((a) => (
                    <SelectItem key={a._id} value={a._id}>
                      <span className="flex items-center gap-2">
                        <AgentAvatar name={a.name} color={a.color} className="size-5 text-[9px]" />
                        {a.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <ConfirmDeleteButton
                size="sm"
                variant="ghost"
                className="cursor-pointer"
                disabled={!memories || memories.length === 0}
                title="Clear all agent memories?"
                description="This will permanently delete all remembered notes for this agent."
                confirmLabel="Clear all"
                onConfirm={() => run(() => clearMemories({ agentId }), "Could not clear memory")}
              >
                Clear all
              </ConfirmDeleteButton>
            </div>
          )}
        </div>
        {agents === undefined || (agentId && memories === undefined) ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : !agentId || !memories || memories.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Brain />
              </EmptyMedia>
              <EmptyTitle>Nothing remembered yet</EmptyTitle>
              <EmptyDescription>
                {settings?.memoryEnabled
                  ? "Notes appear here when the agent saves them during a conversation."
                  : "Turn on persistent memory above, then chat with an agent."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="space-y-2">
            {memories.map((m) => (
              <li key={m._id} className="flex items-center gap-3 rounded-lg border bg-card p-3">
                <p className="min-w-0 flex-1 text-sm">{m.text}</p>
                <ConfirmDeleteButton
                  itemName={m.text.slice(0, 60)}
                  itemType="memory note"
                  ariaLabel="Forget this note"
                  onConfirm={() => run(() => removeMemory({ memoryId: m._id }), "Could not delete the note")}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={previewReq !== null} onOpenChange={(open) => !open && setPreviewReqId(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-lg">
              {previewReq?.kind === "doc" ? "Proposed Company Document" : "Proposed Company Decision / Memory"}
            </DialogTitle>
            <DialogDescription>
              {previewReq
                ? `From "${previewReq.roomName}" · requested by ${previewReq.requestedByName}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {previewReq && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">
                  {previewReq.kind === "doc" ? "Document" : "Memory"}
                </Badge>
                {previewReq.memoryKind && (
                  <Badge variant="secondary">
                    {MEMORY_KIND_LABELS[previewReq.memoryKind as MemoryKind] ?? previewReq.memoryKind}
                  </Badge>
                )}
              </div>
              {previewReq.kind === "doc" && (
                <p className="text-sm font-semibold">{previewReq.title}</p>
              )}
              <div className="max-h-72 overflow-auto rounded-lg border bg-muted/30 p-3.5 text-sm leading-relaxed whitespace-pre-wrap">
                {previewReq.content}
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {previewReq && (
              <>
                <ConfirmDeleteButton
                  size="sm"
                  variant="outline"
                  itemName={previewReq.title.slice(0, 60)}
                  title="Reject promotion request?"
                  description={`Are you sure you want to reject this item from "${previewReq.roomName}"? It will not be added to Company Memory.`}
                  confirmLabel="Reject"
                  className="cursor-pointer gap-1 border-destructive/40 text-destructive hover:bg-destructive/10"
                  onConfirm={() =>
                    run(async () => {
                      await reviewPromotion({ requestId: previewReq._id, decision: "rejected" });
                      setPreviewReqId(null);
                      toast.success("Promotion request rejected.");
                    }, "Could not reject promotion")
                  }
                >
                  <X className="size-3.5" /> Reject
                </ConfirmDeleteButton>
                <Button
                  size="sm"
                  className="cursor-pointer gap-1"
                  onClick={() =>
                    run(async () => {
                      await reviewPromotion({ requestId: previewReq._id, decision: "approved" });
                      setPreviewReqId(null);
                      toast.success("Approved into Company Memory & Knowledge.");
                    }, "Could not approve promotion")
                  }
                >
                  <Check className="size-3.5" /> Approve into Company Memory
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
