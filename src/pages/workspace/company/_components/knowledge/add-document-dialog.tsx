import { useState } from "react";
import { useMutation } from "convex/react";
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
import { Textarea } from "@/components/ui/textarea.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type Props = { workspaceId: Id<"workspaces">; open: boolean; onOpenChange: (open: boolean) => void };

export default function AddDocumentDialog({ workspaceId, open, onOpenChange }: Props) {
  const addDoc = useMutation(api.knowledge.addDoc);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await addDoc({ workspaceId, title, body });
      toast.success("Document added");
      setTitle("");
      setBody("");
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not add the document"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="font-serif">Add a document</DialogTitle>
            <DialogDescription>
              Paste text your agents should be able to look up, such as a policy, price list or FAQ.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="doc-title">Title</Label>
            <Input
              id="doc-title"
              autoFocus
              maxLength={KNOWLEDGE_LIMITS.title}
              placeholder="Refund policy"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="doc-body">Content</Label>
            <Textarea
              id="doc-body"
              rows={12}
              maxLength={KNOWLEDGE_LIMITS.body}
              placeholder="Refunds are issued within 14 days of purchase..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="max-h-80"
            />
            <p className="text-right text-xs text-muted-foreground tabular-nums">
              {body.length.toLocaleString()} / {KNOWLEDGE_LIMITS.body.toLocaleString()}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!title.trim() || !body.trim() || saving}>
              {saving && <Spinner />}
              Add document
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
