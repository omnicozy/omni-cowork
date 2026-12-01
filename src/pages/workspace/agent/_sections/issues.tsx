import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Check, TrendingUp, X } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type StatusFilter = "pending" | "approved" | "dismissed" | "all";

export default function IssuesSection() {
  const { workspaceId, agentId } = useParams();
  const id = agentId as Id<"agents">;
  const items = useQuery(api.auto_improve.listImprovements, { agentId: id });
  const resolve = useMutation(api.auto_improve.resolveImprovement);

  const [filter, setFilter] = useState<StatusFilter>("pending");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const counts = useMemo(() => {
    const list = items ?? [];
    return {
      all: list.length,
      pending: list.filter((i) => i.status === "pending").length,
      approved: list.filter((i) => i.status === "approved").length,
      dismissed: list.filter((i) => i.status === "dismissed").length,
    };
  }, [items]);

  const visible = useMemo(() => {
    const list = items ?? [];
    if (filter === "all") return list;
    return list.filter((i) => i.status === filter);
  }, [items, filter]);

  const pendingItems = useMemo(
    () => (items ?? []).filter((i) => i.status === "pending"),
    [items],
  );
  const activeSelectedIds = selectedIds.filter((sid) =>
    pendingItems.some((p) => p._id === sid),
  );
  const allPendingSelected =
    pendingItems.length > 0 && activeSelectedIds.length === pendingItems.length;

  const toggleSelect = (itemId: string, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? [...new Set([...prev, itemId])] : prev.filter((x) => x !== itemId),
    );
  };

  const toggleSelectAll = (checked: boolean) => {
    setSelectedIds(checked ? pendingItems.map((p) => p._id) : []);
  };

  const handleResolve = async (
    improvementId: Id<"agentImprovements">,
    decision: "approve" | "dismiss",
  ) => {
    setBusyId(improvementId);
    try {
      await resolve({ improvementId, decision });
      toast.success(decision === "approve" ? "Improvement applied to agent!" : "Suggestion dismissed");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update suggestion"));
    } finally {
      setBusyId(null);
    }
  };

  const handleBatch = async (decision: "approve" | "dismiss") => {
    if (activeSelectedIds.length === 0) return;
    setBatchBusy(true);
    try {
      await Promise.all(
        activeSelectedIds.map((sid) =>
          resolve({ improvementId: sid as Id<"agentImprovements">, decision }),
        ),
      );
      toast.success(
        decision === "approve"
          ? `Applied ${activeSelectedIds.length} improvement${activeSelectedIds.length > 1 ? "s" : ""}!`
          : `Dismissed ${activeSelectedIds.length} suggestion${activeSelectedIds.length > 1 ? "s" : ""}.`,
      );
      setSelectedIds([]);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update selected suggestions"));
    } finally {
      setBatchBusy(false);
    }
  };

  if (items === undefined) {
    return <Skeleton className="h-40 w-full rounded-xl" />;
  }

  if (items.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TrendingUp />
          </EmptyMedia>
          <EmptyTitle>No issues to work on</EmptyTitle>
          <EmptyDescription>
            Run Auto-improve to analyze conversations, failed checks, and bonding profiles.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild size="sm">
            <Link to={`/w/${workspaceId}/agents/${agentId}/auto-improve`}>
              <TrendingUp className="size-4" /> Go to Auto-improve
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="space-y-4">
      {/* Status filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "pending", label: "Pending", count: counts.pending },
              { key: "approved", label: "Approved", count: counts.approved },
              { key: "dismissed", label: "Dismissed", count: counts.dismissed },
              { key: "all", label: "All", count: counts.all },
            ] as const
          ).map((tab) => (
            <Button
              key={tab.key}
              size="sm"
              variant={filter === tab.key ? "secondary" : "ghost"}
              onClick={() => setFilter(tab.key)}
              className="h-7 cursor-pointer px-2.5 text-xs"
            >
              {tab.label} ({tab.count})
            </Button>
          ))}
        </div>

        {filter === "pending" && pendingItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox
                checked={allPendingSelected}
                onCheckedChange={(c) => toggleSelectAll(Boolean(c))}
                aria-label="Select all pending suggestions"
              />
              <span>Select all</span>
            </label>
            {activeSelectedIds.length > 0 && (
              <>
                <Button
                  size="sm"
                  disabled={batchBusy}
                  onClick={() => void handleBatch("approve")}
                  className="h-7 cursor-pointer gap-1 px-2.5 text-xs"
                >
                  <Check className="size-3" /> Approve ({activeSelectedIds.length})
                </Button>
                <ConfirmDeleteButton
                  size="sm"
                  variant="outline"
                  disabled={batchBusy}
                  title={`Dismiss ${activeSelectedIds.length} suggestion${activeSelectedIds.length > 1 ? "s" : ""}?`}
                  description="Dismissed suggestions will not be applied to this agent."
                  confirmLabel="Dismiss Selected"
                  className="h-7 cursor-pointer gap-1 border-destructive/40 px-2.5 text-xs text-destructive hover:bg-destructive/10"
                  onConfirm={() => handleBatch("dismiss")}
                >
                  <X className="size-3" /> Dismiss ({activeSelectedIds.length})
                </ConfirmDeleteButton>
              </>
            )}
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
          No {filter} suggestions.
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((item) => {
            const isPending = item.status === "pending";
            const checked = activeSelectedIds.includes(item._id);
            return (
              <div key={item._id} className="space-y-2 rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isPending && (
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(c) => toggleSelect(item._id, Boolean(c))}
                        aria-label={`Select ${item.title}`}
                      />
                    )}
                    <Badge variant="secondary" className="text-[10px] capitalize">
                      {item.targetField}
                    </Badge>
                    <p className="text-sm font-medium">{item.title}</p>
                  </div>
                  {item.status !== "pending" && (
                    <Badge
                      variant={item.status === "approved" ? "default" : "outline"}
                      className="text-[10px] capitalize"
                    >
                      {item.status}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{item.rationale}</p>
                <pre className="max-h-40 overflow-y-auto rounded-lg border bg-background p-2.5 text-xs whitespace-pre-wrap text-foreground">
                  {item.proposedContent}
                </pre>
                {isPending && (
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyId === item._id || batchBusy}
                      onClick={() => void handleResolve(item._id, "approve")}
                      className="h-7 cursor-pointer gap-1 text-xs"
                    >
                      <Check className="size-3" /> Approve &amp; Apply
                    </Button>
                    <ConfirmDeleteButton
                      size="sm"
                      variant="ghost"
                      itemName={item.title}
                      title="Dismiss suggestion?"
                      description="Are you sure you want to dismiss this improvement suggestion?"
                      confirmLabel="Dismiss"
                      disabled={busyId === item._id || batchBusy}
                      className="h-7 cursor-pointer gap-1 text-xs text-muted-foreground hover:text-destructive"
                      onConfirm={() => handleResolve(item._id, "dismiss")}
                    >
                      <X className="size-3" /> Dismiss
                    </ConfirmDeleteButton>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
