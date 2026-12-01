import { useState } from "react";
import { ArrowLeft, Clock, Webhook } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import {
  SCHEDULE_PRESETS,
  TIMEZONES,
  type MockTrigger,
  type TriggerDef,
} from "../../_lib/trigger-catalog.ts";

type Props = {
  def: TriggerDef | null;
  onBack: () => void;
  onClose: () => void;
  onCreate: (trigger: Omit<MockTrigger, "id" | "enabled">) => void;
};

const MAX_NAME = 60;
const MAX_MESSAGE = 500;

function detectTimezone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return TIMEZONES.includes(zone) ? zone : "UTC";
}

/** Form for the two built-in trigger types. Remounted per trigger so fields reset. */
function TriggerForm({ def, onBack, onCreate }: { def: TriggerDef; onBack: () => void; onCreate: Props["onCreate"] }) {
  const isScheduled = def.kind === "scheduled";
  const [name, setName] = useState("");
  const [preset, setPreset] = useState(SCHEDULE_PRESETS[0].id);
  const [custom, setCustom] = useState("");
  const [timezone, setTimezone] = useState(detectTimezone);
  const [message, setMessage] = useState("");

  const selected = SCHEDULE_PRESETS.find((p) => p.id === preset) ?? SCHEDULE_PRESETS[0];
  const needsCustom = isScheduled && preset === "custom";
  const invalid = needsCustom && custom.trim().length === 0;
  const Icon = isScheduled ? Clock : Webhook;

  const submit = () => {
    if (invalid) return;
    const summary = isScheduled
      ? `${needsCustom ? custom.trim() : selected.summary} (${timezone})`
      : "Runs when an event is posted to its URL";
    onCreate({
      kind: def.kind === "scheduled" ? "scheduled" : "webhook",
      name: name.trim() || (isScheduled ? selected.label : "Webhook"),
      summary,
      message: message.trim(),
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto">
      <div className="flex items-start gap-3">
        <div className="rounded-lg border bg-card p-3">
          <Icon className="size-5" />
        </div>
        <div>
          <p className="font-medium">{def.name} trigger</p>
          <p className="text-sm text-muted-foreground">{def.description}</p>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="trigger-name">
          Name <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id="trigger-name"
          value={name}
          maxLength={MAX_NAME}
          onChange={(e) => setName(e.target.value)}
          placeholder="Weekday morning digest"
        />
      </div>

      {isScheduled && (
        <>
          <div className="space-y-2">
            <Label>Schedule</Label>
            <div className="flex flex-wrap gap-1.5">
              {SCHEDULE_PRESETS.map((p) => (
                <Button
                  key={p.id}
                  size="sm"
                  variant={p.id === preset ? "default" : "secondary"}
                  onClick={() => setPreset(p.id)}
                  className="h-8 cursor-pointer px-3 text-xs"
                >
                  {p.label}
                </Button>
              ))}
            </div>
            {needsCustom ? (
              <Input
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="Every Tuesday and Thursday at 2:30 PM"
                aria-label="Custom schedule"
                maxLength={120}
              />
            ) : (
              <p className="rounded-lg border bg-card px-3 py-2 text-sm">{selected.summary}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label>Timezone</Label>
            <Select value={timezone} onValueChange={setTimezone}>
              <SelectTrigger className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMEZONES.map((z) => (
                  <SelectItem key={z} value={z}>
                    {z}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>
      )}

      <div className="space-y-2">
        <Label htmlFor="trigger-message">
          Message <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id="trigger-message"
          value={message}
          maxLength={MAX_MESSAGE}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Post yesterday's signups and churn with a one-line summary."
          rows={3}
        />
        <p className="text-xs text-muted-foreground">Sent to the agent each time this trigger fires.</p>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <Button variant="ghost" onClick={onBack} className="cursor-pointer">
          <ArrowLeft className="size-4" /> Back
        </Button>
        <Button onClick={submit} disabled={invalid} className="cursor-pointer">
          Create trigger
        </Button>
      </div>
    </div>
  );
}

export default function TriggerFormDialog({ def, onBack, onClose, onCreate }: Props) {
  return (
    <Dialog open={def !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85vh] gap-4 overflow-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Create trigger</DialogTitle>
          <DialogDescription className="sr-only">Configure the trigger.</DialogDescription>
        </DialogHeader>
        {def && <TriggerForm key={def.slug} def={def} onBack={onBack} onCreate={onCreate} />}
      </DialogContent>
    </Dialog>
  );
}
