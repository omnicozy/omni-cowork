import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import {
  Archive,
  Brain,
  FileText,
  FolderKanban,
  Megaphone,
  Plus,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

export default function MarketingProjectsTab({
  workspaceId,
  onAskCopilot,
}: {
  workspaceId: Id<"workspaces">;
  onAskCopilot?: (prompt: string) => void;
}) {
  const navigate = useNavigate();
  const projects = useQuery(api.marketing.listMarketingProjects, { workspaceId });
  const ensureProjects = useMutation(api.marketing.ensureMarketingProjects);
  const createCampaign = useMutation(api.marketing.createCampaign);

  const ensuredRef = useRef<string | null>(null);
  useEffect(() => {
    if (ensuredRef.current === workspaceId) return;
    ensuredRef.current = workspaceId;
    void ensureProjects({ workspaceId }).catch(() => {
      ensuredRef.current = null;
    });
  }, [workspaceId, ensureProjects]);

  const [tab, setTab] = useState<"active" | "archived">("active");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newGoal, setNewGoal] = useState("");
  const [newOffer, setNewOffer] = useState("");
  const [saving, setSaving] = useState(false);

  const { activeCampaigns, archivedCampaigns } = useMemo(() => {
    const list = projects?.campaigns ?? [];
    return {
      activeCampaigns: list.filter((c) => c.status === "active"),
      archivedCampaigns: list.filter((c) => c.status === "archived"),
    };
  }, [projects?.campaigns]);

  const visibleCampaigns = tab === "active" ? activeCampaigns : archivedCampaigns;

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || saving) return;
    setSaving(true);
    try {
      const res = await createCampaign({
        workspaceId,
        name: newName.trim(),
        goal: newGoal.trim() || undefined,
        offerSummary: newOffer.trim() || undefined,
        status: "active",
      });
      setNewName("");
      setNewGoal("");
      setNewOffer("");
      setCreating(false);
      toast.success("Campaign project created");
      navigate(`/w/${workspaceId}/rooms/${res.roomId}`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not create campaign"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-widest text-primary uppercase">
            Marketing
          </p>
          <h1 className="pt-1 font-serif text-3xl font-semibold tracking-tight">
            Marketing Projects
          </h1>
          <p className="pt-1 text-sm text-muted-foreground">
            Manage your evergreen brand foundations and each active campaign in its own dedicated workspace — with canvas docs, source files, memory, and chat that stay searchable by your whole team.
          </p>
        </div>
        <Button size="sm" className="cursor-pointer" onClick={() => setCreating(true)}>
          <Plus className="size-4" /> New Campaign
        </Button>
      </div>

      {/* Evergreen General Card */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold tracking-wider uppercase text-muted-foreground">
            General (Evergreen)
          </p>
        </div>
        {projects === undefined || !projects.evergreen ? (
          <Skeleton className="h-20 w-full rounded-lg" />
        ) : (
          <Link
            to={`/w/${workspaceId}/rooms/${projects.evergreen._id}`}
            className="flex cursor-pointer items-start gap-3 rounded-lg border border-primary/25 bg-card p-4 transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Sparkles className="size-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate font-medium">{projects.evergreen.name}</p>
                <Badge variant="secondary" className="shrink-0 text-[10px]">
                  Evergreen
                </Badge>
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  Shared with Company &amp; Sales
                </Badge>
              </div>
              <p className="line-clamp-1 text-xs text-muted-foreground">
                {projects.evergreen.description ||
                  "Always-on brand positioning, ICP, core offer, and messaging voice."}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <FileText className="size-3" />
                  {projects.evergreen.docCount}{" "}
                  {projects.evergreen.docCount === 1 ? "doc" : "docs"}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Brain className="size-3" />
                  {projects.evergreen.memoryCount}{" "}
                  {projects.evergreen.memoryCount === 1 ? "memory" : "memories"}
                </span>
                <span>
                  active{" "}
                  {formatDistanceToNow(new Date(projects.evergreen.lastMessageAt), {
                    addSuffix: true,
                  })}
                </span>
              </div>
            </div>
          </Link>
        )}
      </section>

      {/* Campaigns Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={tab === "active" ? "secondary" : "ghost"}
              className="cursor-pointer"
              onClick={() => setTab("active")}
            >
              Active Campaigns ({activeCampaigns.length})
            </Button>
            <Button
              size="sm"
              variant={tab === "archived" ? "secondary" : "ghost"}
              className="cursor-pointer"
              onClick={() => setTab("archived")}
            >
              <Archive className="size-3.5" />
              Archived ({archivedCampaigns.length})
            </Button>
          </div>
          {onAskCopilot && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="cursor-pointer gap-1.5 text-xs"
              onClick={() =>
                onAskCopilot(
                  "Let's start a new campaign. Ask me 2-3 quick questions or propose deliverables for our next campaign.",
                )
              }
            >
              <Megaphone className="size-3.5 text-primary" />
              Plan with Growth Assistant
            </Button>
          )}
        </div>

        {projects === undefined ? (
          <div className="space-y-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full rounded-lg" />
            ))}
          </div>
        ) : visibleCampaigns.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                {tab === "active" ? <FolderKanban /> : <Archive />}
              </EmptyMedia>
              <EmptyTitle>
                {tab === "active"
                  ? "No active marketing campaigns yet"
                  : "No archived campaigns"}
              </EmptyTitle>
              <EmptyDescription>
                {tab === "active"
                  ? "Create a campaign project for your next promotion or launch — complete with its own brief, source docs, memory, and Growth Assistant chat."
                  : "Archived campaigns stay preserved here read-only."}
              </EmptyDescription>
            </EmptyHeader>
            {tab === "active" && (
              <EmptyContent>
                <Button
                  size="sm"
                  className="cursor-pointer"
                  onClick={() => setCreating(true)}
                >
                  <Plus className="size-4" /> New Campaign
                </Button>
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <ul className="space-y-2">
            {visibleCampaigns.map((campaign) => (
              <li key={campaign._id}>
                <Link
                  to={`/w/${workspaceId}/rooms/${campaign._id}`}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Megaphone className="mt-0.5 size-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{campaign.name}</p>
                      {campaign.utmCampaign && (
                        <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                          utm_campaign={campaign.utmCampaign}
                        </Badge>
                      )}
                      {campaign.status === "archived" && (
                        <Badge variant="secondary" className="text-[11px]">
                          Archived
                        </Badge>
                      )}
                    </div>
                    {campaign.description && (
                      <p className="line-clamp-1 text-xs text-muted-foreground">
                        {campaign.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <FileText className="size-3" />
                        {campaign.docCount}{" "}
                        {campaign.docCount === 1 ? "doc" : "docs"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Brain className="size-3" />
                        {campaign.memoryCount}{" "}
                        {campaign.memoryCount === 1 ? "memory" : "memories"}
                      </span>
                      <span>
                        active{" "}
                        {formatDistanceToNow(new Date(campaign.lastMessageAt), {
                          addSuffix: true,
                        })}
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Marketing Campaign</DialogTitle>
            <DialogDescription>
              Creates a dedicated Campaign workspace with its own canvas docs, source files, memory, UTM tag, and Growth Assistant chat.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateCampaign} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="mkt-proj-name">Campaign name</Label>
              <Input
                id="mkt-proj-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Q4 Year-End Discount"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mkt-proj-goal">Primary goal (optional)</Label>
              <Input
                id="mkt-proj-goal"
                value={newGoal}
                onChange={(e) => setNewGoal(e.target.value)}
                placeholder="e.g. Generate 50 qualified consultations"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mkt-proj-offer">Core offer / hook (optional)</Label>
              <Textarea
                id="mkt-proj-offer"
                rows={2}
                value={newOffer}
                onChange={(e) => setNewOffer(e.target.value)}
                placeholder="e.g. 20% off annual packages booked before Dec 31"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreating(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving || !newName.trim()}>
                {saving ? "Creating..." : "Create Campaign"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
