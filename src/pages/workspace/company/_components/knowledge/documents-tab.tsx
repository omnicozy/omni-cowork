import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Eye, FileText, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { KNOWLEDGE_LIMITS } from "@/convex/lib/knowledge.ts";
import { PLANS } from "@/convex/lib/plans.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import DocumentPreviewDialog from "@/components/document-preview-dialog.tsx";
import DocumentUploadDialog from "@/components/document-upload-dialog.tsx";
import { VisibilityToggle } from "@/components/visibility-toggle.tsx";
import { formatFileSize } from "@/lib/document-parser.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import { useKnowledgeSettings } from "./use-knowledge-settings.ts";

export default function DocumentsTab({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const docs = useQuery(api.knowledge.listDocs, { workspaceId });
  const billing = useQuery(api.billing.get, { workspaceId });
  const maxDocs = billing
    ? (PLANS[billing.plan].limits.knowledgeDocs ?? KNOWLEDGE_LIMITS.maxDocs)
    : KNOWLEDGE_LIMITS.maxDocs;
  const addDoc = useMutation(api.knowledge.addDoc);
  const removeDoc = useMutation(api.knowledge.removeDoc);
  const setDocVisibility = useMutation(api.knowledge.setDocVisibility);
  const { settings, update } = useKnowledgeSettings(workspaceId);
  const [adding, setAdding] = useState(false);
  const [previewDocId, setPreviewDocId] = useState<Id<"knowledgeDocs"> | null>(null);
  const previewDoc = useQuery(
    api.knowledge.getDoc,
    previewDocId ? { docId: previewDocId } : "skip",
  );
  const [term, setTerm] = useState("");
  const [submitted, setSubmitted] = useState("");
  const preview = useQuery(api.knowledge.preview, submitted ? { workspaceId, query: submitted } : "skip");

  const handleRemove = async (docId: Id<"knowledgeDocs">) => {
    try {
      await removeDoc({ docId });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not delete the document"));
    }
  };

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-lg border bg-card p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="rag-enabled" className="text-sm font-semibold">
              Smart Document Search
            </Label>
            <p className="pt-1 text-sm text-muted-foreground">
              Agents look up your documents when a question needs company information, and cite what they used.
            </p>
          </div>
          <Switch
            id="rag-enabled"
            checked={settings?.ragEnabled ?? true}
            disabled={!settings}
            onCheckedChange={(ragEnabled) => update({ ragEnabled })}
            className="cursor-pointer"
          />
        </div>
        <div className="flex items-center gap-3">
          <Label htmlFor="top-k" className="text-sm">
            Snippets per search
          </Label>
          <Select
            value={String(settings?.topK ?? 4)}
            onValueChange={(v) => update({ topK: Number(v) })}
            disabled={!settings}
          >
            <SelectTrigger id="top-k" className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: KNOWLEDGE_LIMITS.topK.max }, (_, i) => i + 1).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Documents{docs ? ` (${docs.length}/${maxDocs})` : ""}
          </h2>
          <Button size="sm" className="cursor-pointer" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> Add document
          </Button>
        </div>
        {docs === undefined ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : docs.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileText />
              </EmptyMedia>
              <EmptyTitle>No documents yet</EmptyTitle>
              <EmptyDescription>Add a policy, price list or FAQ so agents can answer from it.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" className="cursor-pointer" onClick={() => setAdding(true)}>
                <Plus className="size-4" /> Add document
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <ul className="space-y-2">
            {docs.map((d) => {
              const ext = d.fileName?.split(".").pop()?.toUpperCase();
              const sizeLabel = formatFileSize(d.fileSize);
              return (
                <li key={d._id} className="flex items-center gap-3 rounded-lg border bg-card p-3">
                  <FileText className="size-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium">{d.title}</p>
                      {ext && (
                        <Badge variant="secondary" className="shrink-0 text-[10px]">
                          {ext}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {sizeLabel ? `${sizeLabel} · ` : ""}
                      {d.charCount.toLocaleString()} characters · {d.chunkCount} {d.chunkCount === 1 ? "passage" : "passages"}
                    </p>
                  </div>
                  <VisibilityToggle
                    value={d.visibility ?? "internal"}
                    onChange={(visibility) => {
                      void setDocVisibility({ docId: d._id, visibility })
                        .then(() =>
                          toast.success(
                            visibility === "external"
                              ? `"${d.title}" is now Client-Safe (external channels can read it)`
                              : `"${d.title}" is now Internal Only`,
                          ),
                        )
                        .catch((err) => toast.error(getErrorMessage(err, "Could not update visibility")));
                    }}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="cursor-pointer gap-1 text-xs"
                    onClick={() => setPreviewDocId(d._id)}
                  >
                    <Eye className="size-3.5" /> View
                  </Button>
                  <ConfirmDeleteButton
                    itemName={d.title}
                    itemType="company document"
                    onConfirm={() => handleRemove(d._id)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Try a search</h2>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(term.trim());
          }}
        >
          <Input
            aria-label="Search query"
            placeholder="What is the refund window?"
            maxLength={300}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          <Button type="submit" variant="secondary" className="cursor-pointer" disabled={!term.trim()}>
            <Search className="size-4" /> Search
          </Button>
        </form>
        {submitted && (
          <pre className="max-h-72 overflow-auto rounded-lg border bg-muted/40 p-3 text-xs whitespace-pre-wrap">
            {preview ?? "Searching..."}
          </pre>
        )}
      </section>

      <DocumentUploadDialog
        open={adding}
        onOpenChange={setAdding}
        title="Add company knowledge document"
        description="Upload PDF, Word (.docx), Excel (.xlsx/.csv), Markdown, or text files — or paste content directly."
        onSave={async (payload) => {
          await addDoc({ workspaceId, ...payload });
        }}
      />

      <DocumentPreviewDialog
        open={previewDocId !== null}
        onOpenChange={(open) => !open && setPreviewDocId(null)}
        doc={previewDoc}
        subtitle="Company Knowledge & Memory (inherited by all agents)"
      />
    </div>
  );
}
