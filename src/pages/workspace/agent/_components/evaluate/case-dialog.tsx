import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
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
import type { MockCase } from "../../_lib/improve-catalog.ts";

type Props = {
  open: boolean;
  onSave: (c: Omit<MockCase, "id">) => void;
  onClose: () => void;
};

export default function CaseDialog({ open, onSave, onClose }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {/* Mounted only while open so the form starts empty each time. */}
        {open && <CaseForm onSave={onSave} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function CaseForm({ onSave, onClose }: Omit<Props, "open">) {
  const [input, setInput] = useState("");
  const [expected, setExpected] = useState("");
  const valid = input.trim().length > 0;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add test case</DialogTitle>
        <DialogDescription>A question to ask the agent, and optionally what a good answer looks like.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="case-input">Question</Label>
          <Textarea id="case-input" rows={3} maxLength={1000} value={input} onChange={(e) => setInput(e.target.value)} placeholder="How do I reset my password?" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="case-expected">Good answer (optional)</Label>
          <Textarea id="case-expected" rows={3} maxLength={1000} value={expected} onChange={(e) => setExpected(e.target.value)} placeholder="Points to Settings, then Security, then Reset password." />
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} className="cursor-pointer">
          Cancel
        </Button>
        <Button disabled={!valid} onClick={() => onSave({ input: input.trim(), expected: expected.trim() })} className="cursor-pointer">
          Add test case
        </Button>
      </DialogFooter>
    </>
  );
}
