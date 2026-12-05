import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Megaphone,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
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
    .replace(/\[name\]|\{\{\s*name\s*\}\}/gi, recipient.name || "there")
    .replace(/\[company\]|\{\{\s*company\s*\}\}/gi, recipient.company || "your team");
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

export type BroadcastFollowUpStep = {
  id: string;
  delayHours: number;
  messageTemplate: string;
};

export type BroadcastCopilotDraft = {
  id: string;
  name?: string;
  targetStageId?: string;
  targetTag?: string;
  messageTemplate?: string;
  followUpSteps?: Array<{ delayHours: number; messageTemplate: string }>;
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
  const templates = useQuery(api.crm.listTemplates, { workspaceId });
  const enrollments = useQuery(api.crm.listSequenceEnrollments, { workspaceId });
  const attribution = useQuery(api.crm.getRevenueAttributionSummary, {
    workspaceId,
  });
  const utmStats = useQuery(api.crm.getCampaignAttributionStats, {
    workspaceId,
  });

  const createBroadcast = useMutation(api.crm.createBroadcast);
  const syncTemplates = useMutation(api.crm.syncTemplates);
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
  const [selectedTemplateId, setSelectedTemplateId] =
    useState<Id<"crmTemplates"> | null>(null);
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [messageTemplate, setMessageTemplate] = useState(
    "Hi [name], quick update from our team!",
  );
  const [followUpSteps, setFollowUpSteps] = useState<BroadcastFollowUpStep[]>([]);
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
    if (Array.isArray(copilotDraft.followUpSteps)) {
      setFollowUpSteps(
        copilotDraft.followUpSteps.slice(0, 5).map((s, idx) => ({
          id: `copilot_step_${idx + 1}`,
          delayHours: Math.max(1, Math.min(720, Math.round(s.delayHours || 24))),
          messageTemplate: s.messageTemplate,
        })),
      );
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

  const { recipients, excludedOptOutCount } = useMemo(() => {
    const list = contacts ?? [];
    const matched = list.filter((c) => {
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
    const active = matched.filter((c) => !c.optedOut);
    return {
      recipients: active,
      excludedOptOutCount: matched.length - active.length,
    };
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
        ...(selectedTemplateId ? { templateId: selectedTemplateId } : {}),
        messageTemplate: messageTemplate.trim(),
        targetStageId:
          audienceFilter === "stage" && effectiveStageId
            ? effectiveStageId
            : undefined,
        targetTag:
          audienceFilter === "tag" && effectiveTag ? effectiveTag : undefined,
        intervalSeconds: parsedIntervalSeconds,
        randomJitter,
        ...(followUpSteps.some((s) => s.messageTemplate.trim())
          ? {
              followUpSteps: followUpSteps
                .filter((s) => s.messageTemplate.trim().length > 0)
                .map((s) => ({
                  id: s.id,
                  delayHours: s.delayHours,
                  messageTemplate: s.messageTemplate.trim(),
                })),
            }
          : {}),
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
          contactId: recipient._id,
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
                    No WhatsApp channel connected.{" "}
                    <Link
                      to={`/w/${workspaceId}/settings`}
                      className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
                    >
                      Connect one in Connections &amp; Defaults
                    </Link>
                    .
                  </p>
                )}
              </div>
            </div>

            {/* Audience Filter */}
            <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-sm">Audience Filter</Label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {excludedOptOutCount > 0 && (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300"
                    >
                      {excludedOptOutCount} opted-out excluded
                    </Badge>
                  )}
                  <Badge variant="secondary" className="gap-1.5 text-xs">
                    <Users className="size-3.5" />
                    <span>
                      {recipients.length} recipient{recipients.length === 1 ? "" : "s"}
                    </span>
                  </Badge>
                </div>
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

            {/* Template Picker */}
            <div className="flex flex-wrap items-end justify-between gap-2 rounded-lg border bg-muted/10 p-3">
              <div className="min-w-[220px] flex-1 space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Use Approved / Synced Template (optional)
                </Label>
                <Select
                  value={selectedTemplateId ?? "custom"}
                  onValueChange={(val) => {
                    if (val === "custom") {
                      setSelectedTemplateId(null);
                      return;
                    }
                    const tpl = (templates ?? []).find((t) => t._id === val);
                    if (tpl) {
                      setSelectedTemplateId(tpl._id);
                      setMessageTemplate(tpl.body);
                      if (!campaignName.trim()) {
                        setCampaignName(tpl.name.replace(/_/g, " "));
                      }
                    }
                  }}
                  disabled={isSending}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Custom message" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="custom">Custom message</SelectItem>
                    {(templates ?? []).map((tpl) => (
                      <SelectItem key={tpl._id} value={tpl._id}>
                        {tpl.name} ({tpl.status})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSending || syncingTemplates}
                onClick={async () => {
                  setSyncingTemplates(true);
                  try {
                    const res = await syncTemplates({
                      workspaceId,
                      ...(activeChannel ? { channelId: activeChannel._id } : {}),
                    });
                    toast.success(
                      res.seeded > 0
                        ? `Synced ${res.seeded} starter templates`
                        : `Synced ${res.synced} templates`,
                    );
                  } catch (err) {
                    toast.error(getErrorMessage(err, "Could not sync templates"));
                  } finally {
                    setSyncingTemplates(false);
                  }
                }}
                className="h-8 cursor-pointer text-xs"
              >
                {syncingTemplates ? "Syncing..." : "Sync Templates"}
              </Button>
            </div>

            {/* Message Template + Talk-to-Design Mobile WhatsApp Preview */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="broadcast-message">Step 1 — Initial Message</Label>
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

                {/* Timed Follow-Up Sequence Builder */}
                <div className="space-y-2.5 rounded-lg border bg-muted/15 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <Label className="text-xs font-semibold">
                        Timed Follow-Up Sequence
                      </Label>
                      <p className="text-[11px] text-muted-foreground">
                        Auto-sends if the lead hasn&apos;t replied. Stops immediately on reply or STOP.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSending || followUpSteps.length >= 5}
                      onClick={() =>
                        setFollowUpSteps((prev) => [
                          ...prev,
                          {
                            id: `step_${Date.now()}_${prev.length + 1}`,
                            delayHours: prev.length === 0 ? 24 : 48,
                            messageTemplate:
                              "Hi [name], just checking in—did you get a chance to see our message?",
                          },
                        ])
                      }
                      className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                    >
                      <Plus className="size-3" />
                      <span>Add Follow-Up</span>
                    </Button>
                  </div>

                  {followUpSteps.length > 0 && (
                    <div className="space-y-2">
                      {followUpSteps.map((step, idx) => (
                        <div
                          key={step.id}
                          className="space-y-1.5 rounded-md border bg-background p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Badge variant="secondary" className="text-[10px]">
                                Step {idx + 2}
                              </Badge>
                              <Select
                                value={String(step.delayHours)}
                                onValueChange={(val) =>
                                  setFollowUpSteps((prev) =>
                                    prev.map((s) =>
                                      s.id === step.id
                                        ? { ...s, delayHours: Number(val) }
                                        : s,
                                    ),
                                  )
                                }
                                disabled={isSending}
                              >
                                <SelectTrigger className="h-7 w-[140px] text-[11px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="12">Wait 12 hours</SelectItem>
                                  <SelectItem value="24">Wait 24 hours</SelectItem>
                                  <SelectItem value="48">Wait 48 hours</SelectItem>
                                  <SelectItem value="72">Wait 3 days</SelectItem>
                                  <SelectItem value="168">Wait 7 days</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              disabled={isSending}
                              onClick={() =>
                                setFollowUpSteps((prev) =>
                                  prev.filter((s) => s.id !== step.id),
                                )
                              }
                              className="size-6 cursor-pointer text-muted-foreground hover:text-destructive"
                              aria-label="Remove follow-up step"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                          <Textarea
                            rows={2}
                            value={step.messageTemplate}
                            onChange={(e) =>
                              setFollowUpSteps((prev) =>
                                prev.map((s) =>
                                  s.id === step.id
                                    ? { ...s, messageTemplate: e.target.value }
                                    : s,
                                ),
                              )
                            }
                            placeholder="Write follow-up message..."
                            disabled={isSending}
                            className="text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Mobile WhatsApp Phone Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>
                    Live WhatsApp Preview{" "}
                    <span className="font-normal text-muted-foreground">
                      ({recipients[0]?.name ?? "Sample: Alex"})
                    </span>
                  </Label>
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Sparkles className="size-3 text-primary" />
                    Talk-to-Design via Right Pane
                  </span>
                </div>
                <div className="mx-auto max-w-[340px] overflow-hidden rounded-2xl border bg-zinc-950 text-zinc-100 shadow-sm">
                  <div className="flex items-center gap-2 border-b border-zinc-800 bg-emerald-950/80 px-3.5 py-2.5">
                    <div className="flex size-7 items-center justify-center rounded-full bg-emerald-600 text-xs font-semibold text-white">
                      {(activeChannel?.label ?? "WA").slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold">
                        {activeChannel?.displayName ??
                          activeChannel?.label ??
                          "Business WhatsApp"}
                      </div>
                      <div className="text-[10px] text-emerald-300/80">
                        To: {recipients[0]?.name ?? "Alex"}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-2.5 bg-zinc-900/70 p-3">
                    <div className="ml-auto max-w-[88%] rounded-xl rounded-tr-xs bg-emerald-800/80 px-3 py-2 text-xs leading-relaxed text-zinc-50 shadow-xs">
                      <p className="whitespace-pre-wrap break-words">
                        {previewText || (
                          <span className="text-zinc-300/70">
                            Preview will appear here...
                          </span>
                        )}
                      </p>
                      <div className="mt-1 text-right text-[9px] text-emerald-200/70">
                        Now ✓✓
                      </div>
                    </div>

                    {followUpSteps.map((step, idx) => (
                      <div
                        key={step.id}
                        className="ml-auto max-w-[88%] rounded-xl rounded-tr-xs border border-emerald-500/30 bg-emerald-950/60 px-3 py-2 text-xs leading-relaxed text-zinc-100"
                      >
                        <div className="mb-1 flex items-center gap-1 text-[10px] font-medium text-emerald-300">
                          <Clock className="size-2.5" />
                          <span>
                            Follow-up #{idx + 1} · +{step.delayHours}h (if no reply)
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap break-words">
                          {renderBroadcastMessage(
                            step.messageTemplate,
                            recipients[0] ?? { name: "Alex", company: "Acme Co" },
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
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
                      {b.followUpSteps && b.followUpSteps.length > 0 && (
                        <Badge variant="secondary" className="text-[10px]">
                          +{b.followUpSteps.length} follow-up
                          {b.followUpSteps.length === 1 ? "" : "s"}
                        </Badge>
                      )}
                      {(() => {
                        const bEnr = (enrollments ?? []).filter(
                          (e) => e.broadcastId === b._id,
                        );
                        if (bEnr.length === 0) return null;
                        const activeCount = bEnr.filter(
                          (e) => e.status === "active",
                        ).length;
                        const repliedCount = bEnr.filter(
                          (e) => e.status === "replied",
                        ).length;
                        return (
                          <Badge variant="outline" className="text-[10px]">
                            Seq: {activeCount} active · {repliedCount} replied
                          </Badge>
                        );
                      })()}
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

      {/* Closed-Loop Revenue Attribution */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <TrendingUp className="size-4 text-emerald-500" />
                <span>Top Performing Sources (Won Revenue)</span>
              </CardTitle>
              <CardDescription>
                Tracks which Forms, WhatsApp Rotators, and Broadcasts convert into Won deals—automatically feeding winners into Company Brain.
              </CardDescription>
            </div>
            {attribution && (
              <Badge variant="secondary" className="text-xs">
                {attribution.totalWonDeals} Won · {attribution.currency}{" "}
                {attribution.totalWonValue.toLocaleString()}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {!attribution || attribution.bySource.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No attributed deals yet. Leads from Forms, Rotator Links, and Broadcasts will appear here as they move to Won.
            </p>
          ) : (
            <div className="space-y-2">
              {attribution.bySource.map((row) => (
                <div
                  key={`${row.sourceType}:${row.sourceName}`}
                  className="flex items-center justify-between gap-3 rounded-lg border p-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {row.sourceType}
                    </Badge>
                    <span className="font-medium">{row.sourceName}</span>
                  </div>
                  <div className="flex items-center gap-3 text-muted-foreground">
                    <span>
                      {row.wonDeals} / {row.totalDeals} won
                    </span>
                    <span className="font-semibold text-foreground">
                      {attribution.currency} {row.wonValue.toLocaleString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Campaign UTM Attribution & ROI */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="size-4 text-primary" />
            <span>Campaign UTM Attribution &amp; ROI</span>
          </CardTitle>
          <CardDescription>
            Compare leads, conversion rates, pipeline value, and won revenue across ad campaigns (utm_source / utm_campaign).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!utmStats || utmStats.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No UTM-tagged leads yet. Add ?utm_source=...&amp;utm_campaign=... to your Form or WhatsApp links to track campaign ROI.
            </p>
          ) : (
            <div className="space-y-2">
              {utmStats.map((row) => {
                const conv = row.leads > 0 ? Math.round((row.wonCount / row.leads) * 100) : 0;
                return (
                  <div
                    key={row.key}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px]">
                        {row.utmSource}
                      </Badge>
                      <span className="font-medium">{row.utmCampaign}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                      <span>{row.leads} leads</span>
                      <span>
                        {row.wonCount} won ({conv}%)
                      </span>
                      <span className="font-semibold text-foreground">
                        {attribution?.currency ?? "IDR"} {row.wonRevenue.toLocaleString()}
                      </span>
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
