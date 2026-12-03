import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  CheckCircle2,
  Loader2,
  QrCode,
  Send,
  Smartphone,
  Unplug,
  Users,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Switch } from "@/components/ui/switch.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

const WA_GATEWAY_URL = (
  import.meta.env.VITE_WA_GATEWAY_URL ?? "http://127.0.0.1:3215"
).replace(/\/$/, "");

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

type WhatsAppChannelDialogProps = {
  channelId?: Id<"whatsappChannels">;
  agentId?: Id<"agents">;
  workspaceId?: Id<"workspaces">;
  canManage?: boolean;
  open: boolean;
  onClose: () => void;
  onDeleted?: () => void;
};

export default function WhatsAppChannelDialog({
  channelId,
  agentId,
  workspaceId,
  canManage = true,
  open,
  onClose,
  onDeleted,
}: WhatsAppChannelDialogProps) {
  const channelById = useQuery(
    api.channels.getChannel,
    open && channelId ? { channelId } : "skip",
  );
  const channelByAgent = useQuery(
    api.channels.getWhatsApp,
    open && !channelId && agentId ? { agentId } : "skip",
  );
  const channel = channelId ? channelById : channelByAgent;
  const isWorkspaceChannel = channel ? (channel.scope ?? "agent") === "workspace" : Boolean(channelId);

  const effectiveWorkspaceId = workspaceId ?? channel?.workspaceId;
  const directory = useQuery(
    api.channels.listWorkspaceChannels,
    open && isWorkspaceChannel && effectiveWorkspaceId
      ? { workspaceId: effectiveWorkspaceId }
      : "skip",
  );
  const workspaceAgents = directory?.agents ?? [];

  const ensureAgentChannel = useMutation(api.channels.ensureWhatsAppChannel);
  const updateAgentSettings = useMutation(api.channels.updateWhatsAppSettings);
  const updateChannelConfig = useMutation(api.channels.updateChannelConfig);
  const removeChannel = useMutation(api.channels.removeChannel);
  const recordAgentTestSend = useMutation(api.channels.recordTestSend);
  const recordChannelTestSend = useMutation(api.channels.recordChannelTestSend);

  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testMessage, setTestMessage] = useState("Hello! This is a test message from OMNI-COWORK.");

  const [label, setLabel] = useState("Company WhatsApp");
  const [routingMode, setRoutingMode] = useState<"single" | "team">("team");
  const [defaultAgentId, setDefaultAgentId] = useState<string>("");
  const [allowedAgentIds, setAllowedAgentIds] = useState<Id<"agents">[]>([]);

  const [autoReplyEnabled, setAutoReplyEnabled] = useState(true);
  const [ignoreGroups, setIgnoreGroups] = useState(true);
  const [dailyLimitEnabled, setDailyLimitEnabled] = useState(false);
  const [dailyLimitCount, setDailyLimitCount] = useState(100);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [activeDays, setActiveDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(18);
  const [teamNumbersText, setTeamNumbersText] = useState("");
  const [syncedKey, setSyncedKey] = useState("");

  const configSyncKey = channel
    ? JSON.stringify([
        channel._id,
        "label" in channel ? channel.label : "",
        "routingMode" in channel ? channel.routingMode : "",
        "defaultAgentId" in channel ? channel.defaultAgentId : channel.agentId,
        "allowedAgentIds" in channel ? channel.allowedAgentIds : [],
        channel.autoReplyEnabled,
        channel.ignoreGroups,
        channel.dailyLimitEnabled,
        channel.dailyLimitCount,
        channel.scheduleEnabled,
        channel.activeDays,
        channel.startHour,
        channel.endHour,
        channel.teamPhoneNumbers,
      ])
    : "";

  if (channel && configSyncKey !== syncedKey) {
    setSyncedKey(configSyncKey);
    if ("label" in channel && channel.label) {
      setLabel(channel.label);
    }
    if ("routingMode" in channel && channel.routingMode) {
      setRoutingMode(channel.routingMode);
    }
    if ("defaultAgentId" in channel && channel.defaultAgentId) {
      setDefaultAgentId(channel.defaultAgentId);
    } else if (channel.agentId) {
      setDefaultAgentId(channel.agentId);
    } else {
      setDefaultAgentId("");
    }
    if ("allowedAgentIds" in channel && Array.isArray(channel.allowedAgentIds)) {
      setAllowedAgentIds(channel.allowedAgentIds);
    }
    setAutoReplyEnabled(channel.autoReplyEnabled);
    setIgnoreGroups(channel.ignoreGroups);
    setDailyLimitEnabled(channel.dailyLimitEnabled);
    setDailyLimitCount(channel.dailyLimitCount);
    setScheduleEnabled(channel.scheduleEnabled);
    setActiveDays(channel.activeDays);
    setStartHour(channel.startHour);
    setEndHour(channel.endHour);
    setTeamNumbersText((channel.teamPhoneNumbers ?? []).join(", "));
  }

  const resolveGatewayPath = (targetChannelId?: Id<"whatsappChannels">) => {
    if (targetChannelId) return `/channels/${targetChannelId}`;
    if (channelId) return `/channels/${channelId}`;
    if (channel?._id) return `/channels/${channel._id}`;
    if (agentId) return `/sessions/${agentId}`;
    return null;
  };

  const handleConnect = async () => {
    if (!canManage) return;
    setConnecting(true);
    try {
      const tzOffset = -new Date().getTimezoneOffset();
      let targetChannelId = channelId ?? channel?._id;
      if (!targetChannelId && agentId) {
        targetChannelId = await ensureAgentChannel({
          agentId,
          timezoneOffsetMinutes: tzOffset,
        });
      }
      const basePath = resolveGatewayPath(targetChannelId);
      if (!basePath) throw new Error("Channel not found");

      const res = await fetch(`${WA_GATEWAY_URL}${basePath}/connect`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Could not start WhatsApp session");
      }
      toast.success("WhatsApp QR session started — scan with your phone.");
    } catch (error) {
      toast.error(
        error instanceof TypeError
          ? "WhatsApp Gateway is not running on port 3215. Start it with `pnpm wa:gateway`."
          : getErrorMessage(error, "Could not connect WhatsApp"),
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!canManage) return;
    setDisconnecting(true);
    try {
      const basePath = resolveGatewayPath();
      if (!basePath) throw new Error("Channel not found");
      const res = await fetch(`${WA_GATEWAY_URL}${basePath}/disconnect`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Could not disconnect WhatsApp");
      toast.success("WhatsApp disconnected");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not disconnect WhatsApp"));
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!canManage) return;
    setSavingSettings(true);
    try {
      const teamPhoneNumbers = teamNumbersText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      if (channelId) {
        await updateChannelConfig({
          channelId,
          label: label.trim() || "Company WhatsApp",
          routingMode,
          defaultAgentId: defaultAgentId ? (defaultAgentId as Id<"agents">) : undefined,
          allowedAgentIds:
            routingMode === "team"
              ? allowedAgentIds.filter((id) => id !== defaultAgentId)
              : [],
          autoReplyEnabled,
          ignoreGroups,
          dailyLimitEnabled,
          dailyLimitCount,
          scheduleEnabled,
          activeDays,
          startHour,
          endHour,
          timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
          teamPhoneNumbers,
        });
      } else if (agentId) {
        await updateAgentSettings({
          agentId,
          autoReplyEnabled,
          ignoreGroups,
          dailyLimitEnabled,
          dailyLimitCount,
          scheduleEnabled,
          activeDays,
          startHour,
          endHour,
          timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
          teamPhoneNumbers,
        });
      }
      toast.success("WhatsApp settings saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save settings"));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteChannel = async () => {
    const targetId = channelId ?? channel?._id;
    if (!targetId) return;
    const basePath = resolveGatewayPath(targetId);
    if (basePath && channel?.status && channel.status !== "disconnected") {
      await fetch(`${WA_GATEWAY_URL}${basePath}/disconnect`, { method: "POST" }).catch(() => {});
    }
    await removeChannel({ channelId: targetId });
    toast.success("WhatsApp channel removed");
    onDeleted?.();
    onClose();
  };

  const handleTestSend = async () => {
    if (!testPhone.trim() || !testMessage.trim()) return;
    setSendingTest(true);
    try {
      const basePath = resolveGatewayPath();
      if (!basePath) throw new Error("Channel not found");
      const res = await fetch(`${WA_GATEWAY_URL}${basePath}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: testPhone.trim(), text: testMessage.trim() }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Failed to send test message");
      }
      if (channelId) {
        await recordChannelTestSend({
          channelId,
          phone: testPhone.trim(),
          text: testMessage.trim(),
        });
      } else if (agentId) {
        await recordAgentTestSend({
          agentId,
          phone: testPhone.trim(),
          text: testMessage.trim(),
        });
      }
      toast.success("Test WhatsApp message sent!");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send test message"));
    } finally {
      setSendingTest(false);
    }
  };

  const toggleDay = (day: number) => {
    setActiveDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort(),
    );
  };

  const toggleAllowedAgent = (id: Id<"agents">) => {
    setAllowedAgentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const status = channel?.status ?? "disconnected";
  const dialogTitle = isWorkspaceChannel ? label || "Company WhatsApp" : "Dedicated WhatsApp Line";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 pr-6">
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded bg-[#25D366] text-xs font-bold text-white">
                W
              </span>
              <span className="truncate">{dialogTitle}</span>
            </DialogTitle>
            {status === "connected" ? (
              <Badge className="gap-1 bg-emerald-600 text-white hover:bg-emerald-600">
                <CheckCircle2 className="size-3" /> Connected
              </Badge>
            ) : status === "qr_ready" ? (
              <Badge variant="secondary" className="gap-1">
                <QrCode className="size-3" /> Scan QR
              </Badge>
            ) : (
              <Badge variant="outline">Disconnected</Badge>
            )}
          </div>
          <DialogDescription>
            {isWorkspaceChannel
              ? "Connect a company WhatsApp line once and choose which agents handle incoming messages."
              : "Connect a dedicated private WhatsApp number exclusively for this agent."}
          </DialogDescription>
        </DialogHeader>

        {!canManage && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            Only workspace Owners and Admins can manage company channels and routing.
          </p>
        )}

        <div className="space-y-5 pt-1">
          {/* Connection / QR section */}
          <div className="rounded-xl border bg-muted/30 p-4">
            {status === "connected" ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
                    <Smartphone className="size-5" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">
                      {channel?.displayName || "WhatsApp Connected"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {channel?.phoneNumber || "Active multi-device session"}
                    </p>
                  </div>
                </div>
                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={disconnecting}
                    onClick={() => void handleDisconnect()}
                    className="cursor-pointer gap-1.5"
                  >
                    {disconnecting ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Unplug className="size-3.5" />
                    )}
                    Disconnect
                  </Button>
                )}
              </div>
            ) : status === "qr_ready" && channel?.qrDataUrl ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="rounded-xl border bg-white p-3">
                  <img
                    src={channel.qrDataUrl}
                    alt="WhatsApp QR Code"
                    className="size-52"
                  />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium">Scan with WhatsApp on your phone</p>
                  <p className="text-xs text-muted-foreground">
                    Open WhatsApp &rarr; Settings / Menu &rarr; Linked Devices &rarr; Link a Device
                  </p>
                </div>
                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disconnecting}
                    onClick={() => void handleDisconnect()}
                    className="cursor-pointer text-xs text-muted-foreground"
                  >
                    Cancel
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">No WhatsApp number connected</p>
                  <p className="text-xs text-muted-foreground">
                    Click Connect to generate a live QR code for this line.
                  </p>
                </div>
                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={connecting}
                    onClick={() => void handleConnect()}
                    className="cursor-pointer gap-1.5"
                  >
                    {connecting ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <QrCode className="size-3.5" />
                    )}
                    Connect WhatsApp
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Workspace Channel Label & Agent Routing */}
          {isWorkspaceChannel && (
            <div className="space-y-4 rounded-xl border p-4">
              <div className="space-y-1.5">
                <Label htmlFor="wa-channel-label" className="text-sm font-medium">
                  Channel Label
                </Label>
                <Input
                  id="wa-channel-label"
                  value={label}
                  disabled={!canManage}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Main Support Hotline"
                  className="text-xs"
                />
              </div>

              <div className="space-y-2 border-t pt-3">
                <Label className="text-sm font-medium">Agent Routing Mode</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={!canManage}
                    onClick={() => setRoutingMode("single")}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                      routingMode === "single"
                        ? "border-primary bg-primary/10"
                        : "hover:border-primary/40"
                    } disabled:cursor-not-allowed disabled:opacity-60`}
                  >
                    <User className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div>
                      <p className="text-xs font-semibold">Single Agent</p>
                      <p className="text-[11px] text-muted-foreground">
                        One dedicated agent handles all messages on this number.
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={!canManage}
                    onClick={() => setRoutingMode("team")}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                      routingMode === "team"
                        ? "border-primary bg-primary/10"
                        : "hover:border-primary/40"
                    } disabled:cursor-not-allowed disabled:opacity-60`}
                  >
                    <Users className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div>
                      <p className="text-xs font-semibold">Team / Front-Desk</p>
                      <p className="text-[11px] text-muted-foreground">
                        Front-Desk agent leads; teammates can call allowed specialists by name.
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wa-default-agent" className="text-xs font-medium">
                  {routingMode === "team" ? "Default Front-Desk Agent" : "Assigned Agent"}
                </Label>
                <Select
                  value={defaultAgentId}
                  disabled={!canManage}
                  onValueChange={(val) => {
                    setDefaultAgentId(val);
                    setAllowedAgentIds((prev) => prev.filter((id) => id !== val));
                  }}
                >
                  <SelectTrigger id="wa-default-agent" className="h-8 text-xs">
                    <SelectValue placeholder="Choose an agent" />
                  </SelectTrigger>
                  <SelectContent>
                    {workspaceAgents.map((a) => (
                      <SelectItem key={a._id} value={a._id} className="text-xs">
                        {a.name}
                        {!a.enabled ? " (Paused)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {routingMode === "team" && (
                <div className="space-y-2 border-t pt-3">
                  <div>
                    <Label className="text-xs font-medium">Allowed Specialists</Label>
                    <p className="text-[11px] text-muted-foreground">
                      Verified teammates can call these specialists by name (e.g., &ldquo;Research, check this&rdquo;).
                    </p>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {workspaceAgents
                      .filter((a) => a._id !== defaultAgentId)
                      .map((a) => {
                        const checked = allowedAgentIds.includes(a._id);
                        return (
                          <label
                            key={a._id}
                            className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs ${
                              checked ? "border-primary/50 bg-primary/5" : "bg-background"
                            } ${!canManage ? "cursor-not-allowed opacity-60" : ""}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!canManage}
                              onChange={() => toggleAllowedAgent(a._id)}
                              className="size-3.5 accent-primary"
                            />
                            <span className="truncate">{a.name}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Safety & Schedule Settings */}
          <div className="space-y-4 rounded-xl border p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label className="text-sm font-medium">Auto-reply enabled</Label>
                <p className="text-xs text-muted-foreground">
                  Pause or resume AI replies without disconnecting your phone.
                </p>
              </div>
              <Switch
                checked={autoReplyEnabled}
                disabled={!canManage}
                onCheckedChange={setAutoReplyEnabled}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <Label className="text-sm font-medium">Ignore group chats</Label>
                <p className="text-xs text-muted-foreground">
                  Only reply to 1-on-1 direct messages (recommended).
                </p>
              </div>
              <Switch
                checked={ignoreGroups}
                disabled={!canManage}
                onCheckedChange={setIgnoreGroups}
              />
            </div>

            <div className="space-y-2 border-t pt-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label className="text-sm font-medium">Daily sending quota</Label>
                  <p className="text-xs text-muted-foreground">
                    Cap auto-replies per day to protect your number ({channel?.dailySentCount ?? 0} sent today).
                  </p>
                </div>
                <Switch
                  checked={dailyLimitEnabled}
                  disabled={!canManage}
                  onCheckedChange={setDailyLimitEnabled}
                />
              </div>
              {dailyLimitEnabled && (
                <div className="flex items-center gap-2 pt-1">
                  <Label htmlFor="wa-daily-limit" className="text-xs text-muted-foreground">
                    Max replies / day:
                  </Label>
                  <Input
                    id="wa-daily-limit"
                    type="number"
                    min={1}
                    max={5000}
                    disabled={!canManage}
                    value={dailyLimitCount}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10);
                      setDailyLimitCount(Number.isFinite(n) ? Math.min(5000, Math.max(1, n)) : 1);
                    }}
                    className="h-8 w-24 text-xs"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2 border-t pt-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label className="text-sm font-medium">Active schedule</Label>
                  <p className="text-xs text-muted-foreground">
                    Limit auto-replies to specific work days and hours (24/7 when off).
                  </p>
                </div>
                <Switch
                  checked={scheduleEnabled}
                  disabled={!canManage}
                  onCheckedChange={setScheduleEnabled}
                />
              </div>
              {scheduleEnabled && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap gap-1">
                    {DAY_LABELS.map((dayLabel, idx) => {
                      const active = activeDays.includes(idx);
                      return (
                        <button
                          key={dayLabel}
                          type="button"
                          disabled={!canManage}
                          onClick={() => toggleDay(idx)}
                          className={
                            active
                              ? "cursor-pointer rounded-md bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground"
                              : "cursor-pointer rounded-md border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                          }
                        >
                          {dayLabel}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <Label htmlFor="wa-start-hr" className="text-muted-foreground">
                      Hours:
                    </Label>
                    <Input
                      id="wa-start-hr"
                      type="number"
                      min={0}
                      max={23}
                      disabled={!canManage}
                      value={startHour}
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value, 10);
                        setStartHour(Number.isFinite(n) ? Math.min(23, Math.max(0, n)) : 0);
                      }}
                      className="h-8 w-16 text-xs"
                    />
                    <span className="text-muted-foreground">to</span>
                    <Input
                      id="wa-end-hr"
                      type="number"
                      min={0}
                      max={23}
                      disabled={!canManage}
                      value={endHour}
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value, 10);
                        setEndHour(Number.isFinite(n) ? Math.min(23, Math.max(0, n)) : 0);
                      }}
                      className="h-8 w-16 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5 border-t pt-3">
              <Label htmlFor="wa-team-numbers" className="text-sm font-medium">
                Extra Whitelisted Numbers (Optional)
              </Label>
              <Input
                id="wa-team-numbers"
                placeholder="e.g. 6281234567890, 081234567890"
                disabled={!canManage}
                value={teamNumbersText}
                onChange={(e) => setTeamNumbersText(e.target.value)}
                className="text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Teammates (Owner/Admin/Member) with a phone number in <strong>Team &amp; Permissions</strong> are cleared automatically. Guests (Viewers) and unlisted numbers always stay <strong>External</strong>.
              </p>
            </div>

            {canManage && (
              <div className="flex items-center justify-between gap-2 pt-1">
                {channel?._id ? (
                  <ConfirmDeleteButton
                    itemName={dialogTitle}
                    itemType="WhatsApp channel"
                    confirmLabel="Remove channel"
                    description="This disconnects WhatsApp (if paired), clears its activity history, and removes all agent assignments for this line."
                    variant="outline"
                    size="sm"
                    onConfirm={handleDeleteChannel}
                  >
                    Remove channel
                  </ConfirmDeleteButton>
                ) : (
                  <span />
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={savingSettings}
                  onClick={() => void handleSaveSettings()}
                  className="cursor-pointer"
                >
                  {savingSettings ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  Save settings
                </Button>
              </div>
            )}
          </div>

          {/* Test Send */}
          {status === "connected" && canManage && (
            <div className="space-y-2.5 rounded-xl border p-4">
              <p className="text-sm font-medium">Test Send</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  placeholder="Phone (e.g. 628123456789)"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  className="h-8 text-xs sm:w-44"
                />
                <Input
                  placeholder="Test message..."
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  className="h-8 flex-1 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={sendingTest || !testPhone.trim() || !testMessage.trim()}
                  onClick={() => void handleTestSend()}
                  className="h-8 cursor-pointer gap-1"
                >
                  {sendingTest ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Send className="size-3.5" />
                  )}
                  Send
                </Button>
              </div>
            </div>
          )}

          {/* Recent Activity */}
          {channel?.recentMessages && channel.recentMessages.length > 0 && (
            <div className="space-y-2 rounded-xl border p-4">
              <p className="text-sm font-medium">Recent WhatsApp Activity</p>
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {channel.recentMessages.map((m) => (
                  <div
                    key={m._id}
                    className="flex items-start justify-between gap-2 rounded-lg border bg-muted/20 px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-medium">
                        {m.role === "assistant"
                          ? "Agent reply"
                          : m.senderName || m.remoteJid.split("@")[0]}
                      </p>
                      <p className="line-clamp-2 text-muted-foreground">
                        {m.content || m.note}
                      </p>
                    </div>
                    <Badge
                      variant={m.status === "replied" ? "secondary" : "outline"}
                      className="shrink-0 text-[10px]"
                    >
                      {m.note || m.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
