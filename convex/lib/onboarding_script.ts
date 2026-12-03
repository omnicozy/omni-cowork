import type { ToolDefinition } from "./gateway";

export const ADMIN_ONBOARDING_QUESTIONS = [
  {
    id: "q1_business",
    question:
      "Do you have a company website or brochure I can read? Or in 1–2 sentences, what does your business do and who are your main customers?",
    why: "If they give a URL, read it via the Live Browser and pre-fill 70% of the Company Snapshot automatically.",
  },
  {
    id: "q2_offerings",
    question: "What are the top 1–3 products, services, or packages people ask about most?",
    why: "Skip automatically if already clear from the website. Prevents AI agents from guessing what you sell.",
  },
  {
    id: "q3_goal",
    question:
      "What's the biggest bottleneck or #1 goal you want to tackle in the next 90 days?",
    why: "Sets the Primary Company Goal and tells Gaia which AI teammate to recommend first.",
  },
  {
    id: "q4_voice_guardrails",
    question:
      "How should your team sound (e.g., formal, warm, concise, Language used)? And is there anything an AI should never do without human approval—like giving discounts, making legal/pricing commitments, or messaging clients directly?",
    why: "Creates Brand Voice & Guardrails in Playbooks & Rules.",
  },
  {
    id: "q5_automation",
    question:
      "If you could hand off one repetitive weekly task to an AI teammate today—like answering customer inquiries, researching leads, or drafting proposals—what would it be?",
    why: "Lets Gaia propose a specific Starter AI Coworker (name, role, and brief) ready to create in one click.",
  },
  {
    id: "q6_personal",
    question:
      "Last one, just for you: what's your role in the company, and how do you like me to brief you (e.g., short bullet points vs. detailed, Preferred Language)?",
    why: "Saves to their private Personal Preferences.",
  },
] as const;

export const MEMBER_ONBOARDING_QUESTIONS = [
  {
    id: "m1_role",
    question:
      "Welcome to [Company]! What's your role here, and what kind of day-to-day work do you handle?",
    why: "Captures the team member's role for Personal Preferences.",
  },
  {
    id: "m2_style",
    question:
      "How do you prefer AI teammates to communicate with you—short bullets or detailed explanations, and in which language?",
    why: "Captures communication style and language preferences privately.",
  },
] as const;

export function buildAdminGreeting(companyName: string): string {
  return [
    `Hi! Welcome to **${companyName}** — I'm **Gaia**, your AI Chief of Staff. Let's set up your workspace together right here in the Meeting Room. As we talk, I'll build your live setup cards on the Interactive Board in the middle.`,
    "",
    `**Question 1:** ${ADMIN_ONBOARDING_QUESTIONS[0].question}`,
  ].join("\n");
}

export function buildMemberGreeting(companyName: string): string {
  const firstQ = MEMBER_ONBOARDING_QUESTIONS[0].question.replace("[Company]", companyName);
  return [
    `Hi! I'm **Gaia**, your AI Chief of Staff. Your Admin has already set up **${companyName}**'s shared knowledge and rules, so we'll just take a minute to personalize your workspace.`,
    "",
    `**Question 1:** ${firstQ}`,
  ].join("\n");
}

export const UPDATE_ONBOARDING_DRAFT_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "update_onboarding_draft",
    description:
      "Save surfaced onboarding details into the live onboarding state so the user can save them to Company Brain, Playbooks & Rules, Starter AI Coworker, or Personal Preferences in one click.",
    parameters: {
      type: "object",
      properties: {
        websiteUrl: { type: "string", description: "Company website URL (Admin only)." },
        companySummary: {
          type: "string",
          description: "Summary of what the business does, customers, and top 1-3 offerings (Admin only).",
        },
        companyGoal: {
          type: "string",
          description: "Biggest bottleneck or #1 90-day goal (Admin only).",
        },
        toneAndRules: {
          type: "string",
          description: "Brand tone, language, and human-approval guardrails (Admin only).",
        },
        recommendedAgentName: {
          type: "string",
          description: "Proposed Starter AI Coworker name (Admin only).",
        },
        recommendedAgentRole: {
          type: "string",
          description: "Proposed Starter AI Coworker role/task description (Admin only).",
        },
        recommendedAgentInstructions: {
          type: "string",
          description: "Starter instructions for the proposed AI Coworker (Admin only).",
        },
        personalRole: {
          type: "string",
          description: "The user's role in the company (Admin or Member).",
        },
        personalStyle: {
          type: "string",
          description: "How the user prefers AI updates and preferred language (Admin or Member).",
        },
      },
    },
  },
};

