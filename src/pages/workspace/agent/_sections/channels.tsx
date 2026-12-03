import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Loader2,
  Plus,
  QrCode,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import { CHANNELS, type ChannelDef } from "../_lib/channel-catalog.ts";
import ChannelDialog from "../_components/channels/channel-dialog.tsx";
import WhatsAppChannelDialog from "../_components/channels/whatsapp-channel-dialog.tsx";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const PREVIEW_CHANNELS = CHANNELS.filter((c) => c.slug !== "whatsapp");

const ROLE_BADGES = {
  dedicated: {
    label: "Dedicated Responder",
    className: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  },
  front_desk: {
    label: "Front-Desk Lead",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  specialist: {
    label: "Allowed Specialist",
    className: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  },
  blocked: {
    label: "Not Assigned",
    className: "border text-muted-foreground",
  },
} as const;

type WorkspaceChannelItem = NonNullable<
  ReturnType<typeof useQuery<typeof api.channels.getAgentChannelsView>>
>["workspaceChannels"][number];

function CompanyChannelRow({
  channel,
  agentId,
  canManageRouting,
  canEditOverrides,
}: {
  channel: WorkspaceChannelItem;
  agentId: Id<"agents">;
  canManageRouting: boolean;
  canEditOverrides: boolean;
}) {
  const setAccess = useMutation(api.channels.setAgentWorkspaceChannelAccess);
  const upsertOverride = useMutation(api.channels.upsertAgentChannelOverride);

  const [togglingAccess, setTogglingAccess] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [savingOverride, setSavingOverride] = useState(false);

  const ov = channel.override;
  const [overrideEnabled, setOverrideEnabled] = useState(Boolean(ov));
  const [scheduleEnabled, setScheduleEnabled] = useState(
    ov?.scheduleEnabled ?? channel.scheduleEnabled,
  );
  const [activeDays, setActiveDays] = useState<number[]>(
    ov?.activeDays ?? channel.activeDays,
  );
  const [startHour, setStartHour] = useState(ov?.startHour ?? channel.startHour);
  const [endHour, setEndHour] = useState(ov?.endHour ?? channel.endHour);
  const [dailyLimitEnabled, setDailyLimitEnabled] = useState(
    ov?.dailyLimitEnabled ?? channel.dailyLimitEnabled,
  );
  const [dailyLimitCount, setDailyLimitCount] = useState(
    ov?.dailyLimitCount ?? channel.dailyLimitCount,
  );
  const [syncedKey, setSyncedKey] = useState("");

  const configSyncKey = JSON.stringify([
    channel._id,
    ov ? [ov.scheduleEnabled, ov.activeDays, ov.startHour, ov.endHour, ov.dailyLimitEnabled, ov.dailyLimitCount] : null,
    channel.scheduleEnabled,
    channel.activeDays,
    channel.startHour,
    channel.endHour,
    channel.dailyLimitEnabled,
    channel.dailyLimitCount,
  ]);

  if (configSyncKey !== syncedKey) {
    setSyncedKey(configSyncKey);
    setOverrideEnabled(Boolean(ov));
    setScheduleEnabled(ov?.scheduleEnabled ?? channel.scheduleEnabled);
    setActiveDays(ov?.activeDays ?? channel.activeDays);
    setStartHour(ov?.startHour ?? channel.startHour);
    setEndHour(ov?.endHour ?? channel.endHour);
    setDailyLimitEnabled(ov?.dailyLimitEnabled ?? channel.dailyLimitEnabled);
    setDailyLimitCount(ov?.dailyLimitCount ?? channel.dailyLimitCount);
  }

  const handleToggleAccess = async (next: boolean) => {
    if (!canManageRouting || togglingAccess) return;
    setTogglingAccess(true);
    try {
      await setAccess({ channelId: channel._id, agentId, allowed: next });
      toast.success(
        next
          ? `Allowed on ${channel.label}`
          : `Removed from ${channel.label}`,
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update channel access"));
    } finally {
      setTogglingAccess(false);
    }
  };

  const handleSaveOverride = async () => {
    if (!canEditOverrides || savingOverride) return;
    setSavingOverride(true);
    try {
      await upsertOverride({
        channelId: channel._id,
        agentId,
        enabled: overrideEnabled,
        ...(overrideEnabled
          ? {
              scheduleEnabled,
              activeDays,
              startHour,
              endHour,
              dailyLimitEnabled,
              dailyLimitCount,
            }
          : {}),
      });
      toast.success(
        overrideEnabled
          ? "Agent channel override saved"
          : "Reset to company channel defaults",
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save override"));
    } finally {
      setSavingOverride(false);
    }
  };

  const toggleDay = (day: number) => {
    setActiveDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort(),
    );
  };

  const roleBadge = ROLE_BADGES[channel.accessRole];

  return (
    <div className="rounded-xl border bg-card p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#25D366]/15 text-[#25D366]">
            <Smartphone className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-medium">{channel.label}</span>
              <Badge
                variant={channel.accessRole === "blocked" ? "outline" : "secondary"}
                className={`text-[10px] ${roleBadge.className}`}
              >
                {roleBadge.label}
              </Badge>
              {channel.status === "connected" ? (
                <Badge className="bg-emerald-500/15 text-[10px] text-emerald-700 dark:text-emerald-400">
                  Connected
                </Badge>
              ) : channel.status === "qr_ready" ? (
                <Badge variant="outline" className="gap-1 text-[10px]">
                  <QrCode className="size-2.5" /> Scan QR
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px] text-muted-foreground">
                  Disconnected
                </Badge>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {channel.phoneNumber ? `${channel.phoneNumber} · ` : ""}
              {channel.override
                ? "Using custom schedule / limit override"
                : "Inheriting company defaults"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-2"
            title={
              canManageRouting
                ? "Allow or block this agent on this company channel"
                : "Only workspace Owners and Admins can change channel routing"
            }
          >
            <span className="text-xs text-muted-foreground">
              {channel.isAllowed ? "Allowed" : "Blocked"}
            </span>
            <Switch
              checked={channel.isAllowed}
              disabled={!canManageRouting || togglingAccess}
              onCheckedChange={(v) => void handleToggleAccess(v)}
            />
          </div>
        </div>
      </div>

      {channel.isAllowed && (
        <div className="mt-3 border-t pt-2.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="size-3.5" />
              Override company defaults
              {channel.override && (
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                  Custom
                </Badge>
              )}
            </span>
            {expanded ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </button>

          {expanded && (
            <div className="mt-3 space-y-3 rounded-lg border bg-muted/25 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label className="text-xs font-medium">
                    Use custom schedule / daily limit for this agent
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    When off, this agent follows the company channel&apos;s default rules.
                  </p>
                </div>
                <Switch
                  checked={overrideEnabled}
                  disabled={!canEditOverrides}
                  onCheckedChange={setOverrideEnabled}
                />
              </div>

              {overrideEnabled && (
                <div className="space-y-3 border-t pt-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <Label className="text-xs font-medium">Custom daily reply cap</Label>
                      <Switch
                        checked={dailyLimitEnabled}
                        disabled={!canEditOverrides}
                        onCheckedChange={setDailyLimitEnabled}
                      />
                    </div>
                    {dailyLimitEnabled && (
                      <div className="flex items-center gap-2">
                        <Label className="text-[11px] text-muted-foreground">
                          Max replies / day:
                        </Label>
                        <Input
                          type="number"
                          min={1}
                          max={5000}
                          disabled={!canEditOverrides}
                          value={dailyLimitCount}
                          onChange={(e) => {
                            const n = Number.parseInt(e.target.value, 10);
                            setDailyLimitCount(Number.isFinite(n) ? Math.min(5000, Math.max(1, n)) : 1);
                          }}
                          className="h-7 w-24 text-xs"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 border-t pt-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <Label className="text-xs font-medium">Custom active schedule</Label>
                      <Switch
                        checked={scheduleEnabled}
                        disabled={!canEditOverrides}
                        onCheckedChange={setScheduleEnabled}
                      />
                    </div>
                    {scheduleEnabled && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1">
                          {DAY_LABELS.map((dayLabel, idx) => {
                            const active = activeDays.includes(idx);
                            return (
                              <button
                                key={dayLabel}
                                type="button"
                                disabled={!canEditOverrides}
                                onClick={() => toggleDay(idx)}
                                className={
                                  active
                                    ? "cursor-pointer rounded bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground"
                                    : "cursor-pointer rounded border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                                }
                              >
                                {dayLabel}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-[11px] text-muted-foreground">Hours:</span>
                          <Input
                            type="number"
                            min={0}
                            max={23}
                            disabled={!canEditOverrides}
                            value={startHour}
                            onChange={(e) => {
                              const n = Number.parseInt(e.target.value, 10);
                              setStartHour(Number.isFinite(n) ? Math.min(23, Math.max(0, n)) : 0);
                            }}
                            className="h-7 w-16 text-xs"
                          />
                          <span className="text-[11px] text-muted-foreground">to</span>
                          <Input
                            type="number"
                            min={0}
                            max={23}
                            disabled={!canEditOverrides}
                            value={endHour}
                            onChange={(e) => {
                              const n = Number.parseInt(e.target.value, 10);
                              setEndHour(Number.isFinite(n) ? Math.min(23, Math.max(0, n)) : 0);
                            }}
                            className="h-7 w-16 text-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {canEditOverrides && (
                <div className="flex justify-end pt-1">
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingOverride}
                    onClick={() => void handleSaveOverride()}
                    className="h-7 cursor-pointer text-xs"
                  >
                    {savingOverride && <Loader2 className="size-3 animate-spin" />}
                    Save Override
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChannelsSection() {
  const { workspaceId, agentId } = useParams();
  const id = agentId as Id<"agents">;
  const wsId = workspaceId as Id<"workspaces">;
  const { agent } = useAgentDraft();
  const isProjectAgent = agent.scope === "project";

  const view = useQuery(
    api.channels.getAgentChannelsView,
    isProjectAgent ? "skip" : { agentId: id },
  );
  const [connected, setConnected] = useState<string[]>([]);
  const [selected, setSelected] = useState<ChannelDef | null>(null);
  const [dedicatedOpen, setDedicatedOpen] = useState(false);

  if (isProjectAgent) {
    return (
      <Empty className="border border-amber-500/30 bg-amber-500/5">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShieldAlert className="text-amber-600 dark:text-amber-400" />
          </EmptyMedia>
          <EmptyTitle>Sandbox Mode — Channels Disabled</EmptyTitle>
          <EmptyDescription>
            Project-built agents do not inherit or connect live company channels. Push this agent
            to a client workspace to connect WhatsApp, Slack, or other live channels.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const canManageRouting = view?.myRole === "owner" || view?.myRole === "admin";
  const canEditOverrides = Boolean(view?.myRole && view.myRole !== "viewer");
  const dedicated = view?.dedicatedChannel ?? null;

  const togglePreview = (slug: string) =>
    setConnected((prev) => (prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]));

  return (
    <div className="space-y-6">
      {/* 1. Company Channels */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Company Channels</h3>
            <p className="text-xs text-muted-foreground">
              Shared company lines this agent can answer, with optional per-agent overrides.
            </p>
          </div>
          <Link
            to={`/w/${wsId}/settings`}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            Manage company channels in Settings
            <ExternalLink className="size-3" />
          </Link>
        </div>

        {view === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : view.workspaceChannels.length === 0 ? (
          <div className="rounded-xl border border-dashed p-4 text-center">
            <p className="text-xs font-medium">No company channels connected yet.</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Add a shared WhatsApp line under{" "}
              <Link to={`/w/${wsId}/settings`} className="font-medium text-primary hover:underline">
                Connections &amp; Defaults
              </Link>{" "}
              in Settings, then assign agents here.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {view.workspaceChannels.map((ch) => (
              <CompanyChannelRow
                key={ch._id}
                channel={ch}
                agentId={id}
                canManageRouting={canManageRouting}
                canEditOverrides={canEditOverrides}
              />
            ))}
          </div>
        )}
      </section>

      {/* 2. Dedicated Private Line (Optional) */}
      <section className="space-y-3 border-t pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Dedicated Private Line (Optional)</h3>
            <p className="text-xs text-muted-foreground">
              Connect an exclusive WhatsApp number only for {agent.name}. Most teams share a Company Channel above instead.
            </p>
          </div>
          {canManageRouting && !dedicated && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setDedicatedOpen(true)}
              className="cursor-pointer gap-1.5 text-xs"
            >
              <Plus className="size-3.5" /> Connect dedicated WhatsApp line
            </Button>
          )}
        </div>

        {dedicated && (
          <button
            type="button"
            onClick={() => setDedicatedOpen(true)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border bg-card p-3 text-left hover:border-primary/50"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[#25D366] text-sm font-semibold text-white">
                W
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">
                    {dedicated.label || `${agent.name} Private Line`}
                  </span>
                  {dedicated.status === "connected" ? (
                    <Badge className="bg-emerald-500/15 text-[10px] text-emerald-700 dark:text-emerald-400">
                      Connected
                    </Badge>
                  ) : dedicated.status === "qr_ready" ? (
                    <Badge variant="secondary" className="text-[10px]">
                      Scan QR
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px]">
                      Disconnected
                    </Badge>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {dedicated.phoneNumber || "Click to pair or manage settings"}
                </p>
              </div>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        )}
      </section>

      {/* 3. Other Platforms (Preview) */}
      <section className="space-y-3 border-t pt-5">
        <div>
          <h3 className="text-sm font-semibold">Other Platforms</h3>
          <p className="text-xs text-muted-foreground">
            Additional messaging integrations coming soon.
          </p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {PREVIEW_CHANNELS.map((c) => {
            const active = connected.includes(c.slug);
            return (
              <li key={c.slug}>
                <button
                  type="button"
                  onClick={() => setSelected(c)}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-xl border bg-card p-3 text-left hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span
                    aria-hidden
                    className="flex size-8 shrink-0 items-center justify-center rounded-md text-sm font-semibold text-white"
                    style={{ backgroundColor: c.color }}
                  >
                    {c.name[0]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{c.name}</span>
                      {active ? (
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                          Connected
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">
                          Preview
                        </Badge>
                      )}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {c.description}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <WhatsAppChannelDialog
        agentId={id}
        workspaceId={wsId}
        canManage={canManageRouting}
        open={dedicatedOpen}
        onClose={() => setDedicatedOpen(false)}
      />

      <ChannelDialog
        channel={selected}
        connected={selected ? connected.includes(selected.slug) : false}
        onToggle={togglePreview}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
