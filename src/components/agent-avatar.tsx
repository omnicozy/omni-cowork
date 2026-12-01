import { Crown } from "lucide-react";
import { cn } from "@/lib/utils.ts";

// Agent colors are stored by name so the palette can evolve without migrations.
const COLOR_CLASSES: Record<string, string> = {
  vermilion: "bg-orange-600 text-white dark:bg-orange-500 dark:text-orange-950",
  teal: "bg-teal-600 text-white dark:bg-teal-400 dark:text-teal-950",
  indigo: "bg-indigo-600 text-white dark:bg-indigo-400 dark:text-indigo-950",
  amber: "bg-amber-500 text-amber-950 dark:bg-amber-400",
  rose: "bg-rose-600 text-white dark:bg-rose-400 dark:text-rose-950",
  olive: "bg-lime-700 text-white dark:bg-lime-400 dark:text-lime-950",
};

type AgentAvatarProps = {
  name: string;
  color: string;
  size?: "sm" | "md" | "lg";
  isChiefOfStaff?: boolean;
  className?: string;
};

const SIZES = {
  sm: "size-5 text-[10px] rounded",
  md: "size-8 text-xs rounded-md",
  lg: "size-11 text-sm rounded-lg",
};

const ICON_SIZES = {
  sm: "size-3",
  md: "size-4",
  lg: "size-5",
};

export default function AgentAvatar({
  name,
  color,
  size = "md",
  isChiefOfStaff = false,
  className,
}: AgentAvatarProps) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-serif font-semibold",
        SIZES[size],
        isChiefOfStaff
          ? "bg-primary text-primary-foreground ring-1 ring-primary/30"
          : (COLOR_CLASSES[color] ?? COLOR_CLASSES.vermilion),
        className,
      )}
    >
      {isChiefOfStaff ? <Crown className={ICON_SIZES[size]} /> : initials || "A"}
    </span>
  );
}
