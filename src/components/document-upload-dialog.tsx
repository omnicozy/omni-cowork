import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { KNOWLEDGE_LIMITS } from "@/convex/lib/knowledge.ts";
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
import { Spinner } from "@/components/ui/spinner.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ACCEPTED_DOCUMENT_EXTENSIONS, parseDocumentFile } from "@/lib/document-parser.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import { VisibilityToggle, type VisibilityLevel } from "@/components/visibility-toggle.tsx";

export type UploadedDocPayload = {
  title: string;
  body: string;
  storageId?: Id<"_storage">;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  visibility?: VisibilityLevel;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  onSave: (payload: UploadedDocPayload) => Promise<void>;
};

export default function DocumentUploadDialog({
  open,
  onOpenChange,
  title = "Add document",
  description = "Upload PDF, Word, Excel, CSV, Markdown, or text files — or paste content directly.",
  onSave,
}: Props) {
  const generateUploadUrl = useMutation(api.knowledge.generateUploadUrl);
  const inputRef = useRef<HTMLInputElement>(null);

  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);

  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteBody, setPasteBody] = useState("");
  const [savingPaste, setSavingPaste] = useState(false);
  const [visibility, setVisibility] = useState<VisibilityLevel>("internal");

  const processFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    let savedCount = 0;

    try {
      const files = Array.from(fileList);
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setStatusText(`Parsing ${file.name} (${i + 1}/${files.length})...`);
        const parsed = await parseDocumentFile(file);
        if (parsed.truncated) {
          toast.info(`${file.name} was trimmed to 300,000 characters to preserve memory.`);
        }

        setStatusText(`Uploading ${file.name}...`);
        const uploadUrl = await generateUploadUrl();
        const res = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type || "application/octet-stream" },
          body: file,
        });
        if (!res.ok) {
          throw new Error(`Upload failed for ${file.name}`);
        }
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };

        setStatusText(`Indexing ${file.name} for smart search...`);
        await onSave({
          title: parsed.title,
          body: parsed.body,
          storageId,
          fileName: parsed.fileName,
          mimeType: parsed.mimeType,
          fileSize: parsed.fileSize,
          visibility,
        });
        savedCount += 1;
      }

      if (savedCount > 0) {
        toast.success(`Uploaded & indexed ${savedCount} ${savedCount === 1 ? "document" : "documents"}`);
        onOpenChange(false);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not upload document"));
    } finally {
      setUploading(false);
      setStatusText(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPaste(true);
    try {
      await onSave({ title: pasteTitle, body: pasteBody, visibility });
      toast.success("Document added");
      setPasteTitle("");
      setPasteBody("");
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not add document"));
    } finally {
      setSavingPaste(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-serif">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_DOCUMENT_EXTENSIONS}
          className="hidden"
          onChange={(e) => void processFiles(e.target.files)}
        />

        <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2">
          <div className="space-y-0.5">
            <p className="text-xs font-medium">Who can see this document?</p>
            <p className="text-[11px] text-muted-foreground">
              {visibility === "external"
                ? "Client-Safe: AI can share this info on WhatsApp & client channels."
                : "Internal Only: hidden from WhatsApp & external clients."}
            </p>
          </div>
          <VisibilityToggle value={visibility} onChange={setVisibility} />
        </div>

        <Tabs defaultValue="upload">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="upload" className="cursor-pointer">
              Upload Files
            </TabsTrigger>
            <TabsTrigger value="paste" className="cursor-pointer">
              Paste Text
            </TabsTrigger>
          </TabsList>

          <TabsContent value="upload" className="pt-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void processFiles(e.dataTransfer.files);
              }}
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
                dragging ? "border-primary bg-primary/5" : "border-border bg-muted/20"
              }`}
            >
              <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                {uploading ? <Spinner className="size-6" /> : <FileUp className="size-6" />}
              </div>
              {uploading ? (
                <p className="text-sm font-medium">{statusText ?? "Processing..."}</p>
              ) : (
                <>
                  <p className="text-sm font-medium">
                    Drag &amp; drop files here, or click to browse
                  </p>
                  <p className="mt-1 max-w-md text-xs text-muted-foreground">
                    Supports PDF, Word (.docx), Excel (.xlsx, .csv), Markdown (.md), TXT, JSON, and HTML up to 15 MB.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => inputRef.current?.click()}
                    className="mt-4 cursor-pointer gap-1.5"
                  >
                    <Upload className="size-4" /> Choose files
                  </Button>
                </>
              )}
            </div>
          </TabsContent>

          <TabsContent value="paste" className="pt-3">
            <form onSubmit={handlePasteSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="upload-doc-title">Title</Label>
                <Input
                  id="upload-doc-title"
                  required
                  maxLength={KNOWLEDGE_LIMITS.title}
                  placeholder="Refund policy"
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="upload-doc-body">Content</Label>
                <Textarea
                  id="upload-doc-body"
                  required
                  rows={10}
                  maxLength={KNOWLEDGE_LIMITS.body}
                  placeholder="Paste text your agents should be able to look up..."
                  value={pasteBody}
                  onChange={(e) => setPasteBody(e.target.value)}
                  className="max-h-72"
                />
                <p className="text-right text-xs text-muted-foreground tabular-nums">
                  {pasteBody.length.toLocaleString()} / {KNOWLEDGE_LIMITS.body.toLocaleString()}
                </p>
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!pasteTitle.trim() || !pasteBody.trim() || savingPaste}>
                  {savingPaste && <Spinner className="mr-1.5 size-4" />}
                  Add document
                </Button>
              </DialogFooter>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
