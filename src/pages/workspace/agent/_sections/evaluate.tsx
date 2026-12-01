import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { CheckCircle2, Play, Plus, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function EvaluateSection() {
  const { agent } = useAgentDraft();
  const checks = useQuery(api.governance.listChecks, {
    workspaceId: agent.workspaceId,
    agentId: agent._id,
  });
  const createCheck = useMutation(api.governance.createCheck);
  const removeCheck = useMutation(api.governance.removeCheck);
  const runCheck = useAction(api.governance.runCheck);

  const [question, setQuestion] = useState("");
  const [keywordsText, setKeywordsText] = useState("");
  const [shouldAbstain, setShouldAbstain] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setSaving(true);
    try {
      const expectedKeywords = keywordsText
        .split(",")
        .map((k) => k.trim())
        .filter((k) => k.length > 0);
      await createCheck({
        workspaceId: agent.workspaceId,
        agentId: agent._id,
        question,
        expectedKeywords,
        shouldAbstain,
      });
      setQuestion("");
      setKeywordsText("");
      setShouldAbstain(false);
      toast.success("Accuracy check saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not add accuracy check"));
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async (checkId: Id<"competencyChecks">) => {
    setRunningId(checkId);
    try {
      const res = await runCheck({ checkId });
      if (res.status === "pass") toast.success("Check passed!");
      else toast.error(res.reason || "Check failed");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not run accuracy check"));
    } finally {
      setRunningId(null);
    }
  };

  const total = checks?.length ?? 0;
  const passed = checks?.filter((c) => c.lastStatus === "pass").length ?? 0;
  const failed = checks?.filter((c) => c.lastStatus === "fail").length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Accuracy checks for {agent.name} against your Active SOPs and Knowledge.
        </p>
        <Link
          to={`/w/${agent.workspaceId}/governance`}
          className="shrink-0 text-xs font-medium text-primary hover:underline"
        >
          Company governance
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-lg border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Total checks</p>
          <p className="pt-1 font-serif text-2xl font-semibold">{total}</p>
        </div>
        <div className="rounded-lg border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Passing</p>
          <p className="pt-1 font-serif text-2xl font-semibold text-emerald-600 dark:text-emerald-400">
            {passed}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Needs review</p>
          <p className="pt-1 font-serif text-2xl font-semibold text-destructive">{failed}</p>
        </div>
      </div>

      <section className="space-y-3 rounded-lg border bg-card p-5">
        <div>
          <h2 className="text-sm font-semibold">Add accuracy check</h2>
          <p className="pt-0.5 text-xs text-muted-foreground">
            Test whether {agent.name} quotes your Active SOPs accurately—or honestly abstains on missing info.
          </p>
        </div>
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="agent-check-question" className="text-xs">
              Test question
            </Label>
            <Input
              id="agent-check-question"
              maxLength={400}
              placeholder="e.g. What is our approval rule for Rp7.2 million corporate training?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="agent-check-keywords" className="text-xs">
              Required words / facts (comma-separated)
            </Label>
            <Input
              id="agent-check-keywords"
              disabled={shouldAbstain}
              placeholder="e.g. Rp7.3, Management"
              value={keywordsText}
              onChange={(e) => setKeywordsText(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Label className="flex cursor-pointer items-center gap-2 text-xs font-normal">
              <Checkbox
                checked={shouldAbstain}
                onCheckedChange={(v) => setShouldAbstain(Boolean(v))}
              />
              Expect honest abstention (&ldquo;I don&apos;t have this information&rdquo;)
            </Label>
            <Button type="submit" size="sm" disabled={!question.trim() || saving}>
              {saving ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
              Add check
            </Button>
          </div>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Saved checks</h2>
        {checks === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : checks.length === 0 ? (
          <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
            No accuracy checks for {agent.name} yet. Add a question above and run a live check.
          </div>
        ) : (
          <div className="space-y-2.5">
            {checks.map((c) => {
              const busy = runningId === c._id || c.lastStatus === "running";
              return (
                <div key={c._id} className="space-y-2 rounded-lg border bg-card p-4 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {c.lastStatus === "pass" && (
                          <Badge className="gap-1 bg-emerald-600 text-white hover:bg-emerald-600">
                            <CheckCircle2 className="size-3" /> Pass
                          </Badge>
                        )}
                        {c.lastStatus === "fail" && (
                          <Badge variant="destructive" className="gap-1">
                            <XCircle className="size-3" /> Fail
                          </Badge>
                        )}
                        {c.lastStatus === "running" && (
                          <Badge variant="secondary" className="gap-1">
                            <Spinner className="size-3" /> Running
                          </Badge>
                        )}
                        {c.lastCheckedAt && (
                          <span className="text-[11px] text-muted-foreground">
                            {formatDateTime(c.lastCheckedAt)}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium">{c.question}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {c.shouldAbstain
                          ? "Expects: Honest abstention"
                          : `Expects facts: ${c.expectedKeywords.join(", ") || "Any valid response"}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleRun(c._id)}
                        className="h-8 gap-1 text-xs"
                      >
                        {busy ? <Spinner className="size-3" /> : <Play className="size-3" />}
                        Run check
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Delete check"
                        onClick={() => void removeCheck({ checkId: c._id })}
                        className="size-8 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                  {(c.lastReason || c.lastAnswer) && (
                    <div className="space-y-1 rounded-md border bg-background p-2.5">
                      {c.lastReason && <p className="font-medium">{c.lastReason}</p>}
                      {c.lastAnswer && (
                        <p className="line-clamp-3 whitespace-pre-wrap text-muted-foreground">{c.lastAnswer}</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
