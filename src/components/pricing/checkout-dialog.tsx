import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Lock } from "lucide-react";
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
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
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
 * Preview checkout. The card fields are placeholders: nothing is read, stored or charged.
 * A payment provider replaces the submit handler later.
 */
export default function CheckoutDialog({ workspaceId, plan, interval, onOpenChange }: Props) {
  const changePlan = useMutation(api.billing.changePlan);
  const [submitting, setSubmitting] = useState(false);
  const def = plan ? PLANS[plan] : null;
  const price = def ? priceFor(def, interval) : null;
  const isFree = price === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan) return;
    setSubmitting(true);
    try {
      await changePlan({ workspaceId, plan, interval });
      toast.success(`You are now on the ${PLANS[plan].name} plan`);
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not change plan"));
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
            <Alert>
              <Lock className="size-4" />
              <AlertDescription>
                Preview mode. Payments are not connected yet, so nothing is charged and card details are not collected.
              </AlertDescription>
            </Alert>
            {!isFree && (
              <div className="space-y-3 opacity-60">
                <div className="space-y-2">
                  <Label htmlFor="co-card">Card number</Label>
                  <Input id="co-card" disabled placeholder="4242 4242 4242 4242" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="co-exp">Expiry</Label>
                    <Input id="co-exp" disabled placeholder="MM / YY" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="co-cvc">CVC</Label>
                    <Input id="co-cvc" disabled placeholder="123" />
                  </div>
                </div>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting && <Spinner />}
                {isFree ? "Switch plan" : "Confirm (no charge in preview)"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
