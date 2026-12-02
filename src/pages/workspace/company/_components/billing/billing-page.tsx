import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { CreditCard, Receipt } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import CustomerBillingAddons from "@/saas/components/customer-billing-addons.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import PricingGrid from "@/components/pricing/pricing-grid.tsx";
import CheckoutDialog from "@/components/pricing/checkout-dialog.tsx";
import EnterpriseDialog from "@/components/pricing/enterprise-dialog.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { formatPrice } from "@/lib/format.ts";
import { PLANS, priceFor, type BillingInterval, type LimitKey, type PlanId } from "@/convex/lib/plans.ts";
import TopBar from "../../../_components/top-bar.tsx";
import UsageMeter from "./usage-meter.tsx";

const METER_KEYS: LimitKey[] = ["messagesPerMonth", "agents", "members", "knowledgeDocs"];

export default function BillingPage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const billing = useQuery(api.billing.get, { workspaceId: wsId });
  const setCancel = useMutation(api.billing.setCancel);
  const [checkout, setCheckout] = useState<{ plan: PlanId; interval: BillingInterval } | null>(null);
  const [enterprise, setEnterprise] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const handleCancel = async (cancel: boolean) => {
    try {
      await setCancel({ workspaceId: wsId, cancel });
      toast.success(cancel ? "Your plan will end at the close of the period" : "Cancellation undone");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update your plan"));
    }
  };

  if (billing === undefined) {
    return (
      <div className="flex h-full flex-col">
        <TopBar title="Billing & Usage" />
        <div className="space-y-4 p-8">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      </div>
    );
  }

  const isOwner = billing.role === "owner";
  const plan = PLANS[billing.plan];
  const price = priceFor(plan, billing.interval);

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Billing & Usage" />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 md:px-8">
          <div>
            <h1 className="font-serif text-3xl font-semibold tracking-tight">Billing & Usage</h1>
            <p className="pt-1 text-sm text-muted-foreground">Your plan, how much of it you have used, and how you pay.</p>
          </div>

          <Alert>
            <CreditCard className="size-4" />
            <AlertDescription>
              Preview: payments are not connected yet. Plan changes apply instantly and nothing is charged.
            </AlertDescription>
          </Alert>

          <Card>
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2 font-serif text-xl">
                  {plan.name} plan
                  {billing.cancelAtPeriodEnd && <Badge variant="secondary">Ends at period close</Badge>}
                  {billing.source === "admin" && <Badge variant="secondary">Set by support</Badge>}
                </CardTitle>
                <CardDescription>
                  {price === null
                    ? "Custom pricing"
                    : price === 0
                      ? "Free forever"
                      : `${formatPrice(price)} per month, billed ${billing.interval}`}
                </CardDescription>
              </div>
              {isOwner && billing.plan !== "free" && (
                <Button
                  variant="ghost"
                  className="cursor-pointer"
                  onClick={() => (billing.cancelAtPeriodEnd ? void handleCancel(false) : setConfirmCancel(true))}
                >
                  {billing.cancelAtPeriodEnd ? "Keep my plan" : "Cancel plan"}
                </Button>
              )}
            </CardHeader>
            <CardContent className="grid gap-5 sm:grid-cols-2">
              {METER_KEYS.map((key) => (
                <UsageMeter key={key} limitKey={key} used={billing.usage[key]} limit={plan.limits[key]} />
              ))}
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Payment method</CardTitle>
                <CardDescription>Cards are added once payments are connected.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-3 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  <CreditCard className="size-5" />
                  No payment method on file
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Invoices</CardTitle>
                <CardDescription>Receipts for each billing period.</CardDescription>
              </CardHeader>
              <CardContent>
                <Empty className="border border-dashed p-4">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Receipt />
                    </EmptyMedia>
                    <EmptyTitle className="text-sm">No invoices yet</EmptyTitle>
                    <EmptyDescription>Invoices appear here after your first paid period.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </CardContent>
            </Card>
          </div>

          <CustomerBillingAddons workspaceId={wsId} isOwner={isOwner} />

          <section className="space-y-4">
            <h2 className="font-serif text-xl font-semibold">Change plan</h2>
            {isOwner ? (
              <PricingGrid
                currentPlan={billing.plan}
                defaultInterval={billing.interval}
                ctaLabel={(id) => (id === billing.plan ? "Current plan" : id === "enterprise" ? "Contact sales" : "Select")}
                ctaDisabled={(id) => id === billing.plan}
                onSelect={(next, interval) => (next === "enterprise" ? setEnterprise(true) : setCheckout({ plan: next, interval }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Only the workspace owner can change the plan.</p>
            )}
          </section>
        </div>
      </div>

      <CheckoutDialog
        workspaceId={wsId}
        plan={checkout?.plan ?? null}
        interval={checkout?.interval ?? "monthly"}
        onOpenChange={(open) => !open && setCheckout(null)}
      />
      <EnterpriseDialog open={enterprise} onOpenChange={setEnterprise} />
      <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel your {plan.name} plan?</AlertDialogTitle>
            <AlertDialogDescription>
              You keep every feature until the end of the current period, then the workspace moves to Free. You can undo this any time before then.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep plan</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleCancel(true)}>Cancel plan</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
