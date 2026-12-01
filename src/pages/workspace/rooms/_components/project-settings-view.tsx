import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Brain,
  Building2,
  Check,
  Clock,
  Compass,
  ExternalLink,
  Eye,
  FileText,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  MEMORY_KINDS,
  MEMORY_KIND_LABELS,
  PROJECT_LIMITS,
  PROJECT_OWNER_LABELS,
  PROJECT_OWNER_TYPES,
  PROJECT_STAGES,
  PROJECT_STAGE_LABELS,
  type MemoryKind,
  type ProjectOwnerType,
  type ProjectStage,
} from "@/convex/lib/project_context.ts";
import { ROOM_LIMITS } from "@/convex/lib/room_limits.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import DocumentPreviewDialog from "@/components/document-preview-dialog.tsx";
import { ACCEPTED_DOCUMENT_EXTENSIONS, parseAndUploadDocument } from "@/lib/document-parser.ts";
import { getErrorMessage } from "@/lib/errors.ts";

type LinkedSopSummary = {
  _id: Id<"sops">;
  title: string;
  department?: string;
  status: "draft" | "active";
};

type TeamSummary = {
  _id: Id<"teamMembers">;
  name: string;
  title: string;
};

type RoomSettingsTarget = {
  _id: Id<"rooms">;
  roomKind?: "project" | "meeting" | "lounge";
  name: string;
  description?: string;
  agenda?: string;
  participantsNote?: string;
  groundingPrompt?: string;
  ownerType?: ProjectOwnerType;
  department?: string;
  clientName?: string;
  primaryContact?: string;
  stage?: ProjectStage;
  linkedSopIds?: Id<"sops">[];
  linkedSops?: LinkedSopSummary[];
  participantAgentIds: Id<"agents">[];
  teamParticipants?: TeamSummary[];
  status?: "active" | "archived";
};

