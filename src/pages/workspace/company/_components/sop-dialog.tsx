import { useRef, useState } from "react";
import { useAction, useMutation } from "convex/react";
import { Loader2, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { ACCEPTED_DOCUMENT_EXTENSIONS, parseDocumentFile } from "@/lib/document-parser.ts";
import { getErrorMessage } from "@/lib/errors.ts";

type Props = {
  workspaceId: Id<"workspaces">;
  sop: Doc<"sops"> | null;
  initialDraft?: { title: string; body: string } | null;
  onClose: () => void;
};

export default function SopDialog({ workspaceId, sop, initialDraft, onClose }: Props) {
  const create = useMutation(api.sops.create);
  const update = useMutation(api.sops.update);
  const generate = useAction(api.sops_ai.generate);
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(sop?.title ?? initialDraft?.title ?? "");
  const [department, setDepartment] = useState(sop?.department ?? "");
  const [active, setActive] = useState(sop?.status === "active");
  const [body, setBody] = useState(sop?.body ?? initialDraft?.body ?? "");
  const [notes, setNotes] = useState("");
  const [importing, setImporting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const parsed = await parseDocumentFile(file);
      if (!title.trim()) {
        setTitle(parsed.title.slice(0, 120));
      }
      if (parsed.body.length > 20000) {
        toast.info("SOP procedure was trimmed to the 20,000-character limit.");
      }
      setBody(parsed.body.slice(0, 20000));
      toast.success(`Imported "${file.name}"`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not read SOP file"));
    } finally {
      setImporting(false);
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      setBody(await generate({ workspaceId, title, department, notes }));
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not draft the SOP"));
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const fields = { title, department, status: active ? ("active" as const) : ("draft" as const), body };
      if (sop) await update({ id: sop._id, ...fields });
      else await create({ workspaceId, ...fields });
      onClose();
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not save this SOP"));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{sop ? "Edit SOP" : "New SOP"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="sop-title">Title</Label>
              <Input id="sop-title" maxLength={120} placeholder="Customer refund process" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sop-dept">Department</Label>
              <Input id="sop-dept" maxLength={100} placeholder="Support" value={department} onChange={(e) => setDepartment(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sop-notes">Notes for the AI (optional)</Label>
            <Input id="sop-notes" placeholder="Refunds over $500 need manager approval" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPTED_DOCUMENT_EXTENSIONS}
              className="hidden"
              onChange={(e) => void handleImportFile(e)}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="sop-body">Procedure</Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={importing}
                  onClick={() => fileRef.current?.click()}
                  className="cursor-pointer gap-1.5"
                >
                  {importing ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  Import file
                </Button>
                <Button type="button" size="sm" variant="secondary" disabled={generating || !title.trim()} onClick={handleGenerate} className="cursor-pointer">
                  {generating ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                  Draft with AI
                </Button>
              </div>
            </div>
            <Textarea id="sop-body" rows={14} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <div className="flex items-center gap-2">
            <Switch id="sop-active" checked={active} onCheckedChange={setActive} className="cursor-pointer" />
            <Label htmlFor="sop-active" className="cursor-pointer">
              Active (the team should follow this)
            </Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={handleSave} disabled={saving || !title.trim()} className="cursor-pointer">
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
