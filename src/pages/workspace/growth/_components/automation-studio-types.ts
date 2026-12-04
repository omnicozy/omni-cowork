import type { FunctionReference } from "convex/server";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";

export type AutomationConversationMode = "new" | "same";
export type AutomationSafetyMode = "approval" | "auto";
export type AutomationTriggerType =
  | "schedule"
  | "new_lead"
  | "inbound_message"
  | "no_reply_hours"
  | "stage_changed";
export type AutomationScheduleFrequency =
  | "hourly"
  | "daily"
  | "weekly"
  | "custom_hours";
export type AutomationRunStatus =
  | "running"
  | "completed"
  | "waiting_approval"
  | "failed";
export type AutomationApprovalActionType =
  | "send_whatsapp_reply"
  | "move_stage"
  | "create_broadcast";
export type AutomationApprovalStatus =
  | "pending"
  | "approved"
  | "dismissed"
  | "executed"
  | "failed";

export interface CrmAutomationDoc {
  _id: string;
  workspaceId: Id<"workspaces">;
  name: string;
  enabled: boolean;
  agentId?: string;
  conversationMode: AutomationConversationMode;
  safetyMode: AutomationSafetyMode;
  triggerType: AutomationTriggerType;
  scheduleFrequency?: AutomationScheduleFrequency;
  scheduleTime?: string;
  scheduleWeekday?: number;
  scheduleEveryHours?: number;
  timezoneOffsetMinutes?: number;
  noReplyHours?: number;
  targetStageId?: string;
  instructions: string;
  postToRightChat: boolean;
  sendTeamDigest: boolean;
  teamPhones?: string[];
  lastRunAt?: string;
  lastRunStatus?: AutomationRunStatus;
  lastRunSummary?: string;
  nextRunAt?: string;
  runCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CrmAutomationActionTaken {
  kind: string;
  label: string;
  detail?: string;
  status: string;
}

export interface CrmAutomationPendingApproval {
  id: string;
  actionType: AutomationApprovalActionType;
  title: string;
  summary: string;
  contactId?: string;
  conversationId?: string;
  stageId?: string;
  messageText?: string;
  broadcastName?: string;
  status: AutomationApprovalStatus;
  resolvedAt?: string;
  error?: string;
}

export interface CrmAutomationRunDoc {
  _id: string;
  automationId: string;
  automationName: string;
  agentId?: string;
  agentName?: string;
  triggerReason: string;
  status: AutomationRunStatus;
  summary: string;
  actionsTaken: CrmAutomationActionTaken[];
  pendingApprovals?: CrmAutomationPendingApproval[];
  createdAt: string;
  completedAt?: string;
}

export type UpsertCrmAutomationArgs = {
  workspaceId: Id<"workspaces">;
  automationId?: string;
  name: string;
  enabled: boolean;
  agentId?: string;
  conversationMode: AutomationConversationMode;
  safetyMode: AutomationSafetyMode;
  triggerType: AutomationTriggerType;
  scheduleFrequency?: AutomationScheduleFrequency;
  scheduleTime?: string;
  scheduleWeekday?: number;
  scheduleEveryHours?: number;
  timezoneOffsetMinutes?: number;
  noReplyHours?: number;
  targetStageId?: string;
  instructions: string;
  postToRightChat: boolean;
  sendTeamDigest: boolean;
  teamPhones?: string[];
};

export const crmAutomationsApi = (
  api as unknown as {
    crm_automations: {
      list: FunctionReference<
        "query",
        "public",
        { workspaceId: Id<"workspaces"> },
        CrmAutomationDoc[]
      >;
      listRuns: FunctionReference<
        "query",
        "public",
        { workspaceId: Id<"workspaces">; automationId?: string },
        CrmAutomationRunDoc[]
      >;
      upsertAutomation: FunctionReference<
        "mutation",
        "public",
        UpsertCrmAutomationArgs,
        string
      >;
      toggleAutomation: FunctionReference<
        "mutation",
        "public",
        {
          automationId: string;
          workspaceId: Id<"workspaces">;
          enabled: boolean;
        },
        unknown
      >;
      deleteAutomation: FunctionReference<
        "mutation",
        "public",
        { automationId: string; workspaceId: Id<"workspaces"> },
        unknown
      >;
      runNow: FunctionReference<
        "mutation",
        "public",
        { automationId: string; workspaceId: Id<"workspaces"> },
        unknown
      >;
      resolveRunApproval: FunctionReference<
        "mutation",
        "public",
        {
          runId: string;
          approvalId: string;
          decision: "approved" | "dismissed";
          workspaceId: Id<"workspaces">;
        },
        unknown
      >;
    };
  }
).crm_automations;

export interface AutomationDraftState {
  automationId?: string;
  name: string;
  enabled: boolean;
  agentId: string;
  conversationMode: AutomationConversationMode;
  safetyMode: AutomationSafetyMode;
  triggerType: AutomationTriggerType;
  scheduleFrequency: AutomationScheduleFrequency;
  scheduleTime: string;
  scheduleWeekday: number;
  scheduleEveryHours: number;
  timezoneOffsetMinutes: number;
  noReplyHours: number;
  targetStageId: string;
  instructions: string;
  postToRightChat: boolean;
  sendTeamDigest: boolean;
  teamPhonesText: string;
}

export interface CrmAutomationPatchPayload {
  action?: "draft" | "save";
  automationId?: string;
  name?: string;
  enabled?: boolean;
  agentId?: string;
  conversationMode?: AutomationConversationMode;
  safetyMode?: AutomationSafetyMode;
  triggerType?: AutomationTriggerType;
  scheduleFrequency?: AutomationScheduleFrequency;
  scheduleTime?: string;
  scheduleWeekday?: number;
  scheduleEveryHours?: number;
  timezoneOffsetMinutes?: number;
  noReplyHours?: number;
  targetStageId?: string;
  instructions?: string;
  postToRightChat?: boolean;
  sendTeamDigest?: boolean;
  teamPhones?: string[] | string;
  summary?: string;
}

export interface AutomationStarterTemplate {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  draft: Omit<AutomationDraftState, "agentId">;
}

export const DEFAULT_TIMEZONE_OFFSET_MINUTES = 420; // GMT+7

export const WEEKDAY_LABELS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const AUTOMATION_TEMPLATES: AutomationStarterTemplate[] = [
  {
    id: "daily-pipeline-briefing",
    title: "Daily 9 AM Pipeline Briefing",
    subtitle: "Summarize hot deals, stuck leads, and today's follow-up priorities.",
    badge: "Schedule · 09:00",
    draft: {
      name: "Daily 9 AM Pipeline Briefing",
      enabled: true,
      conversationMode: "new",
      safetyMode: "approval",
      triggerType: "schedule",
      scheduleFrequency: "daily",
      scheduleTime: "09:00",
      scheduleWeekday: 1,
      scheduleEveryHours: 24,
      timezoneOffsetMinutes: DEFAULT_TIMEZONE_OFFSET_MINUTES,
      noReplyHours: 4,
      targetStageId: "",
      instructions:
        "Review all active pipeline leads and open WhatsApp conversations from the last 24 hours. Highlight top 5 high-intent leads, deals stalled for more than 48 hours, and propose suggested follow-up replies for any unanswered hot leads.",
      postToRightChat: true,
      sendTeamDigest: true,
      teamPhonesText: "",
    },
  },
  {
    id: "unanswered-leads-4h",
    title: "Unanswered Leads (4h) Follow-Up",
    subtitle: "Draft polite WhatsApp check-ins when leads wait over 4 hours.",
    badge: "Event · No Reply 4h",
    draft: {
      name: "Unanswered Leads (4h) Follow-Up",
      enabled: true,
      conversationMode: "same",
      safetyMode: "approval",
      triggerType: "no_reply_hours",
      scheduleFrequency: "daily",
      scheduleTime: "09:00",
      scheduleWeekday: 1,
      scheduleEveryHours: 4,
      timezoneOffsetMinutes: DEFAULT_TIMEZONE_OFFSET_MINUTES,
      noReplyHours: 4,
      targetStageId: "",
      instructions:
        "Check the conversation history with the customer. Draft a warm, concise WhatsApp follow-up referencing their last question or quote request without sounding pushy. Queue the reply for 1-click approval.",
      postToRightChat: true,
      sendTeamDigest: false,
      teamPhonesText: "",
    },
  },
  {
    id: "new-lead-triage",
    title: "New Lead Instant Triage",
    subtitle: "Qualify every incoming lead, recommend stage, and draft a greeting.",
    badge: "Event · New Lead",
    draft: {
      name: "New Lead Instant Triage",
      enabled: true,
      conversationMode: "new",
      safetyMode: "approval",
      triggerType: "new_lead",
      scheduleFrequency: "daily",
      scheduleTime: "09:00",
      scheduleWeekday: 1,
      scheduleEveryHours: 4,
      timezoneOffsetMinutes: DEFAULT_TIMEZONE_OFFSET_MINUTES,
      noReplyHours: 4,
      targetStageId: "",
      instructions:
        "Inspect the new lead's contact details, source form/link, and initial message. Determine qualification fit, propose moving to the appropriate pipeline stage if needed, and prepare a personalized welcome WhatsApp reply.",
      postToRightChat: true,
      sendTeamDigest: false,
      teamPhonesText: "",
    },
  },
  {
    id: "hot-deal-team-alert",
    title: "Hot Deal Alert to Team",
    subtitle: "Notify sales reps on WhatsApp & chat when a lead enters a key stage.",
    badge: "Event · Stage Changed",
    draft: {
      name: "Hot Deal Alert to Team",
      enabled: true,
      conversationMode: "new",
      safetyMode: "approval",
      triggerType: "stage_changed",
      scheduleFrequency: "daily",
      scheduleTime: "09:00",
      scheduleWeekday: 1,
      scheduleEveryHours: 4,
      timezoneOffsetMinutes: DEFAULT_TIMEZONE_OFFSET_MINUTES,
      noReplyHours: 4,
      targetStageId: "",
      instructions:
        "Summarize the deal value, recent customer messages, and key objections or requirements for this lead. Send a concise alert digest to the sales team and suggest the next closing step.",
      postToRightChat: true,
      sendTeamDigest: true,
      teamPhonesText: "",
    },
  },
];

export function createBlankAutomationDraft(
  defaultAgentId = "",
): AutomationDraftState {
  return {
    name: "",
    enabled: true,
    agentId: defaultAgentId,
    conversationMode: "new",
    safetyMode: "approval",
    triggerType: "schedule",
    scheduleFrequency: "daily",
    scheduleTime: "09:00",
    scheduleWeekday: 1,
    scheduleEveryHours: 4,
    timezoneOffsetMinutes: DEFAULT_TIMEZONE_OFFSET_MINUTES,
    noReplyHours: 4,
    targetStageId: "",
    instructions: "",
    postToRightChat: true,
    sendTeamDigest: false,
    teamPhonesText: "",
  };
}

export function docToAutomationDraft(
  doc: CrmAutomationDoc,
): AutomationDraftState {
  return {
    automationId: doc._id,
    name: doc.name,
    enabled: doc.enabled,
    agentId: doc.agentId ?? "",
    conversationMode: doc.conversationMode,
    safetyMode: doc.safetyMode,
    triggerType: doc.triggerType,
    scheduleFrequency: doc.scheduleFrequency ?? "daily",
    scheduleTime: doc.scheduleTime ?? "09:00",
    scheduleWeekday: doc.scheduleWeekday ?? 1,
    scheduleEveryHours: doc.scheduleEveryHours ?? 4,
    timezoneOffsetMinutes:
      doc.timezoneOffsetMinutes ?? DEFAULT_TIMEZONE_OFFSET_MINUTES,
    noReplyHours: doc.noReplyHours ?? 4,
    targetStageId: doc.targetStageId ?? "",
    instructions: doc.instructions,
    postToRightChat: doc.postToRightChat,
    sendTeamDigest: doc.sendTeamDigest,
    teamPhonesText: (doc.teamPhones ?? []).join(", "),
  };
}

export function applyAutomationPatchToDraft(
  prev: AutomationDraftState,
  patch: CrmAutomationPatchPayload,
): AutomationDraftState {
  const nextPhonesText =
    patch.teamPhones !== undefined
      ? Array.isArray(patch.teamPhones)
        ? patch.teamPhones.join(", ")
        : patch.teamPhones
      : prev.teamPhonesText;

  return {
    ...prev,
    automationId:
      patch.automationId !== undefined ? patch.automationId : prev.automationId,
    name: patch.name !== undefined ? patch.name : prev.name,
    enabled: patch.enabled !== undefined ? patch.enabled : prev.enabled,
    agentId: patch.agentId !== undefined ? patch.agentId : prev.agentId,
    conversationMode: patch.conversationMode ?? prev.conversationMode,
    safetyMode: patch.safetyMode ?? prev.safetyMode,
    triggerType: patch.triggerType ?? prev.triggerType,
    scheduleFrequency: patch.scheduleFrequency ?? prev.scheduleFrequency,
    scheduleTime: patch.scheduleTime ?? prev.scheduleTime,
    scheduleWeekday:
      typeof patch.scheduleWeekday === "number"
        ? Math.min(6, Math.max(0, Math.round(patch.scheduleWeekday)))
        : prev.scheduleWeekday,
    scheduleEveryHours:
      typeof patch.scheduleEveryHours === "number"
        ? Math.max(1, Math.round(patch.scheduleEveryHours))
        : prev.scheduleEveryHours,
    timezoneOffsetMinutes:
      typeof patch.timezoneOffsetMinutes === "number"
        ? patch.timezoneOffsetMinutes
        : prev.timezoneOffsetMinutes,
    noReplyHours:
      typeof patch.noReplyHours === "number"
        ? Math.max(1, Math.round(patch.noReplyHours))
        : prev.noReplyHours,
    targetStageId:
      patch.targetStageId !== undefined
        ? patch.targetStageId
        : prev.targetStageId,
    instructions:
      patch.instructions !== undefined ? patch.instructions : prev.instructions,
    postToRightChat:
      patch.postToRightChat !== undefined
        ? patch.postToRightChat
        : prev.postToRightChat,
    sendTeamDigest:
      patch.sendTeamDigest !== undefined
        ? patch.sendTeamDigest
        : prev.sendTeamDigest,
    teamPhonesText: nextPhonesText,
  };
}

export function parseTeamPhones(raw: string): string[] {
  return raw
    .split(/[,\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function formatTimezoneLabel(
  offsetMinutes = DEFAULT_TIMEZONE_OFFSET_MINUTES,
): string {
  const hours = offsetMinutes / 60;
  if (Number.isInteger(hours)) {
    return `GMT${hours >= 0 ? "+" : ""}${hours}`;
  }
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `GMT${sign}${h}:${String(m).padStart(2, "0")}`;
}

export function formatTriggerSummary(
  item: {
    triggerType: AutomationTriggerType;
    scheduleFrequency?: AutomationScheduleFrequency;
    scheduleTime?: string;
    scheduleWeekday?: number;
    scheduleEveryHours?: number;
    timezoneOffsetMinutes?: number;
    noReplyHours?: number;
    targetStageId?: string;
  },
  stageNameMap?: Map<string, string>,
): string {
  const tz = formatTimezoneLabel(item.timezoneOffsetMinutes);
  switch (item.triggerType) {
    case "schedule": {
      const freq = item.scheduleFrequency ?? "daily";
      const time = item.scheduleTime ?? "09:00";
      if (freq === "hourly") return `Every hour (${tz})`;
      if (freq === "custom_hours") {
        const hrs = item.scheduleEveryHours ?? 4;
        return `Every ${hrs} ${hrs === 1 ? "hour" : "hours"} (${tz})`;
      }
      if (freq === "weekly") {
        const day =
          WEEKDAY_LABELS[item.scheduleWeekday ?? 1] ?? WEEKDAY_LABELS[1];
        return `Every ${day} at ${time} ${tz}`;
      }
      return `Every day at ${time} ${tz}`;
    }
    case "new_lead":
      return "Event: New Lead";
    case "inbound_message":
      return "Event: Inbound Message";
    case "no_reply_hours": {
      const hrs = item.noReplyHours ?? 4;
      return `Event: No Reply (${hrs}h)`;
    }
    case "stage_changed": {
      const stageName = item.targetStageId
        ? stageNameMap?.get(item.targetStageId) ?? item.targetStageId
        : "Any Stage";
      return `Event: Stage → ${stageName}`;
    }
  }
}

export function buildAutomationStudioContextSummary(params: {
  viewMode: "overview" | "editor";
  draft: AutomationDraftState | null;
  dirty: boolean;
  automations: CrmAutomationDoc[];
  agents: Array<{ _id: string; name: string; systemRole?: string | null }>;
  stages: Array<{ pipelineName: string; stageId: string; stageName: string }>;
}): string {
  const stageMap = new Map(params.stages.map((s) => [s.stageId, s.stageName]));
  const payload = {
    activeScreen: "Omni-Growth CRM -> Automations",
    viewMode: params.viewMode,
    currentDraft: params.draft
      ? {
          status: params.dirty ? "unsaved_draft" : "saved",
          automationId: params.draft.automationId ?? null,
          name: params.draft.name || "(Untitled)",
          enabled: params.draft.enabled,
          agentId: params.draft.agentId || null,
          conversationMode: params.draft.conversationMode,
          safetyMode: params.draft.safetyMode,
          triggerType: params.draft.triggerType,
          triggerSummary: formatTriggerSummary(params.draft, stageMap),
          scheduleFrequency: params.draft.scheduleFrequency,
          scheduleTime: params.draft.scheduleTime,
          scheduleWeekday: params.draft.scheduleWeekday,
          scheduleEveryHours: params.draft.scheduleEveryHours,
          timezoneOffsetMinutes: params.draft.timezoneOffsetMinutes,
          noReplyHours: params.draft.noReplyHours,
          targetStageId: params.draft.targetStageId || null,
          instructions: params.draft.instructions,
          postToRightChat: params.draft.postToRightChat,
          sendTeamDigest: params.draft.sendTeamDigest,
          teamPhones: parseTeamPhones(params.draft.teamPhonesText),
        }
      : null,
    availableAgents: params.agents.map((a) => ({
      id: a._id,
      name: a.name,
      role: a.systemRole ?? "custom",
    })),
    availablePipelineStages: params.stages,
    savedAutomations: params.automations.map((a) => ({
      id: a._id,
      name: a.name,
      enabled: a.enabled,
      triggerSummary: formatTriggerSummary(a, stageMap),
      safetyMode: a.safetyMode,
      lastRunStatus: a.lastRunStatus ?? null,
    })),
  };

  return `Active CRM Automations Studio:\n${JSON.stringify(payload, null, 2)}`.slice(
    0,
    9000,
  );
}
