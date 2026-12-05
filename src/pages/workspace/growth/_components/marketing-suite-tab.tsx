import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Brain,
  CheckCircle2,
  Eye,
  FileText,
  Folder,
  FolderPlus,
  Pencil,
  Plus,
  Quote,
  Save,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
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
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";

export type MarketingFolder =
  | "positioning"
  | "icp"
  | "offer"
  | "messaging"
  | "campaign"
  | "content"
  | "funnel"
  | "other";

const FOLDER_LABELS: Record<MarketingFolder, string> = {
  positioning: "Positioning & Brand",
  icp: "Ideal Customer Profile",
  offer: "Core Offer & Pricing",
  messaging: "Messaging & WhatsApp",
  campaign: "Campaign Brief",
  content: "Ad Copy & Content",
  funnel: "Landing & Forms",
  other: "General Notes",
};

export default function MarketingSuiteTab({
  workspaceId,
  initialSelection,
  onQuoteToStrategist,
}: {
  workspaceId: Id<"workspaces">;
  initialSelection?: {
    seq: number;
    folder?: MarketingFolder;
    title?: string;
    campaignId?: Id<"marketingCampaigns">;
  } | null;
  onQuoteToStrategist: (quoteText: string) => void;
}) {
  const campaigns = useQuery(api.marketing.listCampaigns, { workspaceId });
  const docs = useQuery(api.marketing.listDocs, { workspaceId });
  const createCampaign = useMutation(api.marketing.createCampaign);
  const updateCampaignStatus = useMutation(api.marketing.updateCampaignStatus);
  const deleteCampaign = useMutation(api.marketing.deleteCampaign);
  const saveDoc = useMutation(api.marketing.saveDoc);
  const deleteDoc = useMutation(api.marketing.deleteDoc);

  // "foundations" or a specific campaignId
  const [scope, setScope] = useState<"foundations" | Id<"marketingCampaigns">>("foundations");
  const [selectedDocId, setSelectedDocId] = useState<Id<"marketingDocs"> | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftFolder, setDraftFolder] = useState<MarketingFolder>("positioning");
  const [draftContent, setDraftContent] = useState("");
  const [activeDeliverableId, setActiveDeliverableId] = useState<string | undefined>(undefined);
  const [viewMode, setViewMode] = useState<"edit" | "preview">("edit");
  const [saving, setSaving] = useState(false);

  // Two-way quote selection in preview mode
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [selectedQuote, setSelectedQuote] = useState("");

  // New Campaign Modal
  const [newCampOpen, setNewCampOpen] = useState(false);
  const [campName, setCampName] = useState("");
  const [campGoal, setCampGoal] = useState("");
  const [campOffer, setCampOffer] = useState("");
  const [creatingCamp, setCreatingCamp] = useState(false);

  const lastInitSeqRef = useRef<number | null>(null);
  useEffect(() => {
    if (!initialSelection || lastInitSeqRef.current === initialSelection.seq) return;
    lastInitSeqRef.current = initialSelection.seq;
    if (initialSelection.campaignId) {
      setScope(initialSelection.campaignId);
      setSelectedDocId(null);
      setDraftTitle("");
      setDraftContent("");
    } else if (initialSelection.folder || initialSelection.title) {
      setScope("foundations");
      const existing = (docs ?? []).find(
        (d) => !d.campaignId && d.folder === initialSelection.folder,
      );
      if (existing) {
        setSelectedDocId(existing._id);
        setDraftTitle(existing.title);
        setDraftFolder(existing.folder);
        setDraftContent(existing.content);
      } else {
        setSelectedDocId(null);
        setDraftTitle(initialSelection.title ?? "New Strategy Document");
        setDraftFolder(initialSelection.folder ?? "positioning");
        setDraftContent(
          `# ${initialSelection.title ?? "Strategy Document"}\n\n_Click "Ask Strategist to Draft" below or edit directly._\n`,
        );
      }
      setViewMode("edit");
    }
  }, [initialSelection, docs]);

  const activeCampaign = useMemo(() => {
    if (scope === "foundations" || !campaigns) return null;
    return campaigns.find((c) => c._id === scope) ?? null;
  }, [scope, campaigns]);

  const scopedDocs = useMemo(() => {
    if (!docs) return [];
    if (scope === "foundations") {
      return docs.filter((d) => !d.campaignId);
    }
    return docs.filter((d) => d.campaignId === scope);
  }, [docs, scope]);

  const handleSelectDoc = (doc: Doc<"marketingDocs">) => {
    setSelectedDocId(doc._id);
    setDraftTitle(doc.title);
    setDraftFolder(doc.folder);
    setDraftContent(doc.content);
    setActiveDeliverableId(undefined);
    setSelectedQuote("");
  };

  const handleStartNewDoc = (
    presetTitle = "",
    presetFolder: MarketingFolder = scope === "foundations" ? "positioning" : "campaign",
    deliverableId?: string,
    descriptionHint?: string,
  ) => {
    setSelectedDocId(null);
    setDraftTitle(presetTitle);
    setDraftFolder(presetFolder);
    setActiveDeliverableId(deliverableId);
    setDraftContent(
      presetTitle
        ? `# ${presetTitle}\n\n${descriptionHint ? `> Goal: ${descriptionHint}\n\n` : ""}## Overview\n\n`
        : "",
    );
    setViewMode("edit");
    setSelectedQuote("");
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draftTitle.trim()) {
      toast.error("Give this document a title first");
      return;
    }
    setSaving(true);
    try {
      const savedId = await saveDoc({
        workspaceId,
        docId: selectedDocId ?? undefined,
        campaignId: scope === "foundations" ? undefined : scope,
        folder: draftFolder,
        title: draftTitle.trim(),
        content: draftContent,
        deliverableId: activeDeliverableId,
      });
      setSelectedDocId(savedId);
      setActiveDeliverableId(undefined);
      toast.success("Saved to Marketing Brain (synced with Company Brain)");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save document"));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campName.trim()) return;
    setCreatingCamp(true);
    try {
      const newId = await createCampaign({
        workspaceId,
        name: campName.trim(),
        goal: campGoal.trim() || undefined,
        offerSummary: campOffer.trim() || undefined,
      });
      setScope(newId.campaignId);
      setSelectedDocId(null);
      setDraftTitle("");
      setDraftContent("");
      setCampName("");
      setCampGoal("");
      setCampOffer("");
      setNewCampOpen(false);
      toast.success("Campaign folder created with suggested deliverables");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create campaign"));
    } finally {
      setCreatingCamp(false);
    }
  };

  if (campaigns === undefined || docs === undefined) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6 text-primary" />
      </div>
    );
  }

  const foundationsCount = docs.filter((d) => !d.campaignId).length;

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      {/* Left Filing System: Foundations + Campaigns */}
      <div className="flex w-full shrink-0 flex-col border-b bg-background lg:h-full lg:w-72 lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between border-b px-3 py-2.5">
          <span className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">
            Marketing Brain
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setNewCampOpen(true)}
            className="h-7 cursor-pointer gap-1 px-2 text-xs"
          >
            <FolderPlus className="size-3.5" />
            <span>New Campaign</span>
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
          {/* Evergreen Foundations */}
          <div className="space-y-1">
            <p className="px-1 text-[10px] font-semibold tracking-wider uppercase text-muted-foreground">
              Evergreen
            </p>
            <button
              type="button"
              onClick={() => {
                setScope("foundations");
                setSelectedDocId(null);
                setDraftTitle("");
                setDraftContent("");
              }}
              className={cn(
                "flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition",
                scope === "foundations"
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-muted/60",
              )}
            >
              <span className="flex items-center gap-2">
                <Brain className="size-3.5" />
                <span>Foundations</span>
              </span>
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                {foundationsCount}
              </Badge>
            </button>
          </div>

          {/* Campaigns Folders */}
          <div className="space-y-1">
            <p className="px-1 text-[10px] font-semibold tracking-wider uppercase text-muted-foreground">
              Campaigns ({campaigns.length})
            </p>
            {campaigns.length === 0 ? (
              <p className="rounded-md border border-dashed p-2.5 text-[11px] text-muted-foreground">
                No campaigns yet. Click &ldquo;New Campaign&rdquo; or ask Growth Assistant in chat.
              </p>
            ) : (
              campaigns.map((c) => {
                const count = docs.filter((d) => d.campaignId === c._id).length;
                const active = scope === c._id;
                return (
                  <button
                    key={c._id}
                    type="button"
                    onClick={() => {
                      setScope(c._id);
                      setSelectedDocId(null);
                      setDraftTitle("");
                      setDraftContent("");
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition",
                      active
                        ? "bg-primary/10 font-semibold text-primary"
                        : "text-foreground hover:bg-muted/60",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Folder className="size-3.5 shrink-0" />
                      <span className="truncate">{c.name}</span>
                    </span>
                    <Badge variant="outline" className="h-4 shrink-0 px-1 text-[10px] capitalize">
                      {count}
                    </Badge>
                  </button>
                );
              })
            )}
          </div>

          {/* Documents inside Selected Scope */}
          <div className="space-y-1.5 border-t pt-3">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold tracking-wider uppercase text-muted-foreground">
                {activeCampaign ? "Campaign Files" : "Foundation Files"}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => handleStartNewDoc()}
                className="h-6 cursor-pointer gap-1 px-1.5 text-[11px]"
              >
                <Plus className="size-3" />
                New Doc
              </Button>
            </div>
            {scopedDocs.length === 0 ? (
              <p className="px-1 text-[11px] text-muted-foreground">
                No documents saved in this folder yet.
              </p>
            ) : (
              scopedDocs.map((d) => (
                <button
                  key={d._id}
                  type="button"
                  onClick={() => handleSelectDoc(d)}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition",
                    selectedDocId === d._id
                      ? "border-primary/40 bg-primary/5 font-medium"
                      : "border-transparent hover:bg-muted/50",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <FileText className="size-3 shrink-0 text-muted-foreground" />
                    <span className="truncate">{d.title}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Center Collaborative Canvas */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted/20">
        {activeCampaign && !draftTitle && !selectedDocId ? (
          /* Campaign Folder Landing View with Suggested Deliverables */
          <div className="h-full overflow-auto p-5">
            <div className="mx-auto max-w-3xl space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-background p-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold">{activeCampaign.name}</h2>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      utm_campaign={activeCampaign.slug}
                    </Badge>
                  </div>
                  {activeCampaign.goal && (
                    <p className="text-xs text-muted-foreground">Goal: {activeCampaign.goal}</p>
                  )}
                  {activeCampaign.offerSummary && (
                    <p className="text-xs text-muted-foreground">
                      Offer: {activeCampaign.offerSummary}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Select
                    value={activeCampaign.status}
                    onValueChange={(v) =>
                      void updateCampaignStatus({
                        workspaceId,
                        campaignId: activeCampaign._id,
                        status: v as "draft" | "active" | "completed",
                      }).then(() => toast.success("Campaign status updated"))
                    }
                  >
                    <SelectTrigger className="h-8 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="draft">Draft</SelectItem>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                    </SelectContent>
                  </Select>
                  <ConfirmDeleteButton
                    itemType="campaign"
                    itemName={activeCampaign.name}
                    size="icon"
                    className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                    onConfirm={async () => {
                      await deleteCampaign({ workspaceId, campaignId: activeCampaign._id });
                      setScope("foundations");
                    }}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Suggested Campaign Deliverables</h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      onQuoteToStrategist(
                        `Help me plan and draft deliverables for the "${activeCampaign.name}" campaign (utm_campaign=${activeCampaign.slug}).`,
                      )
                    }
                    className="h-7 cursor-pointer gap-1 text-xs"
                  >
                    <Sparkles className="size-3" />
                    <span>Ask Strategist to Brainstorm</span>
                  </Button>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {activeCampaign.proposedDeliverables.map((deliv) => {
                    const linkedDoc = deliv.docId
                      ? docs.find((d) => d._id === deliv.docId)
                      : undefined;
                    return (
                      <div
                        key={deliv.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-3.5"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold">{deliv.title}</p>
                            {deliv.status === "drafted" ? (
                              <Badge
                                variant="outline"
                                className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400"
                              >
                                <CheckCircle2 className="size-2.5" />
                                Drafted
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px]">
                                Pending
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {deliv.description}
                          </p>
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant={linkedDoc ? "outline" : "default"}
                            onClick={() => {
                              if (linkedDoc) {
                                handleSelectDoc(linkedDoc);
                              } else {
                                handleStartNewDoc(
                                  deliv.title,
                                  deliv.folder,
                                  deliv.id,
                                  deliv.description,
                                );
                              }
                            }}
                            className="h-7 cursor-pointer gap-1 text-xs"
                          >
                            <Pencil className="size-3" />
                            <span>{linkedDoc ? "Open Doc" : "Draft Deliverable"}</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : !draftTitle && !selectedDocId ? (
          /* Foundations Empty State */
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
            <Brain className="size-9 opacity-40" />
            <p className="text-sm font-medium text-foreground">
              Select a document on the left or start a new one
            </p>
            <p className="max-w-sm text-xs">
              Every document saved in Marketing Brain stays editable here and is automatically searchable by Company Brain &amp; Sales &amp; Operations agents.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => handleStartNewDoc("Ideal Customer Profile (ICP)", "icp")}
                className="cursor-pointer gap-1.5"
              >
                <Plus className="size-3.5" />
                <span>New Foundation Doc</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setNewCampOpen(true)}
                className="cursor-pointer gap-1.5"
              >
                <FolderPlus className="size-3.5" />
                <span>New Campaign</span>
              </Button>
            </div>
          </div>
        ) : (
          /* Collaborative Document Editor / Preview */
          <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-col gap-2 border-b bg-background px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Document title..."
                  className="h-8 min-w-[180px] flex-1 text-sm font-semibold"
                  required
                />
                <Select
                  value={draftFolder}
                  onValueChange={(v) => setDraftFolder(v as MarketingFolder)}
                >
                  <SelectTrigger className="h-8 w-44 shrink-0 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(FOLDER_LABELS).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Badge
                  variant="outline"
                  className="hidden shrink-0 gap-1 border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-600 xl:inline-flex dark:text-emerald-400"
                >
                  <Brain className="size-2.5" />
                  Synced to Company Brain
                </Badge>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center rounded-md border bg-muted/40 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("edit")}
                    className={cn(
                      "cursor-pointer rounded px-2 py-1 text-xs transition",
                      viewMode === "edit"
                        ? "bg-background font-medium text-foreground shadow-2xs"
                        : "text-muted-foreground",
                    )}
                  >
                    <Pencil className="mr-1 inline size-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("preview")}
                    className={cn(
                      "cursor-pointer rounded px-2 py-1 text-xs transition",
                      viewMode === "preview"
                        ? "bg-background font-medium text-foreground shadow-2xs"
                        : "text-muted-foreground",
                    )}
                  >
                    <Eye className="mr-1 inline size-3" />
                    Preview
                  </button>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onQuoteToStrategist(
                      `Please help me draft or improve the "${draftTitle}" document (${FOLDER_LABELS[draftFolder]}). Current content:\n\n${draftContent.slice(0, 1200)}`,
                    )
                  }
                  className="h-8 cursor-pointer gap-1 text-xs"
                >
                  <Sparkles className="size-3.5 text-primary" />
                  <span>Ask Strategist</span>
                </Button>

                <Button
                  type="submit"
                  size="sm"
                  disabled={saving || !draftTitle.trim()}
                  className="h-8 cursor-pointer gap-1.5 text-xs"
                >
                  <Save className="size-3.5" />
                  <span>{saving ? "Saving..." : "Save"}</span>
                </Button>

                {selectedDocId && (
                  <ConfirmDeleteButton
                    itemType="marketing document"
                    itemName={draftTitle}
                    size="icon"
                    className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                    onConfirm={async () => {
                      await deleteDoc({ workspaceId, docId: selectedDocId });
                      setSelectedDocId(null);
                      setDraftTitle("");
                      setDraftContent("");
                    }}
                  />
                )}
              </div>
            </div>

            {selectedQuote && (
              <div className="flex items-center justify-between gap-2 border-b bg-primary/5 px-4 py-1.5 text-xs">
                <span className="truncate text-muted-foreground">
                  Selected: &ldquo;{selectedQuote}&rdquo;
                </span>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onQuoteToStrategist(
                      `[Quote from "${draftTitle}"]: "${selectedQuote}"\n\nPlease help refine or expand this part.`,
                    );
                    setSelectedQuote("");
                  }}
                  className="h-6 cursor-pointer gap-1 px-2 text-[11px]"
                >
                  <Quote className="size-3" />
                  Quote to Strategist
                </Button>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-auto p-4">
              {viewMode === "edit" ? (
                <Textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="Write your marketing strategy, campaign brief, ad copy, or offer details in Markdown..."
                  className="h-full min-h-[380px] resize-none bg-background font-mono text-xs leading-relaxed"
                />
              ) : (
                <div
                  ref={previewRef}
                  onMouseUp={() => {
                    const sel = window.getSelection()?.toString().trim() ?? "";
                    setSelectedQuote(sel.slice(0, 400));
                  }}
                  className="mx-auto max-w-3xl rounded-xl border bg-background p-6 shadow-2xs"
                >
                  {draftContent.trim() ? (
                    <MarkdownContent text={draftContent} />
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Nothing written yet. Switch to Edit or click &ldquo;Ask Strategist&rdquo;.
                    </p>
                  )}
                </div>
              )}
            </div>
          </form>
        )}
      </div>

      {/* New Campaign Modal */}
      <Dialog open={newCampOpen} onOpenChange={setNewCampOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Start a New Marketing Campaign</DialogTitle>
            <DialogDescription>
              Creates a dedicated campaign folder with suggested deliverables and a ready-to-use UTM tag.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateCampaign} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="mc-name">Campaign Name</Label>
              <Input
                id="mc-name"
                required
                placeholder="e.g. Q4 Year-End Discount"
                value={campName}
                onChange={(e) => setCampName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mc-goal">Primary Goal (optional)</Label>
              <Input
                id="mc-goal"
                placeholder="e.g. 50 booked consultations before Dec 31"
                value={campGoal}
                onChange={(e) => setCampGoal(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mc-offer">Offer / Discount Summary (optional)</Label>
              <Textarea
                id="mc-offer"
                rows={2}
                placeholder="e.g. 20% off first package + free skin check"
                value={campOffer}
                onChange={(e) => setCampOffer(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewCampOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingCamp || !campName.trim()}>
                {creatingCamp ? "Creating..." : "Create Campaign"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
