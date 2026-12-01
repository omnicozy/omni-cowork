import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import {
  SCORER_TYPE_LABELS,
  type MockScorer,
  type ScorerTemplate,
  type ScorerType,
} from "../../_lib/improve-catalog.ts";

type Props = {
  open: boolean;
  template: ScorerTemplate | null;
  onSave: (s: Omit<MockScorer, "id">) => void;
  onClose: () => void;
};

export default function ScorerDialog({ open, template, onSave, onClose }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {/* Keyed so the form resets whenever the template changes. */}
        {open && <ScorerForm key={template?.slug ?? "custom"} template={template} onSave={onSave} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function ScorerForm({ template, onSave, onClose }: Omit<Props, "open">) {
  const [name, setName] = useState(template?.name ?? "");
  const [prompt, setPrompt] = useState(template?.prompt ?? "");
  const [type, setType] = useState<ScorerType>("percentage");
  const [live, setLive] = useState(false);
  const valid = name.trim().length > 0 && prompt.trim().length > 0;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{template ? `Create from ${template.name}` : "Create scorer"}</DialogTitle>
        <DialogDescription>A scorer grades answers with an AI, using your own rules.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="scorer-name">Name</Label>
          <Input id="scorer-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Friendly tone" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="scorer-prompt">What to grade</Label>
          <Textarea id="scorer-prompt" rows={4} maxLength={1000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe what a good answer looks like" />
        </div>
        <div className="space-y-1.5">
          <Label>Score type</Label>
          <Select value={type} onValueChange={(v) => setType(v as ScorerType)}>
            <SelectTrigger aria-label="Score type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(SCORER_TYPE_LABELS) as ScorerType[]).map((t) => (
                <SelectItem key={t} value={t}>
                  {SCORER_TYPE_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between rounded-lg border p-3">
          <Label htmlFor="scorer-live" className="text-sm">
            Live scoring
            <span className="block text-xs font-normal text-muted-foreground">Grade real conversations as they happen.</span>
          </Label>
          <Switch id="scorer-live" checked={live} onCheckedChange={setLive} />
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} className="cursor-pointer">
          Cancel
        </Button>
        <Button disabled={!valid} onClick={() => onSave({ name: name.trim(), prompt: prompt.trim(), type, live })} className="cursor-pointer">
          Create scorer
        </Button>
      </DialogFooter>
    </>
  );
}
