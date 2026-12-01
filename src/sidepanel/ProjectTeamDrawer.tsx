import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Building2, Check, Loader2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PROJECT_STAGE_LABELS, type ProjectStage } from "@/convex/lib/project_context.ts";
import { cn } from "@/lib/utils.ts";

type WorkspaceAgent = {
  _id: Id<"agents">;
  name: string;
  color: string;
  enabled: boolean;
};

type ProjectInfo = {
  _id: Id<"rooms">;
  name: string;
  description?: string;
  clientName?: string;
  primaryContact?: string;
  stage?: ProjectStage;
  linkedSops?: { _id: string; title: string; status: "draft" | "active" }[];
  participantAgentIds: Id<"agents">[];
  participantTeamIds?: Id<"teamMembers">[];
};

export default function ProjectTeamDrawer({
  workspaceId,
  project,
  workspaceAgents,
  onClose,
}: {
  workspaceId: Id<"workspaces">;
  project: ProjectInfo;
  workspaceAgents: WorkspaceAgent[];
  onClose: () => void;
}) {
  const updateProject = useMutation(api.rooms.update);
  const humanTeam = useQuery(api.team.list, { workspaceId });
  const [savingId, setSavingId] = useState<string | null>(null);

  const agentSet = new Set(project.participantAgentIds);
  const teamSet = new Set(project.participantTeamIds ?? []);

  const handleToggleAgent = async (agentId: Id<"agents">) => {
    const isSelected = agentSet.has(agentId);
    if (isSelected && project.participantAgentIds.length <= 1) {
      toast.error("A project must keep at least 1 AI agent.");
      return;
    }
    setSavingId(agentId);
    try {
      const nextIds = isSelected
        ? project.participantAgentIds.filter((id) => id !== agentId)
        : [...project.participantAgentIds, agentId];
      await updateProject({
        roomId: project._id,
        name: project.name,
        description: project.description ?? "",
        participantAgentIds: nextIds,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update project agents");
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleHuman = async (teamMemberId: Id<"teamMembers">) => {
    const isSelected = teamSet.has(teamMemberId);
    setSavingId(teamMemberId);
    try {
      const current = project.participantTeamIds ?? [];
      const nextTeamIds = isSelected
        ? current.filter((id) => id !== teamMemberId)
        : [...current, teamMemberId];
      await updateProject({
        roomId: project._id,
        name: project.name,
        description: project.description ?? "",
        participantAgentIds: project.participantAgentIds,
        participantTeamIds: nextTeamIds,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update human team");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="max-h-64 shrink-0 overflow-y-auto border-b border-border bg-muted/30 p-2.5 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <Users className="size-3.5 text-blue-500" />
          Manage Project Agents & Team
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Close"
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {(project.clientName || project.primaryContact || project.stage || (project.linkedSops ?? []).some((s) => s.status === "active")) && (
        <div className="mb-2.5 space-y-1 rounded-md border border-border bg-background/80 p-2 text-[11px]">
          <p className="inline-flex items-center gap-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
            <Building2 className="size-3" />
            Project Context
          </p>
          {project.clientName && (
            <p className="truncate font-medium text-foreground">
              {project.clientName}
              {project.primaryContact ? ` · ${project.primaryContact}` : ""}
            </p>
          )}
          <div className="flex flex-wrap gap-1">
            {project.stage && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                {PROJECT_STAGE_LABELS[project.stage]}
              </span>
            )}
            {(project.linkedSops ?? [])
              .filter((s) => s.status === "active")
              .map((sop) => (
                <span
                  key={sop._id}
                  className="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground"
                >
                  SOP: {sop.title}
                </span>
              ))}
          </div>
        </div>
      )}

      {/* AI Agents as Selectable Chips */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
          AI Agents ({project.participantAgentIds.length} selected)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {workspaceAgents.map((a) => {
            const selected = agentSet.has(a._id);
            const busy = savingId === a._id;
            return (
              <button
                key={a._id}
                type="button"
                disabled={busy}
                onClick={() => void handleToggleAgent(a._id)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-60",
                  selected
                    ? "border-blue-600 bg-blue-600 text-white shadow-2xs"
                    : "border-border bg-background text-muted-foreground hover:border-blue-500/50 hover:text-foreground",
                )}
              >
                {busy ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : selected ? (
                  <Check className="size-3" />
                ) : null}
                <span>{a.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Registered Human Team as Selectable Chips */}
      <div className="mt-3 space-y-1.5 border-t border-border pt-2.5">
        <p className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
          Human Team ({teamSet.size} selected)
        </p>
        {humanTeam === undefined ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : humanTeam.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">
            No registered people yet. Add people under Human Team in the web app.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {humanTeam.map((person) => {
              const selected = teamSet.has(person._id);
              const busy = savingId === person._id;
              return (
                <button
                  key={person._id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleHuman(person._id)}
                  title={person.title ? `${person.name} — ${person.title}` : person.name}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-60",
                    selected
                      ? "border-blue-600 bg-blue-600 text-white shadow-2xs"
                      : "border-border bg-background text-muted-foreground hover:border-blue-500/50 hover:text-foreground",
                  )}
                >
                  {busy ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : selected ? (
                    <Check className="size-3" />
                  ) : null}
                  <span>{person.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
