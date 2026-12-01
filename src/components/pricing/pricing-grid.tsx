import { useState } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import {
  PLAN_IDS,
  PLANS,
  yearlySavingsPercent,
  type BillingInterval,
  type PlanId,
} from "@/convex/lib/plans.ts";
import PlanCard from "./plan-card.tsx";

type Props = {
  currentPlan?: PlanId;
  /** Label for a plan's button. Return undefined to hide nothing and use the default. */
  ctaLabel: (plan: PlanId) => string;
  ctaDisabled?: (plan: PlanId) => boolean;
  onSelect: (plan: PlanId, interval: BillingInterval) => void;
  defaultInterval?: BillingInterval;
};

const MAX_SAVINGS = Math.max(...PLAN_IDS.map((id) => yearlySavingsPercent(PLANS[id])));

export default function PricingGrid({ currentPlan, ctaLabel, ctaDisabled, onSelect, defaultInterval = "yearly" }: Props) {
  const [interval, setInterval] = useState<BillingInterval>(defaultInterval);
  return (
    <div className="space-y-8">
      <div className="flex justify-center">
        <ToggleGroup
          type="single"
          value={interval}
          onValueChange={(v) => (v === "monthly" || v === "yearly") && setInterval(v)}
          className="rounded-lg border p-1"
          aria-label="Billing interval"
        >
          <ToggleGroupItem value="monthly" className="cursor-pointer px-4 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
            Monthly
          </ToggleGroupItem>
          <ToggleGroupItem value="yearly" className="cursor-pointer gap-2 px-4 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
            Yearly
            <Badge variant="secondary" className="text-[10px]">
              Save {MAX_SAVINGS}%
            </Badge>
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="grid gap-5 pt-2 sm:grid-cols-2 xl:grid-cols-4">
        {PLAN_IDS.map((id) => (
          <PlanCard
            key={id}
            plan={PLANS[id]}
            interval={interval}
            current={currentPlan === id}
            ctaLabel={ctaLabel(id)}
            ctaDisabled={ctaDisabled?.(id)}
            onSelect={() => onSelect(id, interval)}
          />
        ))}
      </div>
    </div>
  );
}
