import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { toast } from "sonner";
import { Building2, CreditCard } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { formatPrice } from "@/lib/format.ts";
import { PLANS, priceFor, type BillingInterval, type PlanId } from "@/convex/lib/plans.ts";

type Props = {
  workspaceId: Id<"workspaces">;
  plan: PlanId | null;
  interval: BillingInterval;
  onOpenChange: (open: boolean) => void;
};

/**
 * Plan checkout dialog:
 * - Switching to Free uses `billing.changePlan` (with downgrade limit checks).
 * - Paid plan upgrades create a verified SaaS order (Manual Bank Transfer or Payment Gateway).
 */
export default function CheckoutDialog({ workspaceId, plan, interval, onOpenChange }: Props) {
  const changePlan = useMutation(api.billing.changePlan);
  const createOrder = useMutation(api.saas.orders.createOrder);
  const startOnlineCheckout = useAction(api.saas.gateway.startOnlineCheckout);

  const [paymentMethod, setPaymentMethod] = useState<"manual_transfer" | "gateway">(
    "manual_transfer",
  );
  const [submitting, setSubmitting] = useState(false);
  const def = plan ? PLANS[plan] : null;
  const price = def ? priceFor(def, interval) : null;
  const isFree = price === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan) return;
    setSubmitting(true);
    try {
      if (isFree) {
        await changePlan({ workspaceId, plan, interval });
        toast.success(`You are now on the ${PLANS[plan].name} plan`);
        onOpenChange(false);
        return;
      }

      if (paymentMethod === "gateway") {
        const res = await startOnlineCheckout({
          workspaceId,
          kind: "plan",
          planSlug: plan,
          interval,
          returnUrl: window.location.href,
        });
        if (res.mode === "redirect" && res.checkoutUrl) {
          window.location.href = res.checkoutUrl;
          return;
        }
        toast.info(
          "Order created. Complete payment in Orders & Transfer Approvals above.",
        );
        onOpenChange(false);
        return;
      }

      await createOrder({
        workspaceId,
        kind: "plan",
        planSlug: plan,
        interval,
        paymentMethod: "manual_transfer",
      });
      toast.success(
        "Upgrade order created! Upload your bank transfer proof in Orders & Transfer Approvals above to activate.",
      );
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not start plan upgrade"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={plan !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        {def && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="font-serif">
                {isFree ? "Switch to Free" : `Upgrade to ${def.name}`}
              </DialogTitle>
              <DialogDescription>
                {price === null
                  ? ""
                  : isFree
                    ? "Your limits drop to the Free plan right away."
                    : `${formatPrice(price)} per month, billed ${interval}.`}
              </DialogDescription>
            </DialogHeader>
            {!isFree && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={paymentMethod === "manual_transfer" ? "default" : "outline"}
                    className="h-auto cursor-pointer flex-col items-start gap-1 p-3 text-left"
                    onClick={() => setPaymentMethod("manual_transfer")}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <Building2 className="size-3.5" />
                      Bank Transfer
                    </span>
                    <span className="text-[11px] font-normal opacity-80">
                      Upload transfer proof for verification
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant={paymentMethod === "gateway" ? "default" : "outline"}
                    className="h-auto cursor-pointer flex-col items-start gap-1 p-3 text-left"
                    onClick={() => setPaymentMethod("gateway")}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <CreditCard className="size-3.5" />
                      Online Payment
                    </span>
                    <span className="text-[11px] font-normal opacity-80">
                      Card, QRIS, or e-wallet via gateway
                    </span>
                  </Button>
                </div>
                <Alert>
                  <AlertDescription className="text-xs">
                    {paymentMethod === "manual_transfer"
                      ? "Creates a pending order so you can upload your bank transfer receipt below. An admin will verify and activate your plan."
                      : "Redirects to the configured payment gateway (Stripe / Midtrans) to complete checkout."}
                  </AlertDescription>
                </Alert>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="cursor-pointer">
                {submitting && <Spinner />}
                {isFree
                  ? "Switch to Free"
                  : paymentMethod === "gateway"
                    ? "Continue to Payment"
                    : "Create Transfer Order"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
