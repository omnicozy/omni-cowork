// Plan catalog. Shared by the backend (limit checks) and the frontend (pricing, billing pages).
// Prices are integer cents per month. `null` limits mean unlimited.

export const PLAN_IDS = ["free", "pro", "team", "enterprise"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export type PlanLimits = {
  agents: number | null;
  members: number | null;
  messagesPerMonth: number | null;
  knowledgeDocs: number | null;
};
export type LimitKey = keyof PlanLimits;

export type PlanDef = {
  id: PlanId;
  name: string;
  tagline: string;
  /** Per month when billed monthly. null = custom pricing. */
  monthlyCents: number | null;
  /** Per month when billed yearly. null = custom pricing. */
  yearlyMonthlyCents: number | null;
  limits: PlanLimits;
  features: string[];
  highlight?: boolean;
};

export type BillingInterval = "monthly" | "yearly";

export const PLANS: Record<PlanId, PlanDef> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Try the platform with a small crew.",
    monthlyCents: 0,
    yearlyMonthlyCents: 0,
    limits: { agents: 3, members: 2, messagesPerMonth: 100, knowledgeDocs: 5 },
    features: ["Project Suites & Meeting Room", "Web search tool", "Playbooks, SOPs & Rules", "Community support"],
  },
  pro: {
    id: "pro",
    name: "Pro",
    tagline: "For founders and small teams putting agents to work.",
    monthlyCents: 2900,
    yearlyMonthlyCents: 2300,
    limits: { agents: 15, members: 3, messagesPerMonth: 2000, knowledgeDocs: 25 },
    features: ["Everything in Free", "Pro model for agents", "Agent memory", "Email support"],
    highlight: true,
  },
  team: {
    id: "team",
    name: "Team",
    tagline: "For departments running agents every day.",
    monthlyCents: 9900,
    yearlyMonthlyCents: 7900,
    limits: { agents: 50, members: 15, messagesPerMonth: 15000, knowledgeDocs: 60 },
    features: ["Everything in Pro", "Admin roles", "Priority support", "Usage reporting"],
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    tagline: "Custom volume, security review and onboarding.",
    monthlyCents: null,
    yearlyMonthlyCents: null,
    limits: { agents: null, members: null, messagesPerMonth: null, knowledgeDocs: 100 },
    features: ["Everything in Team", "Unlimited agents and seats", "Security review", "Dedicated success manager"],
  },
};

export const LIMIT_LABELS: Record<LimitKey, { singular: string; plural: string }> = {
  agents: { singular: "agent", plural: "agents" },
  members: { singular: "team member", plural: "team members" },
  messagesPerMonth: { singular: "AI reply per month", plural: "AI replies per month" },
  knowledgeDocs: { singular: "knowledge document", plural: "knowledge documents" },
};

export function isPlanId(value: string): value is PlanId {
  return (PLAN_IDS as readonly string[]).includes(value);
}

export function priceFor(plan: PlanDef, interval: BillingInterval): number | null {
  return interval === "yearly" ? plan.yearlyMonthlyCents : plan.monthlyCents;
}

/** Whole-number percent saved by paying yearly, or 0 when the plan has no yearly discount. */
export function yearlySavingsPercent(plan: PlanDef): number {
  if (!plan.monthlyCents || plan.yearlyMonthlyCents === null) return 0;
  return Math.round((1 - plan.yearlyMonthlyCents / plan.monthlyCents) * 100);
}

export function limitMessage(plan: PlanId, key: LimitKey): string {
  const limit = PLANS[plan].limits[key];
  const label = limit === 1 ? LIMIT_LABELS[key].singular : LIMIT_LABELS[key].plural;
  return `The ${PLANS[plan].name} plan includes up to ${limit} ${label}. Upgrade your plan to add more.`;
}

/** Tracks which plan is the next step up, for upgrade prompts. */
export function nextPlan(plan: PlanId): PlanId | null {
  const index = PLAN_IDS.indexOf(plan);
  return PLAN_IDS[index + 1] ?? null;
}