function formatShortDate(isoOrMs: string | number): string {
  try {
    return new Date(isoOrMs).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function hostnameFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function OverviewForm({
  room,
  archived,
  archiving,
  onToggleArchive,
  onOpenProjectBrief,
  onRequestDelete,
  onConvertToProject,
  converting = false,
  onResetMeeting,
  onOpenVault,
}: {
  workspaceId: Id<"workspaces">;
  room: RoomSettingsTarget;
  archived: boolean;
  archiving: boolean;
  onToggleArchive: () => void;
  hasBrief?: boolean;
  onOpenProjectBrief?: () => void;
  onRequestDelete: () => void;
  onConvertToProject?: () => void;
  converting?: boolean;
  onResetMeeting?: () => void;
  onOpenVault?: () => void;
}) {
  const updateRoom = useMutation(api.rooms.update);
  const isMeeting = room.roomKind === "meeting";

  const [name, setName] = useState(room.name);
  const [projectOwner, setProjectOwner] = useState(
    room.clientName?.trim() || room.department?.trim() || "",
  );
  const [pic, setPic] = useState(room.primaryContact ?? "");
  const [description, setDescription] = useState(room.description ?? "");
  const [agenda, setAgenda] = useState(room.agenda ?? "");
  const [participantsNote, setParticipantsNote] = useState(room.participantsNote ?? "");
  const [groundingPrompt, setGroundingPrompt] = useState(room.groundingPrompt ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (archived || !name.trim()) return;
    setSaving(true);
    try {
      await updateRoom({
        roomId: room._id,
        name,
        description,
        agenda,
        participantsNote,
        groundingPrompt,
        ownerType: room.ownerType ?? "client",
        department: room.department ?? "",
        clientName: projectOwner.trim(),
        primaryContact: pic.trim(),
        stage: room.stage,
        linkedSopIds: room.linkedSopIds ?? [],
        participantAgentIds: room.participantAgentIds,
      });
      toast.success(isMeeting ? "Meeting settings saved" : "Project settings saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save settings"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="space-y-4 rounded-xl border bg-card p-5">
        <div className="space-y-1.5">
          <Label htmlFor="settings-room-name">{isMeeting ? "Meeting Name" : "Project name"}</Label>
          <Input
            id="settings-room-name"
            disabled={archived}
            maxLength={ROOM_LIMITS.nameLength}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        {isMeeting ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="settings-meeting-agenda">Agenda / Goals</Label>
              <Textarea
                id="settings-meeting-agenda"
                rows={2}
                placeholder="What do we want to decide or align on today?"
                value={agenda}
                onChange={(e) => setAgenda(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-meeting-participants">Participants (Virtual &amp; In-Room)</Label>
              <Textarea
                id="settings-meeting-participants"
                rows={2}
                placeholder="Note who is joining (online or in-person), e.g. Om Nico, Budi (Client), Pak Andi (in room), Gaia"
                value={participantsNote}
                onChange={(e) => setParticipantsNote(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-meeting-grounding">Context / Grounding Prompt</Label>
              <Textarea
                id="settings-meeting-grounding"
                rows={4}
                placeholder="Temporary instructions or background context for all AI agents in this meeting..."
                value={groundingPrompt}
                onChange={(e) => setGroundingPrompt(e.target.value)}
              />
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="settings-room-owner">Project Owner</Label>
                <Input
                  id="settings-room-owner"
                  disabled={archived}
                  maxLength={PROJECT_LIMITS.clientName}
                  placeholder="e.g. PT Trimegah, or Internal / Marketing"
                  value={projectOwner}
                  onChange={(e) => setProjectOwner(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="settings-room-pic">PIC</Label>
                <Input
                  id="settings-room-pic"
                  disabled={archived}
                  maxLength={PROJECT_LIMITS.primaryContact}
                  placeholder="e.g. Rosiana Handojo"
                  value={pic}
                  onChange={(e) => setPic(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-room-brief">Project Brief</Label>
              <Textarea
                id="settings-room-brief"
                rows={8}
                disabled={archived}
                maxLength={PROJECT_LIMITS.briefLength}
                placeholder="Scope, key deliverables, client preferences, or deadlines..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {onOpenProjectBrief && !archived && (
              <div className="pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onOpenProjectBrief}
                  className="cursor-pointer gap-1.5 text-xs"
                >
                  <Compass className="size-3.5 text-primary" />
                  Run AI Project Discovery
                </Button>
              </div>
            )}
          </>
        )}

        {!archived && (
          <div className="flex justify-end border-t pt-4">
            <Button
              type="submit"
              size="sm"
              disabled={!name.trim() || saving}
              className="cursor-pointer"
            >
              {saving && <Spinner />}
              Save changes
            </Button>
          </div>
        )}
      </form>

      {/* Lifecycle & Danger Zone */}
      {isMeeting ? (
        <div className="space-y-3 rounded-xl border bg-card p-5">
          <h3 className="text-sm font-semibold">Pre-Project Lifecycle</h3>
          {onConvertToProject && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Convert to Project Suite</p>
                <p className="text-xs text-muted-foreground">
                  Graduate this meeting&apos;s Interactive Screen, docs, memory, and chats into a persistent Project Suite.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={converting}
                onClick={onConvertToProject}
                className="cursor-pointer gap-1.5"
              >
                <ArrowUpRight className="size-3.5" />
                {converting ? "Converting..." : "Convert to Project Suite"}
              </Button>
            </div>
          )}
          {onResetMeeting && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-destructive">Reset Meeting Room</p>
                <p className="text-xs text-muted-foreground">
                  Archives notes &amp; excerpt to the Vault and clears boards, docs, memory, and chats.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={onResetMeeting}
                className="cursor-pointer gap-1.5"
              >
                <RotateCcw className="size-3.5" /> Reset Meeting
              </Button>
            </div>
          )}
        </div>
      ) : (
      <div className="space-y-3 rounded-xl border bg-card p-5">
        <h3 className="text-sm font-semibold">Lifecycle &amp; Danger Zone</h3>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">{archived ? "Restore project" : "Archive project"}</p>
            <p className="text-xs text-muted-foreground">
              {archived
                ? "Makes chat, canvas, docs, and memory editable again."
                : "Preserves chat, canvas, docs, and memory read-only."}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={archived ? "default" : "outline"}
            disabled={archiving}
            onClick={onToggleArchive}
            className="cursor-pointer gap-1.5"
          >
            {archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
            {archived ? "Restore project" : "Archive project"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-destructive">Delete project</p>
            <p className="text-xs text-muted-foreground">
              Permanently deletes all chats, canvas tabs, docs, and memories.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={onRequestDelete}
            className="cursor-pointer gap-1.5"
          >
            <Trash2 className="size-3.5" /> Delete project
          </Button>
        </div>
      </div>
      )}
    </div>
  );
}

export default function ProjectSettingsView({
  workspaceId,
  room,
  archived,
  archiving,
  onToggleArchive,
  hasBrief,
  onOpenProjectBrief,
  onOpenCanvasItem,
  onDeleted,
  onClose,
  onConvertToProject,
  converting = false,
  onResetMeeting,
  onOpenVault,
}: {
  workspaceId: Id<"workspaces">;
  room: RoomSettingsTarget;
  archived: boolean;
  archiving: boolean;
  onToggleArchive: () => void;
  hasBrief?: boolean;
  onOpenProjectBrief?: () => void;
  onOpenCanvasItem?: (itemId: Id<"projectCanvasItems">) => void;
  onDeleted: () => void;
  onClose: () => void;
  onConvertToProject?: () => void;
  converting?: boolean;
  onResetMeeting?: () => void;
  onOpenVault?: () => void;
}) {
  const docs = useQuery(api.projects.listDocs, { roomId: room._id });
  const memories = useQuery(api.projects.listMemories, { roomId: room._id });
  const promotions = useQuery(api.projects.listPromotionsByRoom, { roomId: room._id });
  const addDoc = useMutation(api.projects.addDoc);
  const removeDoc = useMutation(api.projects.removeDoc);
  const generateUploadUrl = useMutation(api.knowledge.generateUploadUrl);
  const [previewDocId, setPreviewDocId] = useState<Id<"projectDocs"> | null>(null);
  const previewDoc = useQuery(
    api.projects.getDoc,
    previewDocId ? { docId: previewDocId } : "skip",
  );
  const openDocInCanvas = useMutation(api.projects.openDocInCanvas);
  const addMemory = useMutation(api.projects.addMemory);
  const setMemorySuperseded = useMutation(api.projects.setMemorySuperseded);
  const removeMemory = useMutation(api.projects.removeMemory);
  const clearMemories = useMutation(api.projects.clearMemories);
  const removeRoom = useMutation(api.rooms.remove);
  const requestPromotion = useMutation(api.projects.requestPromotionToCompany);
  const reviewPromotion = useMutation(api.projects.reviewPromotion);
  const isMeeting = room.roomKind === "meeting";
  const isInternal = !isMeeting && room.ownerType === "internal";

  const [addingDoc, setAddingDoc] = useState(false);
  const [docTitle, setDocTitle] = useState("");
  const [docBody, setDocBody] = useState("");
  const [savingDoc, setSavingDoc] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [memoryInput, setMemoryInput] = useState("");
  const [memoryKind, setMemoryKind] = useState<MemoryKind>("decision");
  const [showOutdated, setShowOutdated] = useState(false);
  const [savingMemory, setSavingMemory] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const activeMemories = (memories ?? []).filter((m) => !m.supersededAt);
  const outdatedMemories = (memories ?? []).filter((m) => Boolean(m.supersededAt));

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const uploaded = await parseAndUploadDocument(file, () => generateUploadUrl());
      await addDoc({
        roomId: room._id,
        title: uploaded.title.slice(0, PROJECT_LIMITS.docTitle),
        body: uploaded.body.slice(0, PROJECT_LIMITS.docBody),
        storageId: uploaded.storageId as Id<"_storage">,
        fileName: uploaded.fileName,
        mimeType: uploaded.mimeType,
        fileSize: uploaded.fileSize,
      });
      toast.success(`Added "${file.name}" to source docs`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not upload document"));
    }
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || !docBody.trim()) return;
    setSavingDoc(true);
    try {
      await addDoc({ roomId: room._id, title: docTitle, body: docBody });
      setDocTitle("");
      setDocBody("");
      setAddingDoc(false);
      toast.success("Source document added");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save document"));
    } finally {
      setSavingDoc(false);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoryInput.trim()) return;
    setSavingMemory(true);
    try {
      await addMemory({ roomId: room._id, text: memoryInput, kind: memoryKind });
      setMemoryInput("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save project memory"));
    } finally {
      setSavingMemory(false);
    }
  };

  const handleDelete = async () => {
    try {
      await removeRoom({ roomId: room._id });
      onDeleted();
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not delete the project"));
    }
  };

  const formKey = [
    room._id,
    room.name,
    room.description ?? "",
    room.ownerType ?? "client",
    room.department ?? "",
    room.clientName ?? "",
    room.primaryContact ?? "",
    room.stage ?? "",
    (room.linkedSopIds ?? []).join(","),
    room.participantAgentIds.join(","),
  ].join("|");

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-primary">
            {isMeeting ? "Pre-project configuration" : "Project configuration"}
          </p>
          <h1 className="pt-0.5 font-serif text-2xl font-semibold tracking-tight">
            {isMeeting ? "Meeting Settings" : "Project Settings"}
          </h1>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onClose} className="cursor-pointer gap-1.5">
          <ArrowLeft className="size-3.5" /> {isMeeting ? "Back to Screen" : "Back to Canvas"}
        </Button>
      </div>

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview" className="cursor-pointer gap-1.5 text-xs">
            <Building2 className="size-3.5" />
            Overview &amp; Settings
          </TabsTrigger>
          <TabsTrigger value="docs" className="cursor-pointer gap-1.5 text-xs">
            <FileText className="size-3.5" />
            Source Docs ({docs?.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="memory" className="cursor-pointer gap-1.5 text-xs">
            <Brain className="size-3.5" />
            Memory ({activeMemories.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <OverviewForm
            key={formKey}
            workspaceId={workspaceId}
            room={room}
            archived={archived}
            archiving={archiving}
            onToggleArchive={onToggleArchive}
            hasBrief={hasBrief}
            onOpenProjectBrief={onOpenProjectBrief}
            onRequestDelete={() => setConfirmDelete(true)}
            onConvertToProject={onConvertToProject}
            converting={converting}
            onResetMeeting={onResetMeeting}
          />
        </TabsContent>

        <TabsContent value="docs" className="space-y-4">
          {isMeeting && onOpenVault && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs">
              <span className="text-muted-foreground">
                Browse past meeting notes &amp; excerpts saved when the Meeting Room was reset.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onOpenVault}
                className="h-7 cursor-pointer gap-1.5 text-xs"
              >
                <Archive className="size-3.5 text-primary" />
                Open Meeting Room Vault
              </Button>
            </div>
          )}
          {isInternal && (
            <div className="rounded-lg border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Internal project inheritance active:</span>{" "}
              Agents here inherit main Company Knowledge. Click{" "}
              <span className="font-medium text-foreground">Promote to Company</span> on any document to send it for approval into Company Knowledge.
            </div>
          )}
          <div className="space-y-3 rounded-xl border bg-card p-4">
            {archived ? (
              <p className="rounded-md bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                Project is archived. Source documents are read-only until restored.
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="cursor-pointer text-xs"
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload className="size-3.5" /> Upload file
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={addingDoc ? "secondary" : "outline"}
                    className="cursor-pointer text-xs"
                    onClick={() => setAddingDoc((v) => !v)}
                  >
                    <Plus className="size-3.5" /> Add note
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={ACCEPTED_DOCUMENT_EXTENSIONS}
                    className="hidden"
                    onChange={(e) => void handleUploadFile(e)}
                  />
                </div>
                {addingDoc && (
                  <form onSubmit={handleCreateDoc} className="space-y-2 rounded-md border bg-background p-3">
                    <Input
                      placeholder="Document title (e.g. Client Brief)"
                      value={docTitle}
                      maxLength={PROJECT_LIMITS.docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      className="h-8 text-xs"
                    />
                    <Textarea
                      rows={4}
                      placeholder="Paste client specs, meeting notes, or reference text..."
                      value={docBody}
                      onChange={(e) => setDocBody(e.target.value)}
                      className="text-xs"
                    />
                    <div className="flex justify-end gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs"
                        onClick={() => setAddingDoc(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={!docTitle.trim() || !docBody.trim() || savingDoc}
                      >
                        {savingDoc && <Spinner className="size-3" />}
                        Save doc
                      </Button>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>

          <div className="space-y-2">
            {docs === undefined ? (
              <div className="flex justify-center py-6">
                <Spinner />
              </div>
            ) : docs.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                No project source documents yet. Upload `.txt`/`.md` files, paste a note, or save a Canvas document.
              </div>
            ) : (
              docs.map((doc) => (
                <div
                  key={doc._id}
                  className="flex items-start justify-between gap-2 rounded-lg border bg-card p-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="truncate font-medium">{doc.title}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{doc.charCount.toLocaleString()} chars</span>
                      {doc.sourceUrl && (
                        <a
                          href={doc.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          {hostnameFromUrl(doc.sourceUrl)}
                          <ExternalLink className="size-2.5" />
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                      onClick={() => setPreviewDocId(doc._id)}
                    >
                      <Eye className="size-3" /> View
                    </Button>
                    {!archived && onOpenCanvasItem && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                        onClick={async () => {
                          try {
                            const res = await openDocInCanvas({ docId: doc._id });
                            const label =
                              res.kind === "code"
                                ? "Code & Preview"
                                : res.kind === "web"
                                  ? "Web Reference"
                                  : "Document";
                            toast.success(
                              res.reused
                                ? `Switched to "${doc.title}" in ${label}`
                                : `Opened "${doc.title}" in ${label}`,
                            );
                            onOpenCanvasItem(res.itemId);
                          } catch (error) {
                            toast.error(getErrorMessage(error, "Could not open in Canvas"));
                          }
                        }}
                      >
                        <ArrowUpRight className="size-3" /> Open in Canvas
                      </Button>
                    )}
                    {isInternal && !archived && (() => {
                      const req = promotions?.find((p) => p.kind === "doc" && p.sourceId === doc._id);
                      if (req?.status === "approved") {
                        return (
                          <Badge variant="secondary" className="text-[10px]">
                            In Company
                          </Badge>
                        );
                      }
                      if (req?.status === "pending") {
                        return (
                          <Badge variant="outline" className="text-[10px]">
                            Pending approval
                          </Badge>
                        );
                      }
                      return (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                          onClick={async () => {
                            try {
                              await requestPromotion({
                                roomId: room._id,
                                kind: "doc",
                                sourceId: doc._id,
                              });
                              toast.success("Sent document to Company Knowledge for approval.");
                            } catch (error) {
                              toast.error(getErrorMessage(error, "Could not request promotion"));
                            }
                          }}
                        >
                          <ArrowUpRight className="size-3" /> Promote to Company
                        </Button>
                      );
                    })()}
                    {!archived && (
                      <ConfirmDeleteButton
                        itemName={doc.title}
                        itemType="source document"
                        className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                        onConfirm={() => void removeDoc({ docId: doc._id })}
                      >
                        <Trash2 className="size-3.5" />
                      </ConfirmDeleteButton>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </TabsContent>

        <TabsContent value="memory" className="space-y-4">
          {isInternal && (
            <div className="rounded-lg border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Internal project inheritance active:</span>{" "}
              Agents inherit approved Company Memories automatically. Promote valuable project decisions below to share them company-wide (requires approval).
            </div>
          )}
          {isInternal && promotions && promotions.some((p) => p.status === "pending") && (
            <div className="space-y-2 rounded-lg border bg-card p-3.5">
              <p className="text-xs font-semibold">Pending Company Approvals</p>
              {promotions
                .filter((p) => p.status === "pending")
                .map((req) => (
                  <div
                    key={req._id}
                    className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        [{req.kind === "doc" ? "Doc" : "Memory"}] {req.title}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Requested by {req.requestedByName}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                        onClick={async () => {
                          try {
                            await reviewPromotion({ requestId: req._id, decision: "approved" });
                            toast.success("Approved into Company Memory & Knowledge.");
                          } catch (error) {
                            toast.error(getErrorMessage(error, "Could not approve request"));
                          }
                        }}
                      >
                        <Check className="size-3" /> Approve
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Reject promotion"
                        className="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
                        onClick={async () => {
                          try {
                            await reviewPromotion({ requestId: req._id, decision: "rejected" });
                            toast.success("Promotion request rejected.");
                          } catch (error) {
                            toast.error(getErrorMessage(error, "Could not reject request"));
                          }
                        }}
                      >
                        <X className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
          )}
          <div className="space-y-3 rounded-xl border bg-card p-4">
            {archived ? (
              <p className="rounded-md bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                Project is archived. Project memories are read-only until restored.
              </p>
            ) : (
              <form onSubmit={handleAddMemory} className="flex gap-1.5">
                <select
                  aria-label="Memory category"
                  value={memoryKind}
                  onChange={(e) => setMemoryKind(e.target.value as MemoryKind)}
                  className="h-8 cursor-pointer rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-1 focus:ring-ring"
                >
                  {MEMORY_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {MEMORY_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <Input
                  placeholder="Add decision, client fact, or rule..."
                  value={memoryInput}
                  maxLength={PROJECT_LIMITS.memoryText}
                  onChange={(e) => setMemoryInput(e.target.value)}
                  className="h-8 min-w-0 flex-1 text-xs"
                />
                <Button
                  type="submit"
                  size="sm"
                  className="h-8 shrink-0 text-xs"
                  disabled={!memoryInput.trim() || savingMemory}
                >
                  {savingMemory ? <Spinner className="size-3" /> : <Plus className="size-3.5" />}
                  Add
                </Button>
              </form>
            )}
          </div>

          <div className="space-y-2">
            {memories === undefined ? (
              <div className="flex justify-center py-6">
                <Spinner />
              </div>
            ) : memories.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                {isMeeting
                  ? "No meeting memory saved yet. Agents save key decisions here, or you can pin replies from Meeting chat."
                  : "No project memory saved yet. Agents save key decisions here, or you can pin replies from Project chat."}
              </div>
            ) : (
              <>
                {!archived && memories.length > 1 && (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                      onClick={() => void clearMemories({ roomId: room._id })}
                    >
                      Clear all
                    </Button>
                  </div>
                )}
                {activeMemories.map((mem) => (
                  <div
                    key={mem._id}
                    className="flex items-start justify-between gap-2 rounded-lg border bg-card p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="leading-relaxed whitespace-pre-wrap">{mem.text}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {mem.kind && (
                          <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-medium">
                            {MEMORY_KIND_LABELS[mem.kind]}
                          </Badge>
                        )}
                        <Badge variant="secondary" className="h-5 gap-1 px-1.5 text-[10px] font-normal">
                          {mem.source === "agent" ? (
                            <>
                              <Bot className="size-2.5" />
                              {mem.agentName ? `Agent: ${mem.agentName}` : "Agent"}
                            </>
                          ) : (
                            <>
                              <User className="size-2.5" />
                              Manual
                            </>
                          )}
                        </Badge>
                        <span className="text-[10px] text-muted-foreground">
                          {formatShortDate(mem.updatedAt ?? mem._creationTime)}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {isInternal && !archived && (() => {
                        const req = promotions?.find((p) => p.kind === "memory" && p.sourceId === mem._id);
                        if (req?.status === "approved") {
                          return (
                            <Badge variant="secondary" className="text-[10px]">
                              In Company
                            </Badge>
                          );
                        }
                        if (req?.status === "pending") {
                          return (
                            <Badge variant="outline" className="text-[10px]">
                              Pending
                            </Badge>
                          );
                        }
                        return (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                            onClick={async () => {
                              try {
                                await requestPromotion({
                                  roomId: room._id,
                                  kind: "memory",
                                  sourceId: mem._id,
                                });
                                toast.success("Sent decision/memory for Company approval.");
                              } catch (error) {
                                toast.error(getErrorMessage(error, "Could not request promotion"));
                              }
                            }}
                          >
                            <ArrowUpRight className="size-3" /> Promote
                          </Button>
                        );
                      })()}
                      {!archived && (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 text-muted-foreground hover:text-foreground"
                            title="Mark outdated"
                            aria-label="Mark outdated"
                            onClick={() => void setMemorySuperseded({ memoryId: mem._id, superseded: true })}
                          >
                            <Clock className="size-3.5" />
                          </Button>
                          <ConfirmDeleteButton
                            itemName={mem.text.slice(0, 60)}
                            itemType="project memory"
                            ariaLabel="Delete memory"
                            className="size-7 text-muted-foreground hover:text-destructive"
                            onConfirm={() => void removeMemory({ memoryId: mem._id })}
                          >
                            <Trash2 className="size-3.5" />
                          </ConfirmDeleteButton>
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {outdatedMemories.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowOutdated((v) => !v)}
                      className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      {showOutdated ? "Hide outdated" : `Show outdated (${outdatedMemories.length})`}
                    </button>
                    {showOutdated &&
                      outdatedMemories.map((mem) => (
                        <div
                          key={mem._id}
                          className="flex items-start justify-between gap-2 rounded-lg border border-dashed bg-muted/30 p-2.5 text-xs opacity-75"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="leading-relaxed line-through whitespace-pre-wrap">{mem.text}</p>
                          </div>
                          {!archived && (
                            <div className="flex shrink-0 items-center gap-0.5">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-7 text-muted-foreground hover:text-foreground"
                                title="Restore memory"
                                aria-label="Restore memory"
                                onClick={() => void setMemorySuperseded({ memoryId: mem._id, superseded: false })}
                              >
                                <RotateCcw className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-7 text-muted-foreground hover:text-destructive"
                                aria-label="Delete memory"
                                onClick={() => void removeMemory({ memoryId: mem._id })}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this project?</AlertDialogTitle>
            <AlertDialogDescription>
              Its chat history, canvas tabs, source documents, and project memories will be permanently removed. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DocumentPreviewDialog
        open={previewDocId !== null}
        onOpenChange={(open) => !open && setPreviewDocId(null)}
        doc={previewDoc}
        subtitle="Project Suite Source Document"
      />
    </div>
  );
}
