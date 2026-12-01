import { useState } from "react";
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
import { SKILL_LIMITS } from "@/convex/lib/skills.ts";
import type { SkillDraft } from "../../_lib/skill-file.ts";

type Props = {
  open: boolean;
  title: string;
  initial: SkillDraft;
  /** Names already used by other skills, compared case-insensitively. */
  takenNames: string[];
  onSubmit: (skill: SkillDraft) => void;
  onClose: () => void;
};

function SkillForm({ title, initial, takenNames, onSubmit, onClose }: Omit<Props, "open">) {
  const [form, setForm] = useState(initial);
  const name = form.name.trim();
  const duplicate = takenNames.some((n) => n.toLowerCase() === name.toLowerCase());
  const valid = name && form.description.trim() && form.instructions.trim() && !duplicate;

  const set = (key: keyof SkillDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSubmit({ ...form, name, description: form.description.trim(), instructions: form.instructions.trim() });
      }}
      className="space-y-4"
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          The agent sees the name and description, and reads the instructions only when it needs the skill.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="skill-name">Name</Label>
        <Input
          id="skill-name"
          value={form.name}
          maxLength={SKILL_LIMITS.name}
          placeholder="Competitor teardown"
          onChange={set("name")}
        />
        {duplicate && <p className="text-xs text-destructive">A skill with this name already exists.</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="skill-description">When to use it</Label>
        <Input
          id="skill-description"
          value={form.description}
          maxLength={SKILL_LIMITS.description}
          placeholder="Use when asked to compare a competitor's pricing and positioning."
          onChange={set("description")}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="skill-app-url">Applies to Website / App URL (Optional)</Label>
        <Input
          id="skill-app-url"
          value={form.appUrl ?? ""}
          maxLength={SKILL_LIMITS.appUrl}
          placeholder="e.g. docs.google.com or app.growthteam.id"
          onChange={set("appUrl")}
        />
        <p className="text-xs text-muted-foreground">
          When you open this site in the Chrome Side Panel, your agent automatically loads this skill.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="skill-instructions">Instructions</Label>
        <Textarea
          id="skill-instructions"
          value={form.instructions}
          maxLength={SKILL_LIMITS.instructions}
          placeholder="Step-by-step guidance the agent follows when using this skill."
          className="max-h-72 min-h-40 font-mono text-sm"
          onChange={set("instructions")}
        />
        <p className="text-right font-mono text-xs text-muted-foreground tabular-nums">
          {form.instructions.length} / {SKILL_LIMITS.instructions}
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!valid}>
          Save skill
        </Button>
      </DialogFooter>
    </form>
  );
}

export default function SkillDialog({ open, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && rest.onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {/* Remounts per open so the form always starts from the right values. */}
        {open && <SkillForm key={rest.initial.name + rest.title} {...rest} />}
      </DialogContent>
    </Dialog>
  );
}