export function buildOnboardingSystemPrompt(args: {
  companyName: string;
  isAdmin: boolean;
  draft?: Record<string, unknown>;
}): string {
  const draftEntries = Object.entries(args.draft ?? {})
    .filter(([, val]) => val !== undefined && val !== "" && val !== false)
    .map(([k, val]) => `- ${k}: ${typeof val === "string" ? val : JSON.stringify(val)}`);

  if (!args.isAdmin) {
    return [
      `## Active Meeting Room Onboarding (Team Member — Personal Only)`,
      `Company: ${args.companyName}`,
      `Rules:`,
      `- Ask ONLY ONE question at a time. Never ask both questions in one message.`,
      `- You are onboarding a non-admin team member. NEVER ask to change Company Brain, company rules, or company-wide agents.`,
      `- Question 1: "${MEMBER_ONBOARDING_QUESTIONS[0].question.replace("[Company]", args.companyName)}"`,
      `- Question 2: "${MEMBER_ONBOARDING_QUESTIONS[1].question}"`,
      `- As the user answers, call \`update_onboarding_draft\` (with \`personalRole\` and \`personalStyle\`) AND call \`present_on_board\` to build a clean visual "Personal Workspace Card" on the middle Interactive Board so they experience the board live.`,
      `- Once both questions are answered, tell them they can click **Save Personal** & **Finish** right above the board.`,
      ...(draftEntries.length > 0 ? ["Already surfaced:", ...draftEntries] : []),
    ].join("\n");
  }

  return [
    `## Active Meeting Room Onboarding (Company Admin)`,
    `Company: ${args.companyName}`,
    `Strict Facilitation Rules:`,
    `- Ask ONLY ONE question at a time, in order (a -> b -> c -> d -> e -> f). Never stack multiple questions in one reply.`,
    `- If the user gives a website URL in (a), IMMEDIATELY call \`browser_open\` and \`browser_read\` on it so they watch the Live Browser read their business, and pre-fill the Company Snapshot!`,
    `- Whenever the user answers a question, ALWAYS do two things before asking the next question:`,
    `  1. Call \`update_onboarding_draft\` with the structured fields you just learned.`,
    `  2. Call \`present_on_board\` (use \`kind: "html"\` for crisp, modern visual cards) to put a live artifact on the middle Interactive Board for a "wow!" effect (e.g. Company Snapshot, 90-Day Goal & Rules, Recommended Starter AI Coworker, Personal Profile).`,
    `- Question sequence:`,
    `  a) "${ADMIN_ONBOARDING_QUESTIONS[0].question}"`,
    `  b) "${ADMIN_ONBOARDING_QUESTIONS[1].question}" (SKIP this question if their top 1–3 products/services are already clear from the website!)`,
    `  c) "${ADMIN_ONBOARDING_QUESTIONS[2].question}"`,
    `  d) "${ADMIN_ONBOARDING_QUESTIONS[3].question}"`,
    `  e) "${ADMIN_ONBOARDING_QUESTIONS[4].question}"`,
    `  f) "${ADMIN_ONBOARDING_QUESTIONS[5].question}"`,
    `- After (f), congratulate them and point to the 1-click Save buttons right above the board (**Save to Company Brain**, **Save Rules**, **Create Starter Agent**, **Save Personal**, and **Finish**).`,
    ...(draftEntries.length > 0 ? ["Already surfaced:", ...draftEntries] : []),
  ].join("\n");
}

export function parseOnboardingDraftArgs(
  rawArguments: string,
  isAdmin: boolean,
): Record<string, string> | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawArguments) as Record<string, unknown>;
  } catch {
    return null;
  }
  const patch: Record<string, string> = {};
  const take = (key: string, max: number, adminOnly: boolean) => {
    if (adminOnly && !isAdmin) return;
    const val = parsed[key];
    if (typeof val === "string" && val.trim()) {
      patch[key] = val.trim().slice(0, max);
    }
  };
  take("websiteUrl", 300, true);
  take("companySummary", 3000, true);
  take("companyGoal", 600, true);
  take("toneAndRules", 1500, true);
  take("recommendedAgentName", 60, true);
  take("recommendedAgentRole", 300, true);
  take("recommendedAgentInstructions", 4000, true);
  take("personalRole", 200, false);
  take("personalStyle", 500, false);
  return Object.keys(patch).length > 0 ? patch : null;
}
