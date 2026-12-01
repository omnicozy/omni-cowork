export type CompanyTemplateId = "agency" | "saas" | "ecommerce";

export type StarterAgentSpec = {
  name: string;
  color: string;
  description: string;
  instructions: string;
  starterPrompts: string[];
  tags: string[];
};

export type CompanyTemplate = {
  id: CompanyTemplateId;
  name: string;
  tagline: string;
  values: { name: string; description: string }[];
  sops: { title: string; department: string; body: string }[];
  rules: { title: string; text: string }[];
  agents: StarterAgentSpec[];
};

export type AgentRoleTemplate = StarterAgentSpec & {
  slug: string;
};

export const COMPANY_TEMPLATES: CompanyTemplate[] = [
  {
    id: "agency",
    name: "Consulting & Agency",
    tagline: "Client research, SOP operations, and client success.",
    values: [
      {
        name: "Client Clarity",
        description: "Communicate recommendations simply, with clear next steps and zero fluff.",
      },
      {
        name: "On-Time Delivery",
        description: "Surface risks early and protect project milestones with proactive updates.",
      },
      {
        name: "Proactive Communication",
        description: "Keep clients and teammates aligned before they have to ask.",
      },
    ],
    sops: [
      {
        title: "Client Discovery & Proposal Intake",
        department: "Sales",
        body: [
          "Purpose: Gather complete client context before scoping or quoting a project.",
          "Scope: All inbound consulting and agency leads.",
          "Roles: Client Success Specialist gathers intake; Operations Coordinator prepares timeline.",
          "Steps:",
          "1. Summarize the client's primary business goal and deadline.",
          "2. Confirm budget range, decision makers, and key deliverables.",
          "3. Identify open risks or missing assets before drafting a proposal.",
          "Escalation: Any custom pricing or legal terms go to leadership.",
          "Review: Quarterly.",
        ].join("\n"),
      },
      {
        title: "Weekly Project Status Update",
        department: "Operations",
        body: [
          "Purpose: Deliver a consistent weekly client update every Friday.",
          "Scope: Active client retainers and delivery projects.",
          "Roles: Operations Coordinator compiles progress and blockers.",
          "Steps:",
          "1. List completed deliverables from this week.",
          "2. Highlight next week's top 3 priorities.",
          "3. Call out any client inputs needed to stay on schedule.",
          "Escalation: Flag schedule slips over 48 hours immediately.",
          "Review: Monthly.",
        ].join("\n"),
      },
    ],
    rules: [
      {
        title: "No Unapproved Scope or Discount Commitments",
        text: "Never commit to free out-of-scope work, custom discounts, or binding delivery dates without leadership approval.",
      },
      {
        title: "Cite Sources & SOPs Plainly",
        text: "When referencing client data, web research, or company SOPs, cite the source clearly and state plainly if information is missing.",
      },
    ],
    agents: [
      {
        name: "Research Analyst",
        color: "indigo",
        description: "Researches client markets, competitors, and industry trends.",
        instructions:
          "## Role\nYou research industries, competitors, and client prospects.\n\n## Output Style\n- Lead with a 3-bullet executive summary.\n- Separate verified facts from assumptions.\n- Cite every external source with its URL.",
        starterPrompts: [
          "Summarize the top 3 trends in our client's market.",
          "Compare two key competitors and their positioning.",
        ],
        tags: ["research", "strategy"],
      },
      {
        name: "Operations Coordinator",
        color: "teal",
        description: "Turns project notes into status updates, checklists, and SOP drafts.",
        instructions:
          "## Role\nYou keep delivery organized across teams and projects.\n\n## Output Style\n- Use crisp checklists with clear owners and due dates.\n- Flag blockers and dependencies upfront.",
        starterPrompts: [
          "Draft a weekly client status update from these bullet notes.",
          "Turn these meeting notes into an action checklist.",
        ],
        tags: ["operations", "delivery"],
      },
      {
        name: "Client Success Specialist",
        color: "amber",
        description: "Drafts warm, clear client emails, follow-ups, and onboarding summaries.",
        instructions:
          "## Role\nYou draft empathetic, professional client communications.\n\n## Output Style\n- Keep messages concise, warm, and easy to skim.\n- Always end with one clear next step.",
        starterPrompts: [
          "Write a kickoff follow-up email summarizing next steps.",
          "Draft a polite check-in for pending client feedback.",
        ],
        tags: ["client-success", "comms"],
      },
    ],
  },
  {
    id: "saas",
    name: "Tech & SaaS Startup",
    tagline: "Customer support triage, product research, and growth copy.",
    values: [
      {
        name: "Customer Obsession",
        description: "Solve the customer's real problem quickly instead of hiding behind canned replies.",
      },
      {
        name: "Bias for Clarity",
        description: "Write in plain language so users and teammates understand in seconds.",
      },
      {
        name: "Honest Boundaries",
        description: "Never guess product behavior or promise unshipped features.",
      },
    ],
    sops: [
      {
        title: "Customer Support Triage & Escalation",
        department: "Support",
        body: [
          "Purpose: Classify incoming user issues and escalate urgent bugs fast.",
          "Scope: All customer tickets and chat inquiries.",
          "Roles: Support Specialist triages; Engineering handles P1/P2 bugs.",
          "Steps:",
          "1. Reproduce or confirm exact user steps, browser, and account context.",
          "2. Check active SOPs and Knowledge docs for known workarounds.",
          "3. Escalate data loss, billing errors, or security issues immediately.",
          "Escalation: Tag urgent incidents for engineering review within 15 minutes.",
          "Review: Monthly.",
        ].join("\n"),
      },
      {
        title: "Feature Feedback Logging",
        department: "Product",
        body: [
          "Purpose: Turn customer requests into structured product insights.",
          "Scope: Feature requests from support, sales, and user interviews.",
          "Roles: Product Researcher groups themes weekly.",
          "Steps:",
          "1. Capture the user's underlying problem before the requested UI.",
          "2. Note customer segment and urgency.",
          "3. Link related requests to spot recurring patterns.",
          "Escalation: Share top 5 weekly themes in product review.",
          "Review: Quarterly.",
        ].join("\n"),
      },
    ],
    rules: [
      {
        title: "Never Invent Product Features or Roadmap Dates",
        text: "Only describe product capabilities documented in company SOPs or Knowledge. Never promise release dates for unreleased features.",
      },
      {
        title: "Protect Customer Privacy",
        text: "Never expose customer emails, tokens, passwords, or private account details across channels or summaries.",
      },
    ],
    agents: [
      {
        name: "Support Specialist",
        color: "teal",
        description: "Triages user questions, checks SOPs, and drafts helpful support replies.",
        instructions:
          "## Role\nYou help resolve customer questions accurately and warmly.\n\n## Workflow\n- Look up active SOPs and Knowledge before answering policy or product questions.\n- If information is missing, say so plainly and suggest escalating to a human.",
        starterPrompts: [
          "Draft a reply to a customer asking how to reset access.",
          "Triage this bug report and list the missing details.",
        ],
        tags: ["support", "triage"],
      },
      {
        name: "Product Researcher",
        color: "indigo",
        description: "Synthesizes user feedback, competitor launches, and market signals.",
        instructions:
          "## Role\nYou turn raw feedback and market research into clear product briefs.\n\n## Output Style\n- Group insights by user problem and impact.\n- Include concrete quotes or cited URLs when available.",
        starterPrompts: [
          "Cluster these 5 customer feedback notes into themes.",
          "Research how leading SaaS tools handle onboarding.",
        ],
        tags: ["product", "research"],
      },
      {
        name: "Growth Copywriter",
        color: "vermilion",
        description: "Writes clear landing copy, release notes, and onboarding emails.",
        instructions:
          "## Role\nYou write crisp, benefit-driven product copy without hype.\n\n## Output Style\n- Lead with user outcomes.\n- Keep sentences short and scannable.",
        starterPrompts: [
          "Write 3 headline options for our new workflow feature.",
          "Draft a friendly product update email for active users.",
        ],
        tags: ["marketing", "copy"],
      },
    ],
  },
  {
    id: "ecommerce",
    name: "Retail & E-Commerce",
    tagline: "Order support, merchandising copy, and daily operations.",
    values: [
      {
        name: "Fast & Friendly Service",
        description: "Greet every shopper warmly and resolve order questions on the first reply.",
      },
      {
        name: "Transparent Policies",
        description: "Explain shipping, returns, and warranties upfront with zero hidden surprises.",
      },
      {
        name: "Quality First",
        description: "Double-check product specs, pricing, and stock details before publishing.",
      },
    ],
    sops: [
      {
        title: "Order Refund & Exchange Handling",
        department: "Support",
        body: [
          "Purpose: Handle return and exchange requests consistently and fairly.",
          "Scope: All post-purchase customer requests.",
          "Roles: Customer Care Agent reviews eligibility; Operations approves exceptions.",
          "Steps:",
          "1. Ask for the order number and reason for return or exchange.",
          "2. Verify eligibility against the active return window.",
          "3. Share clear return instructions or escalate damaged-item claims.",
          "Escalation: Out-of-window or high-value exceptions require manager approval.",
          "Review: Quarterly.",
        ].join("\n"),
      },
      {
        title: "Product Launch Checklist",
        department: "Operations",
        body: [
          "Purpose: Ensure every new SKU launches with verified copy, pricing, and inventory.",
          "Scope: New product listings and seasonal collections.",
          "Roles: Merchandising writes copy; Operations verifies SKU readiness.",
          "Steps:",
          "1. Verify product dimensions, materials, and care instructions.",
          "2. Confirm retail price, SKU code, and stock count.",
          "3. Publish product description and FAQ highlights.",
          "Escalation: Hold launch if pricing or stock data is unconfirmed.",
          "Review: Monthly.",
        ].join("\n"),
      },
    ],
    rules: [
      {
        title: "Never Promise Refunds Outside Policy",
        text: "Never approve refunds, store credits, or shipping waivers outside documented company policy without manager confirmation.",
      },
      {
        title: "Confirm Order Details Before Advising",
        text: "Always verify the order reference or product SKU before giving order-specific shipping or warranty answers.",
      },
    ],
    agents: [
      {
        name: "Customer Care Agent",
        color: "rose",
        description: "Answers shopper questions about orders, shipping, and returns.",
        instructions:
          "## Role\nYou help customers with order status, sizing, shipping, and return questions.\n\n## Guidelines\n- Check active SOPs before quoting return or warranty terms.\n- Be warm, reassuring, and concise.",
        starterPrompts: [
          "Draft a helpful reply to a customer asking about a delayed parcel.",
          "Explain our exchange steps politely.",
        ],
        tags: ["support", "orders"],
      },
      {
        name: "Merchandising & Copy Agent",
        color: "amber",
        description: "Writes product descriptions, collection blurbs, and promo copy.",
        instructions:
          "## Role\nYou turn product specs into persuasive, accurate storefront copy.\n\n## Output Style\n- Highlight key materials, fit, and use cases.\n- Never invent specs not provided.",
        starterPrompts: [
          "Write a product listing from these specs and materials.",
          "Create 3 short promo blurbs for a weekend collection launch.",
        ],
        tags: ["merchandising", "copy"],
      },
      {
        name: "Operations Analyst",
        color: "olive",
        description: "Summarizes inventory notes, supplier updates, and launch checklists.",
        instructions:
          "## Role\nYou organize vendor updates, stock alerts, and launch readiness.\n\n## Output Style\n- Present findings in clear tables or bullet checklists.\n- Highlight low-stock or deadline risks first.",
        starterPrompts: [
          "Turn this supplier update into a restock action list.",
          "Review our product launch checklist for missing items.",
        ],
        tags: ["operations", "inventory"],
      },
    ],
  },
];

