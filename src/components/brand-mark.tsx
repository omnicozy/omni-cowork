import { cn } from "@/lib/utils.ts";

export default function BrandMark({ className }: {className?: string;}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span className="relative inline-flex size-6 items-center justify-center">
        <span className="absolute inset-0 rotate-45 rounded-[5px] bg-primary" />
        <span className="absolute size-2 rounded-full bg-primary-foreground" />
      </span>
      <span className="font-serif text-lg font-semibold tracking-tight">GrowthAgents

      </span>
    </span>);

}