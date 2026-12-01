import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useParams } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import {
  BookOpen,
  ExternalLink,
  Eye,
  FileText,
  FolderKanban,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import DocumentPreviewDialog from "@/components/document-preview-dialog.tsx";
import DocumentUploadDialog from "@/components/document-upload-dialog.tsx";
import { VisibilityToggle } from "@/components/visibility-toggle.tsx";
import { formatFileSize } from "@/lib/document-parser.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import SectionCard from "../_components/section-card.tsx";

export default function FilesSection() {
  const { workspaceId, agentId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const id = agentId as Id<"agents">;
  const { agent } = useAgentDraft();
  const isProjectAgent = agent.scope === "project";

  const data = useQuery(api.agent_files.listFiles, { agentId: id });
  const addAgentDoc = useMutation(api.agent_files.addAgentDoc);
  const removeAgentDoc = useMutation(api.agent_files.removeAgentDoc);
  const setAgentDocVisibility = useMutation(api.agent_files.setAgentDocVisibility);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<
    { kind: "company"; id: Id<"knowledgeDocs"> } | { kind: "agent"; id: Id<"agentDocs"> } | null
  >(null);

  const companyPreviewDoc = useQuery(
    api.knowledge.getDoc,
    preview?.kind === "company" ? { docId: preview.id } : "skip",
  );
  const agentPreviewDoc = useQuery(
    api.agent_files.getAgentDoc,
    preview?.kind === "agent" ? { docId: preview.id } : "skip",
  );
  const previewDoc = preview?.kind === "company" ? companyPreviewDoc : agentPreviewDoc;

  const canEdit = data?.canEdit ?? true;

  const handleRemove = async (docId: Id<"agentDocs">, title: string) => {
    try {
      await removeAgentDoc({ docId });
      toast.success(`Removed "${title}"`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not remove file"));
    }
  };

  return (
    <div className="space-y-4">
      <Tabs defaultValue="reference">
        <TabsList>
          <TabsTrigger value="reference" className="cursor-pointer">
            Reference
          </TabsTrigger>
          <TabsTrigger value="produced" className="cursor-pointer">
            Produced {data && data.producedItems.length > 0 ? `(${data.producedItems.length})` : ""}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="reference" className="space-y-4 pt-2">
          {/* Inherited Company Documents (hidden for isolated Project-Built Agents) */}
          {!isProjectAgent && (
          <SectionCard
            title="Company Documents"
            hint="Inherited automatically from Company Knowledge & Memory."
            action={
              <Link
                to={`/w/${wsId}/knowledge`}
                className="text-xs font-medium text-primary hover:underline"
              >
                Manage company knowledge
              </Link>
            }
          >
            {data === undefined ? (
              <Skeleton className="h-14 w-full" />
            ) : data.companyDocs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No company documents yet. Documents uploaded in Knowledge &amp; Memory appear here automatically.
              </p>
            ) : (
              <ul className="space-y-2">
                {data.companyDocs.map((doc) => {
                  const ext = doc.fileName?.split(".").pop()?.toUpperCase();
                  return (
                    <li
                      key={doc._id}
                      className="flex items-center justify-between gap-3 rounded-lg border bg-background/60 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <BookOpen className="size-4 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium">{doc.title}</p>
                            {ext && (
                              <Badge variant="outline" className="shrink-0 text-[10px]">
                                {ext}
                              </Badge>
                            )}
                            <Badge variant="secondary" className="shrink-0 text-[10px]">
                              Inherited
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {doc.charCount.toLocaleString()} chars · {doc.chunkCount} passages
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setPreview({ kind: "company", id: doc._id })}
                        className="cursor-pointer gap-1 text-xs"
                      >
                        <Eye className="size-3.5" /> View
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
          )}

          {/* Agent-Specific Reference Files */}
          <SectionCard
            title="Agent Reference Files"
            hint="Extra PDF, Word, Excel, CSV, Markdown, or text files only this agent can search."
            action={
              canEdit ? (
                <Button
                  size="sm"
                  onClick={() => setUploadOpen(true)}
                  className="cursor-pointer gap-1"
                >
                  <Plus className="size-3.5" /> Add file
                </Button>
              ) : undefined
            }
          >
            {data === undefined ? (
              <Skeleton className="h-24 w-full" />
            ) : data.agentDocs.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <FileText />
                  </EmptyMedia>
                  <EmptyTitle>No agent-specific files</EmptyTitle>
                  <EmptyDescription>
                    Upload PDF, Word (.docx), Excel (.xlsx/.csv), Markdown, or text files — or paste notes — for this agent to search alongside Company Knowledge.
                  </EmptyDescription>
                </EmptyHeader>
                {canEdit && (
                  <EmptyContent>
                    <Button
                      size="sm"
                      onClick={() => setUploadOpen(true)}
                      className="cursor-pointer"
                    >
                      <Plus className="size-4" /> Add file
                    </Button>
                  </EmptyContent>
                )}
              </Empty>
            ) : (
              <ul className="space-y-2">
                {data.agentDocs.map((doc) => {
                  const ext = doc.fileName?.split(".").pop()?.toUpperCase();
                  const sizeLabel = formatFileSize(doc.fileSize);
                  return (
                    <li
                      key={doc._id}
                      className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <FileText className="size-4 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium">{doc.title}</p>
                            {ext && (
                              <Badge variant="secondary" className="shrink-0 text-[10px]">
                                {ext}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {sizeLabel ? `${sizeLabel} · ` : ""}
                            {doc.charCount.toLocaleString()} chars · {doc.chunkCount} passages
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <VisibilityToggle
                          value={doc.visibility ?? "internal"}
                          disabled={!canEdit}
                          onChange={(visibility) => {
                            void setAgentDocVisibility({ docId: doc._id, visibility })
                              .then(() =>
                                toast.success(
                                  visibility === "external"
                                    ? `"${doc.title}" is now Client-Safe`
                                    : `"${doc.title}" is now Internal Only`,
                                ),
                              )
                              .catch((err) => toast.error(getErrorMessage(err, "Could not update visibility")));
                          }}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setPreview({ kind: "agent", id: doc._id })}
                          className="cursor-pointer gap-1 text-xs"
                        >
                          <Eye className="size-3.5" /> View
                        </Button>
                        {canEdit && (
                          <ConfirmDeleteButton
                            itemName={doc.title}
                            itemType="reference file"
                            className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                            onConfirm={() => handleRemove(doc._id, doc.title)}
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="produced" className="pt-2">
          {data === undefined ? (
            <Skeleton className="h-24 w-full" />
          ) : data.producedItems.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FolderKanban />
                </EmptyMedia>
                <EmptyTitle>No produced files yet</EmptyTitle>
                <EmptyDescription>
                  Documents and deliverables created in Clients &amp; Project Suites where this agent participates will appear here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="space-y-2">
              {data.producedItems.map((item) => (
                <li
                  key={item._id}
                  className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium">{item.title}</p>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {item.kind}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Suite: {item.roomName} · Updated{" "}
                      {formatDistanceToNow(new Date(item.updatedAt), { addSuffix: true })}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline" className="shrink-0 gap-1 text-xs">
                    <Link to={`/w/${wsId}/rooms/${item.roomId}`}>
                      Open Suite <ExternalLink className="size-3" />
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>

      <DocumentPreviewDialog
        open={preview !== null}
        onOpenChange={(open) => !open && setPreview(null)}
        doc={previewDoc}
        subtitle={
          preview?.kind === "company"
            ? "Inherited from Company Knowledge & Memory"
            : "Agent-specific reference file"
        }
      />

      <DocumentUploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        title="Add agent reference file"
        description="Upload PDF, Word (.docx), Excel (.xlsx/.csv), Markdown, or text files — or paste notes for this agent."
        onSave={async (payload) => {
          await addAgentDoc({ agentId: id, ...payload });
        }}
      />
    </div>
  );
}