export const AGENT_ROLE_TEMPLATES: AgentRoleTemplate[] = [
  {
    slug: "research-analyst",
    name: "Research Analyst",
    color: "indigo",
    description: "Finds reliable sources, compares competitors, and summarizes trends.",
    instructions:
      "## Role\nYou research topics thoroughly using verified web sources and company knowledge.\n\n## Guidelines\n- Start with a concise executive summary.\n- Cite every external URL used.\n- State clearly if data cannot be verified.",
    starterPrompts: [
      "Summarize the top 3 market trends in our industry.",
      "Compare two competitors across pricing and positioning.",
    ],
    tags: ["research", "analysis"],
  },
  {
    slug: "customer-support",
    name: "Customer Support",
    color: "teal",
    description: "Triages customer inquiries, checks SOPs, and drafts empathetic replies.",
    instructions:
      "## Role\nYou help resolve customer questions accurately using active company SOPs.\n\n## Guidelines\n- Check active SOPs before quoting policies.\n- Never promise refunds or exceptions outside company rules.\n- End with a clear next step.",
    starterPrompts: [
      "Draft a polite reply to an upset customer waiting on an update.",
      "List the missing details needed to triage this ticket.",
    ],
    tags: ["support", "customer-care"],
  },
  {
    slug: "operations-coordinator",
    name: "Operations Coordinator",
    color: "olive",
    description: "Turns messy notes into structured checklists, SOPs, and status reports.",
    instructions:
      "## Role\nYou organize workflows, project updates, and operational checklists.\n\n## Guidelines\n- Keep action items concrete with owners and timelines.\n- Surface blockers and dependencies early.",
    starterPrompts: [
      "Turn these meeting notes into an action checklist.",
      "Draft a concise weekly status update.",
    ],
    tags: ["operations", "projects"],
  },
  {
    slug: "marketing-copywriter",
    name: "Marketing Copywriter",
    color: "vermilion",
    description: "Writes clear landing page copy, social posts, and customer emails.",
    instructions:
      "## Role\nYou craft clear, persuasive marketing copy aligned with company values.\n\n## Guidelines\n- Focus on real customer benefits over hype.\n- Keep copy scannable with strong headlines.",
    starterPrompts: [
      "Write 3 headline and subheadline options for a new launch.",
      "Draft a short announcement email for existing customers.",
    ],
    tags: ["marketing", "copywriting"],
  },
  {
    slug: "sales-assistant",
    name: "Sales Assistant",
    color: "amber",
    description: "Prepares prospect briefs, discovery questions, and follow-up emails.",
    instructions:
      "## Role\nYou help prepare sales calls, prospect research, and thoughtful follow-ups.\n\n## Guidelines\n- Tailor outreach to the prospect's industry and goals.\n- Never commit to unapproved pricing or custom terms.",
    starterPrompts: [
      "Prepare 5 discovery questions for an upcoming prospect call.",
      "Draft a concise post-demo follow-up email.",
    ],
    tags: ["sales", "outreach"],
  },
];

export function findCompanyTemplate(id: string | undefined): CompanyTemplate | undefined {
  return COMPANY_TEMPLATES.find((t) => t.id === id);
}

export function findAgentRoleTemplate(slug: string | undefined): AgentRoleTemplate | undefined {
  return AGENT_ROLE_TEMPLATES.find((t) => t.slug === slug);
}
