import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Building2,
  Check,
  Coins,
  CreditCard,
  Eye,
  KeyRound,
  LayoutDashboard,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

function formatMoney(cents: number | null, symbol = "$"): string {
  if (cents === null) return "Custom";
  return `${symbol}${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export default function SaasAdminPortal() {
  const access = useQuery(api.saas.admin.getAdminAccess, {});
  const claimAdmin = useMutation(api.saas.admin.claimInitialAdmin);
  const ensureSeeded = useMutation(api.saas.admin.ensureCatalogSeeded);
  const [claiming, setClaiming] = useState(false);

  useEffect(() => {
    if (access?.isAdmin) {
      void ensureSeeded({}).catch(() => {});
    }
  }, [access?.isAdmin, ensureSeeded]);

  if (access === undefined) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  if (!access.signedIn) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <ShieldCheck className="size-10 text-primary" />
        <h1 className="font-serif text-2xl font-semibold">Platform Super Admin</h1>
        <p className="text-sm text-muted-foreground">
          Please sign in first to access the SaaS Admin Command Center.
        </p>
        <Button asChild>
          <Link to="/">Go to Sign In</Link>
        </Button>
      </div>
    );
  }

  if (!access.isAdmin) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <ShieldCheck className="size-10 text-primary" />
        <h1 className="font-serif text-2xl font-semibold">Platform Super Admin</h1>
        {access.canClaimInitialAdmin ? (
          <>
            <p className="text-sm text-muted-foreground">
              No Platform Super Admin has been set up yet. Claim admin ownership for{" "}
              <span className="font-medium text-foreground">{access.email}</span> to manage plans,
              businesses, and billing approvals.
            </p>
            <Button
              disabled={claiming}
              onClick={async () => {
                setClaiming(true);
                try {
                  await claimAdmin({});
                  toast.success("Platform Super Admin activated!");
                } catch (err) {
                  toast.error(getErrorMessage(err, "Could not claim admin access"));
                } finally {
                  setClaiming(false);
                }
              }}
              className="cursor-pointer"
            >
              {claiming ? "Activating..." : "Claim Platform Super Admin"}
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Your account ({access.email ?? "unknown"}) does not have Platform Super Admin access.
            </p>
            <Button asChild variant="outline">
              <Link to="/">Back to App Panel</Link>
            </Button>
          </>
        )}
      </div>
    );
  }

  return <AuthenticatedAdminShell />;
}

function AuthenticatedAdminShell() {
  const dashboard = useQuery(api.saas.admin.getDashboard, {});
  const symbol = dashboard?.settings.currencySymbol ?? "$";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <ShieldCheck className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold leading-tight">
                {dashboard?.settings.brandName ?? "GrowthAgents"} Admin
              </p>
              <p className="text-[11px] text-muted-foreground">Lean AI-SaaS Core</p>
            </div>
          </div>
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link to="/">
              <ArrowUpRight className="size-3.5" /> App Panel
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <Tabs defaultValue="overview" className="space-y-6">
          <TabsList className="flex flex-wrap">
            <TabsTrigger value="overview" className="cursor-pointer gap-1.5 text-xs">
              <LayoutDashboard className="size-3.5" /> Overview
            </TabsTrigger>
            <TabsTrigger value="plans" className="cursor-pointer gap-1.5 text-xs">
              <Sparkles className="size-3.5" /> Plans &amp; Credits
            </TabsTrigger>
            <TabsTrigger value="businesses" className="cursor-pointer gap-1.5 text-xs">
              <Building2 className="size-3.5" /> Businesses
            </TabsTrigger>
            <TabsTrigger value="orders" className="cursor-pointer gap-1.5 text-xs">
              <Receipt className="size-3.5" /> Orders
              {(dashboard?.kpis.pendingApprovals ?? 0) > 0 && (
                <Badge variant="destructive" className="ml-1 h-4 px-1 text-[10px]">
                  {dashboard?.kpis.pendingApprovals}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="settings" className="cursor-pointer gap-1.5 text-xs">
              <Settings className="size-3.5" /> Platform Config
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            <OverviewTab dashboard={dashboard} symbol={symbol} />
          </TabsContent>
          <TabsContent value="plans">
            <PlansAndPacksTab symbol={symbol} />
          </TabsContent>
          <TabsContent value="businesses">
            <BusinessesTab />
          </TabsContent>
          <TabsContent value="orders">
            <OrdersTab symbol={symbol} />
          </TabsContent>
          <TabsContent value="settings">
            <PlatformSettingsTab />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

function OverviewTab({
  dashboard,
  symbol,
}: {
  dashboard: ReturnType<typeof useQuery<typeof api.saas.admin.getDashboard>>;
  symbol: string;
}) {
  const reviewOrder = useMutation(api.saas.admin.reviewOrder);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!dashboard) return <Skeleton className="h-64 w-full rounded-xl" />;

  const { kpis, pendingOrders, expiringSoon, recentAuditLogs } = dashboard;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Monthly Recurring Revenue</CardDescription>
            <CardTitle className="text-2xl">{formatMoney(kpis.mrrCents, symbol)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            ARR: {formatMoney(kpis.arrCents, symbol)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Businesses</CardDescription>
            <CardTitle className="text-2xl">{kpis.totalBusinesses}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {kpis.activePaidBusinesses} paid · {kpis.trialingBusinesses} trialing
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Needs Attention</CardDescription>
            <CardTitle className="text-2xl">{kpis.pendingApprovals}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Pending bank transfer approvals
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Universal AI Credits</CardDescription>
            <CardTitle className="text-2xl">{kpis.totalCreditsBalance.toLocaleString()}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {kpis.totalCreditsSpent.toLocaleString()} spent lifetime
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pending Transfer Approvals</CardTitle>
            <CardDescription>Verify customer transfer proofs to activate plans or credits.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {pendingOrders.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No pending approvals right now.
              </p>
            ) : (
              pendingOrders.map((order) => (
                <div
                  key={order._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-semibold">
                      {order.workspaceName} ·{" "}
                      {order.kind === "plan"
                        ? `${order.planSlug} (${order.interval})`
                        : `+${order.creditsAmount?.toLocaleString()} credits`}
                    </p>
                    <p className="text-muted-foreground">
                      {formatMoney(order.amountCents, symbol)}
                      {order.proofNote ? ` · "${order.proofNote}"` : ""}
                    </p>
                    {order.proofUrl && (
                      <a
                        href={order.proofUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        <Eye className="size-3" /> View Receipt
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      disabled={busyId === order._id}
                      onClick={async () => {
                        setBusyId(order._id);
                        try {
                          await reviewOrder({ orderId: order._id, decision: "approved" });
                          toast.success("Order approved & activated");
                        } catch (err) {
                          toast.error(getErrorMessage(err, "Could not approve order"));
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="h-7 cursor-pointer gap-1 text-xs"
                    >
                      <Check className="size-3" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === order._id}
                      onClick={async () => {
                        setBusyId(order._id);
                        try {
                          await reviewOrder({
                            orderId: order._id,
                            decision: "rejected",
                            reviewNote: "Could not verify transfer",
                          });
                          toast.success("Order rejected");
                        } catch (err) {
                          toast.error(getErrorMessage(err, "Could not reject order"));
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="h-7 cursor-pointer gap-1 text-xs text-destructive"
                    >
                      <X className="size-3" /> Reject
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Expiring Soon &amp; Audit Trail</CardTitle>
            <CardDescription>Subscriptions ending within 7 days and recent admin actions.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {expiringSoon.length > 0 && (
              <div className="space-y-2">
                <p className="font-semibold text-amber-500">Expiring within 7 days</p>
                {expiringSoon.map((item) => (
                  <div key={item.workspaceId} className="flex items-center justify-between rounded border p-2">
                    <span>
                      {item.workspaceName} ({item.planSlug})
                    </span>
                    <span className="text-muted-foreground">
                      {new Date(item.endsAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <p className="font-semibold">Recent Admin Activity</p>
              {recentAuditLogs.length === 0 ? (
                <p className="text-muted-foreground">No admin actions recorded yet.</p>
              ) : (
                recentAuditLogs.slice(0, 6).map((log) => (
                  <div key={log._id} className="flex items-start justify-between gap-2 border-b pb-2 last:border-0">
                    <span className="text-foreground">{log.summary}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {new Date(log.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function PlansAndPacksTab({ symbol }: { symbol: string }) {
  const catalog = useQuery(api.saas.admin.listCatalog, {});
  const upsertPlan = useMutation(api.saas.admin.upsertPlan);
  const deletePlan = useMutation(api.saas.admin.deletePlan);
  const upsertPack = useMutation(api.saas.admin.upsertCreditPack);
  const deletePack = useMutation(api.saas.admin.deleteCreditPack);

  const [editingPlan, setEditingPlan] = useState<{
    planId?: Id<"saasPlans">;
    slug: string;
    name: string;
    tagline: string;
    monthlyDollars: string;
    yearlyDollars: string;
    trialDays: string;
    includedCredits: string;
    agentsLimit: string;
    membersLimit: string;
    docsLimit: string;
    storageMb: string;
    isActive: boolean;
    isPublic: boolean;
  } | null>(null);

  const [editingPack, setEditingPack] = useState<{
    packId?: Id<"saasCreditPacks">;
    name: string;
    credits: string;
    priceDollars: string;
    isActive: boolean;
    isPublic: boolean;
  } | null>(null);

  if (!catalog) return <Skeleton className="h-64 w-full rounded-xl" />;

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">Subscription Plans</h2>
            <p className="text-xs text-muted-foreground">
              Manage pricing, trial days, resource caps, and monthly included AI credits.
            </p>
          </div>
          <Button
            size="sm"
            className="cursor-pointer gap-1"
            onClick={() =>
              setEditingPlan({
                slug: "",
                name: "",
                tagline: "",
                monthlyDollars: "49",
                yearlyDollars: "39",
                trialDays: "14",
                includedCredits: "5000",
                agentsLimit: "25",
                membersLimit: "10",
                docsLimit: "50",
                storageMb: "10240",
                isActive: true,
                isPublic: true,
              })
            }
          >
            <Plus className="size-3.5" /> Add Plan
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {catalog.plans.map((p) => (
            <Card key={p._id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{p.name}</CardTitle>
                  <Badge variant={p.isActive ? "secondary" : "outline"} className="text-[10px]">
                    {p.isActive ? "Active" : "Hidden"}
                  </Badge>
                </div>
                <CardDescription className="text-xs">{p.tagline}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <p className="text-xl font-bold">
                  {formatMoney(p.monthlyCents, symbol)}
                  {p.monthlyCents !== null && (
                    <span className="text-xs font-normal text-muted-foreground">/mo</span>
                  )}
                </p>
                <div className="space-y-1 text-muted-foreground">
                  <p>{p.includedCredits.toLocaleString()} AI credits / mo</p>
                  <p>Trial: {p.trialDays} days</p>
                  <p>
                    Caps: {p.limits.agents ?? "∞"} agents · {p.limits.members ?? "∞"} seats
                  </p>
                </div>
                <div className="flex items-center justify-between border-t pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 cursor-pointer text-xs"
                    onClick={() =>
                      setEditingPlan({
                        planId: p._id,
                        slug: p.slug,
                        name: p.name,
                        tagline: p.tagline,
                        monthlyDollars: p.monthlyCents === null ? "" : String(p.monthlyCents / 100),
                        yearlyDollars: p.yearlyMonthlyCents === null ? "" : String(p.yearlyMonthlyCents / 100),
                        trialDays: String(p.trialDays),
                        includedCredits: String(p.includedCredits),
                        agentsLimit: p.limits.agents === null ? "" : String(p.limits.agents),
                        membersLimit: p.limits.members === null ? "" : String(p.limits.members),
                        docsLimit: p.limits.knowledgeDocs === null ? "" : String(p.limits.knowledgeDocs),
                        storageMb: p.limits.storageMb === null ? "" : String(p.limits.storageMb),
                        isActive: p.isActive,
                        isPublic: p.isPublic,
                      })
                    }
                  >
                    Edit
                  </Button>
                  {p.slug !== "free" && (
                    <ConfirmDeleteButton
                      itemName={p.name}
                      itemType="subscription plan"
                      onConfirm={() => deletePlan({ planId: p._id })}
                    />
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">Universal Credit Top-Up Packs</h2>
            <p className="text-xs text-muted-foreground">
              One-time AI credit bundles customers can purchase anytime.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="cursor-pointer gap-1"
            onClick={() =>
              setEditingPack({
                name: "",
                credits: "2500",
                priceDollars: "19",
                isActive: true,
                isPublic: true,
              })
            }
          >
            <Plus className="size-3.5" /> Add Credit Pack
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {catalog.creditPacks.map((pack) => (
            <Card key={pack._id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-1.5 text-sm">
                    <Coins className="size-4 text-primary" /> {pack.name}
                  </CardTitle>
                  <ConfirmDeleteButton
                    itemName={pack.name}
                    itemType="credit pack"
                    onConfirm={() => deletePack({ packId: pack._id })}
                  />
                </div>
              </CardHeader>
              <CardContent className="flex items-center justify-between text-xs">
                <div>
                  <p className="text-base font-bold">+{pack.credits.toLocaleString()} credits</p>
                  <p className="text-muted-foreground">{formatMoney(pack.priceCents, symbol)}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 cursor-pointer"
                  onClick={() =>
                    setEditingPack({
                      packId: pack._id,
                      name: pack.name,
                      credits: String(pack.credits),
                      priceDollars: String(pack.priceCents / 100),
                      isActive: pack.isActive,
                      isPublic: pack.isPublic,
                    })
                  }
                >
                  Edit
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {editingPlan && (
        <Dialog open onOpenChange={(o) => !o && setEditingPlan(null)}>
          <DialogContent className="max-w-lg bg-background">
            <DialogHeader>
              <DialogTitle>{editingPlan.planId ? "Edit Plan" : "Add Plan"}</DialogTitle>
              <DialogDescription>Configure pricing, trial period, and monthly credits.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Slug</Label>
                <Input
                  value={editingPlan.slug}
                  disabled={Boolean(editingPlan.planId)}
                  onChange={(e) => setEditingPlan({ ...editingPlan, slug: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Name</Label>
                <Input
                  value={editingPlan.name}
                  onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Tagline</Label>
                <Input
                  value={editingPlan.tagline}
                  onChange={(e) => setEditingPlan({ ...editingPlan, tagline: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Monthly Price ({symbol})</Label>
                <Input
                  placeholder="Blank = Custom"
                  value={editingPlan.monthlyDollars}
                  onChange={(e) => setEditingPlan({ ...editingPlan, monthlyDollars: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Yearly/mo Price ({symbol})</Label>
                <Input
                  placeholder="Blank = Custom"
                  value={editingPlan.yearlyDollars}
                  onChange={(e) => setEditingPlan({ ...editingPlan, yearlyDollars: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Monthly AI Credits</Label>
                <Input
                  type="number"
                  value={editingPlan.includedCredits}
                  onChange={(e) => setEditingPlan({ ...editingPlan, includedCredits: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Trial Days</Label>
                <Input
                  type="number"
                  value={editingPlan.trialDays}
                  onChange={(e) => setEditingPlan({ ...editingPlan, trialDays: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Max Agents (blank = ∞)</Label>
                <Input
                  value={editingPlan.agentsLimit}
                  onChange={(e) => setEditingPlan({ ...editingPlan, agentsLimit: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Max Seats (blank = ∞)</Label>
                <Input
                  value={editingPlan.membersLimit}
                  onChange={(e) => setEditingPlan({ ...editingPlan, membersLimit: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditingPlan(null)}>
                Cancel
              </Button>
              <Button
                className="cursor-pointer"
                onClick={async () => {
                  try {
                    const toOptNum = (v: string) => (v.trim() === "" ? null : Number(v));
                    const monthly = toOptNum(editingPlan.monthlyDollars);
                    const yearly = toOptNum(editingPlan.yearlyDollars);
                    await upsertPlan({
                      planId: editingPlan.planId,
                      slug: editingPlan.slug,
                      name: editingPlan.name,
                      tagline: editingPlan.tagline,
                      monthlyCents: monthly === null ? null : Math.round(monthly * 100),
                      yearlyMonthlyCents: yearly === null ? null : Math.round(yearly * 100),
                      trialDays: Number(editingPlan.trialDays || 0),
                      includedCredits: Number(editingPlan.includedCredits || 0),
                      limits: {
                        agents: toOptNum(editingPlan.agentsLimit),
                        members: toOptNum(editingPlan.membersLimit),
                        messagesPerMonth: null,
                        knowledgeDocs: toOptNum(editingPlan.docsLimit),
                        storageMb: toOptNum(editingPlan.storageMb),
                      },
                      features: [],
                      isActive: editingPlan.isActive,
                      isPublic: editingPlan.isPublic,
                      sortOrder: catalog.plans.length + 1,
                    });
                    toast.success("Plan saved");
                    setEditingPlan(null);
                  } catch (err) {
                    toast.error(getErrorMessage(err, "Could not save plan"));
                  }
                }}
              >
                Save Plan
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {editingPack && (
        <Dialog open onOpenChange={(o) => !o && setEditingPack(null)}>
          <DialogContent className="max-w-sm bg-background">
            <DialogHeader>
              <DialogTitle>{editingPack.packId ? "Edit Credit Pack" : "Add Credit Pack"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <Label>Name</Label>
                <Input
                  value={editingPack.name}
                  onChange={(e) => setEditingPack({ ...editingPack, name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Credits</Label>
                <Input
                  type="number"
                  value={editingPack.credits}
                  onChange={(e) => setEditingPack({ ...editingPack, credits: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Price ({symbol})</Label>
                <Input
                  type="number"
                  value={editingPack.priceDollars}
                  onChange={(e) => setEditingPack({ ...editingPack, priceDollars: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditingPack(null)}>
                Cancel
              </Button>
              <Button
                className="cursor-pointer"
                onClick={async () => {
                  try {
                    await upsertPack({
                      packId: editingPack.packId,
                      name: editingPack.name,
                      credits: Number(editingPack.credits || 0),
                      priceCents: Math.round(Number(editingPack.priceDollars || 0) * 100),
                      isActive: editingPack.isActive,
                      isPublic: editingPack.isPublic,
                      sortOrder: catalog.creditPacks.length + 1,
                    });
                    toast.success("Credit pack saved");
                    setEditingPack(null);
                  } catch (err) {
                    toast.error(getErrorMessage(err, "Could not save credit pack"));
                  }
                }}
              >
                Save Pack
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function BusinessesTab() {
  const navigate = useNavigate();
  const businesses = useQuery(api.saas.admin.listBusinesses, {});
  const catalog = useQuery(api.saas.admin.listCatalog, {});
  const overrideSub = useMutation(api.saas.admin.overrideBusinessSubscription);
  const adjustCredits = useMutation(api.saas.admin.adjustBusinessCredits);
  const startSupportView = useMutation(api.saas.admin.startSupportView);

  const [search, setSearch] = useState("");
  const [manageTarget, setManageTarget] = useState<{
    workspaceId: Id<"workspaces">;
    name: string;
    planSlug: string;
    status: "trialing" | "active" | "past_due" | "expired" | "canceled";
    creditDelta: string;
    creditNote: string;
  } | null>(null);

  if (!businesses) return <Skeleton className="h-64 w-full rounded-xl" />;

  const filtered = businesses.filter(
    (b) =>
      b.name.toLowerCase().includes(search.toLowerCase()) ||
      b.ownerEmail.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input
          placeholder="Search businesses or owner email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-8 max-w-xs text-xs"
        />
        <span className="text-xs text-muted-foreground">{filtered.length} businesses</span>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {filtered.map((b) => (
          <Card key={b.workspaceId}>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold">{b.name}</p>
                  <Badge variant="secondary" className="text-[10px] uppercase">
                    {b.planSlug}
                  </Badge>
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {b.status}
                  </Badge>
                </div>
                <p className="text-muted-foreground">
                  Owner: {b.ownerName} ({b.ownerEmail || "no email"})
                </p>
                <p className="text-muted-foreground">
                  Credits: <strong className="text-foreground">{b.creditBalance.toLocaleString()}</strong> ·{" "}
                  {b.memberCount} seats · {b.agentCount} agents
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 cursor-pointer text-xs"
                  onClick={() =>
                    setManageTarget({
                      workspaceId: b.workspaceId,
                      name: b.name,
                      planSlug: b.planSlug,
                      status: b.status as "active",
                      creditDelta: "500",
                      creditNote: "Admin bonus",
                    })
                  }
                >
                  Manage
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 cursor-pointer gap-1 text-xs"
                  onClick={async () => {
                    try {
                      await startSupportView({ workspaceId: b.workspaceId });
                      navigate(`/w/${b.workspaceId}`);
                    } catch (err) {
                      toast.error(getErrorMessage(err, "Could not open Support View"));
                    }
                  }}
                >
                  <Eye className="size-3" /> Support View
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {manageTarget && (
        <Dialog open onOpenChange={(o) => !o && setManageTarget(null)}>
          <DialogContent className="max-w-md bg-background">
            <DialogHeader>
              <DialogTitle>Manage {manageTarget.name}</DialogTitle>
              <DialogDescription>Override plan/status or add/deduct universal AI credits.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label>Plan</Label>
                  <Select
                    value={manageTarget.planSlug}
                    onValueChange={(v) => setManageTarget({ ...manageTarget, planSlug: v })}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(catalog?.plans ?? []).map((p) => (
                        <SelectItem key={p.slug} value={p.slug}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Status</Label>
                  <Select
                    value={manageTarget.status}
                    onValueChange={(v) =>
                      setManageTarget({ ...manageTarget, status: v as typeof manageTarget.status })
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="trialing">Trialing (14d)</SelectItem>
                      <SelectItem value="past_due">Past Due</SelectItem>
                      <SelectItem value="expired">Expired</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button
                size="sm"
                className="w-full cursor-pointer"
                onClick={async () => {
                  try {
                    await overrideSub({
                      workspaceId: manageTarget.workspaceId,
                      planSlug: manageTarget.planSlug,
                      interval: "monthly",
                      status: manageTarget.status,
                      trialDays: manageTarget.status === "trialing" ? 14 : undefined,
                    });
                    toast.success("Subscription updated");
                  } catch (err) {
                    toast.error(getErrorMessage(err, "Could not update subscription"));
                  }
                }}
              >
                Save Plan Override
              </Button>

              <div className="space-y-2 border-t pt-3">
                <Label>Adjust AI Credits (+ or -)</Label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    value={manageTarget.creditDelta}
                    onChange={(e) => setManageTarget({ ...manageTarget, creditDelta: e.target.value })}
                    className="h-8 w-28 text-xs"
                  />
                  <Input
                    value={manageTarget.creditNote}
                    onChange={(e) => setManageTarget({ ...manageTarget, creditNote: e.target.value })}
                    placeholder="Reason..."
                    className="h-8 flex-1 text-xs"
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full cursor-pointer"
                  onClick={async () => {
                    try {
                      await adjustCredits({
                        workspaceId: manageTarget.workspaceId,
                        delta: Number(manageTarget.creditDelta || 0),
                        note: manageTarget.creditNote || "Admin adjustment",
                      });
                      toast.success("Credits adjusted");
                    } catch (err) {
                      toast.error(getErrorMessage(err, "Could not adjust credits"));
                    }
                  }}
                >
                  Apply Credit Adjustment
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function OrdersTab({ symbol }: { symbol: string }) {
  const orders = useQuery(api.saas.admin.listOrders, {});
  const reviewOrder = useMutation(api.saas.admin.reviewOrder);
  const [filter, setFilter] = useState<string>("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!orders) return <Skeleton className="h-64 w-full rounded-xl" />;

  const filtered = filter === "all" ? orders : orders.filter((o) => o.status === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {["all", "pending_review", "approved", "rejected", "awaiting_payment"].map((f) => (
          <Button
            key={f}
            size="sm"
            variant={filter === f ? "secondary" : "outline"}
            onClick={() => setFilter(f)}
            className="h-7 cursor-pointer text-xs capitalize"
          >
            {f.replace("_", " ")}
          </Button>
        ))}
      </div>

      <div className="space-y-2">
        {filtered.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
            No orders match this filter.
          </p>
        ) : (
          filtered.map((order) => (
            <Card key={order._id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <CreditCard className="size-3.5 text-primary" />
                    <span className="font-semibold">{order.workspaceName}</span>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {order.status.replace("_", " ")}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    {order.kind === "plan"
                      ? `Plan: ${order.planSlug} (${order.interval})`
                      : `Credit Top-Up: +${order.creditsAmount?.toLocaleString()} credits`}{" "}
                    · {formatMoney(order.amountCents, symbol)} · {order.paymentMethod.replace("_", " ")}
                    {order.proofNote ? ` · "${order.proofNote}"` : ""}
                  </p>
                  {order.proofUrl && (
                    <a
                      href={order.proofUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      <Eye className="size-3" /> Open Transfer Receipt
                    </a>
                  )}
                </div>
                {order.status === "pending_review" && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      disabled={busyId === order._id}
                      onClick={async () => {
                        setBusyId(order._id);
                        try {
                          await reviewOrder({ orderId: order._id, decision: "approved" });
                          toast.success("Order approved");
                        } catch (err) {
                          toast.error(getErrorMessage(err, "Could not approve"));
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="h-7 cursor-pointer gap-1"
                    >
                      <Check className="size-3" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === order._id}
                      onClick={async () => {
                        setBusyId(order._id);
                        try {
                          await reviewOrder({
                            orderId: order._id,
                            decision: "rejected",
                            reviewNote: "Payment proof rejected",
                          });
                          toast.success("Order rejected");
                        } catch (err) {
                          toast.error(getErrorMessage(err, "Could not reject"));
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="h-7 cursor-pointer gap-1 text-destructive"
                    >
                      <X className="size-3" /> Reject
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

function PlatformSettingsTab() {
  const settings = useQuery(api.saas.admin.getSettings, {});
  const updateSettings = useMutation(api.saas.admin.updateSettings);

  const [brandName, setBrandName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [currencySymbol, setCurrencySymbol] = useState("$");
  const [trialDays, setTrialDays] = useState("14");
  const [graceDays, setGraceDays] = useState("3");
  const [banks, setBanks] = useState<Array<{ bankName: string; accountNumber: string; accountHolder: string }>>([]);
  const [synced, setSynced] = useState(false);
  const [saving, setSaving] = useState(false);

  if (settings && !synced) {
    setBrandName(settings.brandName);
    setCurrency(settings.currency);
    setCurrencySymbol(settings.currencySymbol);
    setTrialDays(String(settings.defaultTrialDays));
    setGraceDays(String(settings.gracePeriodDays));
    setBanks(settings.bankAccounts);
    setSynced(true);
  }

  if (!settings) return <Skeleton className="h-64 w-full rounded-xl" />;

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Platform Config</h2>
          <p className="text-xs text-muted-foreground">
            Configure branding, trial defaults, and bank transfer accounts.
          </p>
        </div>
        <Button
          disabled={saving}
          className="cursor-pointer"
          onClick={async () => {
            setSaving(true);
            try {
              await updateSettings({
                brandName,
                currency,
                currencySymbol,
                defaultTrialDays: Number(trialDays || 0),
                gracePeriodDays: Number(graceDays || 0),
                bankAccounts: banks.filter((b) => b.bankName.trim() && b.accountNumber.trim()),
              });
              toast.success("Platform config saved");
            } catch (err) {
              toast.error(getErrorMessage(err, "Could not save settings"));
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? "Saving..." : "Save Platform Config"}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Brand &amp; Currency</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-xs sm:grid-cols-3">
          <div className="space-y-1">
            <Label>Platform Name</Label>
            <Input value={brandName} onChange={(e) => setBrandName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Currency Code</Label>
            <Input value={currency} onChange={(e) => setCurrency(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Symbol</Label>
            <Input value={currencySymbol} onChange={(e) => setCurrencySymbol(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Trial &amp; Grace Period</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-xs sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Default Trial Days</Label>
            <Input type="number" value={trialDays} onChange={(e) => setTrialDays(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Grace Period Days</Label>
            <Input type="number" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">3. Bank Transfer Accounts</CardTitle>
            <CardDescription>Shown to customers choosing Manual Bank Transfer.</CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="cursor-pointer gap-1"
            onClick={() => setBanks([...banks, { bankName: "", accountNumber: "", accountHolder: "" }])}
          >
            <Plus className="size-3.5" /> Add Bank
          </Button>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {banks.length === 0 ? (
            <p className="text-muted-foreground">No bank accounts added yet.</p>
          ) : (
            banks.map((b, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5">
                <Input
                  placeholder="Bank (e.g. BCA)"
                  value={b.bankName}
                  onChange={(e) =>
                    setBanks(banks.map((x, i) => (i === idx ? { ...x, bankName: e.target.value } : x)))
                  }
                  className="h-8 flex-1 text-xs"
                />
                <Input
                  placeholder="Account Number"
                  value={b.accountNumber}
                  onChange={(e) =>
                    setBanks(banks.map((x, i) => (i === idx ? { ...x, accountNumber: e.target.value } : x)))
                  }
                  className="h-8 flex-1 text-xs"
                />
                <Input
                  placeholder="Account Holder"
                  value={b.accountHolder}
                  onChange={(e) =>
                    setBanks(banks.map((x, i) => (i === idx ? { ...x, accountHolder: e.target.value } : x)))
                  }
                  className="h-8 flex-1 text-xs"
                />
                <ConfirmDeleteButton
                  itemName={b.bankName || `Bank ${idx + 1}`}
                  itemType="bank account"
                  onConfirm={() => setBanks(banks.filter((_, i) => i !== idx))}
                />
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <PlatformSecretsCard />
    </div>
  );
}

function PlatformSecretsCard() {
  const statuses = useQuery(api.saas.secrets.getSecretStatuses, {});
  const setSecret = useMutation(api.saas.secrets.setPlatformSecret);
  const removeSecret = useMutation(api.saas.secrets.removePlatformSecret);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="size-4 text-primary" />
          4. Connected Keys &amp; Integrations (Setup Once &amp; Forget)
        </CardTitle>
        <CardDescription>
          Paste your API keys once here—no terminal needed. Keys are write-only and never sent back to the browser.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {!statuses ? (
          <Skeleton className="h-32 w-full rounded-lg" />
        ) : (
          statuses.map((item) => {
            const draftVal = drafts[item.key] ?? "";
            const isSaving = savingKey === item.key;
            return (
              <div key={item.key} className="space-y-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-foreground">{item.label}</p>
                    <p className="text-[11px] text-muted-foreground">{item.category}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {item.configured ? (
                      <Badge variant="secondary" className="gap-1 text-[10px]">
                        <Check className="size-2.5 text-emerald-500" />
                        Connected ({item.maskedHint})
                        {item.source === "env" ? " · Env" : ""}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        Not connected
                      </Badge>
                    )}
                    {item.source === "vault" && (
                      <ConfirmDeleteButton
                        itemName={item.label}
                        itemType="saved key"
                        onConfirm={async () => {
                          await removeSecret({ key: item.key });
                          toast.success(`Removed ${item.label}`);
                        }}
                      />
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder={
                      item.configured
                        ? `Enter new key to replace (${item.maskedHint})`
                        : item.placeholder
                    }
                    value={draftVal}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [item.key]: e.target.value }))}
                    className="h-8 flex-1 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!draftVal.trim() || isSaving}
                    className="h-8 cursor-pointer text-xs"
                    onClick={async () => {
                      setSavingKey(item.key);
                      try {
                        await setSecret({ key: item.key, value: draftVal.trim() });
                        setDrafts((prev) => ({ ...prev, [item.key]: "" }));
                        toast.success(`${item.label} saved securely`);
                      } catch (err) {
                        toast.error(getErrorMessage(err, "Could not save key"));
                      } finally {
                        setSavingKey(null);
                      }
                    }}
                  >
                    {isSaving ? "Saving..." : item.configured ? "Replace" : "Save"}
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
