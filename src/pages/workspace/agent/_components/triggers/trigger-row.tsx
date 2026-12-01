import { Clock, Trash2, Webhook } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import type { MockTrigger } from "../../_lib/trigger-catalog.ts";

type Props = {
  trigger: MockTrigger;
  onToggle: (enabled: boolean) => void;
  onDelete: () => void;
};

export default function TriggerRow({ trigger, onToggle, onDelete }: Props) {
  const Icon = trigger.kind === "scheduled" ? Clock : Webhook;
  return (
    <li className="flex items-center gap-3 rounded-lg border bg-card p-3">
      <div className="rounded-md border bg-background p-2">
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{trigger.name}</p>
        <p className="line-clamp-2 text-xs text-muted-foreground">{trigger.summary}</p>
      </div>
      <Switch
        checked={trigger.enabled}
        onCheckedChange={onToggle}
        aria-label={`${trigger.enabled ? "Pause" : "Resume"} ${trigger.name}`}
        className="cursor-pointer"
      />
      <Button size="icon" variant="ghost" aria-label={`Delete ${trigger.name}`} onClick={onDelete}>
        <Trash2 className="size-4" />
      </Button>
    </li>
  );
}
