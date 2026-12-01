import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type Props = {
  workspaceId: Id<"workspaces">;
  rule: Doc<"companyRules"> | null;
  onClose: () => void;
};

export default function RuleDialog({ workspaceId, rule, onClose }: Props) {
  const create = useMutation(api.rules.create);
  const update = useMutation(api.rules.update);
  const [title, setTitle] = useState(rule?.title ?? "");
  const [text, setText] = useState(rule?.text ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      if (rule) await update({ id: rule._id, title, text, enabled: rule.enabled });
      else await create({ workspaceId, title, text, enabled: true });
      onClose();
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not save this rule"));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{rule ? "Edit rule" : "New rule"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="rule-title">Title</Label>
            <Input id="rule-title" maxLength={100} placeholder="No legal advice" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rule-text">Rule</Label>
            <Textarea
              id="rule-text"
              rows={5}
              maxLength={1000}
              placeholder="Never give legal advice. Refer the person to the legal team."
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={handleSave} disabled={saving || !title.trim() || !text.trim()} className="cursor-pointer">
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
