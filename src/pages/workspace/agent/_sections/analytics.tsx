import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Coins,
  FlaskConical,
  MessageSquare,
  ShieldCheck,
  Zap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/convex/_generated/api.js";
import { LINEAGE_ACTION_LABELS } from "@/components/decision-lineage-list.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export default function AnalyticsSection() {
  const { agent } = useAgentDraft();
  const data = useQuery(api.agent_analytics.getAnalytics, { agentId: agent._id });

  if (data === undefined) {
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const dailyPct =
    data.maxRunsPerDay > 0
      ? Math.min(100, Math.round((data.runsToday / data.maxRunsPerDay) * 100))
      : 0;

  const totalChannelRuns =
    data.channels.testChat + data.channels.suites + data.channels.whatsapp;

  const channelRows = [
    {
      label: "Test Chat",
      count: data.channels.testChat,
      color: "bg-primary",
    },
    {
      label: "Project Suites",
      count: data.channels.suites,
      color: "bg-emerald-500",
    },
    {
      label: "WhatsApp Channel",
      count: data.channels.whatsapp,
      color: "bg-green-500",
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Runs Today</span>
              <Zap className="size-3.5 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums">
              {data.runsToday}
              <span className="text-sm font-normal text-muted-foreground">
                {" "}/ {data.maxRunsPerDay} limit
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <Progress value={dailyPct} className="h-1.5" />
            <p className="text-[11px] text-muted-foreground">
              {data.totalRuns14d} runs in the last 14 days ({data.totalRunsAllTime} total)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Estimated Token Usage &amp; Cost</span>
              <Coins className="size-3.5 text-amber-500" />
            </CardDescription>
            <CardTitle className="flex items-baseline gap-2 text-2xl font-semibold tabular-nums">
              {formatCompact(data.estimatedTotalTokens)}
              <span className="text-sm font-normal text-muted-foreground">tokens</span>
              <Badge variant="outline" className="ml-auto text-[10px] uppercase">
                {data.model}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-muted-foreground">
              Est. ~${data.estimatedCostUsd.toFixed(4)} across {data.totalReplies} recorded replies
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Response Reliability</span>
              <Activity className="size-3.5 text-emerald-500" />
            </CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums">
              {data.successRate !== null ? `${data.successRate}%` : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-muted-foreground">
              {data.totalReplies} completed · {data.totalErrors} failed
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>SOP Accuracy Checks</span>
              <FlaskConical className="size-3.5 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums">
              {data.checks.accuracyRate !== null ? `${data.checks.accuracyRate}%` : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {data.checks.passed} passed · {data.checks.failed} failed ({data.checks.total} total)
            </span>
            <Link
              to={`/w/${agent.workspaceId}/agents/${agent._id}/evaluate`}
              className="font-medium text-primary hover:underline"
            >
              Evaluate
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Runs Over Time Chart */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <BarChart3 className="size-4 text-primary" />
            Activity Over Last 14 Days
          </CardTitle>
          <CardDescription className="text-xs">
            Daily runs across Test Chat, Project Suites, and WhatsApp.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-56 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.dailySeries} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border/60" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  interval={1}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: "rgba(128,128,128,0.1)" }}
                  contentStyle={{
                    borderRadius: "8px",
                    fontSize: "12px",
                    backgroundColor: "var(--card)",
                    borderColor: "var(--border)",
                    color: "var(--foreground)",
                  }}
                />
                <Bar dataKey="runs" name="Runs" fill="var(--primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* Channel & Tool Breakdown */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquare className="size-4 text-primary" />
              Where {data.agentName} Works
            </CardTitle>
            <CardDescription className="text-xs">
              Completed replies by channel
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {totalChannelRuns === 0 ? (
              <p className="text-xs text-muted-foreground">No replies recorded yet.</p>
            ) : (
              channelRows.map((row) => {
                const pct = Math.round((row.count / totalChannelRuns) * 100);
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span>{row.label}</span>
                      <span className="font-medium tabular-nums">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full ${row.color}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="size-4 text-primary" />
              Tools &amp; Governance
            </CardTitle>
            <CardDescription className="flex items-center justify-between text-xs">
              <span>
                {data.governance.allowed} allowed · {data.governance.blocked} blocked
              </span>
              <Link
                to={`/w/${agent.workspaceId}/agents/${agent._id}/history`}
                className="font-medium text-primary hover:underline"
              >
                View history
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data.governance.toolBreakdown.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No tool calls recorded in Decision Lineage yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {data.governance.toolBreakdown.map((item) => (
                  <li
                    key={item.action}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="size-3.5 text-emerald-500" />
                      {LINEAGE_ACTION_LABELS[item.action] ?? item.action}
                    </span>
                    <Badge variant="secondary" className="tabular-nums">
                      {item.count}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
