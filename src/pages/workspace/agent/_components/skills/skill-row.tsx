import { Globe, Pencil } from "lucide-react";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import type { AgentSkill } from "@/convex/schema/agents.ts";

type Props = {
  skill: AgentSkill;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
};

export default function SkillRow({ skill, onToggle, onEdit, onDelete }: Props) {
  return (
    <li className="flex items-center gap-3 rounded-lg border bg-card p-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-medium">{skill.name}</p>
          {skill.appUrl && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-400">
              <Globe className="size-2.5" />
              {skill.appUrl}
            </span>
          )}
        </div>
        <p className="line-clamp-2 text-xs text-muted-foreground">{skill.description}</p>
      </div>
      <Switch
        checked={skill.enabled}
        onCheckedChange={onToggle}
        aria-label={`${skill.enabled ? "Disable" : "Enable"} ${skill.name}`}
        className="cursor-pointer"
      />
      <Button size="icon" variant="ghost" aria-label={`Edit ${skill.name}`} onClick={onEdit}>
        <Pencil className="size-4" />
      </Button>
      <ConfirmDeleteButton
        itemName={skill.name}
        itemType="skill"
        onConfirm={onDelete}
      />
    </li>
  );
}
