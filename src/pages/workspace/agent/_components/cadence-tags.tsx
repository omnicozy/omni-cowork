import { Check, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { CADENCE_PRESETS, TRAIT_LIMITS } from "@/convex/lib/personality.ts";
import { cn } from "@/lib/utils.ts";
import TagInput from "./tag-input.tsx";

type CadenceTagsProps = {
  value: string[];
  onChange: (tags: string[]) => void;
};

export default function CadenceTags({ value, onChange }: CadenceTagsProps) {
  const full = value.length >= TRAIT_LIMITS.maxCadenceTags;
  const has = (label: string) => value.some((t) => t.toLowerCase() === label.toLowerCase());

  const toggle = (label: string) =>
    onChange(has(label) ? value.filter((t) => t.toLowerCase() !== label.toLowerCase()) : [...value, label]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggested cadence">
        {CADENCE_PRESETS.map((preset) => {
          const active = has(preset.label);
          return (
            <button
              key={preset.label}
              type="button"
              aria-pressed={active}
              disabled={!active && full}
              onClick={() => toggle(preset.label)}
              className="cursor-pointer rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Badge
                variant={active ? "default" : "secondary"}
                className={cn("gap-1 px-2.5 py-1 font-normal", !active && "hover:bg-accent")}
              >
                {active ? <Check className="size-3" /> : <Plus className="size-3" />}
                {preset.label}
              </Badge>
            </button>
          );
        })}
      </div>
      <TagInput
        value={value}
        onChange={onChange}
        max={TRAIT_LIMITS.maxCadenceTags}
        maxLength={TRAIT_LIMITS.cadenceTagLength}
        placeholder="Add your own, e.g. Ends with a next step"
        preserveCase
      />
    </div>
  );
}
