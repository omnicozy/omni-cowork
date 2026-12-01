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
  value: Doc<"companyValues"> | null;
  onClose: () => void;
};

export default function ValueDialog({ workspaceId, value, onClose }: Props) {
  const create = useMutation(api.values.create);
  const update = useMutation(api.values.update);
  const [name, setName] = useState(value?.name ?? "");
  const [description, setDescription] = useState(value?.description ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      if (value) await update({ id: value._id, name, description });
      else await create({ workspaceId, name, description });
      onClose();
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not save this value"));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{value ? "Edit value" : "New value"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="value-name">Name</Label>
            <Input id="value-name" maxLength={60} placeholder="Customer first" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="value-desc">What it means</Label>
            <Textarea
              id="value-desc"
              rows={4}
              maxLength={500}
              placeholder="We solve the customer's problem before defending our process."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={handleSave} disabled={saving || !name.trim() || !description.trim()} className="cursor-pointer">
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
