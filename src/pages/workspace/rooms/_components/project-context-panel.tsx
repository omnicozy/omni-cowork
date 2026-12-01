import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Archive,
  ArchiveRestore,
  Bot,
  Brain,
  Building2,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  MEMORY_KINDS,
  MEMORY_KIND_LABELS,
  PROJECT_LIMITS,
  PROJECT_STAGE_LABELS,
  type MemoryKind,
  type ProjectStage,
} from "@/convex/lib/project_context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import DocumentPreviewDialog from "@/components/document-preview-dialog.tsx";
import { ACCEPTED_DOCUMENT_EXTENSIONS, parseAndUploadDocument } from "@/lib/document-parser.ts";
import { getErrorMessage } from "@/lib/errors.ts";

type Participant = {
  _id: Id<"agents">;
  name: string;
  color: string;
  description: string;
  enabled: boolean;
};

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

type ProjectContextPanelProps = {
  roomId: Id<"rooms">;
  brief: string;
  clientName?: string;
  primaryContact?: string;
  stage?: ProjectStage;
  linkedSops?: LinkedSopSummary[];
  teamParticipants?: TeamSummary[];
  archived: boolean;
  participants: Participant[];
  onEditProject: () => void;
  onToggleArchive: () => void;
  archiving?: boolean;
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

export default function ProjectContextPanel({
  roomId,
  brief,
  clientName,
  primaryContact,
  stage,
  linkedSops = [],
  teamParticipants = [],
  archived,
  participants,
  onEditProject,
  onToggleArchive,
  archiving = false,
}: ProjectContextPanelProps) {
  const docs = useQuery(api.projects.listDocs, { roomId });
  const memories = useQuery(api.projects.listMemories, { roomId });
  const addDoc = useMutation(api.projects.addDoc);
  const removeDoc = useMutation(api.projects.removeDoc);
  const generateUploadUrl = useMutation(api.knowledge.generateUploadUrl);
  const [previewDocId, setPreviewDocId] = useState<Id<"projectDocs"> | null>(null);
  const previewDoc = useQuery(
    api.projects.getDoc,
    previewDocId ? { docId: previewDocId } : "skip",
  );
  const addMemory = useMutation(api.projects.addMemory);
  const setMemorySuperseded = useMutation(api.projects.setMemorySuperseded);
  const removeMemory = useMutation(api.projects.removeMemory);
  const clearMemories = useMutation(api.projects.clearMemories);

  // Add note/doc form state
  const [addingDoc, setAddingDoc] = useState(false);
  const [docTitle, setDocTitle] = useState("");
  const [docBody, setDocBody] = useState("");
  const [savingDoc, setSavingDoc] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Add memory form state
  const [memoryInput, setMemoryInput] = useState("");
  const [memoryKind, setMemoryKind] = useState<MemoryKind>("decision");
  const [showOutdated, setShowOutdated] = useState(false);
  const [savingMemory, setSavingMemory] = useState(false);

  const activeMemories = (memories ?? []).filter((m) => !m.supersededAt);
  const outdatedMemories = (memories ?? []).filter((m) => Boolean(m.supersededAt));
  const activeLinkedSops = linkedSops.filter((s) => s.status === "active");

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const uploaded = await parseAndUploadDocument(file, () => generateUploadUrl());
      await addDoc({
        roomId,
        title: uploaded.title.slice(0, PROJECT_LIMITS.docTitle),
        body: uploaded.body.slice(0, PROJECT_LIMITS.docBody),
        storageId: uploaded.storageId as Id<"_storage">,
        fileName: uploaded.fileName,
        mimeType: uploaded.mimeType,
        fileSize: uploaded.fileSize,
      });
      toast.success(`Added "${file.name}" to project docs`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not upload document"));
    }
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || !docBody.trim()) return;
    setSavingDoc(true);
    try {
      await addDoc({ roomId, title: docTitle, body: docBody });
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
      await addMemory({ roomId, text: memoryInput, kind: memoryKind });
      setMemoryInput("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save project memory"));
    } finally {
      setSavingMemory(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-8">
      <Tabs defaultValue="brief" className="space-y-4">
        <TabsList>
          <TabsTrigger value="brief" className="cursor-pointer gap-1.5 text-xs">
            <Building2 className="size-3.5" />
            Brief &amp; Team
          </TabsTrigger>
          <TabsTrigger value="docs" className="cursor-pointer gap-1.5 text-xs">
            <FileText className="size-3.5" />
            Docs ({docs?.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="memory" className="cursor-pointer gap-1.5 text-xs">
            <Brain className="size-3.5" />
            Memory ({activeMemories.length})
          </TabsTrigger>
        </TabsList>

        {/* Source Docs Tab */}
        <TabsContent value="docs" className="space-y-4">
          <div className="space-y-3 rounded-lg border bg-card p-4">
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
                    className="flex-1 text-xs"
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload className="size-3.5" /> Upload file
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={addingDoc ? "secondary" : "outline"}
                    className="flex-1 text-xs"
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
                  <form onSubmit={handleCreateDoc} className="space-y-2 rounded-md border bg-background p-2.5">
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
              <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                No project source documents yet. Upload `.txt`/`.md` files, paste a note, or save pages directly from the Chrome Side Panel.
              </div>
            ) : (
              docs.map((doc) => (
                <div
                  key={doc._id}
                  className="flex items-start justify-between gap-2 rounded-lg border bg-background p-2.5 text-xs"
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
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 text-muted-foreground hover:text-foreground"
                      aria-label={`Preview ${doc.title}`}
                      onClick={() => setPreviewDocId(doc._id)}
                    >
                      <Eye className="size-3.5" />
                    </Button>
                    {!archived && (
                      <ConfirmDeleteButton
                        itemName={doc.title}
                        itemType="source document"
                        className="size-7 text-muted-foreground hover:text-destructive"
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

        {/* Project Memory Tab */}
        <TabsContent value="memory" className="space-y-4">
          <div className="space-y-3 rounded-lg border bg-card p-4">
            {archived ? (
              <p className="rounded-md bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                Project is archived. Project memories are read-only until restored.
              </p>
            ) : (
              <form onSubmit={handleAddMemory} className="space-y-1.5">
                <div className="flex gap-1.5">
                  <select
                    aria-label="Memory category"
                    value={memoryKind}
                    onChange={(e) => setMemoryKind(e.target.value as MemoryKind)}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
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
                </div>
              </form>
            )}
          </div>

          <div className="space-y-2">
            {memories === undefined ? (
              <div className="flex justify-center py-6">
                <Spinner />
              </div>
            ) : memories.length === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                No project memory saved yet. Agents automatically save important project decisions here, or you can add facts manually.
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
                      onClick={() => void clearMemories({ roomId })}
                    >
                      Clear all
                    </Button>
                  </div>
                )}
                {activeMemories.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
                    No active memories. Add a current decision above or restore an outdated note below.
                  </p>
                ) : (
                  activeMemories.map((mem) => (
                    <div
                      key={mem._id}
                      className="flex items-start justify-between gap-2 rounded-lg border bg-background p-2.5 text-xs"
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
                  ))
                )}

                {outdatedMemories.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowOutdated((v) => !v)}
                      className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      {showOutdated
                        ? "Hide outdated"
                        : `Show outdated (${outdatedMemories.length})`}
                    </button>
                    {showOutdated &&
                      outdatedMemories.map((mem) => (
                        <div
                          key={mem._id}
                          className="flex items-start justify-between gap-2 rounded-lg border border-dashed bg-muted/30 p-2.5 text-xs opacity-75"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="leading-relaxed line-through whitespace-pre-wrap">{mem.text}</p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                                Outdated
                              </Badge>
                              {mem.kind && (
                                <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
                                  {MEMORY_KIND_LABELS[mem.kind]}
                                </Badge>
                              )}
                            </div>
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
                      ))}
                  </div>
                )}
              </>
            )}
          </div>
        </TabsContent>

        {/* Brief & Team Tab */}
        <TabsContent value="brief" className="space-y-5 text-xs">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium text-muted-foreground uppercase tracking-wider text-[11px]">
                <Building2 className="size-3" />
                Project Context
              </span>
              {!archived && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-xs"
                  onClick={onEditProject}
                >
                  <Pencil className="size-3" /> Edit
                </Button>
              )}
            </div>
            <div className="space-y-2 rounded-lg border bg-background p-3">
              {!clientName?.trim() && !primaryContact?.trim() && !stage && activeLinkedSops.length === 0 ? (
                <p className="text-muted-foreground">
                  No client, stage, or governing SOPs linked yet. Click Edit to connect this project.
                </p>
              ) : (
                <>
                  {clientName?.trim() && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Client</span>
                      <span className="truncate font-medium">{clientName}</span>
                    </div>
                  )}
                  {primaryContact?.trim() && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Contact</span>
                      <span className="truncate font-medium">{primaryContact}</span>
                    </div>
                  )}
                  {stage && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Stage</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {PROJECT_STAGE_LABELS[stage]}
                      </Badge>
                    </div>
                  )}
                  {activeLinkedSops.length > 0 && (
                    <div className="space-y-1 border-t pt-2">
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <FileCheck2 className="size-3" /> Governing SOPs
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {activeLinkedSops.map((sop) => (
                          <Badge key={sop._id} variant="outline" className="text-[10px] font-normal">
                            {sop.title}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
              {teamParticipants.length > 0 && (
                <div className="space-y-1 border-t pt-2">
                  <span className="text-[11px] text-muted-foreground">Human Team</span>
                  <div className="flex flex-wrap gap-1">
                    {teamParticipants.map((m) => (
                      <Badge key={m._id} variant="secondary" className="text-[10px] font-normal">
                        {m.name}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-muted-foreground uppercase tracking-wider text-[11px]">
                Project Brief
              </span>
            </div>
            <div className="rounded-lg border bg-background p-3 leading-relaxed whitespace-pre-wrap">
              {brief.trim() ? (
                brief
              ) : (
                <span className="text-muted-foreground">No project brief added yet.</span>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <span className="font-medium text-muted-foreground uppercase tracking-wider text-[11px]">
              Project Team ({participants.length})
            </span>
            <div className="space-y-1.5">
              {participants.map((p) => (
                <div key={p._id} className="flex items-center gap-2.5 rounded-lg border bg-background p-2">
                  <AgentAvatar name={p.name} color={p.color} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    {p.description && (
                      <p className="truncate text-[11px] text-muted-foreground">{p.description}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t pt-4">
            <Button
              type="button"
              size="sm"
              variant={archived ? "default" : "outline"}
              className="w-full text-xs"
              disabled={archiving}
              onClick={onToggleArchive}
            >
              {archived ? (
                <>
                  <ArchiveRestore className="size-3.5" /> Restore project
                </>
              ) : (
                <>
                  <Archive className="size-3.5" /> Archive project
                </>
              )}
            </Button>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {archived
                ? "Restoring makes this project active again in both the web app and Chrome Side Panel."
                : "Archiving preserves all chat history, docs, and memory read-only and hides this project from Chrome."}
            </p>
          </div>
        </TabsContent>
      </Tabs>
      <DocumentPreviewDialog
        open={previewDocId !== null}
        onOpenChange={(open) => !open && setPreviewDocId(null)}
        doc={previewDoc}
        subtitle="Project Suite Source Document"
      />
    </div>
  );
}
