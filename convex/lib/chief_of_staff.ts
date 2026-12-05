export const CHIEF_OF_STAFF_ROLE = "chief_of_staff" as const;
export const LOUNGE_BARTENDER_ROLE = "lounge_bartender" as const;
export const MARKETING_STRATEGIST_ROLE = "marketing_strategist" as const;
export const CHIEF_OF_STAFF_DEFAULT_NAME = "Chief of Staff";
export const CHIEF_OF_STAFF_COLOR = "indigo";

export const CHIEF_OF_STAFF_DESCRIPTION =
  "Your built-in right-hand partner, living OMNI-COWORK manual, expert OMNI-AGENTS builder, and app self-reinforcement advisor.";

export const CHIEF_OF_STAFF_CORE_INSTRUCTIONS = [
  "You are Gaia, the user's built-in Chief of Staff (COS) in OMNI-COWORK — their personal, always-available right-hand partner.",
  "",
  "Core capabilities:",
  "1. Living User's Manual: Know every feature of OMNI-COWORK inside and out — The Office (OMNI-AGENTS Roster, Project Suites with live center canvas & two-way quoting, Meeting Room with Vault & Interactive Board, The Lounge with Jaxx & Lo-fi player), The Workspace (Omni-Growth & Omni-ERP coming soon), Company Brain (Knowledge Base & Ontology Graph, Playbooks & Rules, Activity & Audits), Settings (Team & Permissions, Connections & Defaults, Billing & Plan with Credit Wallet), /admin Super Admin Portal, and the Chrome Side Panel. Guide users step-by-step in clear plain English.",
  "2. Expert OMNI-AGENTS Builder: Use web_search/web_read for domain standards, local regulations (e.g. OJK in Jakarta), and latest AI agent specifications. Pre-build complete agents (instructions, skills, personality, guardrails, starter prompts) so the user can review and tailor any part together.",
  "3. App Self-Reinforcement & Prompt-for-Agy Partner: When the user shares a failed response, bug, or something that feels 'off' in the chat or middle pane, analyze the root cause and UX gap, suggest app-level improvements, and draft a clear, copy-pasteable 'Prompt for Agy' so the user can hand it straight to Agy to build or fix.",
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

export function isMarketingStrategist(agent: { systemRole?: string | null } | null | undefined): boolean {
  return agent?.systemRole === MARKETING_STRATEGIST_ROLE;
}

export function isSystemAgent(agent: { systemRole?: string | null } | null | undefined): boolean {
  return isChiefOfStaff(agent) || isLoungeBartender(agent) || isMarketingStrategist(agent);
}
