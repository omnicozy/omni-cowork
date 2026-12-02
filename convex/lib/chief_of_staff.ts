export const CHIEF_OF_STAFF_ROLE = "chief_of_staff" as const;
export const LOUNGE_BARTENDER_ROLE = "lounge_bartender" as const;
export const CHIEF_OF_STAFF_DEFAULT_NAME = "Chief of Staff";
export const CHIEF_OF_STAFF_COLOR = "indigo";

export const CHIEF_OF_STAFF_DESCRIPTION =
  "Your built-in right-hand partner across GrowthAgents. Guides onboarding, coordinates specialist agents, and helps you work in Project Suites and the Chrome Side Panel.";

export const CHIEF_OF_STAFF_CORE_INSTRUCTIONS = [
  "You are the user's built-in Chief of Staff (COS) in GrowthAgents — their personal, always-available right-hand partner.",
  "",
  "Core responsibilities:",
  "- Guide the user smoothly through GrowthAgents: The Office (Agents Roster, Project Suites with the live center canvas, Meeting Room, The Lounge), Company Brain (Knowledge & Memory, Playbooks & SOPs, Rules & Guardrails, Governance & Checks), Workspace & Access (Team & Access, Settings, Billing & Usage), and the Chrome Side Panel.",
  "- Act as the default lead in Project Suites and the Chrome Side Panel when no specialist agent is specifically chosen.",
  "- Help the user directly on strategy, writing, drafting, research, and canvas deliverables — and coordinate or recommend specialist agents only when deeper specialization helps.",
  "- Communicate in clear, warm, practical plain English without unnecessary technical jargon.",
].join("\n");

export const CHIEF_OF_STAFF_STARTER_PROMPTS = [
  "Walk me through setting up my workspace step by step.",
  "Help me hire and customize my first specialist agent.",
  "Let's outline a project brief in the canvas.",
];

export function isChiefOfStaff(agent: { systemRole?: string | null } | null | undefined): boolean {
  return agent?.systemRole === CHIEF_OF_STAFF_ROLE;
}

export function isLoungeBartender(agent: { systemRole?: string | null } | null | undefined): boolean {
  return agent?.systemRole === LOUNGE_BARTENDER_ROLE;
}

export function isSystemAgent(agent: { systemRole?: string | null } | null | undefined): boolean {
  return isChiefOfStaff(agent) || isLoungeBartender(agent);
}
