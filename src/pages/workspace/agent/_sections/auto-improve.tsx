import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { Check, Clock, Loader2, Sparkles, X } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { AUTO_IMPROVE_FREQUENCIES } from "../_lib/improve-catalog.ts";

export default function AutoImproveSection() {
  const { workspaceId, agentId } = useParams();
  const id = agentId as Id<"agents">;
  const settings = useQuery(api.auto_improve.getSettings, { agentId: id });
  const improvements = useQuery(api.auto_improve.listImprovements, { agentId: id });
  const updateSettings = useMutation(api.auto_improve.updateSettings);
  const resolveImprovement = useMutation(api.auto_improve.resolveImprovement);
  const analyzeNow = useAction(api.auto_improve.analyzeNow);
  const [analyzing, setAnalyzing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const enabled = settings?.enabled ?? false;
  const approval = settings?.requireApproval ?? true;
  const frequency = settings?.frequency ?? "Weekly";
  const lastAnalyzedAt = settings?.lastAnalyzedAt;

  const pendingItems = (improvements ?? []).filter((i) => i.status === "pending");

  const save = async (patch: {
    enabled?: boolean;
    requireApproval?: boolean;
    frequency?: "Daily" | "Weekly" | "Monthly";
  }) => {
    try {
      await updateSettings({
        agentId: id,
        enabled: patch.enabled ?? enabled,
        requireApproval: patch.requireApproval ?? approval,
        frequency: patch.frequency ?? frequency,
      });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update Auto-improve settings"));
    }
  };

  const handleAnalyze = async () => {
    setAnalyzing(true);
    try {
      const res = await analyzeNow({ agentId: id });
      if (res.count > 0) {
        toast.success(`Added ${res.count} improvement suggestion${res.count > 1 ? "s" : ""}!`);
      } else {
        toast.message("No new improvements needed right now.");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not analyze agent"));
    } finally {
      setAnalyzing(false);
    }
  };

  const handleResolve = async (
    improvementId: Id<"agentImprovements">,
    decision: "approve" | "dismiss",
  ) => {
    setBusyId(improvementId);
    try {
      await resolveImprovement({ improvementId, decision });
      toast.success(decision === "approve" ? "Improvement applied to agent!" : "Suggestion dismissed");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update suggestion"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-4 rounded-xl border bg-card p-4">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="ai-enabled" className="text-sm">
            Look for improvements
            <span className="block text-xs font-normal text-muted-foreground">
              Automatically review past conversations, bonding profiles, and failed checks on schedule.
            </span>
          </Label>
          <Switch
            id="ai-enabled"
            checked={enabled}
            onCheckedChange={(next) => void save({ enabled: next })}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label className="text-sm">How often</Label>
          <Select
            value={frequency}
            onValueChange={(next) =>
              void save({ frequency: next as "Daily" | "Weekly" | "Monthly" })
            }
            disabled={!enabled}
          >
            <SelectTrigger className="w-36" aria-label="How often">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AUTO_IMPROVE_FREQUENCIES.map((f) => (
                <SelectItem key={f} value={f}>
                  {f}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="ai-approval" className="text-sm">
            Ask me before applying changes
            <span className="block text-xs font-normal text-muted-foreground">
              Suggestions appear in Issues for you to approve with 1 click.
            </span>
          </Label>
          <Switch
            id="ai-approval"
            checked={approval}
            onCheckedChange={(next) => void save({ requireApproval: next })}
          />
        </div>
        {lastAnalyzedAt && (
          <div className="flex items-center gap-1.5 border-t pt-3 text-xs text-muted-foreground">
            <Clock className="size-3.5" />
            <span>
              Last analyzed {formatDistanceToNow(new Date(lastAnalyzedAt), { addSuffix: true })}
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={() => void handleAnalyze()}
          disabled={analyzing}
          className="cursor-pointer gap-1.5"
        >
          {analyzing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {analyzing ? "Analyzing..." : "Analyze now"}
        </Button>
        <Link
          to={`/w/${workspaceId}/agents/${agentId}/issues`}
          className="inline-flex items-center gap-2 text-sm font-medium text-foreground hover:underline"
        >
          <span>View Issues</span>
          {pendingItems.length > 0 && (
            <Badge variant="secondary" className="text-[11px]">
              {pendingItems.length} pending
            </Badge>
          )}
          <span>&rarr;</span>
        </Link>
      </div>

      {pendingItems.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Latest Pending Suggestions ({pendingItems.length})</h2>
            <Link
              to={`/w/${workspaceId}/agents/${agentId}/issues`}
              className="text-xs font-medium text-primary hover:underline"
            >
              Manage all in Issues
            </Link>
          </div>
          {pendingItems.slice(0, 3).map((item) => (
            <div key={item._id} className="space-y-2 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="text-[10px] capitalize">
                    {item.targetField}
                  </Badge>
                  <p className="text-sm font-medium">{item.title}</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{item.rationale}</p>
              <pre className="max-h-32 overflow-y-auto rounded-lg border bg-background p-2.5 text-xs whitespace-pre-wrap text-foreground">
                {item.proposedContent}
              </pre>
              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  disabled={busyId === item._id}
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
                  disabled={busyId === item._id}
                  className="h-7 cursor-pointer gap-1 text-xs text-muted-foreground hover:text-destructive"
                  onConfirm={() => handleResolve(item._id, "dismiss")}
                >
                  <X className="size-3" /> Dismiss
                </ConfirmDeleteButton>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
