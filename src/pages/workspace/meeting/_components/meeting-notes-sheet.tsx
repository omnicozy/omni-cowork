import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { Check, Copy, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";

export default function MeetingNotesSheet({
  open,
  onOpenChange,
  meeting,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meeting: Doc<"meetings">;
}) {
  const updateNotes = useMutation(api.meeting.updateNotes);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(meeting.notesMarkdown);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(meeting.notesMarkdown);
    }
  }, [meeting.notesMarkdown, editing]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(meeting.notesMarkdown || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy notes");
    }
  };

  const handleSave = async () => {
    await updateNotes({ meetingId: meeting._id, notesMarkdown: draft });
    setEditing(false);
    toast.success("Meeting notes saved");
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto bg-background sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            Auto Meeting Notes
          </SheetTitle>
          <SheetDescription>
            Automatically updated as ideas are presented and discussed. Saved to the Vault on Clear / Reset.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => void handleCopy()}>
              {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
              {copied ? "Copied" : "Copy"}
            </Button>
            {editing ? (
              <Button type="button" size="sm" className="h-7 text-xs" onClick={() => void handleSave()}>
                Save
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
          </div>

          {editing ? (
            <Textarea
              rows={18}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="font-mono text-xs"
              placeholder="Meeting notes will appear here automatically..."
            />
          ) : meeting.notesMarkdown.trim() ? (
            <div className="rounded-xl border border-border bg-card p-4">
              <MarkdownContent text={meeting.notesMarkdown} />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 p-10 text-center text-sm text-muted-foreground">
              Notes will generate automatically once ideas are presented or discussed.
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
