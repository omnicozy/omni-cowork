import { cn } from "@/lib/utils.ts";
import { getBadgeInitials, getHumanBadgeClasses } from "@/lib/badge-styles.ts";

type HumanAvatarProps = {
  name: string;
  seed?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const SIZES = {
  sm: "size-5 text-[9px]",
  md: "size-8 text-[11px]",
  lg: "size-11 text-sm",
};

/**
 * Round glass-pill avatar for human users across chats, rosters, and Team & Permissions.
 */
export default function HumanAvatar({
  name,
  seed,
  size = "md",
  className,
}: HumanAvatarProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "box-border inline-flex shrink-0 items-center justify-center rounded-full border font-semibold leading-none backdrop-blur-sm",
        SIZES[size],
        getHumanBadgeClasses(seed ?? name),
        className,
      )}
    >
      {getBadgeInitials(name, "U")}
    </span>
  );
}
