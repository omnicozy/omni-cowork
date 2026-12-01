import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { Loader2, Sparkles } from "lucide-react";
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
  person: Doc<"teamMembers"> | null;
  onClose: () => void;
};

export default function PersonDialog({ workspaceId, person, onClose }: Props) {
  const create = useMutation(api.team.create);
  const update = useMutation(api.team.update);
  const generate = useAction(api.team_jd.generate);
  const [name, setName] = useState(person?.name ?? "");
  const [title, setTitle] = useState(person?.title ?? "");
  const [department, setDepartment] = useState(person?.department ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [jd, setJd] = useState(person?.jobDescription ?? "");
  const [notes, setNotes] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      setJd(await generate({ workspaceId, title, department, notes }));
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not generate a description"));
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const fields = { name, title, department, email, jobDescription: jd };
      if (person) await update({ id: person._id, ...fields });
      else await create({ workspaceId, ...fields });
      onClose();
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not save this person"));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{person ? "Edit person" : "Add person"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="p-name">Name</Label>
              <Input id="p-name" placeholder="John Smith" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="p-title">Job title</Label>
              <Input id="p-title" placeholder="Head of Support" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="p-dept">Department</Label>
              <Input id="p-dept" placeholder="Operations" value={department} onChange={(e) => setDepartment(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="p-email">Email</Label>
              <Input id="p-email" type="email" placeholder="example@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="p-notes">Notes for the AI (optional)</Label>
            <Input id="p-notes" placeholder="Leads a team of 5, handles escalations" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="p-jd">Job description</Label>
              <Button type="button" size="sm" variant="secondary" disabled={generating || !title.trim()} onClick={handleGenerate} className="cursor-pointer">
                {generating ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                Generate with AI
              </Button>
            </div>
            <Textarea id="p-jd" rows={10} value={jd} onChange={(e) => setJd(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={handleSave} disabled={saving || !name.trim() || !title.trim()} className="cursor-pointer">
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
