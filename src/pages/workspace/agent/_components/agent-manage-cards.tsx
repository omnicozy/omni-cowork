import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import SectionCard from "./section-card.tsx";

const MAX_NAME = 60;

/** Name editing saves immediately (separate from the draft/publish flow). */
export function AgentNameCard() {
  const { agent } = useAgentDraft();
  const rename = useMutation(api.agents.rename);
  const [name, setName] = useState(agent.name);
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();
  const changed = trimmed !== agent.name && trimmed.length > 0;

  const handleSave = async () => {
    setSaving(true);
    try {
      await rename({ agentId: agent._id, name: trimmed });
      toast.success("Agent renamed");
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not rename the agent"));
    } finally {
      setSaving(false);
    }
  };

  const isCos = agent.systemRole === "chief_of_staff";
  const isGrowthAssistant = agent.systemRole === "marketing_strategist";
  const isBuiltIn = isCos || isGrowthAssistant;
  const setup = useQuery(api.assistant.getSetupStatus, isBuiltIn ? { workspaceId: agent.workspaceId } : "skip");
  const cosLocked = isBuiltIn && setup !== undefined && !setup.isAdmin;

  return (
    <SectionCard
      title={
        isCos
          ? "Chief of Staff name"
          : isGrowthAssistant
            ? "Growth Assistant name"
            : "Agent name"
      }
      hint={
        isCos
          ? cosLocked
            ? "Only workspace admins can rename the Chief of Staff."
            : "Set the workspace-wide name for your Chief of Staff (for example: Agy, Mira, or Atlas). Admins only."
          : isGrowthAssistant
            ? cosLocked
              ? "Only workspace admins can rename the Growth Assistant."
              : "Set the workspace-wide name for your Growth Assistant. Admins only."
            : undefined
      }
    >
      <div className="space-y-2">
        <Label htmlFor="agent-name">Name</Label>
        <div className="flex gap-2">
          <Input
            id="agent-name"
            maxLength={MAX_NAME}
            value={name}
            disabled={cosLocked}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && changed && !cosLocked && handleSave()}
          />
          <Button onClick={handleSave} disabled={!changed || saving || cosLocked} className="cursor-pointer">
            {saving ? "Saving..." : "Rename"}
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}

export function DeleteAgentCard() {
  const { agent } = useAgentDraft();
  const remove = useMutation(api.agents.remove);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  if (agent.systemRole === "chief_of_staff") {
    return (
      <SectionCard title="Built-in Chief of Staff">
        <p className="text-sm text-muted-foreground">
          Your Chief of Staff is built into this workspace to guide onboarding, Projects, and the Chrome Side Panel, so it cannot be deleted.
        </p>
      </SectionCard>
    );
  }

  if (agent.systemRole === "marketing_strategist") {
    return (
      <SectionCard title="Built-in Growth Assistant">
        <p className="text-sm text-muted-foreground">
          Your Growth Assistant is built into this workspace to guide Marketing and Sales &amp; Operations, so it cannot be deleted.
        </p>
      </SectionCard>
    );
  }

  const handleDelete = async () => {
    setBusy(true);
    try {
      await remove({ agentId: agent._id });
      toast.success(`${agent.name} deleted`);
      navigate(`/w/${agent.workspaceId}`);
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not delete the agent"));
      setBusy(false);
    }
  };

  return (
    <SectionCard title="Delete agent" className="border-destructive/40">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">
          Permanently removes this agent, its published versions, and its place in rooms and Project Suites.
        </p>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" className="cursor-pointer">Delete agent</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {agent.name}?</AlertDialogTitle>
              <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
              <AlertDialogAction disabled={busy} onClick={handleDelete} className="cursor-pointer">
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </SectionCard>
  );
}
