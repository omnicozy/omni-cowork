import { useState } from "react";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import SiteHeader from "@/components/site-header.tsx";
import SiteFooter from "@/components/site-footer.tsx";
import PricingGrid from "@/components/pricing/pricing-grid.tsx";
import CheckoutDialog from "@/components/pricing/checkout-dialog.tsx";
import EnterpriseDialog from "@/components/pricing/enterprise-dialog.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import type { BillingInterval, PlanId } from "@/convex/lib/plans.ts";

const FAQ = [
  { q: "What counts as an AI reply?", a: "Each time an agent answers in a 1-on-1 chat, project thread, or Chrome Side Panel. Hand-offs between agents count as one reply each." },
  { q: "Is my company data isolated from other businesses?", a: "Yes. Every company runs in its own isolated organization with separate agents, SOPs, project docs, and billing—no data is ever shared across companies." },
  { q: "What happens when I reach a limit?", a: "You keep access to everything you built. New agents, documents or replies are paused until the next month or until you upgrade." },
  { q: "Can I change plans later?", a: "Yes. Upgrades apply right away. You can move down any time as long as you are within the smaller plan's limits." },
  { q: "Is payment live yet?", a: "Not yet. Plan changes in this preview are free and no card is collected." },
];

function PlanChooser() {
  const workspaces = useQuery(api.workspaces.listMine, {});
  const [picked, setPicked] = useState<Id<"workspaces"> | null>(null);
  const [checkout, setCheckout] = useState<{ plan: PlanId; interval: BillingInterval } | null>(null);
  const [enterprise, setEnterprise] = useState(false);

  if (workspaces === undefined) return <Skeleton className="h-96 w-full" />;
  const owned = workspaces.filter((w) => w.role === "owner");
  if (owned.length === 0) {
    return (
      <div className="mx-auto max-w-md space-y-3 rounded-xl border bg-card p-6 text-center">
        <p className="font-medium">Set up your company first</p>
        <p className="text-sm text-muted-foreground">Plans belong to a company account, and only its owner can change them.</p>
        <Button asChild>
          <Link to="/">Set up company</Link>
        </Button>
      </div>
    );
  }
  const workspaceId = picked ?? owned[0]._id;
  return (
    <WorkspacePlans
      owned={owned}
      workspaceId={workspaceId}
      onPick={setPicked}
      checkout={checkout}
      setCheckout={setCheckout}
      enterprise={enterprise}
      setEnterprise={setEnterprise}
    />
  );
}

type OwnedWorkspace = { _id: Id<"workspaces">; name: string };

function WorkspacePlans(props: {
  owned: OwnedWorkspace[];
  workspaceId: Id<"workspaces">;
  onPick: (id: Id<"workspaces">) => void;
  checkout: { plan: PlanId; interval: BillingInterval } | null;
  setCheckout: (c: { plan: PlanId; interval: BillingInterval } | null) => void;
  enterprise: boolean;
  setEnterprise: (open: boolean) => void;
}) {
  const { owned, workspaceId, onPick, checkout, setCheckout, enterprise, setEnterprise } = props;
  const billing = useQuery(api.billing.get, { workspaceId });
  return (
    <div className="space-y-6">
      {owned.length > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm">
          <label htmlFor="pricing-workspace" className="text-muted-foreground">
            Company
          </label>
          <select
            id="pricing-workspace"
            value={workspaceId}
            onChange={(e) => onPick(e.target.value as Id<"workspaces">)}
            className="h-9 cursor-pointer rounded-md border bg-background px-3"
          >
            {owned.map((w) => (
              <option key={w._id} value={w._id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <PricingGrid
        currentPlan={billing?.plan}
        ctaLabel={(id) => (id === billing?.plan ? "Current plan" : id === "enterprise" ? "Contact sales" : id === "free" ? "Switch to Free" : "Choose plan")}
        ctaDisabled={(id) => id === billing?.plan}
        onSelect={(plan, interval) => (plan === "enterprise" ? setEnterprise(true) : setCheckout({ plan, interval }))}
      />
      <CheckoutDialog
        workspaceId={workspaceId}
        plan={checkout?.plan ?? null}
        interval={checkout?.interval ?? "monthly"}
        onOpenChange={(open) => !open && setCheckout(null)}
      />
      <EnterpriseDialog open={enterprise} onOpenChange={setEnterprise} />
    </div>
  );
}

function SignedOutPlans() {
  const { signinRedirect } = useAuth();
  return (
    <PricingGrid
      ctaLabel={(id) => (id === "enterprise" ? "Sign in to contact sales" : id === "free" ? "Start free" : "Get started")}
      onSelect={() => void signinRedirect()}
    />
  );
}

export default function PricingPage() {
  return (
    <div className="relative min-h-screen bg-background">
      <SiteHeader />
      <main className="relative mx-auto max-w-6xl px-6 pb-20 pt-10">
        <div className="mx-auto max-w-2xl pb-10 text-center">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Pricing</p>
          <h1 className="pt-3 font-serif text-4xl font-semibold tracking-tight text-balance md:text-5xl">
            Pay for the workforce you actually use.
          </h1>
          <p className="pt-4 text-muted-foreground">Start free. Upgrade when your agents, team or volume grow.</p>
        </div>
        <Authenticated>
          <PlanChooser />
        </Authenticated>
        <Unauthenticated>
          <SignedOutPlans />
        </Unauthenticated>

        <section className="mx-auto max-w-2xl pt-20">
          <h2 className="pb-4 font-serif text-2xl font-semibold">Questions</h2>
          <Accordion type="single" collapsible>
            {FAQ.map((item) => (
              <AccordionItem key={item.q} value={item.q}>
                <AccordionTrigger className="cursor-pointer text-left">{item.q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{item.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
