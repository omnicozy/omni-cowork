import { GraduationCap } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { getAgentBadgeClasses, getBadgeInitials } from "@/lib/badge-styles.ts";

type AgentAvatarProps = {
  name: string;
  color: string;
  size?: "sm" | "md" | "lg";
  isChiefOfStaff?: boolean;
  className?: string;
};

const SIZES = {
  sm: "size-5 text-[9px] rounded",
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
  return (
    <span
      aria-hidden
      className={cn(
        "box-border inline-flex shrink-0 items-center justify-center border font-serif font-semibold leading-none backdrop-blur-sm",
        SIZES[size],
        getAgentBadgeClasses(color, isChiefOfStaff),
        className,
      )}
    >
      {isChiefOfStaff ? <GraduationCap className={ICON_SIZES[size]} /> : getBadgeInitials(name, "A")}
    </span>
  );
}
