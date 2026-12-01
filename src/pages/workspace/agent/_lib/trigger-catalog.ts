// Frontend-only catalog for the Triggers UI. No backend yet: triggers live in local state.

export type TriggerKind = "scheduled" | "webhook" | "app";

export type TriggerDef = {
  slug: string;
  name: string;
  description: string;
  category: string;
  kind: TriggerKind;
};

const app = (slug: string, name: string, category: string, description: string): TriggerDef => ({
  slug,
  name,
  description,
  category,
  kind: "app",
});

export const TRIGGER_CATALOG: TriggerDef[] = [
  {
    slug: "scheduled",
    name: "Scheduled",
    description: "Run the agent on a recurring schedule, in the timezone you pick.",
    category: "Built in",
    kind: "scheduled",
  },
  {
    slug: "webhook",
    name: "Webhook",
    description: "Run the agent whenever an event is posted to its URL.",
    category: "Built in",
    kind: "webhook",
  },
  app("gmail", "Gmail", "Collaboration", "Run when a new email arrives in your inbox."),
  app("github", "GitHub", "Developer Tools", "Run on new issues, pull requests or pushes."),
  app("google-calendar", "Google Calendar", "Scheduling", "Run when an event is created or about to start."),
  app("notion", "Notion", "Productivity", "Run when a page or database item changes."),
  app("google-sheets", "Google Sheets", "Productivity", "Run when a row is added to a sheet."),
  app("slack", "Slack", "Collaboration", "Run when a message is posted in a channel."),
  app("outlook", "Outlook", "Collaboration", "Run when a new email arrives in Outlook."),
  app("google-drive", "Google Drive", "Documents & Files", "Run when a file is added to a folder."),
  app("google-docs", "Google Docs", "Documents & Files", "Run when a document is updated."),
  app("hubspot", "HubSpot", "CRM", "Run when a contact or deal changes."),
  app("linear", "Linear", "Developer Tools", "Run when an issue is created or updated."),
  app("airtable", "Airtable", "Productivity", "Run when a record is created."),
];

export const TRIGGER_CATEGORIES = ["All", ...new Set(TRIGGER_CATALOG.map((t) => t.category))];

export type SchedulePreset = { id: string; label: string; summary: string };

export const SCHEDULE_PRESETS: SchedulePreset[] = [
  { id: "weekdays-9", label: "Weekdays at 9 AM", summary: "Every weekday at 9:00 AM" },
  { id: "mondays-9", label: "Mondays at 9 AM", summary: "Every Monday at 9:00 AM" },
  { id: "biweekly-fri", label: "Every other Friday", summary: "Every other Friday at 9:00 AM" },
  { id: "monthly-1", label: "1st of the month", summary: "On the 1st of every month at 9:00 AM" },
  { id: "hourly", label: "Every hour", summary: "At the start of every hour" },
  { id: "every-15", label: "Every 15 minutes", summary: "Every 15 minutes" },
  { id: "custom", label: "Custom", summary: "Custom schedule" },
];

export const TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/New_York",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Jakarta",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

/** A trigger the user created in this session (mock, not persisted). */
export type MockTrigger = {
  id: string;
  kind: "scheduled" | "webhook";
  name: string;
  summary: string;
  message: string;
  enabled: boolean;
};

export function findTriggerDef(slug: string): TriggerDef | undefined {
  return TRIGGER_CATALOG.find((t) => t.slug === slug);
}
