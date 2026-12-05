import { useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  CircleDashed,
  FileText,
  FolderKanban,
  Megaphone,
  Plus,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";

export type MarketingPillarFolder = "positioning" | "icp" | "offer" | "messaging";

export default function MarketingOverviewTab({
  workspaceId,
  onRunDiagnostic,
  onOpenSuite,
  onStartCampaignPrompt,
}: {
  workspaceId: Id<"workspaces">;
  onRunDiagnostic: () => void;
  onOpenSuite: (opts?: { folder?: MarketingPillarFolder; title?: string; campaignId?: Id<"marketingCampaigns"> }) => void;
  onStartCampaignPrompt: () => void;
}) {
  const navigate = useNavigate();
  const overview = useQuery(api.marketing.getOverview, { workspaceId });

  if (overview === undefined) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6 text-primary" />
      </div>
    );
  }

  const readyCount = overview.pillars.filter((p) => p.ready).length;
  const healthPct = Math.round((readyCount / overview.pillars.length) * 100);

  return (
    <div className="h-full overflow-auto p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Hero Command Card */}
        <Card className="border-primary/20 bg-gradient-to-br from-primary/5 via-background to-background">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="gap-1 border-primary/30 bg-primary/10 text-primary">
                  <Sparkles className="size-3" />
                  Marketing Command Center
                </Badge>
                <Badge variant="secondary" className="text-[11px] uppercase">
                  {overview.customerType === "both" ? "B2B & B2C" : overview.customerType}
                </Badge>
                <Badge variant="outline" className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  <Brain className="mr-1 size-3" />
                  Connected to Company Brain
                </Badge>
              </div>
              <h2 className="font-serif text-2xl font-semibold tracking-tight">
                Build &amp; Monitor Your Growth Engine
              </h2>
              <p className="max-w-2xl text-xs text-muted-foreground">
                Run a quick diagnostic with your Growth Assistant (pre-filled from your onboarding), or launch a campaign to generate briefs, ad copy, lead forms, and WhatsApp follow-ups inside Marketing Projects.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={onRunDiagnostic}
                className="cursor-pointer gap-1.5"
              >
                <Sparkles className="size-3.5" />
                <span>Run Marketing Diagnostic</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onStartCampaignPrompt}
                className="cursor-pointer gap-1.5"
              >
                <Plus className="size-3.5" />
                <span>Start a Campaign</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onOpenSuite()}
                className="cursor-pointer gap-1 text-xs"
              >
                <span>Open Marketing Projects</span>
                <ArrowRight className="size-3.5" />
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Funnel & Activity Metrics */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="bg-card/60">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Marketing Readiness</p>
              <div className="mt-1 flex items-baseline justify-between">
                <p className="text-2xl font-bold tabular-nums">{healthPct}%</p>
                <span className="text-xs text-muted-foreground">
                  {readyCount}/{overview.pillars.length} pillars ready
                </span>
              </div>
            </CardContent>
          </Card>
          <Card className="bg-card/60">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Active Campaigns</p>
              <div className="mt-1 flex items-baseline justify-between">
                <p className="text-2xl font-bold tabular-nums">{overview.activeCampaignsCount}</p>
                <span className="text-xs text-muted-foreground">
                  {overview.campaignsCount} total folders
                </span>
              </div>
            </CardContent>
          </Card>
          <Card className="bg-card/60">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Leads &amp; Conversion</p>
              <div className="mt-1 flex items-baseline justify-between">
                <p className="text-2xl font-bold tabular-nums">{overview.metrics.leads}</p>
                <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                  <TrendingUp className="size-3" />
                  {overview.metrics.conversionPct}% won
                </span>
              </div>
            </CardContent>
          </Card>
          <Card className="bg-card/60">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Live Capture &amp; Reach</p>
              <div className="mt-1 flex items-baseline justify-between">
                <p className="text-2xl font-bold tabular-nums">
                  {overview.metrics.formsCount + overview.metrics.linksCount}
                </p>
                <span className="text-xs text-muted-foreground">
                  {overview.metrics.formsCount} forms · {overview.metrics.linksCount} links
                </span>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Groundworks Health Pillars */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Target className="size-4 text-primary" />
                <span>Marketing Foundation Health</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Living strategy documents saved in Marketing Brain—automatically shared with Company Brain &amp; Sales &amp; Operations agents.
              </CardDescription>
            </div>
            <Badge variant="outline" className="text-xs">
              {overview.foundationCount} foundation {overview.foundationCount === 1 ? "doc" : "docs"}
            </Badge>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2">
              {overview.pillars.map((pillar) => (
                <div
                  key={pillar.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">{pillar.title}</h3>
                      {pillar.ready ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400"
                        >
                          <CheckCircle2 className="size-3" />
                          Ready
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="gap-1 text-[10px] text-muted-foreground">
                          <CircleDashed className="size-3" />
                          Needs Setup
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{pillar.description}</p>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant={pillar.ready ? "outline" : "default"}
                      onClick={() =>
                        onOpenSuite({ folder: pillar.folder, title: pillar.title })
                      }
                      className="h-7 cursor-pointer gap-1 text-xs"
                    >
                      <FileText className="size-3" />
                      <span>{pillar.ready ? "Review / Edit" : "Draft in Suite"}</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Recent Campaigns */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <FolderKanban className="size-4 text-primary" />
                <span>Campaign Folders</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Organize briefs, ad copy, landing pages, and WhatsApp scripts per campaign.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onStartCampaignPrompt}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <Megaphone className="size-3.5" />
              <span>New Campaign</span>
            </Button>
          </CardHeader>
          <CardContent>
            {overview.recentCampaigns.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-8 text-center text-muted-foreground">
                <Megaphone className="size-7 opacity-40" />
                <p className="text-sm font-medium text-foreground">No campaigns started yet</p>
                <p className="max-w-md text-xs">
                  Tell your Growth Assistant on the right: &ldquo;Let&apos;s start the Q4 year-end discount campaign&rdquo; to auto-create a folder with suggested deliverables.
                </p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {overview.recentCampaigns.map((c) => {
                  const drafted = c.proposedDeliverables.filter((d) => d.status === "drafted").length;
                  return (
                    <div
                      key={c._id}
                      className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-sm font-semibold">{c.name}</h3>
                          <Badge
                            variant={c.status === "active" ? "default" : "secondary"}
                            className="shrink-0 text-[10px] capitalize"
                          >
                            {c.status}
                          </Badge>
                        </div>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          utm_campaign={c.slug}
                        </p>
                        {c.goal && (
                          <p className="line-clamp-1 text-xs text-muted-foreground">{c.goal}</p>
                        )}
                      </div>
                      <div className="flex items-center justify-between border-t pt-2.5 text-xs">
                        <span className="text-muted-foreground">
                          {drafted}/{c.proposedDeliverables.length} deliverables drafted
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            if (c.roomId) {
                              navigate(`/w/${workspaceId}/rooms/${c.roomId}`);
                            } else {
                              onOpenSuite({ campaignId: c._id });
                            }
                          }}
                          className="h-7 cursor-pointer gap-1 text-xs"
                        >
                          <span>Open Campaign</span>
                          <ArrowRight className="size-3" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
