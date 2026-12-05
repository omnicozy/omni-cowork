import { useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { CheckCircle2, Clock, Coins, CreditCard, FlaskConical, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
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
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

function formatMoney(cents: number, symbol = "$"): string {
  return `${symbol}${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export default function CustomerBillingAddons({
  workspaceId,
  isOwner,
}: {
  workspaceId: Id<"workspaces">;
  isOwner: boolean;
}) {
  const overview = useQuery(api.saas.orders.getCustomerOverview, { workspaceId });
  const createOrder = useMutation(api.saas.orders.createOrder);
  const generateProofUploadUrl = useMutation(api.saas.orders.generateProofUploadUrl);
  const submitTransferProof = useMutation(api.saas.orders.submitTransferProof);
  const startOnlineCheckout = useAction(api.saas.gateway.startOnlineCheckout);
  const completeSandboxOrder = useMutation(api.saas.orders.completeSandboxOrder);

  const [activeOrderId, setActiveOrderId] = useState<Id<"saasOrders"> | null>(null);
  const [proofNote, setProofNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [startingCheckoutId, setStartingCheckoutId] = useState<string | null>(null);
  const [sandboxCheckout, setSandboxCheckout] = useState<{
    orderId: Id<"saasOrders">;
    amountCents: number;
    currency: string;
    description: string;
  } | null>(null);
  const [sandboxMethod, setSandboxMethod] = useState<"Card (•••• 4242)" | "QRIS" | "Virtual Account">("Card (•••• 4242)");
  const [completingSandbox, setCompletingSandbox] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (overview === undefined) {
    return <Skeleton className="h-44 w-full rounded-xl" />;
  }

  const { wallet, creditPacks, orders, ledger, settings, gatewayMode } = overview;
  const symbol = settings.currencySymbol;
  const activeOrder = orders.find((o) => o._id === activeOrderId) ?? null;

  const handlePayOnline = async (packId: string) => {
    if (packId.startsWith("seed-pack-")) {
      toast.info("Platform admin has not seeded live credit packs yet. Visit /admin to initialize.");
      return;
    }
    setStartingCheckoutId(packId);
    try {
      const result = await startOnlineCheckout({
        workspaceId,
        kind: "credit_pack",
        creditPackId: packId as Id<"saasCreditPacks">,
        returnUrl: window.location.href,
      });
      if (result.mode === "redirect") {
        window.location.href = result.checkoutUrl;
        return;
      }
      setSandboxCheckout({
        orderId: result.orderId,
        amountCents: result.amountCents,
        currency: result.currency,
        description: result.description,
      });
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not start online checkout"));
    } finally {
      setStartingCheckoutId(null);
    }
  };

  const handleCompleteSandbox = async (outcome: "approved" | "rejected") => {
    if (!sandboxCheckout) return;
    setCompletingSandbox(true);
    try {
      await completeSandboxOrder({
        orderId: sandboxCheckout.orderId,
        outcome,
        simulatedMethod: sandboxMethod,
      });
      if (outcome === "approved") {
        toast.success("Payment succeeded! Credits added to your wallet.");
      } else {
        toast.info("Simulated payment failed — order marked rejected.");
      }
      setSandboxCheckout(null);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not complete simulated checkout"));
    } finally {
      setCompletingSandbox(false);
    }
  };

  const handleBuyPack = async (packId: string) => {
    if (packId.startsWith("seed-pack-")) {
      toast.info("Platform admin has not seeded live credit packs yet. Visit /admin to initialize.");
      return;
    }
    try {
      const orderId = await createOrder({
        workspaceId,
        kind: "credit_pack",
        creditPackId: packId as Id<"saasCreditPacks">,
        paymentMethod: "manual_transfer",
      });
      setActiveOrderId(orderId);
      setProofNote("");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not create top-up order"));
    }
  };

  const handleUploadProof = async (file: File) => {
    if (!activeOrder) return;
    setUploading(true);
    try {
      const uploadUrl = await generateProofUploadUrl({ workspaceId });
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!res.ok) throw new Error("Upload failed");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await submitTransferProof({
        orderId: activeOrder._id,
        proofStorageId: storageId,
        proofNote: proofNote.trim() || undefined,
      });
      toast.success("Transfer proof submitted! Awaiting admin approval.");
      setActiveOrderId(null);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not upload transfer proof"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Coins className="size-4 text-primary" /> Universal AI Credit Wallet
            </CardTitle>
            <CardDescription>
              Shared across your Business for AI replies, research, and agent runs.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-3xl font-bold tabular-nums">
                {wallet.balance.toLocaleString()}
              </span>
              <span className="text-xs text-muted-foreground">
                Monthly allowance: {wallet.monthlyAllowance.toLocaleString()}
              </span>
            </div>
            {ledger.length > 0 && (
              <div className="space-y-1 border-t pt-2.5 text-xs">
                <p className="font-medium text-muted-foreground">Recent credit activity</p>
                {ledger.slice(0, 4).map((entry) => (
                  <div key={entry._id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-foreground">{entry.description}</span>
                    <span
                      className={
                        entry.delta >= 0
                          ? "shrink-0 font-medium text-emerald-500"
                          : "shrink-0 text-muted-foreground"
                      }
                    >
                      {entry.delta >= 0 ? `+${entry.delta.toLocaleString()}` : entry.delta.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Top-Up AI Credits</CardTitle>
              {gatewayMode !== "none" && (
                <Badge variant="outline" className="gap-1 text-[10px]">
                  <CreditCard className="size-3 text-primary" />
                  {gatewayMode === "sandbox"
                    ? "Sandbox Simulator Active"
                    : gatewayMode === "stripe"
                      ? "Stripe Ready"
                      : "Midtrans Ready"}
                </Badge>
              )}
            </div>
            <CardDescription>
              {gatewayMode !== "none"
                ? "Pay instantly online or via manual bank transfer."
                : "Add extra credits anytime via manual bank transfer."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {creditPacks.map((pack) => (
              <div
                key={pack._id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-semibold">{pack.name}</p>
                  <p className="text-muted-foreground">
                    +{pack.credits.toLocaleString()} credits · {formatMoney(pack.priceCents, symbol)}
                  </p>
                </div>
                {isOwner && (
                  <div className="flex items-center gap-1.5">
                    {gatewayMode !== "none" && (
                      <Button
                        size="sm"
                        className="h-7 cursor-pointer gap-1 text-xs"
                        disabled={startingCheckoutId === String(pack._id)}
                        onClick={() => void handlePayOnline(String(pack._id))}
                      >
                        <CreditCard className="size-3" />
                        {startingCheckoutId === String(pack._id) ? "Opening..." : "Pay Online"}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 cursor-pointer text-xs"
                      onClick={() => void handleBuyPack(String(pack._id))}
                    >
                      {gatewayMode !== "none" ? "Bank Transfer" : "Buy Pack"}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {orders.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Orders &amp; Transfer Approvals</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {orders.slice(0, 6).map((o) => (
              <div key={o._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5">
                <div className="space-y-0.5">
                  <p className="font-medium">
                    {o.kind === "plan"
                      ? `Plan Upgrade: ${o.planSlug} (${o.interval})`
                      : `Credit Top-Up: +${o.creditsAmount?.toLocaleString()} credits`}
                  </p>
                  <p className="text-muted-foreground">
                    {formatMoney(o.amountCents, symbol)} · {new Date(o.createdAt).toLocaleDateString()}
                    {o.reviewNote ? ` · ${o.reviewNote}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {o.status === "awaiting_payment" && isOwner && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 cursor-pointer gap-1 text-xs"
                      onClick={() => setActiveOrderId(o._id)}
                    >
                      <Upload className="size-3" /> Upload Proof
                    </Button>
                  )}
                  <Badge
                    variant={
                      o.status === "approved"
                        ? "secondary"
                        : o.status === "rejected"
                          ? "destructive"
                          : "outline"
                    }
                    className="gap-1 text-[10px] capitalize"
                  >
                    {o.status === "approved" ? (
                      <CheckCircle2 className="size-3 text-emerald-500" />
                    ) : o.status === "rejected" ? (
                      <XCircle className="size-3" />
                    ) : (
                      <Clock className="size-3" />
                    )}
                    {o.status.replace("_", " ")}
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {activeOrder && (
        <Dialog open onOpenChange={(o) => !o && setActiveOrderId(null)}>
          <DialogContent className="max-w-md bg-background">
            <DialogHeader>
              <DialogTitle>Upload Bank Transfer Proof</DialogTitle>
              <DialogDescription>
                Transfer {formatMoney(activeOrder.amountCents, symbol)} and attach your receipt below.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 text-xs">
              {settings.bankAccounts.length > 0 ? (
                <div className="space-y-1.5 rounded-lg border bg-muted/30 p-3">
                  <p className="font-semibold">Bank Transfer Destination</p>
                  {settings.bankAccounts.map((b, i) => (
                    <p key={i} className="text-muted-foreground">
                      <strong className="text-foreground">{b.bankName}</strong> · {b.accountNumber} ({b.accountHolder})
                    </p>
                  ))}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed p-3 text-muted-foreground">
                  Bank account details are being finalized. You can still upload your transfer receipt here to submit your order, or contact support for transfer instructions.
                </p>
              )}

              <div className="space-y-1">
                <Label>Reference / Sender Note (optional)</Label>
                <Input
                  placeholder="e.g. Bank transfer ref #12345"
                  value={proofNote}
                  onChange={(e) => setProofNote(e.target.value)}
                />
              </div>

              <input
                ref={fileRef}
                type="file"
                accept="image/*,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadProof(file);
                  e.target.value = "";
                }}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setActiveOrderId(null)} disabled={uploading}>
                Cancel
              </Button>
              <Button
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="cursor-pointer gap-1.5"
              >
                <Upload className="size-3.5" />
                {uploading ? "Uploading..." : "Select Receipt & Submit"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {sandboxCheckout && (
        <Dialog open onOpenChange={(o) => !o && !completingSandbox && setSandboxCheckout(null)}>
          <DialogContent className="max-w-md bg-background">
            <DialogHeader>
              <div className="flex items-center gap-2">
                <FlaskConical className="size-4 text-primary" />
                <DialogTitle>Test Checkout Simulator</DialogTitle>
              </div>
              <DialogDescription>
                Sandbox mode is active (no real money is charged). Choose a simulated outcome below.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 text-xs">
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-muted-foreground">Order Summary</p>
                <div className="mt-1 flex items-center justify-between font-semibold text-foreground">
                  <span>{sandboxCheckout.description}</span>
                  <span>{formatMoney(sandboxCheckout.amountCents, symbol)}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Simulated Payment Method</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(["Card (•••• 4242)", "QRIS", "Virtual Account"] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setSandboxMethod(method)}
                      className={`cursor-pointer rounded-md border px-2 py-2 text-center text-[11px] font-medium transition-colors ${
                        sandboxMethod === method
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border text-muted-foreground hover:bg-muted/50"
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                variant="outline"
                disabled={completingSandbox}
                onClick={() => void handleCompleteSandbox("rejected")}
                className="cursor-pointer"
              >
                Simulate Failed
              </Button>
              <Button
                disabled={completingSandbox}
                onClick={() => void handleCompleteSandbox("approved")}
                className="cursor-pointer gap-1.5"
              >
                <CheckCircle2 className="size-3.5" />
                {completingSandbox ? "Processing..." : "Simulate Payment Success"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
