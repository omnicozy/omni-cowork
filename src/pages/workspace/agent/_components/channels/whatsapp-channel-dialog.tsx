import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  CheckCircle2,
  Loader2,
  QrCode,
  Send,
  Smartphone,
  Unplug,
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
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

const WA_GATEWAY_URL = (
  import.meta.env.VITE_WA_GATEWAY_URL ?? "http://127.0.0.1:3215"
).replace(/\/$/, "");

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

type WhatsAppChannelDialogProps = {
  agentId: Id<"agents">;
  open: boolean;
  onClose: () => void;
};

export default function WhatsAppChannelDialog({
  agentId,
  open,
  onClose,
}: WhatsAppChannelDialogProps) {
  const channel = useQuery(api.channels.getWhatsApp, open ? { agentId } : "skip");
  const ensureChannel = useMutation(api.channels.ensureWhatsAppChannel);
  const updateSettings = useMutation(api.channels.updateWhatsAppSettings);
  const recordTestSend = useMutation(api.channels.recordTestSend);

  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testMessage, setTestMessage] = useState("Hello! This is a test message from GrowthAgents.");

  const [autoReplyEnabled, setAutoReplyEnabled] = useState(true);
  const [ignoreGroups, setIgnoreGroups] = useState(true);
  const [dailyLimitEnabled, setDailyLimitEnabled] = useState(false);
  const [dailyLimitCount, setDailyLimitCount] = useState(100);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [activeDays, setActiveDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(18);
  const [teamNumbersText, setTeamNumbersText] = useState("");

  useEffect(() => {
    if (!channel) return;
    setAutoReplyEnabled(channel.autoReplyEnabled);
    setIgnoreGroups(channel.ignoreGroups);
    setDailyLimitEnabled(channel.dailyLimitEnabled);
    setDailyLimitCount(channel.dailyLimitCount);
    setScheduleEnabled(channel.scheduleEnabled);
    setActiveDays(channel.activeDays);
    setStartHour(channel.startHour);
    setEndHour(channel.endHour);
    setTeamNumbersText((channel.teamPhoneNumbers ?? []).join(", "));
  }, [channel]);

  const handleConnect = async () => {
    setConnecting(true);
    try {
      const tzOffset = -new Date().getTimezoneOffset();
      await ensureChannel({ agentId, timezoneOffsetMinutes: tzOffset });
      const res = await fetch(`${WA_GATEWAY_URL}/sessions/${agentId}/connect`, {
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
    setDisconnecting(true);
    try {
      const res = await fetch(`${WA_GATEWAY_URL}/sessions/${agentId}/disconnect`, {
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
    setSavingSettings(true);
    try {
      const teamPhoneNumbers = teamNumbersText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      await updateSettings({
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
      toast.success("WhatsApp settings saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save settings"));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestSend = async () => {
    if (!testPhone.trim() || !testMessage.trim()) return;
    setSendingTest(true);
    try {
      const res = await fetch(`${WA_GATEWAY_URL}/sessions/${agentId}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: testPhone.trim(), text: testMessage.trim() }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Failed to send test message");
      }
      await recordTestSend({
        agentId,
        phone: testPhone.trim(),
        text: testMessage.trim(),
      });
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

  const status = channel?.status ?? "disconnected";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 pr-6">
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded bg-[#25D366] text-xs font-bold text-white">
                W
              </span>
              WhatsApp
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
            Connect your WhatsApp number via QR scan so this agent answers messages automatically.
          </DialogDescription>
        </DialogHeader>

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
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">No WhatsApp number connected</p>
                  <p className="text-xs text-muted-foreground">
                    Click Connect to generate a live QR code for this agent.
                  </p>
                </div>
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
              </div>
            )}
          </div>

          {/* Safety & Schedule Settings */}
          <div className="space-y-4 rounded-xl border p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label className="text-sm font-medium">Auto-reply enabled</Label>
                <p className="text-xs text-muted-foreground">
                  Pause or resume AI replies without disconnecting your phone.
                </p>
              </div>
              <Switch checked={autoReplyEnabled} onCheckedChange={setAutoReplyEnabled} />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <Label className="text-sm font-medium">Ignore group chats</Label>
                <p className="text-xs text-muted-foreground">
                  Only reply to 1-on-1 direct messages (recommended).
                </p>
              </div>
              <Switch checked={ignoreGroups} onCheckedChange={setIgnoreGroups} />
            </div>

            <div className="space-y-2 border-t pt-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label className="text-sm font-medium">Daily sending quota</Label>
                  <p className="text-xs text-muted-foreground">
                    Cap auto-replies per day to protect your number ({channel?.dailySentCount ?? 0} sent today).
                  </p>
                </div>
                <Switch checked={dailyLimitEnabled} onCheckedChange={setDailyLimitEnabled} />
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
                    value={dailyLimitCount}
                    onChange={(e) => setDailyLimitCount(Number(e.target.value) || 1)}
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
                <Switch checked={scheduleEnabled} onCheckedChange={setScheduleEnabled} />
              </div>
              {scheduleEnabled && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap gap-1">
                    {DAY_LABELS.map((label, idx) => {
                      const active = activeDays.includes(idx);
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => toggleDay(idx)}
                          className={
                            active
                              ? "cursor-pointer rounded-md bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground"
                              : "cursor-pointer rounded-md border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                          }
                        >
                          {label}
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
                      value={startHour}
                      onChange={(e) => setStartHour(Number(e.target.value) || 0)}
                      className="h-8 w-16 text-xs"
                    />
                    <span className="text-muted-foreground">to</span>
                    <Input
                      id="wa-end-hr"
                      type="number"
                      min={0}
                      max={23}
                      value={endHour}
                      onChange={(e) => setEndHour(Number(e.target.value) || 0)}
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
                placeholder="e.g. 6281111858977, 081234567890"
                value={teamNumbersText}
                onChange={(e) => setTeamNumbersText(e.target.value)}
                className="text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Teammates (Owner/Admin/Member) with a phone number in <strong>Team &amp; Access</strong> are cleared automatically. Guests (Viewers) and unlisted numbers always stay <strong>External</strong>.
              </p>
            </div>

            <div className="flex justify-end pt-1">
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
          </div>

          {/* Test Send */}
          {status === "connected" && (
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
