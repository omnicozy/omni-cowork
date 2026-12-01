import { Info } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";

type SectionCardProps = {
  title: string;
  hint?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
};

export default function SectionCard({
  title,
  hint,
  action,
  className,
  children,
}: SectionCardProps) {
  return (
    <section className={cn("rounded-lg border bg-card", className)}>
      <header className="flex flex-wrap items-center gap-1.5 px-5 pt-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        {hint && (
          <Tooltip>
            <TooltipTrigger
              type="button"
              aria-label={`About ${title}`}
              className="cursor-pointer text-muted-foreground hover:text-foreground"
            >
              <Info className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent className="max-w-64">{hint}</TooltipContent>
          </Tooltip>
        )}
        {action && <div className="ml-auto">{action}</div>}
      </header>
      <div className="space-y-4 px-5 pt-3 pb-5">{children}</div>
    </section>
  );
}
