import { Globe, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { cn } from "@/lib/utils.ts";

export type VisibilityLevel = "internal" | "external";

type Props = {
  value?: VisibilityLevel;
  disabled?: boolean;
  onChange?: (next: VisibilityLevel) => void;
};

export function VisibilityToggle({ value = "internal", disabled, onChange }: Props) {
  const isExternal = value === "external";

  if (!onChange || disabled) {
    return (
      <Badge
        variant={isExternal ? "secondary" : "outline"}
        className={cn(
          "shrink-0 gap-1 text-[10px]",
          isExternal && "border-emerald-500/30 bg-emerald-500/10 text-emerald-500",
        )}
      >
        {isExternal ? <Globe className="size-2.5" /> : <Lock className="size-2.5" />}
        {isExternal ? "Client-Safe" : "Internal Only"}
      </Badge>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onChange(isExternal ? "internal" : "external")}
      title={
        isExternal
          ? "Client-Safe: visible on external channels like WhatsApp. Click to restrict to Internal Only."
          : "Internal Only: hidden from external WhatsApp/channel contacts. Click to mark Client-Safe."
      }
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium shadow-2xs transition-all",
        isExternal
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
          : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:bg-accent hover:text-foreground",
      )}
    >
      {isExternal ? <Globe className="size-2.5" /> : <Lock className="size-2.5" />}
      {isExternal ? "Client-Safe" : "Internal Only"}
    </button>
  );
}
