import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowDown,
  ArrowUp,
  BellRing,
  Bot,
  FileText,
  Kanban,
  Megaphone,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton, ConfirmDeleteDialog } from "@/components/confirm-delete.tsx";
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
import {
  ALL_SALES_OPS_MODULES,
  resolveIndustryEdition,
  type SalesOpsTabKey,
} from "@/lib/workspace-editions.ts";

const WA_GATEWAY_URL = (
  import.meta.env.VITE_WA_GATEWAY_URL ?? "http://127.0.0.1:3215"
).replace(/\/$/, "");

type EditableStage = {
  id: string;
  name: string;
  color: string;
  order: number;
};

const STAGE_COLORS = [
  "#6366f1",
  "#0ea5e9",
  "#f59e0b",
  "#8b5cf6",
  "#10b981",
  "#ef4444",
  "#ec4899",
  "#64748b",
];

function slugifyStageId(name: string, existingIds: Set<string>): string {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "stage";
  if (!existingIds.has(base)) return base;
  let n = 2;
  while (existingIds.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

export default function SettingsTab({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const pipelines = useQuery(api.crm.listPipelines, { workspaceId });
  const workspace = useQuery(api.workspaces.get, { workspaceId });
  const updateWorkspaceProfile = useMutation(api.workspaces.updateProfile);
  const settings = useQuery(api.crm.getSettings, { workspaceId });
  const demoStatus = useQuery(api.crm.getDemoStatus, { workspaceId });
  const channelsData = useQuery(api.channels.listWorkspaceChannels, { workspaceId });

  const upsertPipeline = useMutation(api.crm.upsertPipeline);
  const updateSettings = useMutation(api.crm.updateSettings);
  const runSlaReassignment = useMutation(api.crm.runSlaReassignment);
  const seedDemoData = useMutation(api.crm.seedDemoData);
  const clearDemoData = useMutation(api.crm.clearDemoData);
  const updateChannelConfig = useMutation(api.channels.updateChannelConfig);
  const recordChannelTestSend = useMutation(api.channels.recordChannelTestSend);

  const [demoBusy, setDemoBusy] = useState(false);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);

  const defaultPipeline = useMemo(
    () => pipelines?.find((p) => p.isDefault) ?? pipelines?.[0] ?? null,
    [pipelines],
  );

  // Primary workspace WhatsApp channel (if connected)
  const primaryChannel = useMemo(() => {
    const channels = channelsData?.channels ?? [];
    return (
      channels.find((c) => c.scope === "workspace") ?? channels[0] ?? null
    );
  }, [channelsData]);

  // Local state for Escalation Keywords & CRM Settings
  const [keywords, setKeywords] = useState<string[]>([]);
  const [newKeyword, setNewKeyword] = useState("");
  const [autoCreateContacts, setAutoCreateContacts] = useState(true);
  const [defaultCurrency, setDefaultCurrency] = useState("USD");
  const [deviceAlertEnabled, setDeviceAlertEnabled] = useState(false);
  const [deviceAlertNumbersText, setDeviceAlertNumbersText] = useState("");
  const [deviceAlertWaitSeconds, setDeviceAlertWaitSeconds] = useState("300");
  const [deviceAlertCooldownMinutes, setDeviceAlertCooldownMinutes] =
    useState("60");
  const [broadcastIntervalSeconds, setBroadcastIntervalSeconds] = useState("8");
  const [broadcastJitterEnabled, setBroadcastJitterEnabled] = useState(true);
  const [broadcastDailyLimitEnabled, setBroadcastDailyLimitEnabled] =
    useState(true);
  const [broadcastDailyLimit, setBroadcastDailyLimit] = useState("50");
  const [restrictSalesToAssigned, setRestrictSalesToAssigned] = useState(false);
  const [slaReassignMinutes, setSlaReassignMinutes] = useState("0");
  const [metaPixelId, setMetaPixelId] = useState("");
  const [ga4MeasurementId, setGa4MeasurementId] = useState("");
  const [tiktokPixelId, setTiktokPixelId] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [runningSla, setRunningSla] = useState(false);
  const [settingsSyncedKey, setSettingsSyncedKey] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);

  // Test Send quick-check widget
  const [testPhone, setTestPhone] = useState("");
  const [testSending, setTestSending] = useState(false);

  // WhatsApp Message Templates
  const templates = useQuery(api.crm.listTemplates, { workspaceId });
  const upsertTemplate = useMutation(api.crm.upsertTemplate);
  const deleteTemplate = useMutation(api.crm.deleteTemplate);
  const syncTemplates = useMutation(api.crm.syncTemplates);
  const [tplName, setTplName] = useState("");
  const [tplCategory, setTplCategory] = useState<"marketing" | "utility" | "service">("utility");
  const [tplBody, setTplBody] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [syncingTemplates, setSyncingTemplates] = useState(false);

  if (settings) {
    const key = [
      settings.updatedAt,
      settings.escalationKeywords.join(","),
      settings.autoCreateContacts,
      settings.defaultCurrency,
      settings.deviceAlertEnabled,
      settings.deviceAlertNumbers.join(","),
      settings.deviceAlertWaitSeconds,
      settings.deviceAlertCooldownMinutes,
      settings.broadcastIntervalSeconds,
      settings.broadcastJitterEnabled,
      settings.broadcastDailyLimitEnabled,
      settings.broadcastDailyLimit,
      settings.broadcastDailySentCount,
      settings.restrictSalesToAssigned,
      settings.slaReassignMinutes,
      settings.metaPixelId,
      settings.ga4MeasurementId,
      settings.tiktokPixelId,
      settings.webhookUrl,
    ].join(":");
    if (key !== settingsSyncedKey) {
      setSettingsSyncedKey(key);
      setKeywords(settings.escalationKeywords);
      setAutoCreateContacts(settings.autoCreateContacts);
      setDefaultCurrency(settings.defaultCurrency);
      setDeviceAlertEnabled(settings.deviceAlertEnabled);
      setDeviceAlertNumbersText(settings.deviceAlertNumbers.join(", "));
      setDeviceAlertWaitSeconds(String(settings.deviceAlertWaitSeconds));
      setDeviceAlertCooldownMinutes(
        String(settings.deviceAlertCooldownMinutes),
      );
      setRestrictSalesToAssigned(Boolean(settings.restrictSalesToAssigned));
      setSlaReassignMinutes(String(settings.slaReassignMinutes ?? 0));
      setMetaPixelId(settings.metaPixelId ?? "");
      setGa4MeasurementId(settings.ga4MeasurementId ?? "");
      setTiktokPixelId(settings.tiktokPixelId ?? "");
      setWebhookUrl(settings.webhookUrl ?? "");
      setBroadcastIntervalSeconds(String(settings.broadcastIntervalSeconds));
      setBroadcastJitterEnabled(settings.broadcastJitterEnabled);
      setBroadcastDailyLimitEnabled(settings.broadcastDailyLimitEnabled);
      setBroadcastDailyLimit(String(settings.broadcastDailyLimit));
    }
  }

  // Local state for Pipeline Stages editor
  const [editingPipelineId, setEditingPipelineId] =
    useState<Id<"crmPipelines"> | null>(null);
  const [stages, setStages] = useState<EditableStage[]>([]);
  const [stagesSyncedKey, setStagesSyncedKey] = useState("");
  const [newStageName, setNewStageName] = useState("");
  const [newStageColor, setNewStageColor] = useState(STAGE_COLORS[0]);
  const [savingStages, setSavingStages] = useState(false);

  const editedPipeline = useMemo(() => {
    if (!pipelines || pipelines.length === 0) return null;
    if (editingPipelineId) {
      return (
        pipelines.find((p) => p._id === editingPipelineId) ??
        defaultPipeline
      );
    }
    return defaultPipeline;
  }, [pipelines, editingPipelineId, defaultPipeline]);

  if (editedPipeline) {
    const key = `${editedPipeline._id}:${editedPipeline.updatedAt}`;
    if (key !== stagesSyncedKey) {
      setStagesSyncedKey(key);
      setStages(
        editedPipeline.stages
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((s, idx) => ({ ...s, order: idx })),
      );
    }
  }

  const handleDefaultPipelineChange = async (pipelineId: string) => {
    const target = pipelines?.find((p) => p._id === pipelineId);
    if (!target) return;
    try {
      await upsertPipeline({
        workspaceId,
        pipelineId: target._id,
        name: target.name,
        stages: target.stages,
        isDefault: true,
      });
      toast.success(`"${target.name}" is now the default pipeline`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update default pipeline"));
    }
  };

  const handleChannelUpdate = async (patch: {
    defaultAgentId?: Id<"agents">;
    autoReplyEnabled?: boolean;
  }) => {
    if (!primaryChannel) return;
    try {
      await updateChannelConfig({
        channelId: primaryChannel._id,
        defaultAgentId: patch.defaultAgentId ?? primaryChannel.defaultAgentId,
        autoReplyEnabled:
          patch.autoReplyEnabled ?? primaryChannel.autoReplyEnabled,
        ignoreGroups: primaryChannel.ignoreGroups,
        dailyLimitEnabled: primaryChannel.dailyLimitEnabled,
        dailyLimitCount: primaryChannel.dailyLimitCount,
        scheduleEnabled: primaryChannel.scheduleEnabled,
        activeDays: primaryChannel.activeDays,
        startHour: primaryChannel.startHour,
        endHour: primaryChannel.endHour,
        timezoneOffsetMinutes: primaryChannel.timezoneOffsetMinutes,
        teamPhoneNumbers: primaryChannel.teamPhoneNumbers,
      });
      toast.success("WhatsApp CRM routing updated");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update WhatsApp routing"));
    }
  };

  const handleAddKeyword = () => {
    const cleaned = newKeyword.trim().toLowerCase();
    if (!cleaned) return;
    if (keywords.includes(cleaned)) {
      setNewKeyword("");
      return;
    }
    setKeywords((prev) => [...prev, cleaned]);
    setNewKeyword("");
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const waitSeconds = Math.min(
        3600,
        Math.max(30, Math.round(Number(deviceAlertWaitSeconds) || 300)),
      );
      const cooldownMinutes = Math.min(
        1440,
        Math.max(5, Math.round(Number(deviceAlertCooldownMinutes) || 60)),
      );
      const alertNumbers = deviceAlertNumbersText
        .split(",")
        .map((n) => n.trim())
        .filter(Boolean);
      const intervalSeconds = Math.min(
        300,
        Math.max(1, Math.round(Number(broadcastIntervalSeconds) || 8)),
      );
      const dailyLimit = Math.min(
        5000,
        Math.max(1, Math.round(Number(broadcastDailyLimit) || 50)),
      );

      await updateSettings({
        workspaceId,
        escalationKeywords: keywords,
        autoCreateContacts,
        defaultCurrency: defaultCurrency.trim() || "USD",
        deviceAlertEnabled,
        deviceAlertNumbers: alertNumbers,
        deviceAlertWaitSeconds: waitSeconds,
        deviceAlertCooldownMinutes: cooldownMinutes,
        broadcastIntervalSeconds: intervalSeconds,
        broadcastJitterEnabled,
        broadcastDailyLimitEnabled,
        broadcastDailyLimit: dailyLimit,
        restrictSalesToAssigned,
        slaReassignMinutes: Math.min(
          1440,
          Math.max(0, Math.round(Number(slaReassignMinutes) || 0)),
        ),
        metaPixelId: metaPixelId.trim(),
        ga4MeasurementId: ga4MeasurementId.trim(),
        tiktokPixelId: tiktokPixelId.trim(),
        webhookUrl: webhookUrl.trim(),
      });
      toast.success("CRM settings saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save CRM settings"));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryChannel) {
      toast.error("Connect a WhatsApp channel first");
      return;
    }
    const phone = testPhone.trim();
    if (!phone) {
      toast.error("Enter a phone number to test");
      return;
    }
    setTestSending(true);
    try {
      const basePath =
        primaryChannel.scope === "agent" && primaryChannel.agentId
          ? `/sessions/${primaryChannel.agentId}`
          : `/channels/${primaryChannel._id}`;
      const text = "Test message from Omni-Growth CRM";
      const res = await fetch(`${WA_GATEWAY_URL}${basePath}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, text }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(
          err.error || "WhatsApp Gateway returned an error on test send",
        );
        return;
      }
      await recordChannelTestSend({
        channelId: primaryChannel._id,
        phone,
        text,
      });
      toast.success(`Test message sent to ${phone}`);
      setTestPhone("");
    } catch {
      toast.error(
        "WhatsApp Gateway is offline — could not send test message.",
      );
    } finally {
      setTestSending(false);
    }
  };

  const handleAddStage = () => {
    const name = newStageName.trim();
    if (!name) return;
    const existingIds = new Set(stages.map((s) => s.id));
    const id = slugifyStageId(name, existingIds);
    setStages((prev) => [
      ...prev,
      { id, name, color: newStageColor, order: prev.length },
    ]);
    setNewStageName("");
  };

  const handleMoveStageOrder = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= stages.length) return;
    setStages((prev) => {
      const copy = prev.slice();
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy.map((s, idx) => ({ ...s, order: idx }));
    });
  };

  const handleRemoveStage = (id: string) => {
    if (stages.length <= 1) {
      toast.error("A pipeline must have at least one stage");
      return;
    }
    setStages((prev) =>
      prev
        .filter((s) => s.id !== id)
        .map((s, idx) => ({ ...s, order: idx })),
    );
  };

  const handleSaveStages = async () => {
    if (!editedPipeline) return;
    setSavingStages(true);
    try {
      await upsertPipeline({
        workspaceId,
        pipelineId: editedPipeline._id,
        name: editedPipeline.name,
        stages: stages.map((s, idx) => ({
          id: s.id,
          name: s.name.trim() || "Stage",
          color: s.color,
          order: idx,
        })),
        isDefault: editedPipeline.isDefault,
      });
      toast.success("Pipeline stages saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save pipeline stages"));
    } finally {
      setSavingStages(false);
    }
  };

  const handleLoadDemo = async () => {
    setDemoBusy(true);
    try {
      const res = await seedDemoData({ workspaceId });
      if (res.seeded) {
        toast.success("Demo Mode enabled! Sample data loaded across all CRM tabs.");
      } else {
        toast.info(res.reason ?? "Demo Mode is already active.");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not load demo data"));
    } finally {
      setDemoBusy(false);
    }
  };

  const handleClearDemo = async () => {
    try {
      await clearDemoData({ workspaceId });
      toast.success("Cleared all Demo Mode records. Real customer data was untouched.");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not clear demo data"));
    }
  };

  if (pipelines === undefined || settings === undefined) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      {/* Demo Mode */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-primary" />
              <span>Demo Mode</span>
            </CardTitle>
            <Badge
              variant={demoStatus?.active ? "default" : "secondary"}
              className="text-xs"
            >
              {demoStatus?.active ? "Demo Data Active" : "Off"}
            </Badge>
          </div>
          <CardDescription>
            Populate Omni-Growth with sample contacts, WhatsApp threads, AI stage suggestions,
            rotator links, lead forms, and broadcasts to explore how everything works. Tagged
            demo records can be cleared anytime without affecting real customer leads.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-muted-foreground">
            {demoStatus?.active ? (
              <span>
                Active sample records: {demoStatus.counts.contacts} contacts ·{" "}
                {demoStatus.counts.conversations} chats · {demoStatus.counts.tasks} tasks ·{" "}
                {demoStatus.counts.rotatorLinks} links · {demoStatus.counts.leadForms} forms ·{" "}
                {demoStatus.counts.broadcasts} broadcasts
              </span>
            ) : (
              <span>No demo records currently loaded in this workspace.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {demoStatus?.active ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="cursor-pointer gap-1.5 text-destructive hover:text-destructive"
                onClick={() => setConfirmClearDemo(true)}
              >
                <Trash2 className="size-3.5" />
                <span>Clear Demo Data</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={demoBusy}
                className="cursor-pointer gap-1.5"
                onClick={() => void handleLoadDemo()}
              >
                {demoBusy ? <Spinner className="size-3.5" /> : <Sparkles className="size-3.5" />}
                <span>Load Demo Data</span>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <ConfirmDeleteDialog
        open={confirmClearDemo}
        onOpenChange={setConfirmClearDemo}
        title="Clear CRM Demo Data?"
        description="This removes all sample contacts, conversations, tasks, AI stage suggestions, rotator links, forms, and broadcasts tagged as Demo. Your real customer leads and connected channels stay untouched."
        confirmLabel="Clear Demo Data"
        onConfirm={handleClearDemo}
      />

      {/* Routing & Defaults */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bot className="size-4 text-primary" />
            <span>Defaults &amp; AI Auto-Reply</span>
          </CardTitle>
          <CardDescription>
            Configure the default sales pipeline, AI responder, and WhatsApp
            auto-reply behavior for new customer chats.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Default Pipeline</Label>
              <Select
                value={defaultPipeline?._id ?? ""}
                onValueChange={(val) => void handleDefaultPipelineChange(val)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select default pipeline" />
                </SelectTrigger>
                <SelectContent>
                  {pipelines.map((p) => (
                    <SelectItem key={p._id} value={p._id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Default AI Agent</Label>
              {primaryChannel ? (
                <Select
                  value={primaryChannel.defaultAgentId ?? ""}
                  onValueChange={(val) =>
                    void handleChannelUpdate({
                      defaultAgentId: val as Id<"agents">,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select AI agent" />
                  </SelectTrigger>
                  <SelectContent>
                    {(channelsData?.agents ?? []).map((agent) => (
                      <SelectItem key={agent._id} value={agent._id}>
                        {agent.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                  No WhatsApp channel connected yet. Connect one in Workspace
                  Settings to pick a default AI agent.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5">
            <div className="space-y-0.5">
              <Label className="text-sm">AI Auto-Reply for New WhatsApp Chats</Label>
              <p className="text-xs text-muted-foreground">
                When enabled, your default AI agent replies automatically to
                inbound WhatsApp messages unless escalated to a human.
              </p>
            </div>
            <Switch
              disabled={!primaryChannel}
              checked={primaryChannel?.autoReplyEnabled ?? false}
              onCheckedChange={(checked) =>
                void handleChannelUpdate({ autoReplyEnabled: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5">
            <div className="space-y-0.5">
              <Label className="text-sm">Auto-Create Contacts from WhatsApp</Label>
              <p className="text-xs text-muted-foreground">
                Automatically add new WhatsApp senders to your CRM directory and
                default pipeline.
              </p>
            </div>
            <Switch
              checked={autoCreateContacts}
              onCheckedChange={setAutoCreateContacts}
            />
          </div>
        </CardContent>
      </Card>

      {/* Escalation Keywords */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="size-4 text-amber-500" />
            <span>Escalation Keywords</span>
          </CardTitle>
          <CardDescription>
            When a customer message contains any of these keywords, the
            conversation pauses AI Auto-Reply and is flagged as{" "}
            <strong>Needs Human</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {keywords.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                No escalation keywords configured.
              </span>
            ) : (
              keywords.map((kw) => (
                <Badge key={kw} variant="secondary" className="gap-1 pr-1 text-xs">
                  <span>{kw}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setKeywords((prev) => prev.filter((item) => item !== kw))
                    }
                    aria-label={`Remove keyword ${kw}`}
                    className="cursor-pointer rounded-full p-0.5 hover:bg-foreground/10"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ))
            )}
          </div>

          <div className="flex gap-2">
            <Input
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddKeyword();
                }
              }}
              placeholder="Add keyword (e.g. refund, manager, urgent)..."
              className="max-w-sm"
            />
            <Button
              type="button"
              variant="outline"
              onClick={handleAddKeyword}
              disabled={!newKeyword.trim()}
              className="cursor-pointer gap-1"
            >
              <Plus className="size-3.5" />
              <span>Add</span>
            </Button>
          </div>

          <div className="flex justify-end border-t pt-3">
            <Button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSettings()}
              className="cursor-pointer gap-1.5"
            >
              <Save className="size-3.5" />
              <span>{savingSettings ? "Saving..." : "Save Settings"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Device Down Alerts */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BellRing className="size-4 text-primary" />
            <span>Device Down Alerts</span>
          </CardTitle>
          <CardDescription>
            Notify fallback WhatsApp numbers if your connected WhatsApp device
            stays disconnected.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5">
            <div className="space-y-0.5">
              <Label className="text-sm">Enable Device Down Alerts</Label>
              <p className="text-xs text-muted-foreground">
                Send an alert message when the WhatsApp session drops offline.
              </p>
            </div>
            <Switch
              checked={deviceAlertEnabled}
              onCheckedChange={setDeviceAlertEnabled}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="device-alert-numbers">
              Fallback Numbers (comma-separated)
            </Label>
            <Input
              id="device-alert-numbers"
              value={deviceAlertNumbersText}
              onChange={(e) => setDeviceAlertNumbersText(e.target.value)}
              placeholder="e.g. 628123456789, 628987654321"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="device-alert-wait">
                Wait before notifying (seconds)
              </Label>
              <Input
                id="device-alert-wait"
                type="number"
                min={30}
                max={3600}
                value={deviceAlertWaitSeconds}
                onChange={(e) => setDeviceAlertWaitSeconds(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="device-alert-cooldown">
                Gap between notifications (minutes)
              </Label>
              <Input
                id="device-alert-cooldown"
                type="number"
                min={5}
                max={1440}
                value={deviceAlertCooldownMinutes}
                onChange={(e) => setDeviceAlertCooldownMinutes(e.target.value)}
              />
            </div>
          </div>

          <div className="flex justify-end border-t pt-3">
            <Button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSettings()}
              className="cursor-pointer gap-1.5"
            >
              <Save className="size-3.5" />
              <span>{savingSettings ? "Saving..." : "Save Alert Settings"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Sales Team Protection & Speed-to-Lead SLA */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" />
            Sales Team Protection &amp; Speed-to-Lead SLA
          </CardTitle>
          <CardDescription>
            Prevent lead poaching between sales reps and automatically rotate unclaimed leads that wait too long.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-lg border bg-muted/20 p-3">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium">
                Restrict sales reps to their own assigned leads
              </Label>
              <p className="text-xs text-muted-foreground">
                Members &amp; viewers only see Contacts and Inbox threads assigned to them. Admins &amp; Owners always see all leads.
              </p>
            </div>
            <Switch
              checked={restrictSalesToAssigned}
              onCheckedChange={setRestrictSalesToAssigned}
              className="cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sla-reassign-mins">
                Auto-reassign unclaimed New Leads after (minutes, 0 = off)
              </Label>
              <Input
                id="sla-reassign-mins"
                type="number"
                min={0}
                max={1440}
                value={slaReassignMinutes}
                onChange={(e) => setSlaReassignMinutes(e.target.value)}
                className="w-40"
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={runningSla || Number(slaReassignMinutes) <= 0}
                onClick={async () => {
                  setRunningSla(true);
                  try {
                    const res = await runSlaReassignment({ workspaceId });
                    toast.success(
                      res.reassigned > 0
                        ? `Reassigned ${res.reassigned} overdue lead(s) to the next rep.`
                        : "All New Leads are within SLA.",
                    );
                  } catch (error) {
                    toast.error(getErrorMessage(error, "Could not run SLA check"));
                  } finally {
                    setRunningSla(false);
                  }
                }}
                className="cursor-pointer gap-1.5"
              >
                <RefreshCw className="size-3.5" />
                <span>{runningSla ? "Checking..." : "Run SLA Check Now"}</span>
              </Button>
              <Button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveSettings()}
                className="cursor-pointer gap-1.5"
              >
                <Save className="size-3.5" />
                <span>{savingSettings ? "Saving..." : "Save Protection Settings"}</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Industry Edition & Module Toggles */}
      {workspace && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Kanban className="size-4 text-primary" />
              Sales &amp; Operations Modules ({resolveIndustryEdition(workspace.industry, workspace.enabledModules).edition.label})
            </CardTitle>
            <CardDescription>
              Turn modules on or off for this workspace, or switch your Marketing customer focus (B2B / B2C).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">Marketing Focus:</span>
              {(["b2c", "b2b", "both"] as const).map((ct) => (
                <Button
                  key={ct}
                  type="button"
                  size="sm"
                  variant={workspace.customerType === ct ? "default" : "outline"}
                  onClick={() =>
                    void updateWorkspaceProfile({ workspaceId, customerType: ct }).then(() =>
                      toast.success("Marketing focus updated"),
                    )
                  }
                  className="h-7 cursor-pointer text-xs uppercase"
                >
                  {ct === "both" ? "B2B & B2C" : ct}
                </Button>
              ))}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {ALL_SALES_OPS_MODULES.filter((m) => m.key !== "settings").map((mod) => {
                const { visibleTabs, getLabel } = resolveIndustryEdition(
                  workspace.industry,
                  workspace.enabledModules,
                );
                const enabled = visibleTabs.includes(mod.key);
                return (
                  <div
                    key={mod.key}
                    className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium">{getLabel(mod.key)}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {mod.description}
                      </p>
                    </div>
                    <Switch
                      checked={enabled}
                      onCheckedChange={(checked) => {
                        const next = checked
                          ? Array.from(new Set<SalesOpsTabKey>([...visibleTabs, mod.key]))
                          : visibleTabs.filter((k) => k !== mod.key);
                        void updateWorkspaceProfile({
                          workspaceId,
                          enabledModules: next,
                        }).then(() => toast.success("Workspace modules updated"));
                      }}
                      className="cursor-pointer"
                    />
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Ad Pixels & Webhook Integrations */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4 text-primary" />
            Ad Pixels &amp; Webhook Integrations
          </CardTitle>
          <CardDescription>
            Fire conversion events on public Lead Forms and forward new leads to Zapier, n8n, or Make in real time.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="meta-pixel-id">Meta Pixel ID</Label>
              <Input
                id="meta-pixel-id"
                value={metaPixelId}
                onChange={(e) => setMetaPixelId(e.target.value)}
                placeholder="e.g. 123456789012345"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ga4-id">GA4 Measurement ID</Label>
              <Input
                id="ga4-id"
                value={ga4MeasurementId}
                onChange={(e) => setGa4MeasurementId(e.target.value)}
                placeholder="e.g. G-XXXXXXXXXX"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tiktok-pixel-id">TikTok Pixel ID</Label>
              <Input
                id="tiktok-pixel-id"
                value={tiktokPixelId}
                onChange={(e) => setTiktokPixelId(e.target.value)}
                placeholder="e.g. CXXXXXXXXXXXX"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lead-webhook-url">Outbound Lead Webhook URL (Zapier / n8n / Make)</Label>
            <Input
              id="lead-webhook-url"
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.zapier.com/hooks/catch/..."
            />
          </div>

          <div className="flex justify-end border-t pt-3">
            <Button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSettings()}
              className="cursor-pointer gap-1.5"
            >
              <Save className="size-3.5" />
              <span>{savingSettings ? "Saving..." : "Save Pixels & Webhook"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Broadcast Anti-Ban Guardrails */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-emerald-500" />
                <span>Broadcast Anti-Ban Guardrails</span>
              </CardTitle>
              <CardDescription>
                Control default message spacing with natural random jitter and
                enforce a daily WhatsApp broadcast cap.
              </CardDescription>
            </div>
            {settings && (
              <Badge variant="outline" className="gap-1.5 text-xs">
                <Megaphone className="size-3" />
                <span>
                  {settings.broadcastDailyLimitEnabled
                    ? `${settings.broadcastDailySentCount} / ${settings.broadcastDailyLimit} sent today`
                    : `${settings.broadcastDailySentCount} sent today (No cap)`}
                </span>
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="settings-broadcast-interval">
                Default Send Interval (seconds)
              </Label>
              <Input
                id="settings-broadcast-interval"
                type="number"
                min={1}
                max={300}
                value={broadcastIntervalSeconds}
                onChange={(e) => setBroadcastIntervalSeconds(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                {(() => {
                  const base = Math.min(
                    300,
                    Math.max(1, Math.round(Number(broadcastIntervalSeconds) || 8)),
                  );
                  if (!broadcastJitterEnabled) {
                    return `Fixed ${base}s delay between each broadcast message.`;
                  }
                  const minSec = (Math.max(500, Math.round(base * 750)) / 1000)
                    .toFixed(1)
                    .replace(/\.0$/, "");
                  const maxSec = (Math.round(base * 1250) / 1000)
                    .toFixed(1)
                    .replace(/\.0$/, "");
                  return `Slightly randomized (${minSec}s–${maxSec}s) between sends.`;
                })()}
              </p>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5">
              <div className="space-y-0.5">
                <Label className="text-sm">Random Jitter (±25%)</Label>
                <p className="text-xs text-muted-foreground">
                  Vary spacing slightly so WhatsApp deliveries look human.
                </p>
              </div>
              <Switch
                checked={broadcastJitterEnabled}
                onCheckedChange={setBroadcastJitterEnabled}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5">
              <div className="space-y-0.5">
                <Label className="text-sm">Daily Broadcast Limit</Label>
                <p className="text-xs text-muted-foreground">
                  Cap total outbound WhatsApp broadcast messages per day.
                </p>
              </div>
              <Switch
                checked={broadcastDailyLimitEnabled}
                onCheckedChange={setBroadcastDailyLimitEnabled}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-broadcast-daily-limit">
                Maximum Messages Per Day
              </Label>
              <Input
                id="settings-broadcast-daily-limit"
                type="number"
                min={1}
                max={5000}
                disabled={!broadcastDailyLimitEnabled}
                value={broadcastDailyLimit}
                onChange={(e) => setBroadcastDailyLimit(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                {broadcastDailyLimitEnabled && settings
                  ? `Used today: ${settings.broadcastDailySentCount} · Remaining: ${Math.max(0, Math.min(5000, Math.max(1, Math.round(Number(broadcastDailyLimit) || 50))) - settings.broadcastDailySentCount)}`
                  : "Enable the daily broadcast limit to cap volume."}
              </p>
            </div>
          </div>

          <div className="flex justify-end border-t pt-3">
            <Button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSettings()}
              className="cursor-pointer gap-1.5"
            >
              <Save className="size-3.5" />
              <span>
                {savingSettings ? "Saving..." : "Save Broadcast Guardrails"}
              </span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Test Send Quick-Check Widget */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Send className="size-4 text-primary" />
            <span>WhatsApp Test Send</span>
          </CardTitle>
          <CardDescription>
            Quickly verify your connected WhatsApp gateway by sending a test
            message.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void handleTestSend(e)}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <Label htmlFor="test-send-phone">Test Phone</Label>
              <Input
                id="test-send-phone"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="e.g. 628123456789"
                disabled={!primaryChannel || testSending}
              />
            </div>
            <Button
              type="submit"
              disabled={!primaryChannel || !testPhone.trim() || testSending}
              className="cursor-pointer gap-1.5"
            >
              <Send className="size-3.5" />
              <span>{testSending ? "Sending..." : "Test Send"}</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Pipeline Stages Editor */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Kanban className="size-4 text-primary" />
                <span>Pipeline Stages</span>
              </CardTitle>
              <CardDescription>
                Customize the stages, colors, and order for your Kanban board.
              </CardDescription>
            </div>
            {pipelines.length > 1 && editedPipeline && (
              <Select
                value={editedPipeline._id}
                onValueChange={(val) =>
                  setEditingPipelineId(val as Id<"crmPipelines">)
                }
              >
                <SelectTrigger className="w-[180px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pipelines.map((p) => (
                    <SelectItem key={p._id} value={p._id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            {stages.map((stage, index) => (
              <div
                key={stage.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5"
              >
                <input
                  type="color"
                  value={stage.color}
                  onChange={(e) =>
                    setStages((prev) =>
                      prev.map((s) =>
                        s.id === stage.id ? { ...s, color: e.target.value } : s,
                      ),
                    )
                  }
                  aria-label={`Color for ${stage.name}`}
                  className="h-8 w-8 cursor-pointer rounded border bg-transparent p-0.5"
                />
                <Input
                  value={stage.name}
                  onChange={(e) =>
                    setStages((prev) =>
                      prev.map((s) =>
                        s.id === stage.id ? { ...s, name: e.target.value } : s,
                      ),
                    )
                  }
                  className="min-w-[160px] flex-1"
                />
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={index === 0}
                    onClick={() => handleMoveStageOrder(index, -1)}
                    aria-label={`Move ${stage.name} up`}
                    className="size-8 cursor-pointer"
                  >
                    <ArrowUp className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={index === stages.length - 1}
                    onClick={() => handleMoveStageOrder(index, 1)}
                    aria-label={`Move ${stage.name} down`}
                    className="size-8 cursor-pointer"
                  >
                    <ArrowDown className="size-3.5" />
                  </Button>
                  <ConfirmDeleteButton
                    itemType="stage"
                    itemName={stage.name}
                    size="icon"
                    disabled={stages.length <= 1}
                    className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                    onConfirm={() => handleRemoveStage(stage.id)}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2.5">
            <input
              type="color"
              value={newStageColor}
              onChange={(e) => setNewStageColor(e.target.value)}
              aria-label="New stage color"
              className="h-8 w-8 cursor-pointer rounded border bg-transparent p-0.5"
            />
            <Input
              value={newStageName}
              onChange={(e) => setNewStageName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddStage();
                }
              }}
              placeholder="New stage name (e.g. Demo Scheduled)..."
              className="min-w-[180px] flex-1"
            />
            <Button
              type="button"
              variant="outline"
              disabled={!newStageName.trim()}
              onClick={handleAddStage}
              className="cursor-pointer gap-1"
            >
              <Plus className="size-3.5" />
              <span>Add Stage</span>
            </Button>
          </div>

          <div className="flex justify-end border-t pt-3">
            <Button
              type="button"
              disabled={savingStages || stages.length === 0}
              onClick={() => void handleSaveStages()}
              className="cursor-pointer gap-1.5"
            >
              <Save className="size-3.5" />
              <span>{savingStages ? "Saving..." : "Save Stages"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* WhatsApp Message Templates */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="size-4 text-primary" />
                <span>WhatsApp Message Templates</span>
              </CardTitle>
              <CardDescription>
                Reusable, approved message templates with variables like{" "}
                <code>{"{{name}}"}</code> and <code>{"{{company}}"}</code>.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={syncingTemplates}
              onClick={async () => {
                setSyncingTemplates(true);
                try {
                  const res = await syncTemplates({
                    workspaceId,
                    ...(primaryChannel ? { channelId: primaryChannel._id } : {}),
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
              className="cursor-pointer gap-1.5"
            >
              <RefreshCw
                className={`size-3.5 ${syncingTemplates ? "animate-spin" : ""}`}
              />
              <span>{syncingTemplates ? "Syncing..." : "Sync Templates"}</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-name">Template Name</Label>
              <Input
                id="tpl-name"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="e.g. promo_weekend"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select
                value={tplCategory}
                onValueChange={(v) =>
                  setTplCategory(v as "marketing" | "utility" | "service")
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="utility">Utility</SelectItem>
                  <SelectItem value="marketing">Marketing</SelectItem>
                  <SelectItem value="service">Service</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tpl-body">Template Body</Label>
              <Textarea
                id="tpl-body"
                rows={3}
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                placeholder="Hi {{name}}, thanks for reaching out to {{company}}..."
              />
            </div>
            <div className="flex justify-end sm:col-span-2">
              <Button
                type="button"
                size="sm"
                disabled={savingTemplate || !tplName.trim() || !tplBody.trim()}
                onClick={async () => {
                  setSavingTemplate(true);
                  try {
                    await upsertTemplate({
                      workspaceId,
                      ...(primaryChannel ? { channelId: primaryChannel._id } : {}),
                      name: tplName.trim(),
                      category: tplCategory,
                      body: tplBody.trim(),
                      status: "approved",
                    });
                    setTplName("");
                    setTplBody("");
                    toast.success("Template saved");
                  } catch (err) {
                    toast.error(getErrorMessage(err, "Could not save template"));
                  } finally {
                    setSavingTemplate(false);
                  }
                }}
                className="cursor-pointer gap-1.5"
              >
                <Plus className="size-3.5" />
                <span>{savingTemplate ? "Saving..." : "Save Template"}</span>
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            {(templates ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No templates yet. Create one above or click &ldquo;Sync Templates&rdquo; to load starter templates.
              </p>
            ) : (
              (templates ?? []).map((tpl) => (
                <div
                  key={tpl._id}
                  className="flex items-start justify-between gap-3 rounded-lg border p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium">{tpl.name}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {tpl.category}
                      </Badge>
                      <Badge
                        variant={tpl.status === "synced" ? "default" : "secondary"}
                        className="text-[10px]"
                      >
                        {tpl.status}
                      </Badge>
                      {tpl.variables.map((v) => (
                        <Badge key={v} variant="secondary" className="text-[10px]">
                          {`{{${v}}}`}
                        </Badge>
                      ))}
                    </div>
                    <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                      {tpl.body}
                    </p>
                  </div>
                  <ConfirmDeleteButton
                    itemName={tpl.name}
                    onConfirm={async () => {
                      await deleteTemplate({ templateId: tpl._id, workspaceId });
                      toast.success("Template deleted");
                    }}
                  />
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
