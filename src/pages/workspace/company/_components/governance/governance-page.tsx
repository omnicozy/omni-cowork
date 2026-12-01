import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { useParams } from "react-router-dom";
import { CheckCircle2, History, Play, Plus, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import AgentAvatar from "@/components/agent-avatar.tsx";
import DecisionLineageList from "@/components/decision-lineage-list.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../../../_components/top-bar.tsx";

const ACTION_LABELS: Record<string, string> = {
  sop_lookup: "SOP Lookup",
  knowledge_search: "Knowledge Search",
  project_doc_search: "Project Docs",
  project_memory: "Project Memory",
  user_memory: "User Memory",
  agent_memory: "Agent Memory",
  run_competency_check: "Accuracy Check",
};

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

function ChecksTab({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const agents = useQuery(api.agents.list, { workspaceId });
  const checks = useQuery(api.governance.listChecks, { workspaceId });
  const createCheck = useMutation(api.governance.createCheck);
  const removeCheck = useMutation(api.governance.removeCheck);
  const runCheck = useAction(api.governance.runCheck);

  const [selectedAgentId, setSelectedAgentId] = useState<string>("");
  const [question, setQuestion] = useState("");
  const [keywordsText, setKeywordsText] = useState("");
  const [shouldAbstain, setShouldAbstain] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const activeAgentId = (selectedAgentId || agents?.[0]?._id || "") as Id<"agents">;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAgentId || !question.trim()) return;
    setSaving(true);
    try {
      const expectedKeywords = keywordsText
        .split(",")
        .map((k) => k.trim())
        .filter((k) => k.length > 0);
      await createCheck({
        workspaceId,
        agentId: activeAgentId,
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
            Test whether an agent quotes your Active SOPs accurately—or honestly says it cannot verify missing info.
          </p>
        </div>
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <div className="space-y-1">
              <Label htmlFor="check-agent" className="text-xs">
                Agent
              </Label>
              <select
                id="check-agent"
                value={activeAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-1 focus:ring-ring"
              >
                {(agents ?? []).map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="check-question" className="text-xs">
                Test question
              </Label>
              <Input
                id="check-question"
                maxLength={400}
                placeholder="e.g. What is our approval rule for Rp7.2 million corporate training?"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="check-keywords" className="text-xs">
              Required words / facts (comma-separated)
            </Label>
            <Input
              id="check-keywords"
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
            <Button type="submit" size="sm" disabled={!activeAgentId || !question.trim() || saving}>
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
            No accuracy checks yet. Add a real company question above and run a live check against your Active SOPs.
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
                        <AgentAvatar name={c.agentName} color={c.agentColor} className="size-5 text-[9px]" />
                        <span className="font-medium">{c.agentName}</span>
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
                      <ConfirmDeleteButton
                        itemName={c.question}
                        itemType="check"
                        ariaLabel="Delete check"
                        className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                        onConfirm={() => removeCheck({ checkId: c._id })}
                      />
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

function LineageTab({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const entries = useQuery(api.governance.listLineage, { workspaceId });

  if (entries === undefined) return <Skeleton className="h-32 w-full" />;
  if (entries.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
        No decision lineage recorded yet. Entries appear automatically whenever agents look up SOPs, update memory, search docs, or run accuracy checks.
      </div>
    );
  }

  return <DecisionLineageList entries={entries} showAgentFilter />;
}

export default function GovernancePage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Governance & Checks" />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
          <p className="text-xs font-medium uppercase tracking-widest text-primary">
            Company configuration
          </p>
          <h1 className="pt-1 font-serif text-3xl font-semibold tracking-tight">
            Governance & Checks
          </h1>
          <p className="pt-1 pb-6 text-sm text-muted-foreground">
            Verify AI accuracy against your Active SOPs and inspect the audit trail of agent tool runs and memory updates.
          </p>
          <Tabs defaultValue="checks">
            <TabsList>
              <TabsTrigger value="checks" className="cursor-pointer gap-1.5">
                <ShieldCheck className="size-3.5" />
                AI Accuracy Checks
              </TabsTrigger>
              <TabsTrigger value="lineage" className="cursor-pointer gap-1.5">
                <History className="size-3.5" />
                Decision Lineage
              </TabsTrigger>
            </TabsList>
            <TabsContent value="checks" className="pt-4">
              <ChecksTab workspaceId={wsId} />
            </TabsContent>
            <TabsContent value="lineage" className="pt-4">
              <LineageTab workspaceId={wsId} />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
