import { useState } from "react";
import { Check, Copy, Download, FileText, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { formatFileSize } from "@/lib/document-parser.ts";

export type PreviewableDocument = {
  title: string;
  body: string;
  summary?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  charCount: number;
  chunkCount: number;
  fileUrl?: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loading?: boolean;
  doc: PreviewableDocument | null | undefined;
  subtitle?: string;
};

export default function DocumentPreviewDialog({
  open,
  onOpenChange,
  loading,
  doc,
  subtitle,
}: Props) {
  const [copied, setCopied] = useState(false);

  const isPdf = Boolean(
    doc?.fileUrl &&
      (doc.mimeType?.toLowerCase().includes("pdf") ||
        doc.fileName?.toLowerCase().endsWith(".pdf")),
  );

  const ext = doc?.fileName?.split(".").pop()?.toUpperCase();
  const sizeLabel = formatFileSize(doc?.fileSize);

  const handleCopy = async () => {
    if (!doc?.body) return;
    try {
      await navigator.clipboard.writeText(doc.body);
      setCopied(true);
      toast.success("Copied extracted text");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy text");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
            <div className="min-w-0 space-y-1">
              <DialogTitle className="flex items-center gap-2 font-serif text-xl">
                <FileText className="size-5 shrink-0 text-primary" />
                <span className="truncate">{doc?.title ?? (loading ? "Loading..." : "Document")}</span>
              </DialogTitle>
              <DialogDescription>
                {subtitle ?? "Indexed for RAG search"}
              </DialogDescription>
            </div>
            {doc && (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCopy()}
                  className="h-8 cursor-pointer gap-1.5 text-xs"
                >
                  {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                  {copied ? "Copied" : "Copy text"}
                </Button>
                {doc.fileUrl && (
                  <Button asChild size="sm" variant="secondary" className="h-8 gap-1.5 text-xs">
                    <a href={doc.fileUrl} download={doc.fileName ?? doc.title} target="_blank" rel="noreferrer">
                      <Download className="size-3.5" />
                      Download original
                    </a>
                  </Button>
                )}
              </div>
            )}
          </div>
        </DialogHeader>

        {loading || doc === undefined ? (
          <div className="space-y-2 py-4">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : doc === null ? (
          <p className="py-6 text-sm text-muted-foreground">Document not found.</p>
        ) : (
          <div className="space-y-4">
            {/* Metadata badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              {ext && <Badge variant="secondary">{ext}</Badge>}
              {sizeLabel && <Badge variant="outline">{sizeLabel}</Badge>}
              <Badge variant="outline">{doc.charCount.toLocaleString()} chars</Badge>
              <Badge variant="outline">{doc.chunkCount} searchable passages</Badge>
            </div>

            {/* Auto-summary */}
            {doc.summary && (
              <div className="rounded-lg border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                <span className="mb-1 flex items-center gap-1.5 font-semibold text-foreground">
                  <Sparkles className="size-3.5 text-primary" /> Summary
                </span>
                {doc.summary}
              </div>
            )}

            {/* Content / Original PDF Tabs */}
            {isPdf && doc.fileUrl ? (
              <Tabs defaultValue="text">
                <TabsList>
                  <TabsTrigger value="text" className="cursor-pointer">
                    Extracted Text
                  </TabsTrigger>
                  <TabsTrigger value="pdf" className="cursor-pointer">
                    Original PDF
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="text" className="pt-2">
                  <pre className="max-h-[52vh] overflow-auto rounded-lg border bg-muted/30 p-4 font-sans text-sm leading-relaxed whitespace-pre-wrap">
                    {doc.body}
                  </pre>
                </TabsContent>
                <TabsContent value="pdf" className="pt-2">
                  <iframe
                    src={doc.fileUrl}
                    title={doc.title}
                    className="h-[55vh] w-full rounded-lg border bg-background"
                  />
                </TabsContent>
              </Tabs>
            ) : (
              <pre className="max-h-[55vh] overflow-auto rounded-lg border bg-muted/30 p-4 font-sans text-sm leading-relaxed whitespace-pre-wrap">
                {doc.body}
              </pre>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
