import { Progress } from "@/components/ui/progress.tsx";
import { cn } from "@/lib/utils.ts";
import { formatLimit } from "@/lib/format.ts";
import { LIMIT_LABELS, type LimitKey } from "@/convex/lib/plans.ts";

type Props = { limitKey: LimitKey; used: number; limit: number | null };

export default function UsageMeter({ limitKey, used, limit }: Props) {
  const percent = limit === null || limit === 0 ? 0 : Math.min(100, Math.round((used / limit) * 100));
  const near = limit !== null && percent >= 80;
  const label = LIMIT_LABELS[limitKey].plural;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium capitalize">{label}</span>
        <span className={cn("tabular-nums text-muted-foreground", near && "font-medium text-destructive")}>
          {used.toLocaleString("en-US")} / {limit === null ? "Unlimited" : limit.toLocaleString("en-US")}
        </span>
      </div>
      <Progress
        value={percent}
        aria-label={formatLimit(limitKey, limit)}
        className={cn(near && "[&>div]:bg-destructive")}
      />
    </div>
  );
}
