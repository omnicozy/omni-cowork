import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useNavigate } from "react-router-dom";
import { Bot, Plus, Rocket } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import AgentAvatar from "@/components/agent-avatar.tsx";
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
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { DEFAULT_SECTION } from "@/lib/agent-nav.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import PushToClientDialog from "@/pages/workspace/agent/_components/push-to-client-dialog.tsx";

export default function ProjectAgentFactory({
  workspaceId,
  roomId,
  roomName,
  clientName,
  archived,
}: {
  workspaceId: Id<"workspaces">;
  roomId: Id<"rooms">;
  roomName: string;
  clientName?: string;
  archived: boolean;
}) {
  const navigate = useNavigate();
  const projectAgents = useQuery(api.agents.listByProjectRoom, { roomId });
  const createInRoom = useMutation(api.agents.createInProjectRoom);

  const [pushTarget, setPushTarget] = useState<{
    id: Id<"agents">;
    name: string;
  } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      const id = await createInRoom({
        roomId,
        name: newName.trim(),
        description: newDesc.trim(),
      });
      setNewName("");
      setNewDesc("");
      setCreateOpen(false);
      toast.success("Project agent created");
      navigate(`/w/${workspaceId}/rooms/${roomId}/agents/${id}/${DEFAULT_SECTION}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create project agent"));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-5xl px-4 py-8 md:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-600 dark:text-amber-400">
              Project Factory · {clientName || roomName}
            </p>
            <h1 className="pt-1 font-serif text-3xl font-semibold tracking-tight">
              Project Agents
            </h1>
            <p className="pt-1 text-sm text-muted-foreground">
              Build and tune client deliverables in sandbox mode. Click any agent to open the full
              builder.
            </p>
          </div>
          {!archived && (
            <Button size="sm" className="cursor-pointer gap-1.5" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" /> New Agent
            </Button>
          )}
        </div>

        <div className="pt-6">
          {projectAgents === undefined ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-32" />
              ))}
            </div>
          ) : projectAgents.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-10 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Bot className="size-6" />
              </div>
              <h2 className="font-serif text-xl font-semibold">No project agents yet</h2>
              <p className="max-w-md text-sm text-muted-foreground">
                Create your first custom agent for <strong>{clientName || roomName}</strong>. It
                stays isolated from your workspace workforce until you push it to the client.
              </p>
              {!archived && (
                <Button onClick={() => setCreateOpen(true)} className="mt-1 cursor-pointer gap-1.5">
                  <Plus className="size-4" /> New Agent
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3">
              {projectAgents.map((agent) => (
                <div
                  key={agent._id}
                  className="group flex h-full flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-amber-500/50"
                >
                  <Link
                    to={`/w/${workspaceId}/rooms/${roomId}/agents/${agent._id}/${DEFAULT_SECTION}`}
                    className="flex flex-1 cursor-pointer flex-col gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <AgentAvatar name={agent.name} color={agent.color} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate font-medium">{agent.name}</p>
                          <Badge
                            variant="outline"
                            className="shrink-0 border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-600 dark:text-amber-400"
                          >
                            Project
                          </Badge>
                        </div>
                        <p className="text-xs uppercase tracking-wider text-muted-foreground">
                          {agent.model}
                        </p>
                      </div>
                      <span
                        className={
                          agent.enabled
                            ? "size-2 rounded-full bg-emerald-500"
                            : "size-2 rounded-full bg-muted-foreground/40"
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
                  <div className="flex items-center justify-between border-t pt-2.5">
                    <Link
                      to={`/w/${workspaceId}/rooms/${roomId}/agents/${agent._id}/${DEFAULT_SECTION}`}
                      className="text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      Open Builder →
                    </Link>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 cursor-pointer gap-1 px-2 text-xs"
                      onClick={() => setPushTarget({ id: agent._id, name: agent.name })}
                    >
                      <Rocket className="size-3 text-primary" /> Push to Client
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {pushTarget && (
        <PushToClientDialog
          open={Boolean(pushTarget)}
          onOpenChange={(open) => {
            if (!open) setPushTarget(null);
          }}
          agentId={pushTarget.id}
          agentName={pushTarget.name}
          sourceWorkspaceId={workspaceId}
        />
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New Project Agent</DialogTitle>
            <DialogDescription>
              Created in sandbox mode inside <strong>{roomName}</strong>. It will not appear in your
              workspace workforce.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="factory-agent-name">Agent name</Label>
              <Input
                id="factory-agent-name"
                placeholder="e.g. Bank CS Specialist"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="factory-agent-desc">Purpose</Label>
              <Textarea
                id="factory-agent-desc"
                placeholder="What will this agent handle for the client?"
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!newName.trim() || creating}>
                {creating ? "Creating…" : "Create & Open Builder"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
