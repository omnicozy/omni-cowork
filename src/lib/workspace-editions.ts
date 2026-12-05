export type SalesOpsTabKey =
  | "inbox"
  | "pipeline"
  | "contacts"
  | "bookings"
  | "catalog"
  | "automations"
  | "settings";

export type MarketingTabKey = "forms" | "links" | "broadcasts";

export type IndustryEdition = {
  id: string;
  label: string;
  defaultModules: SalesOpsTabKey[];
  tabLabels: Partial<Record<SalesOpsTabKey, string>>;
};

export const ALL_SALES_OPS_MODULES: Array<{
  key: SalesOpsTabKey;
  defaultLabel: string;
  description: string;
}> = [
  { key: "inbox", defaultLabel: "Inbox", description: "WhatsApp & customer care conversations" },
  { key: "pipeline", defaultLabel: "Pipeline", description: "Track deals, jobs, or support cases by stage" },
  { key: "contacts", defaultLabel: "Contacts", description: "Customer directory, tags, and CSV import/export" },
  { key: "bookings", defaultLabel: "Bookings", description: "Workspace calendar, open slots & Google Calendar sync" },
  { key: "catalog", defaultLabel: "Catalog", description: "Products, treatments, units, prices & deposit terms" },
  { key: "automations", defaultLabel: "Automations", description: "AI follow-ups, SLA alerts & approvals" },
  { key: "settings", defaultLabel: "Settings", description: "Protection, pixels, WhatsApp routing & modules" },
];

const EDITIONS: Record<string, IndustryEdition> = {
  clinic: {
    id: "clinic",
    label: "Clinic & Healthcare",
    defaultModules: ["inbox", "bookings", "contacts", "catalog", "pipeline", "automations", "settings"],
    tabLabels: {
      inbox: "Patient Inbox",
      bookings: "Appointments",
      contacts: "Patients",
      catalog: "Treatments",
      pipeline: "Follow-Ups",
      automations: "Reminders",
    },
  },
  workshop: {
    id: "workshop",
    label: "Workshop & Custom Maker",
    defaultModules: ["inbox", "pipeline", "bookings", "catalog", "contacts", "automations", "settings"],
    tabLabels: {
      inbox: "Client Inbox",
      pipeline: "Active Jobs",
      bookings: "Service Calendar",
      catalog: "Parts & Quotes",
      contacts: "Customers",
    },
  },
  realestate: {
    id: "realestate",
    label: "Real Estate & Property",
    defaultModules: ["inbox", "pipeline", "bookings", "catalog", "contacts", "automations", "settings"],
    tabLabels: {
      bookings: "Site Visits",
      catalog: "Units & Clusters",
      contacts: "Buyers",
    },
  },
  care: {
    id: "care",
    label: "Customer Care & Financial",
    defaultModules: ["inbox", "pipeline", "contacts", "catalog", "automations", "settings"],
    tabLabels: {
      inbox: "Care Inbox",
      pipeline: "Cases & Escalations",
      contacts: "Customers",
      catalog: "Products & FAQs",
      automations: "SLA & Rules",
    },
  },
  ecommerce: {
    id: "ecommerce",
    label: "Retail & E-Commerce",
    defaultModules: ["inbox", "catalog", "contacts", "pipeline", "automations", "settings"],
    tabLabels: {
      inbox: "Care Inbox",
      pipeline: "Orders & Follow-Ups",
      contacts: "Customers",
      catalog: "Products",
    },
  },
  agency: {
    id: "agency",
    label: "Consulting & Agency",
    defaultModules: ["inbox", "pipeline", "bookings", "contacts", "catalog", "automations", "settings"],
    tabLabels: {
      bookings: "Discovery Calls",
      catalog: "Packages & Retainers",
    },
  },
  saas: {
    id: "saas",
    label: "Tech & SaaS Startup",
    defaultModules: ["inbox", "pipeline", "bookings", "contacts", "catalog", "automations", "settings"],
    tabLabels: {
      bookings: "Demos",
      catalog: "Plans & Add-ons",
    },
  },
};

export function resolveIndustryEdition(
  industry: string | undefined,
  enabledModules: string[] | undefined,
): {
  edition: IndustryEdition;
  visibleTabs: SalesOpsTabKey[];
  getLabel: (key: SalesOpsTabKey) => string;
} {
  const edition: IndustryEdition = EDITIONS[industry ?? "agency"] ?? {
    id: industry ?? "blank",
    label: "General Business",
    defaultModules: ["inbox", "pipeline", "contacts", "bookings", "catalog", "automations", "settings"],
    tabLabels: {},
  };

  const baseList =
    enabledModules && enabledModules.length > 0
      ? (enabledModules as SalesOpsTabKey[])
      : edition.defaultModules;

  // Always keep settings accessible so users can re-enable modules
  const visibleTabs = Array.from(new Set<SalesOpsTabKey>([...baseList, "settings"]));

  const defaultLabelMap = new Map(ALL_SALES_OPS_MODULES.map((m) => [m.key, m.defaultLabel]));
  const getLabel = (key: SalesOpsTabKey) =>
    edition.tabLabels[key] ?? defaultLabelMap.get(key) ?? key;

  return { edition, visibleTabs, getLabel };
}
