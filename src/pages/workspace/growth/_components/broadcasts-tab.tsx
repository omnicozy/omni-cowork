import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Megaphone,
  Save,
  Send,
  ShieldCheck,
  Square,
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
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

const WA_GATEWAY_URL = (
  import.meta.env.VITE_WA_GATEWAY_URL ?? "http://127.0.0.1:3215"
).replace(/\/$/, "");

type AudienceFilter = "all" | "stage" | "tag";

function computeDelayBoundsMs(
  intervalSeconds: number,
  randomJitter: boolean,
): { minMs: number; maxMs: number } {
  const baseMs = Math.min(300, Math.max(1, Math.round(intervalSeconds))) * 1000;
  if (!randomJitter) {
    return { minMs: baseMs, maxMs: baseMs };
  }
  return {
    minMs: Math.max(500, Math.round(baseMs * 0.75)),
    maxMs: Math.round(baseMs * 1.25),
  };
}

function pickJitteredDelayMs(
  intervalSeconds: number,
  randomJitter: boolean,
): number {
  const { minMs, maxMs } = computeDelayBoundsMs(intervalSeconds, randomJitter);
  if (minMs >= maxMs) return minMs;
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

function formatSecondsShort(ms: number): string {
  return (ms / 1000).toFixed(1).replace(/\.0$/, "");
}

function formatDelayRangeLabel(
  intervalSeconds: number,
  randomJitter: boolean,
): string {
  const { minMs, maxMs } = computeDelayBoundsMs(intervalSeconds, randomJitter);
  if (minMs === maxMs) {
    return `${formatSecondsShort(minMs)}s fixed`;
  }
  return `${formatSecondsShort(minMs)}s–${formatSecondsShort(maxMs)}s random`;
}

function formatEstimatedDuration(
  recipientCount: number,
  intervalSeconds: number,
): string {
  if (recipientCount <= 1) return "< 5s";
  const totalSeconds = (recipientCount - 1) * intervalSeconds;
  if (totalSeconds < 60) return `~${totalSeconds}s`;
  const mins = Math.ceil(totalSeconds / 60);
  if (mins < 60) return `~${mins} min`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `~${hrs}h ${remMins}m` : `~${hrs}h`;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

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
  const settings = useQuery(api.crm.getSettings, { workspaceId });

  const createBroadcast = useMutation(api.crm.createBroadcast);
  const reserveBroadcastMessageSlot = useMutation(
    api.crm.reserveBroadcastMessageSlot,
  );
  const recordBroadcastStepResult = useMutation(
    api.crm.recordBroadcastStepResult,
  );
  const completeBroadcast = useMutation(api.crm.completeBroadcast);
  const deleteBroadcast = useMutation(api.crm.deleteBroadcast);
  const updateBroadcastSettings = useMutation(api.crm.updateBroadcastSettings);

  const [campaignName, setCampaignName] = useState("");
  const [selectedChannelId, setSelectedChannelId] =
    useState<Id<"whatsappChannels"> | null>(null);
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>("all");
  const [targetStageId, setTargetStageId] = useState("");
  const [targetTag, setTargetTag] = useState("");
  const [messageTemplate, setMessageTemplate] = useState(
    "Hi [name], quick update from our team!",
  );
  const [intervalSecondsText, setIntervalSecondsText] = useState("8");
  const [randomJitter, setRandomJitter] = useState(true);
  const [dailyLimitEnabled, setDailyLimitEnabled] = useState(true);
  const [dailyLimitText, setDailyLimitText] = useState("50");
  const [guardrailsSyncedKey, setGuardrailsSyncedKey] = useState("");
  const [savingGuardrails, setSavingGuardrails] = useState(false);

  const [sendingProgress, setSendingProgress] = useState<{
    current: number;
    total: number;
    waitingSeconds?: string | null;
  } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastDraftIdRef = useRef<string | null>(null);
  const stopRequestedRef = useRef(false);
  const sleepAbortRef = useRef<AbortController | null>(null);

  if (settings) {
    const key = [
      settings.updatedAt,
      settings.broadcastIntervalSeconds,
      settings.broadcastJitterEnabled,
      settings.broadcastDailyLimitEnabled,
      settings.broadcastDailyLimit,
    ].join(":");
    if (key !== guardrailsSyncedKey) {
      setGuardrailsSyncedKey(key);
      setIntervalSecondsText(String(settings.broadcastIntervalSeconds));
      setRandomJitter(settings.broadcastJitterEnabled);
      setDailyLimitEnabled(settings.broadcastDailyLimitEnabled);
      setDailyLimitText(String(settings.broadcastDailyLimit));
    }
  }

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

  const parsedIntervalSeconds = Math.min(
    300,
    Math.max(1, Math.round(Number(intervalSecondsText) || 8)),
  );
  const parsedDailyLimit = Math.min(
    5000,
    Math.max(1, Math.round(Number(dailyLimitText) || 50)),
  );
  const sentToday = settings?.broadcastDailySentCount ?? 0;
  const remainingToday = dailyLimitEnabled
    ? Math.max(0, parsedDailyLimit - sentToday)
    : null;
  const dailyLimitReached =
    dailyLimitEnabled && remainingToday !== null && remainingToday <= 0;

  const plannedRecipients = useMemo(() => {
    if (!dailyLimitEnabled || remainingToday === null) return recipients;
    return recipients.slice(0, remainingToday);
  }, [recipients, dailyLimitEnabled, remainingToday]);

  const isDailyLimitDirty = Boolean(
    settings &&
      (dailyLimitEnabled !== settings.broadcastDailyLimitEnabled ||
        parsedDailyLimit !== settings.broadcastDailyLimit),
  );
  const isGuardrailsDirty = Boolean(
    settings &&
      (parsedIntervalSeconds !== settings.broadcastIntervalSeconds ||
        randomJitter !== settings.broadcastJitterEnabled ||
        isDailyLimitDirty),
  );

  const handleSaveGuardrails = async () => {
    setSavingGuardrails(true);
    try {
      await updateBroadcastSettings({
        workspaceId,
        broadcastIntervalSeconds: parsedIntervalSeconds,
        broadcastJitterEnabled: randomJitter,
        broadcastDailyLimitEnabled: dailyLimitEnabled,
        broadcastDailyLimit: parsedDailyLimit,
      });
      toast.success("Broadcast pacing and daily limit saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save broadcast guardrails"));
    } finally {
      setSavingGuardrails(false);
    }
  };

  const handleStopBroadcast = () => {
    stopRequestedRef.current = true;
    sleepAbortRef.current?.abort();
    toast.info("Stopping broadcast...");
  };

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
    if (dailyLimitReached || plannedRecipients.length === 0) {
      toast.error(
        `Daily WhatsApp broadcast limit reached (${sentToday}/${parsedDailyLimit} sent today). Increase the limit or try again tomorrow.`,
      );
      return;
    }

    stopRequestedRef.current = false;
    const abortController = new AbortController();
    sleepAbortRef.current = abortController;

    setSendingProgress({
      current: 0,
      total: plannedRecipients.length,
      waitingSeconds: null,
    });
    let broadcastId: Id<"crmBroadcasts"> | null = null;
    let sentCount = 0;
    let failedCount = 0;
    let gatewayOffline = false;
    let stoppedByUser = false;
    let stoppedByLimit = false;

    try {
      if (isDailyLimitDirty) {
        await updateBroadcastSettings({
          workspaceId,
          broadcastIntervalSeconds: parsedIntervalSeconds,
          broadcastJitterEnabled: randomJitter,
          broadcastDailyLimitEnabled: dailyLimitEnabled,
          broadcastDailyLimit: parsedDailyLimit,
        });
      }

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
        intervalSeconds: parsedIntervalSeconds,
        randomJitter,
      });

      const basePath =
        activeChannel.scope === "agent" && activeChannel.agentId
          ? `/sessions/${activeChannel.agentId}`
          : `/channels/${activeChannel._id}`;

      for (let i = 0; i < plannedRecipients.length; i += 1) {
        if (stopRequestedRef.current) {
          stoppedByUser = true;
          break;
        }

        const recipient = plannedRecipients[i];
        setSendingProgress({
          current: i + 1,
          total: plannedRecipients.length,
          waitingSeconds: null,
        });

        const slot = await reserveBroadcastMessageSlot({
          broadcastId,
          workspaceId,
        });
        if (!slot.allowed) {
          stoppedByLimit = true;
          toast.warning(
            slot.reason || "Daily WhatsApp broadcast limit reached.",
          );
          break;
        }

        const text = renderBroadcastMessage(messageTemplate.trim(), recipient);
        let delivered = false;

        try {
          const res = await fetch(`${WA_GATEWAY_URL}${basePath}/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ phone: recipient.phone, text }),
          });
          if (res.ok) {
            delivered = true;
            sentCount += 1;
          } else {
            failedCount += 1;
          }
        } catch {
          failedCount += 1;
          gatewayOffline = true;
        }

        await recordBroadcastStepResult({
          broadcastId,
          workspaceId,
          delivered,
        });

        if (stopRequestedRef.current) {
          stoppedByUser = true;
          break;
        }

        if (i < plannedRecipients.length - 1) {
          const delayMs = pickJitteredDelayMs(
            parsedIntervalSeconds,
            randomJitter,
          );
          setSendingProgress({
            current: i + 1,
            total: plannedRecipients.length,
            waitingSeconds: formatSecondsShort(delayMs),
          });
          const finishedWait = await sleepWithAbort(
            delayMs,
            abortController.signal,
          );
          if (!finishedWait || stopRequestedRef.current) {
            stoppedByUser = true;
            break;
          }
        }
      }

      const finalStatus =
        stoppedByUser || stoppedByLimit
          ? "stopped"
          : sentCount === 0 && failedCount > 0
            ? "failed"
            : "completed";

      await completeBroadcast({
        broadcastId,
        workspaceId,
        sentCount,
        failedCount,
        status: finalStatus,
      });

      if (stoppedByUser) {
        toast.info(
          `Broadcast stopped: ${sentCount} sent before pause${failedCount > 0 ? `, ${failedCount} failed` : ""}.`,
        );
      } else if (stoppedByLimit) {
        toast.warning(
          `Daily broadcast cap reached after ${sentCount} sent message${sentCount === 1 ? "" : "s"}.`,
        );
      } else if (gatewayOffline && sentCount === 0) {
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
          failedCount,
          status: "failed",
        }).catch(() => {});
      }
      toast.error(getErrorMessage(error, "Could not send broadcast"));
    } finally {
      sleepAbortRef.current = null;
      stopRequestedRef.current = false;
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

            {/* Anti-Ban Pacing & Daily Limit */}
            <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-emerald-500" />
                  <Label className="text-sm">
                    Anti-Ban Pacing &amp; Daily Limit
                  </Label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={dailyLimitReached ? "destructive" : "secondary"}
                    className="text-[11px]"
                  >
                    {dailyLimitEnabled
                      ? `${sentToday} / ${parsedDailyLimit} sent today · ${remainingToday} left`
                      : `${sentToday} sent today · No daily cap`}
                  </Badge>
                  {isGuardrailsDirty && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSending || savingGuardrails}
                      onClick={() => void handleSaveGuardrails()}
                      className="h-6 cursor-pointer gap-1 px-2 text-[11px]"
                    >
                      <Save className="size-3" />
                      <span>
                        {savingGuardrails ? "Saving..." : "Save Defaults"}
                      </span>
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label
                    htmlFor="broadcast-send-interval"
                    className="text-xs text-muted-foreground"
                  >
                    Send Interval (seconds)
                  </Label>
                  <Input
                    id="broadcast-send-interval"
                    type="number"
                    min={1}
                    max={300}
                    value={intervalSecondsText}
                    onChange={(e) => setIntervalSecondsText(e.target.value)}
                    disabled={isSending}
                    className="h-8 text-sm"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Spacing:{" "}
                    <span className="font-medium text-foreground">
                      {formatDelayRangeLabel(
                        parsedIntervalSeconds,
                        randomJitter,
                      )}
                    </span>
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-md border bg-background/60 px-3 py-2">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="broadcast-random-jitter"
                      className="text-xs font-medium"
                    >
                      Random Jitter (±25%)
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Slight random delay to avoid spam detection
                    </p>
                  </div>
                  <Switch
                    id="broadcast-random-jitter"
                    checked={randomJitter}
                    onCheckedChange={setRandomJitter}
                    disabled={isSending}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor="broadcast-daily-limit"
                      className="text-xs text-muted-foreground"
                    >
                      Max Messages / Day
                    </Label>
                    <Switch
                      aria-label="Enable maximum messages per day"
                      checked={dailyLimitEnabled}
                      onCheckedChange={setDailyLimitEnabled}
                      disabled={isSending}
                    />
                  </div>
                  <Input
                    id="broadcast-daily-limit"
                    type="number"
                    min={1}
                    max={5000}
                    value={dailyLimitText}
                    onChange={(e) => setDailyLimitText(e.target.value)}
                    disabled={isSending || !dailyLimitEnabled}
                    className="h-8 text-sm"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {dailyLimitEnabled
                      ? `Stops safely at ${parsedDailyLimit}/day`
                      : "Daily cap disabled"}
                  </p>
                </div>
              </div>

              {dailyLimitReached && recipients.length > 0 && (
                <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span>
                    Daily WhatsApp broadcast limit reached ({sentToday}/
                    {parsedDailyLimit} sent today). Raise the daily limit above
                    or try again tomorrow.
                  </span>
                </div>
              )}

              {!dailyLimitReached &&
                dailyLimitEnabled &&
                remainingToday !== null &&
                recipients.length > remainingToday && (
                  <div className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    <span>
                      {recipients.length} contacts match, but only{" "}
                      {remainingToday} message
                      {remainingToday === 1 ? "" : "s"} remain in today&apos;s
                      daily quota. Only the first {plannedRecipients.length} will
                      be sent now.
                    </span>
                  </div>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <div className="text-xs text-muted-foreground">
                {isSending
                  ? sendingProgress.waitingSeconds
                    ? `Sent ${sendingProgress.current} / ${sendingProgress.total} · Waiting ~${sendingProgress.waitingSeconds}s before next send...`
                    : `Sending ${sendingProgress.current} / ${sendingProgress.total}...`
                  : `Pacing: ${formatDelayRangeLabel(parsedIntervalSeconds, randomJitter)} · Est. ${formatEstimatedDuration(plannedRecipients.length, parsedIntervalSeconds)}`}
              </div>
              <div className="flex items-center gap-2">
                {isSending && (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={handleStopBroadcast}
                    className="cursor-pointer gap-1.5"
                  >
                    <Square className="size-3.5 fill-current" />
                    <span>Stop</span>
                  </Button>
                )}
                <Button
                  type="submit"
                  disabled={
                    isSending ||
                    !activeChannel ||
                    !campaignName.trim() ||
                    !messageTemplate.trim() ||
                    recipients.length === 0 ||
                    dailyLimitReached ||
                    plannedRecipients.length === 0
                  }
                  className="cursor-pointer gap-1.5"
                >
                  <Send className="size-3.5" />
                  <span>
                    {isSending
                      ? `Sending ${sendingProgress.current} / ${sendingProgress.total}...`
                      : plannedRecipients.length < recipients.length
                        ? `Send to ${plannedRecipients.length} of ${recipients.length} (Daily Cap)`
                        : `Send to ${plannedRecipients.length} Contact${plannedRecipients.length === 1 ? "" : "s"}`}
                  </span>
                </Button>
              </div>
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
                        ) : b.status === "stopped" ? (
                          <Square className="size-3 text-amber-500" />
                        ) : (
                          <Clock className="size-3" />
                        )}
                        <span>{b.status}</span>
                      </Badge>
                      {b.intervalSeconds !== undefined && (
                        <Badge variant="outline" className="text-[10px]">
                          {b.intervalSeconds}s{" "}
                          {b.randomJitter ? "±25% jitter" : "fixed"}
                        </Badge>
                      )}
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
