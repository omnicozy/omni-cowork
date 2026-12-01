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
        "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors",
        isExternal
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20"
          : "border-border bg-muted/40 text-muted-foreground hover:border-primary/40 hover:text-foreground",
      )}
    >
      {isExternal ? <Globe className="size-2.5" /> : <Lock className="size-2.5" />}
      {isExternal ? "Client-Safe" : "Internal Only"}
    </button>
  );
}
