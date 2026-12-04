import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  CheckCircle2,
  Clock,
  Megaphone,
  Send,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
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

const WA_GATEWAY_URL = (
  import.meta.env.VITE_WA_GATEWAY_URL ?? "http://127.0.0.1:3215"
).replace(/\/$/, "");

type AudienceFilter = "all" | "stage" | "tag";

function renderBroadcastMessage(
  template: string,
  recipient: { name: string; company?: string },
): string {
  return template
    .replace(/\[name\]/gi, recipient.name || "there")
    .replace(/\[company\]/gi, recipient.company || "your team");
}

function formatBroadcastTime(iso?: string): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "—";
  return new Date(ts).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type BroadcastCopilotDraft = {
  id: string;
  name?: string;
  targetStageId?: string;
  targetTag?: string;
  messageTemplate?: string;
};

export default function BroadcastsTab({
  workspaceId,
  copilotDraft,
  highlightLabel,
}: {
  workspaceId: Id<"workspaces">;
  copilotDraft?: BroadcastCopilotDraft | null;
  highlightLabel?: string | null;
}) {
  const broadcasts = useQuery(api.crm.listBroadcasts, { workspaceId });
  const contacts = useQuery(api.crm.listContacts, { workspaceId });
  const pipelines = useQuery(api.crm.listPipelines, { workspaceId });
  const channelsData = useQuery(api.channels.listWorkspaceChannels, { workspaceId });

  const createBroadcast = useMutation(api.crm.createBroadcast);
  const completeBroadcast = useMutation(api.crm.completeBroadcast);
  const deleteBroadcast = useMutation(api.crm.deleteBroadcast);

  const [campaignName, setCampaignName] = useState("");
  const [selectedChannelId, setSelectedChannelId] =
    useState<Id<"whatsappChannels"> | null>(null);
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>("all");
  const [targetStageId, setTargetStageId] = useState("");
  const [targetTag, setTargetTag] = useState("");
  const [messageTemplate, setMessageTemplate] = useState(
    "Hi [name], quick update from our team!",
  );
  const [sendingProgress, setSendingProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastDraftIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!copilotDraft || lastDraftIdRef.current === copilotDraft.id) return;
    lastDraftIdRef.current = copilotDraft.id;
    if (copilotDraft.name !== undefined) setCampaignName(copilotDraft.name);
    if (copilotDraft.messageTemplate !== undefined) {
      setMessageTemplate(copilotDraft.messageTemplate);
    }
    if (copilotDraft.targetStageId) {
      setAudienceFilter("stage");
      setTargetStageId(copilotDraft.targetStageId);
    } else if (copilotDraft.targetTag) {
      setAudienceFilter("tag");
      setTargetTag(copilotDraft.targetTag);
    }
  }, [copilotDraft]);

  const channels = useMemo(() => channelsData?.channels ?? [], [channelsData]);

  const activeChannel = useMemo(() => {
    if (channels.length === 0) return null;
    if (selectedChannelId) {
      return channels.find((c) => c._id === selectedChannelId) ?? channels[0];
    }
    return channels.find((c) => c.scope === "workspace") ?? channels[0];
  }, [channels, selectedChannelId]);

  const availableStages = useMemo(() => {
    const defaultPipeline =
      pipelines?.find((p) => p.isDefault) ?? pipelines?.[0];
    return (defaultPipeline?.stages ?? [])
      .slice()
      .sort((a, b) => a.order - b.order);
  }, [pipelines]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const c of contacts ?? []) {
      for (const t of c.tags) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [contacts]);

  const effectiveStageId =
    audienceFilter === "stage"
      ? targetStageId || availableStages[0]?.id || ""
      : "";
  const effectiveTag = audienceFilter === "tag" ? targetTag.trim() : "";

  const recipients = useMemo(() => {
    const list = contacts ?? [];
    return list.filter((c) => {
      if (!c.phone?.trim()) return false;
      if (audienceFilter === "stage" && effectiveStageId) {
        if (c.stageId !== effectiveStageId) return false;
      }
      if (audienceFilter === "tag" && effectiveTag) {
        const lower = effectiveTag.toLowerCase();
        if (!c.tags.some((t) => t.toLowerCase() === lower)) return false;
      }
      return true;
    });
  }, [contacts, audienceFilter, effectiveStageId, effectiveTag]);

  const previewText = useMemo(() => {
    const sample = recipients[0] ?? {
      name: "Alex",
      company: "Acme Co",
    };
    return renderBroadcastMessage(messageTemplate, sample);
  }, [messageTemplate, recipients]);

  const handleInsertVariable = (token: "[name]" | "[company]") => {
    const el = textareaRef.current;
    if (!el) {
      setMessageTemplate((prev) => `${prev}${prev ? " " : ""}${token}`);
      return;
    }
    const start = el.selectionStart ?? messageTemplate.length;
    const end = el.selectionEnd ?? messageTemplate.length;
    const next =
      messageTemplate.slice(0, start) + token + messageTemplate.slice(end);
    setMessageTemplate(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campaignName.trim()) {
      toast.error("Please enter a campaign title");
      return;
    }
    if (!messageTemplate.trim()) {
      toast.error("Please enter a broadcast message");
      return;
    }
    if (!activeChannel) {
      toast.error("Connect a WhatsApp channel before sending a broadcast");
      return;
    }
    if (recipients.length === 0) {
      toast.error("No recipients with phone numbers match this audience filter");
      return;
    }

    setSendingProgress({ current: 0, total: recipients.length });
    let broadcastId: Id<"crmBroadcasts"> | null = null;
    let sentCount = 0;
    let failedCount = 0;
    let gatewayOffline = false;

    try {
      broadcastId = await createBroadcast({
        workspaceId,
        name: campaignName.trim(),
        channelId: activeChannel._id,
        messageTemplate: messageTemplate.trim(),
        targetStageId:
          audienceFilter === "stage" && effectiveStageId
            ? effectiveStageId
            : undefined,
        targetTag:
          audienceFilter === "tag" && effectiveTag ? effectiveTag : undefined,
      });

      const basePath =
        activeChannel.scope === "agent" && activeChannel.agentId
          ? `/sessions/${activeChannel.agentId}`
          : `/channels/${activeChannel._id}`;

      for (let i = 0; i < recipients.length; i += 1) {
        const recipient = recipients[i];
        setSendingProgress({ current: i + 1, total: recipients.length });
        const text = renderBroadcastMessage(messageTemplate.trim(), recipient);

        try {
          const res = await fetch(`${WA_GATEWAY_URL}${basePath}/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ phone: recipient.phone, text }),
          });
          if (res.ok) {
            sentCount += 1;
          } else {
            failedCount += 1;
          }
        } catch {
          failedCount += 1;
          gatewayOffline = true;
        }

        if (i < recipients.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }

      await completeBroadcast({
        broadcastId,
        workspaceId,
        sentCount,
        failedCount,
        status: sentCount === 0 && failedCount > 0 ? "failed" : "completed",
      });

      if (gatewayOffline && sentCount === 0) {
        toast.error(
          "WhatsApp Gateway is offline — broadcast could not be delivered.",
        );
      } else if (failedCount > 0) {
        toast.warning(
          `Broadcast finished: ${sentCount} sent, ${failedCount} failed.`,
        );
      } else {
        toast.success(
          `Broadcast sent to ${sentCount} recipient${sentCount === 1 ? "" : "s"}`,
        );
        setCampaignName("");
      }
    } catch (error) {
      if (broadcastId) {
        await completeBroadcast({
          broadcastId,
          workspaceId,
          sentCount,
          failedCount: Math.max(failedCount, recipients.length - sentCount),
          status: "failed",
        }).catch(() => {});
      }
      toast.error(getErrorMessage(error, "Could not send broadcast"));
    } finally {
      setSendingProgress(null);
    }
  };

  const handleDeleteBroadcast = async (broadcastId: Id<"crmBroadcasts">) => {
    try {
      await deleteBroadcast({ broadcastId, workspaceId });
      toast.success("Broadcast deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not delete broadcast"));
    }
  };

  if (broadcasts === undefined || contacts === undefined || pipelines === undefined) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  const isSending = sendingProgress !== null;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* Composer Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Megaphone className="size-4 text-primary" />
            <span>New WhatsApp Broadcast</span>
          </CardTitle>
          <CardDescription>
            Send a personalized WhatsApp campaign to filtered CRM contacts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSendBroadcast(e)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="broadcast-title">Campaign Title</Label>
                <Input
                  id="broadcast-title"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g. April Promo Follow-up"
                  disabled={isSending}
                />
              </div>

              <div className="space-y-1.5">
                <Label>WhatsApp Channel</Label>
                {channels.length > 0 && activeChannel ? (
                  <Select
                    value={activeChannel._id}
                    onValueChange={(val) =>
                      setSelectedChannelId(val as Id<"whatsappChannels">)
                    }
                    disabled={isSending}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select WhatsApp channel" />
                    </SelectTrigger>
                    <SelectContent>
                      {channels.map((ch) => (
                        <SelectItem key={ch._id} value={ch._id}>
                          {ch.label || ch.phoneNumber || ch._id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                    No WhatsApp channel connected. Connect one in Workspace Settings.
                  </p>
                )}
              </div>
            </div>

            {/* Audience Filter */}
            <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-sm">Audience Filter</Label>
                <Badge variant="secondary" className="gap-1.5 text-xs">
                  <Users className="size-3.5" />
                  <span>
                    {recipients.length} recipient{recipients.length === 1 ? "" : "s"}
                  </span>
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  value={audienceFilter}
                  onValueChange={(val) => setAudienceFilter(val as AudienceFilter)}
                  disabled={isSending}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All with Phone</SelectItem>
                    <SelectItem value="stage">By Pipeline Stage</SelectItem>
                    <SelectItem value="tag">By Tag</SelectItem>
                  </SelectContent>
                </Select>

                {audienceFilter === "stage" && (
                  <Select
                    value={effectiveStageId}
                    onValueChange={setTargetStageId}
                    disabled={isSending}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select pipeline stage" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableStages.map((st) => (
                        <SelectItem key={st.id} value={st.id}>
                          {st.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {audienceFilter === "tag" && (
                  <Input
                    value={targetTag}
                    onChange={(e) => setTargetTag(e.target.value)}
                    placeholder="Enter tag (e.g. vip)..."
                    disabled={isSending}
                  />
                )}
              </div>

              {audienceFilter === "tag" && availableTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {availableTags.slice(0, 12).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      disabled={isSending}
                      onClick={() => setTargetTag(tag)}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                        targetTag.trim().toLowerCase() === tag.toLowerCase()
                          ? "border-primary bg-primary/10 font-medium text-primary"
                          : "bg-background text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}

              {/* Recipient preview */}
              <div className="text-xs text-muted-foreground">
                {recipients.length === 0 ? (
                  <span>No contacts with phone numbers match this filter.</span>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-foreground">Preview:</span>
                    {recipients.slice(0, 5).map((r) => (
                      <Badge key={r._id} variant="outline" className="text-[11px] font-normal">
                        {r.name} ({r.phone})
                      </Badge>
                    ))}
                    {recipients.length > 5 && (
                      <span>+{recipients.length - 5} more</span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Message Template + Preview */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="broadcast-message">Message</Label>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSending}
                      onClick={() => handleInsertVariable("[name]")}
                      className="h-6 cursor-pointer px-2 text-[11px]"
                    >
                      + [name]
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSending}
                      onClick={() => handleInsertVariable("[company]")}
                      className="h-6 cursor-pointer px-2 text-[11px]"
                    >
                      + [company]
                    </Button>
                  </div>
                </div>
                <Textarea
                  ref={textareaRef}
                  id="broadcast-message"
                  rows={5}
                  value={messageTemplate}
                  onChange={(e) => setMessageTemplate(e.target.value)}
                  placeholder="Write your WhatsApp message..."
                  disabled={isSending}
                />
              </div>

              <div className="space-y-2">
                <Label>
                  Live Preview{" "}
                  <span className="font-normal text-muted-foreground">
                    ({recipients[0]?.name ?? "Sample: Alex"})
                  </span>
                </Label>
                <div className="min-h-[120px] whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 text-sm">
                  {previewText || (
                    <span className="text-muted-foreground">
                      Message preview will appear here...
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t pt-4">
              <div className="text-xs text-muted-foreground">
                {isSending
                  ? `Sending ${sendingProgress.current} / ${sendingProgress.total}...`
                  : "Messages are sent sequentially with 250ms spacing."}
              </div>
              <Button
                type="submit"
                disabled={
                  isSending ||
                  !activeChannel ||
                  !campaignName.trim() ||
                  !messageTemplate.trim() ||
                  recipients.length === 0
                }
                className="cursor-pointer gap-1.5"
              >
                <Send className="size-3.5" />
                <span>
                  {isSending
                    ? `Sending ${sendingProgress.current} / ${sendingProgress.total}...`
                    : `Send to ${recipients.length} Contact${recipients.length === 1 ? "" : "s"}`}
                </span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Campaign History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Campaign History</CardTitle>
          <CardDescription>
            Past WhatsApp broadcasts and their delivery counts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {broadcasts.length === 0 ? (
            <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              No broadcasts sent yet. Create your first campaign above.
            </div>
          ) : (
            <div className="space-y-2.5">
              {broadcasts.map((b) => {
                const isHighlighted = Boolean(
                  highlightLabel &&
                    b.name.toLowerCase().includes(highlightLabel.toLowerCase()),
                );
                return (
                <div
                  key={b._id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5 ${
                    isHighlighted ? "ring-2 ring-primary bg-primary/5" : ""
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium">{b.name}</span>
                      {b.isDemo && (
                        <Badge
                          variant="outline"
                          className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                        >
                          Demo
                        </Badge>
                      )}
                      <Badge
                        variant={
                          b.status === "completed"
                            ? "secondary"
                            : b.status === "failed"
                              ? "destructive"
                              : "outline"
                        }
                        className="gap-1 text-[11px] capitalize"
                      >
                        {b.status === "completed" ? (
                          <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                        ) : b.status === "failed" ? (
                          <XCircle className="size-3" />
                        ) : (
                          <Clock className="size-3" />
                        )}
                        <span>{b.status}</span>
                      </Badge>
                      {b.targetStageId && (
                        <Badge variant="outline" className="text-[10px]">
                          Stage: {b.targetStageId}
                        </Badge>
                      )}
                      {b.targetTag && (
                        <Badge variant="outline" className="text-[10px]">
                          Tag: {b.targetTag}
                        </Badge>
                      )}
                    </div>
                    <p className="line-clamp-1 text-xs text-muted-foreground">
                      {b.messageTemplate}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right text-xs">
                      <div className="font-medium">
                        {b.sentCount} / {b.recipientCount} sent
                      </div>
                      <div className="text-muted-foreground">
                        {b.failedCount > 0 && (
                          <span className="mr-2 text-destructive">
                            {b.failedCount} failed
                          </span>
                        )}
                        <span>{formatBroadcastTime(b.completedAt ?? b.createdAt)}</span>
                      </div>
                    </div>

                    <ConfirmDeleteButton
                      itemType="broadcast"
                      itemName={b.name}
                      size="icon"
                      className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                      onConfirm={() => void handleDeleteBroadcast(b._id)}
                    />
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
