import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useParams } from "react-router-dom";
import { FileUp, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { COMPANY_TEMPLATES } from "@/convex/lib/templates.ts";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import CreateAgentDialog from "@/components/create-agent-dialog.tsx";
import ImportBundleDialog from "./agent/_components/import-bundle-dialog.tsx";
import { DEFAULT_SECTION } from "@/lib/agent-nav.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "./_components/top-bar.tsx";
import { useRightPane } from "./_lib/use-right-pane.ts";

export default function WorkspaceHome() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const workspace = useQuery(api.workspaces.get, { workspaceId: wsId });
  const agents = useQuery(api.agents.list, { workspaceId: wsId });
  const applyTemplate = useMutation(api.workspaces.applyTemplate);
  const rightPane = useRightPane();
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const customAgents = (agents ?? []).filter((a) => a.systemRole !== "chief_of_staff");
  const cos = (agents ?? []).find((a) => a.systemRole === "chief_of_staff");
  const cosName = cos?.name ?? "Chief of Staff";

  const handleApplyTemplate = async (templateId: string) => {
    setApplyingId(templateId);
    try {
      const res = await applyTemplate({ workspaceId: wsId, templateId });
      toast.success(
        `Added ${res.addedAgents} agents, ${res.addedSops} draft SOPs, and ${res.addedRules} rules from ${res.templateName}.`,
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not apply starter pack"));
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <TopBar title={workspace?.name ?? "Workspace"} />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-5xl px-4 py-8 md:px-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-widest text-primary">Your workforce</p>
              <h1 className="pt-1 font-serif text-3xl font-semibold tracking-tight">Agents Roster</h1>
              <p className="pt-1 text-sm text-muted-foreground">
                Each agent is a teammate with its own brief, personality and limits.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" className="cursor-pointer gap-1.5" onClick={() => setImporting(true)}>
                <FileUp className="size-4" /> Import Bundle
              </Button>
              <Button size="sm" className="cursor-pointer" onClick={() => setCreating(true)}>
                <Plus className="size-4" /> Hire New Agent
              </Button>
            </div>
          </div>

          <div className="pt-6">
            {agents === undefined ? (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-32" />
                ))}
              </div>
            ) : (
              <div className="space-y-8">
                {agents.length > 0 && (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
                    {agents.map((agent) => (
                      <div
                        key={agent._id}
                        className="group flex h-full flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-primary/50"
                      >
                        <Link
                          to={`/w/${wsId}/agents/${agent._id}/${DEFAULT_SECTION}`}
                          className="flex flex-1 cursor-pointer flex-col gap-3"
                        >
                          <div className="flex items-center gap-3">
                            <AgentAvatar
                              name={agent.name}
                              color={agent.color}
                              isChiefOfStaff={agent.systemRole === "chief_of_staff"}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate font-medium">{agent.name}</p>
                                {(agent.systemRole === "chief_of_staff" ||
                                  agent.systemRole === "marketing_strategist") && (
                                  <Badge variant="outline" className="shrink-0 text-[10px]">
                                    Built-in
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs uppercase tracking-wider text-muted-foreground">{agent.model}</p>
                            </div>
                            <span
                              className={
                                agent.enabled ? "size-2 rounded-full bg-emerald-500" : "size-2 rounded-full bg-muted-foreground/40"
                              }
                              aria-label={agent.enabled ? "Enabled" : "Disabled"}
                            />
                          </div>
                          <p className="line-clamp-2 text-sm text-muted-foreground">
                            {agent.description || "No description yet."}
                          </p>
                          {agent.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {agent.tags.slice(0, 4).map((t) => (
                                <Badge key={t} variant="secondary">
                                  {t}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </Link>
                      </div>
                    ))}
                  </div>
                )}

                {customAgents.length === 0 && (
                  <div className="space-y-6">
                    <section className="space-y-3 rounded-xl border bg-card p-6">
                      <div>
                        <h2 className="font-serif text-xl font-semibold">
                          Hire your first specialist (or start solo with your {cosName})
                        </h2>
                        <p className="pt-1 text-sm text-muted-foreground">
                          Work directly with your {cosName} anytime, or populate a ready-to-edit starter pack of 3 specialist agents, SOPs, and company rules.
                        </p>
                      </div>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
                        {COMPANY_TEMPLATES.map((tpl) => {
                          const busy = applyingId === tpl.id;
                          return (
                            <div
                              key={tpl.id}
                              className="flex min-w-0 flex-col justify-between gap-4 rounded-lg border bg-background p-4"
                            >
                              <div className="min-w-0 space-y-2">
                                <p className="font-medium">{tpl.name}</p>
                                <p className="text-xs text-muted-foreground">{tpl.tagline}</p>
                                <div className="flex flex-wrap gap-1 pt-1">
                                  {tpl.agents.map((a) => (
                                    <Badge key={a.name} variant="secondary" className="max-w-full truncate text-[10px]">
                                      {a.name}
                                    </Badge>
                                  ))}
                                </div>
                                <p className="text-[11px] text-muted-foreground">
                                  Includes {tpl.sops.length} draft SOPs &amp; {tpl.rules.length} rules
                                </p>
                              </div>
                              <Button
                                size="sm"
                                disabled={applyingId !== null}
                                onClick={() => void handleApplyTemplate(tpl.id)}
                                className="w-full cursor-pointer"
                              >
                                {busy && <Spinner />}
                                Use starter pack
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <Button variant="secondary" size="sm" onClick={() => setCreating(true)} className="cursor-pointer">
                        <Plus className="size-4" /> Create custom agent
                      </Button>
                      {rightPane && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => rightPane.setOpen(true)}
                          className="cursor-pointer gap-1.5"
                        >
                          <Sparkles className="size-4 text-primary" /> Guide me with {cosName}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <CreateAgentDialog workspaceId={wsId} open={creating} onOpenChange={setCreating} />
      <ImportBundleDialog workspaceId={wsId} open={importing} onOpenChange={setImporting} />
    </div>
  );
}
