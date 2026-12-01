import { LIMIT_LABELS, type LimitKey } from "@/convex/lib/plans.ts";

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Whole-dollar price from integer cents. */
export function formatPrice(cents: number): string {
  return USD.format(cents / 100);
}

/** "3 agents", "Unlimited agents" for a plan limit. */
export function formatLimit(key: LimitKey, limit: number | null): string {
  const labels = LIMIT_LABELS[key];
  if (limit === null) return `Unlimited ${labels.plural}`;
  return `${limit.toLocaleString("en-US")} ${limit === 1 ? labels.singular : labels.plural}`;
}
