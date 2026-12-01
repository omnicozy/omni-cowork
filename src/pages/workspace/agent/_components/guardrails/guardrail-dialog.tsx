import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { GUARDRAIL_LIMITS } from "@/convex/lib/agent_config.ts";
import type { GuardrailTemplate } from "../../_lib/guardrail-catalog.ts";

type Props = {
  open: boolean;
  template: GuardrailTemplate | null;
  onSave: (g: { name: string; rule: string }) => void;
  onClose: () => void;
};

export default function GuardrailDialog({ open, template, onSave, onClose }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {/* Keyed so the form resets whenever the template changes. */}
        <GuardrailForm key={template?.slug ?? "custom"} template={template} onSave={onSave} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function GuardrailForm({ template, onSave, onClose }: Omit<Props, "open">) {
  const [name, setName] = useState(template?.name ?? "");
  const [rule, setRule] = useState(template?.description ?? "");
  const valid = name.trim().length > 0 && rule.trim().length > 0;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{template ? `Create from ${template.name}` : "Create guardrail"}</DialogTitle>
        <DialogDescription>
          Added as a mandatory role-specific rule for this agent.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="g-name">Name</Label>
          <Input
            id="g-name"
            value={name}
            maxLength={GUARDRAIL_LIMITS.name}
            onChange={(e) => setName(e.target.value)}
            placeholder="No refund promises"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="g-rule">Rule</Label>
          <Textarea
            id="g-rule"
            value={rule}
            maxLength={GUARDRAIL_LIMITS.rule}
            rows={3}
            onChange={(e) => setRule(e.target.value)}
            placeholder="Never promise refunds or discounts above company limits."
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} className="cursor-pointer">
          Cancel
        </Button>
        <Button
          disabled={!valid}
          onClick={() => onSave({ name: name.trim(), rule: rule.trim() })}
          className="cursor-pointer"
        >
          Add guardrail
        </Button>
      </DialogFooter>
    </>
  );
}
