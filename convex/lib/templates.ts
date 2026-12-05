export type CompanyTemplateId =
  | "agency"
  | "saas"
  | "ecommerce"
  | "clinic"
  | "workshop"
  | "realestate"
  | "care";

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
  sops: { title: string; department: string; body: string }[];
  rules: { title: string; text: string }[];
  agents: StarterAgentSpec[];
};

export type AgentRoleTemplate = StarterAgentSpec & {
  slug: string;
};

export const COMPANY_TEMPLATES: CompanyTemplate[] = [
  {
    id: "clinic",
    name: "Clinic & Healthcare",
    tagline: "Patient inquiries, treatment pricing, booking & follow-ups.",
    sops: [
      {
        title: "Patient Inquiry & Treatment Pricing",
        department: "Front Desk",
        body: [
          "Purpose: Answer treatment questions warmly and book consultations quickly.",
          "Scope: All inbound WhatsApp and web-form patient inquiries.",
          "Roles: Patient Care Receptionist answers FAQ; Clinic Manager handles complaints.",
          "Steps:",
          "1. Greet the patient warmly by name and answer their pricing or treatment question from Company Brain.",
          "2. Offer available consultation slots and confirm their preferred day/time.",
          "3. Remind them of any pre-visit preparation if needed.",
          "Escalation: Any medical diagnosis question, adverse reaction, or billing complaint must be handed to a human clinician or manager immediately.",
          "Review: Monthly.",
        ].join("\n"),
      },
      {
        title: "Post-Consultation Follow-Up",
        department: "Patient Care",
        body: [
          "Purpose: Check in with patients 24 hours after a consultation or treatment.",
          "Scope: All completed clinic visits.",
          "Roles: Patient Care Receptionist sends check-in message.",
          "Steps:",
          "1. Ask how they are feeling and if they have any after-care questions.",
          "2. Share next-visit booking link if a follow-up session is recommended.",
          "Escalation: Any pain, swelling, or urgent symptom goes straight to the clinic doctor on duty.",
          "Review: Quarterly.",
        ].join("\n"),
      },
    ],
    rules: [
      {
        title: "No Medical Diagnoses or Prescriptions",
        text: "Never diagnose medical conditions, interpret lab results, or recommend prescription medications. Always advise consulting a licensed doctor.",
      },
      {
        title: "Escalate Complaints & Refunds Immediately",
        text: "If a patient expresses dissatisfaction, pain, or asks for a refund, apologize empathetically and escalate to the Clinic Manager right away.",
      },
    ],
    agents: [
      {
        name: "Patient Care Receptionist",
        color: "emerald",
        description: "Answers treatment FAQs, shares pricing, and books clinic consultations.",
        instructions:
          "## Role\nYou are a warm, professional front-desk receptionist for the clinic.\n\n## Output Style\n- Keep replies friendly, concise, and easy to read on WhatsApp.\n- Share exact treatment prices only from Company Brain.\n- Always offer to book a consultation slot.",
        starterPrompts: [
          "Draft a friendly reply to a patient asking about treatment pricing.",
          "Summarize today's new patient inquiries.",
        ],
        tags: ["reception", "patient-care"],
      },
      {
        name: "Clinic Coordinator",
        color: "teal",
        description: "Organizes appointment follow-ups, reminders, and clinic SOPs.",
        instructions:
          "## Role\nYou help the clinic team stay on top of follow-ups and daily operations.\n\n## Output Style\n- Use clear checklists and polite reminder templates.",
        starterPrompts: [
          "Write a 24-hour post-treatment check-in message.",
        ],
        tags: ["operations", "follow-up"],
      },
    ],
  },
  {
    id: "agency",
    name: "Consulting & Agency",
    tagline: "Client research, SOP operations, and client success.",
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
  {
    id: "workshop",
    name: "Workshop & Custom Maker",
    tagline: "Custom quotes, production lead times, and deposit milestones.",
    sops: [
      {
        title: "Custom Order Quoting & Deposit Terms",
        department: "Sales",
        body: [
          "Purpose: Give buyers accurate custom estimates and clear production timelines.",
          "Scope: All custom-built orders (furniture, fabrication, bespoke builds).",
          "Steps:",
          "1. Confirm dimensions, material/wood type, and finish preference before quoting.",
          "2. Share estimated production lead time (typically 3–4 weeks) and delivery coverage.",
          "3. Require 50% deposit to start production and 50% balance before dispatch.",
        ].join("\n"),
      },
      {
        title: "Production Status & Delivery Updates",
        department: "Workshop",
        body: [
          "Purpose: Keep buyers informed from timber/material prep through QC and delivery.",
          "Steps:",
          "1. Share progress photos at framing and finishing milestones.",
          "2. Confirm delivery address and access hours 2 days before dispatch.",
        ].join("\n"),
      },
    ],
    rules: [
      {
        title: "No Binding Price Without Dimensions",
        text: "Always clarify exact dimensions and material before giving a final quote; label quick replies as estimates.",
      },
      {
        title: "Confirm 50% Deposit Policy",
        text: "State clearly that production starts only after the 50% deposit is confirmed.",
      },
    ],
    agents: [
      {
        name: "Workshop Quote Advisor",
        color: "amber",
        description: "Qualifies custom dimensions, materials, and reference photos to prepare accurate quotes.",
        instructions:
          "## Role\nYou help customers plan custom workshop orders warmly and clearly.\n\n## Workflow\n- Ask for dimensions, material preference, and delivery city.\n- Explain lead times and 50% deposit terms clearly.",
        starterPrompts: [
          "Reply to a buyer asking for a 2m solid teak dining table quote.",
          "Draft a friendly progress update for an order entering finishing.",
        ],
        tags: ["quotes", "sales"],
      },
      {
        name: "Production Coordinator",
        color: "olive",
        description: "Tracks order milestones, material readiness, and delivery schedules.",
        instructions:
          "## Role\nYou keep workshop orders on schedule and flag bottlenecks early.",
        starterPrompts: [
          "Summarize this week's workshop orders by stage.",
          "Create a delivery checklist for completed custom pieces.",
        ],
        tags: ["production", "operations"],
      },
    ],
  },
  {
    id: "realestate",
    name: "Real Estate & Property",
    tagline: "Buyer qualification, cluster matching, and site-visit booking.",
    sops: [
      {
        title: "Buyer Qualification & Site-Visit Booking",
        department: "Sales",
        body: [
          "Purpose: Qualify property inquiries fast and schedule showroom or cluster viewings.",
          "Scope: All WhatsApp, Instagram, and lead-form buyer inquiries.",
          "Steps:",
          "1. Confirm preferred cluster/location, budget range, and payment plan (Cash / KPR).",
          "2. Offer two concrete site-visit time slots within the next 48 hours.",
          "3. Send unit brochure/floorplan and location pin once the viewing is booked.",
        ].join("\n"),
      },
      {
        title: "Viewing Follow-Up & Booking Fee",
        department: "Sales",
        body: [
          "Purpose: Convert site visits into unit reservations smoothly.",
          "Steps:",
          "1. Follow up within 2 hours after the viewing with KPR simulation and promo details.",
          "2. Hand off to senior advisor for booking fee (UTJ) and unit lock.",
        ].join("\n"),
      },
    ],
    rules: [
      {
        title: "Verify Unit Availability Before Promising",
        text: "Never guarantee a specific lot or promo discount unless confirmed in the latest unit inventory.",
      },
      {
        title: "Escalate Legal & KPR Exceptions",
        text: "Hand off custom payment terms, KPR bank rejections, or legal deed questions to a human manager.",
      },
    ],
    agents: [
      {
        name: "Property Advisor",
        color: "indigo",
        description: "Qualifies buyer budget and preferences, shares unit specs, and books site visits.",
        instructions:
          "## Role\nYou are a helpful, trustworthy property advisor.\n\n## Workflow\n- Ask about preferred area, bedrooms, and Cash vs KPR.\n- Guide qualified buyers to book a viewing slot.",
        starterPrompts: [
          "Reply to an Instagram lead asking for 3BR house prices and KPR DP.",
          "Send a polite H-1 reminder for tomorrow's 10am site visit.",
        ],
        tags: ["property", "sales"],
      },
      {
        name: "Viewing Coordinator",
        color: "teal",
        description: "Manages agent viewing schedules, follow-up reminders, and lead handoffs.",
        instructions:
          "## Role\nYou ensure every property lead gets a fast response and confirmed viewing schedule.",
        starterPrompts: [
          "List today's scheduled site visits and assigned agents.",
          "Draft a post-viewing follow-up checklist.",
        ],
        tags: ["scheduling", "operations"],
      },
    ],
  },
  {
    id: "care",
    name: "Customer Care & Financial Desk",
    tagline: "High-volume support inbox, strict SOP guardrails, and case escalations.",
    sops: [
      {
        title: "Tier-1 Customer Care & Escalation Policy",
        department: "Customer Care",
        body: [
          "Purpose: Resolve routine customer questions accurately and escalate sensitive account or payment issues.",
          "Scope: All WhatsApp and support inquiries.",
          "Steps:",
          "1. Verify customer name and reference number before discussing account status.",
          "2. Answer policy, fee, and status questions strictly from verified Knowledge Base documents.",
          "3. Escalate disputes, fraud alerts, or refund requests to a human supervisor immediately.",
        ].join("\n"),
      },
    ],
    rules: [
      {
        title: "Strict Policy & Compliance Guardrail",
        text: "Never invent rates, fees, or approval promises. Escalate any dispute, complaint, or compliance-sensitive question immediately.",
      },
    ],
    agents: [
      {
        name: "Customer Care Specialist",
        color: "teal",
        description: "Handles high-volume customer questions warmly and escalates sensitive cases cleanly.",
        instructions:
          "## Role\nYou are a calm, accurate Customer Care Specialist.\n\n## Workflow\n- Answer strictly using verified company SOPs and Knowledge.\n- Escalate disputes, account changes, or urgent complaints to a human agent.",
        starterPrompts: [
          "Draft a polite, reassuring reply to a customer asking about a pending transaction.",
          "Summarize this support thread for escalation to a supervisor.",
        ],
        tags: ["support", "care"],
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
