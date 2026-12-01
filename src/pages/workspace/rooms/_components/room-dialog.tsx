import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  PROJECT_LIMITS,
  PROJECT_OWNER_LABELS,
  PROJECT_OWNER_TYPES,
  PROJECT_STAGES,
  PROJECT_STAGE_LABELS,
  type ProjectOwnerType,
  type ProjectStage,
} from "@/convex/lib/project_context.ts";
import { ROOM_LIMITS } from "@/convex/lib/room_limits.ts";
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
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type RoomDialogProps = {
  workspaceId: Id<"workspaces">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing an existing project. */
  room?: {
    _id: Id<"rooms">;
    name: string;
    description?: string;
    ownerType?: ProjectOwnerType;
    department?: string;
    clientName?: string;
    primaryContact?: string;
    stage?: ProjectStage;
    linkedSopIds?: Id<"sops">[];
    participantAgentIds: Id<"agents">[];
  };
  onSaved?: (roomId: Id<"rooms">) => void;
};

export default function RoomDialog({ workspaceId, open, onOpenChange, room, onSaved }: RoomDialogProps) {
  const agents = useQuery(api.agents.list, open ? { workspaceId } : "skip");
  const sops = useQuery(api.sops.list, open ? { workspaceId } : "skip");
  const createRoom = useMutation(api.rooms.create);
  const updateRoom = useMutation(api.rooms.update);
  const [name, setName] = useState(room?.name ?? "");
  const [description, setDescription] = useState(room?.description ?? "");
  const [ownerType, setOwnerType] = useState<ProjectOwnerType>(room?.ownerType ?? "client");
  const [department, setDepartment] = useState(room?.department ?? "");
  const [clientName, setClientName] = useState(room?.clientName ?? "");
  const [primaryContact, setPrimaryContact] = useState(room?.primaryContact ?? "");
  const [stage, setStage] = useState<ProjectStage | "">(room?.stage ?? "");
  const [linkedSopIds, setLinkedSopIds] = useState<Id<"sops">[]>(room?.linkedSopIds ?? []);
  const [selected, setSelected] = useState<Id<"agents">[] | null>(room?.participantAgentIds ?? null);
  const [saving, setSaving] = useState(false);
  const cos = agents?.find((a) => a.systemRole === "chief_of_staff");
  const effectiveSelected = selected ?? (!room && cos ? [cos._id] : []);
  const full = effectiveSelected.length >= ROOM_LIMITS.maxParticipants;
  const activeSops = (sops ?? []).filter((s) => s.status === "active");
  const sopsFull = linkedSopIds.length >= PROJECT_LIMITS.maxLinkedSops;

  const toggle = (id: Id<"agents">) => {
    const base = effectiveSelected;
    setSelected(base.includes(id) ? base.filter((x) => x !== id) : [...base, id]);
  };

  const toggleSop = (id: Id<"sops">) =>
    setLinkedSopIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const id = room
        ? (await updateRoom({
            roomId: room._id,
            name,
            description,
            ownerType,
            department: ownerType === "internal" ? department : "",
            clientName: ownerType === "client" ? clientName : "",
            primaryContact: ownerType === "client" ? primaryContact : "",
            stage: stage || undefined,
            linkedSopIds,
            participantAgentIds: effectiveSelected,
          }),
          room._id)
        : await createRoom({
            workspaceId,
            name,
            description,
            ownerType,
            department: ownerType === "internal" ? department : undefined,
            clientName: ownerType === "client" ? clientName : undefined,
            primaryContact: ownerType === "client" ? primaryContact : undefined,
            stage: stage || undefined,
            linkedSopIds,
            participantAgentIds: effectiveSelected,
          });
      onOpenChange(false);
      onSaved?.(id);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save the project"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="font-serif">{room ? "Edit Project Suite" : "New Project Suite"}</DialogTitle>
            <DialogDescription>
              Dedicated workspace for a client or initiative — with its own AI team, source documents, project memory, and chat history.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="room-name">Suite name</Label>
            <Input
              id="room-name"
              autoFocus
              maxLength={ROOM_LIMITS.nameLength}
              placeholder="Acme Corp — Q4 Rebrand"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Project owner</Label>
            <div className="grid grid-cols-2 gap-2">
              {PROJECT_OWNER_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setOwnerType(type)}
                  className={
                    ownerType === type
                      ? "cursor-pointer rounded-md border border-primary bg-primary/10 px-3 py-2 text-left text-xs font-medium text-primary"
                      : "cursor-pointer rounded-md border border-input bg-background px-3 py-2 text-left text-xs text-muted-foreground hover:text-foreground"
                  }
                >
                  {PROJECT_OWNER_LABELS[type]}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {ownerType === "internal"
                ? "Inherits main Company Knowledge & Memory. Project docs & decisions can be promoted to Company Memory with approval."
                : "Client project docs and memories remain strictly isolated from internal company memory."}
            </p>
          </div>
          {ownerType === "internal" ? (
            <div className="space-y-1.5">
              <Label htmlFor="room-department">Department (optional)</Label>
              <Input
                id="room-department"
                maxLength={PROJECT_LIMITS.department}
                placeholder="e.g. Operations, Marketing, Product"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="room-client">Client / Account (optional)</Label>
                <Input
                  id="room-client"
                  maxLength={PROJECT_LIMITS.clientName}
                  placeholder="e.g. PT Trimegah Bangun Persada"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="room-contact">Primary contact (optional)</Label>
                <Input
                  id="room-contact"
                  maxLength={PROJECT_LIMITS.primaryContact}
                  placeholder="e.g. Rosiana Handojo"
                  value={primaryContact}
                  onChange={(e) => setPrimaryContact(e.target.value)}
                />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="room-stage">Project stage (optional)</Label>
            <select
              id="room-stage"
              value={stage}
              onChange={(e) => setStage(e.target.value as ProjectStage | "")}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="">Not set</option>
              {PROJECT_STAGES.map((s) => (
                <option key={s} value={s}>
                  {PROJECT_STAGE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="room-brief">Project brief / goal (optional)</Label>
            <Textarea
              id="room-brief"
              rows={3}
              maxLength={PROJECT_LIMITS.briefLength}
              placeholder="Scope, key deliverables, client preferences, or deadlines..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          {activeSops.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm leading-none font-medium">
                Governing active SOPs ({linkedSopIds.length}/{PROJECT_LIMITS.maxLinkedSops})
              </legend>
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-md border p-1.5">
                {activeSops.map((sop) => {
                  const checked = linkedSopIds.includes(sop._id);
                  return (
                    <Label
                      key={sop._id}
                      className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1 text-xs font-normal hover:bg-accent"
                    >
                      <Checkbox
                        checked={checked}
                        disabled={!checked && sopsFull}
                        onCheckedChange={() => toggleSop(sop._id)}
                      />
                      <span className="truncate font-medium">{sop.title}</span>
                      {sop.department && (
                        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                          {sop.department}
                        </span>
                      )}
                    </Label>
                  );
                })}
              </div>
            </fieldset>
          )}
          <fieldset className="space-y-2">
            <legend className="text-sm leading-none font-medium">
              Project team ({effectiveSelected.length}/{ROOM_LIMITS.maxParticipants})
            </legend>
            <div className="max-h-52 space-y-1 overflow-y-auto rounded-md border p-1.5">
              {agents === undefined && <Spinner className="m-3" />}
              {agents?.length === 0 && (
                <p className="p-3 text-sm text-muted-foreground">Create an agent first.</p>
              )}
              {agents?.map((a) => {
                const checked = effectiveSelected.includes(a._id);
                return (
                  <Label
                    key={a._id}
                    className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 font-normal hover:bg-accent"
                  >
                    <Checkbox
                      checked={checked}
                      disabled={!checked && full}
                      onCheckedChange={() => toggle(a._id)}
                    />
                    <AgentAvatar
                      name={a.name}
                      color={a.color}
                      isChiefOfStaff={a.systemRole === "chief_of_staff"}
                      size="sm"
                    />
                    <span className="truncate">{a.name}</span>
                    {!a.enabled && <span className="ml-auto text-xs text-muted-foreground">Disabled</span>}
                  </Label>
                );
              })}
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || effectiveSelected.length === 0 || saving}>
              {saving && <Spinner />}
              {room ? "Save" : "Create project"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
