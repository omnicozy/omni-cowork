import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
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
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";

export default function MeetingSetupDialog({
  open,
  onOpenChange,
  meeting,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meeting: Doc<"meetings">;
}) {
  const updateSettings = useMutation(api.meeting.updateSettings);

  const [title, setTitle] = useState(meeting.title);
  const [agenda, setAgenda] = useState(meeting.agenda ?? "");
  const [participantsNote, setParticipantsNote] = useState(meeting.participantsNote ?? "");
  const [grounding, setGrounding] = useState(meeting.groundingPrompt);
  const [facilitatorMode, setFacilitatorMode] = useState(meeting.facilitatorMode);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(meeting.title);
      setAgenda(meeting.agenda ?? "");
      setParticipantsNote(meeting.participantsNote ?? "");
      setGrounding(meeting.groundingPrompt);
      setFacilitatorMode(meeting.facilitatorMode);
    }
  }, [open, meeting.title, meeting.agenda, meeting.participantsNote, meeting.groundingPrompt, meeting.facilitatorMode]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateSettings({
        meetingId: meeting._id,
        title: title.trim() || "Untitled Meeting",
        agenda,
        participantsNote,
        groundingPrompt: grounding,
        facilitatorMode,
      });
      toast.success("Meeting setup saved");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save setup");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-background sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Meeting Setup</DialogTitle>
          <DialogDescription>
            Temporary session settings — no long-term memory is saved outside this meeting.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Meeting Name</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Appkalindo Rebrand Sync"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Agenda / Goals</label>
            <Textarea
              rows={2}
              value={agenda}
              onChange={(e) => setAgenda(e.target.value)}
              placeholder="What do we want to decide or align on today?"
              className="text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Participants (Virtual &amp; In-Room)</label>
            <Textarea
              rows={2}
              value={participantsNote}
              onChange={(e) => setParticipantsNote(e.target.value)}
              placeholder="Note who is joining (online or in-person), e.g. Om Nico, Budi (Client), Pak Andi (in room), Gaia"
              className="text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Context / Grounding Prompt</label>
            <Textarea
              rows={3}
              value={grounding}
              onChange={(e) => setGrounding(e.target.value)}
              placeholder="Temporary instructions or background context for all AI agents in this meeting..."
              className="text-xs"
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <div>
                <p className="text-xs font-medium text-foreground">Facilitator Mode</p>
                <p className="text-[11px] text-muted-foreground">
                  Lead agent helps moderate turns and surface open decisions.
                </p>
              </div>
            </div>
            <Switch checked={facilitatorMode} onCheckedChange={setFacilitatorMode} />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={saving} onClick={() => void handleSave()}>
            {saving ? "Saving..." : "Save Setup"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
