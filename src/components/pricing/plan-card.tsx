import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";
import { formatLimit, formatPrice } from "@/lib/format.ts";
import { priceFor, type BillingInterval, type LimitKey, type PlanDef } from "@/convex/lib/plans.ts";

const LIMIT_ORDER: LimitKey[] = ["agents", "members", "messagesPerMonth", "knowledgeDocs"];

type Props = {
  plan: PlanDef;
  interval: BillingInterval;
  /** True when this is the workspace's current plan. */
  current?: boolean;
  ctaLabel: string;
  ctaDisabled?: boolean;
  onSelect: () => void;
};

export default function PlanCard({ plan, interval, current, ctaLabel, ctaDisabled, onSelect }: Props) {
  const price = priceFor(plan, interval);
  return (
    <div
      className={cn(
        "relative flex h-full flex-col gap-5 rounded-xl border bg-card p-6",
        plan.highlight && "border-primary shadow-lg shadow-primary/10",
      )}
    >
      {plan.highlight && <Badge className="absolute -top-2.5 left-6">Most popular</Badge>}
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <h3 className="font-serif text-xl font-semibold">{plan.name}</h3>
          {current && <Badge variant="secondary">Current</Badge>}
        </div>
        <p className="min-h-10 text-sm text-muted-foreground">{plan.tagline}</p>
      </div>
      <div className="flex items-baseline gap-1">
        {price === null ? (
          <span className="font-serif text-3xl font-semibold">Custom</span>
        ) : (
          <>
            <span className="font-serif text-4xl font-semibold">{formatPrice(price)}</span>
            <span className="text-sm text-muted-foreground">/ month</span>
          </>
        )}
      </div>
      <Button
        className="w-full cursor-pointer"
        variant={plan.highlight ? "default" : "secondary"}
        disabled={ctaDisabled}
        onClick={onSelect}
      >
        {ctaLabel}
      </Button>
      <ul className="space-y-2 text-sm">
        {LIMIT_ORDER.map((key) => (
          <li key={key} className="flex items-start gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" />
            <span className="font-medium">{formatLimit(key, plan.limits[key])}</span>
          </li>
        ))}
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-muted-foreground">
            <Check className="mt-0.5 size-4 shrink-0" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
