import {
  BarChart3,
  BookOpen,
  Cable,
  FileText,
  FlaskConical,
  History,
  LifeBuoy,
  MessagesSquare,
  MoreHorizontal,
  Smile,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  Zap,
  type LucideIcon,
} from "lucide-react";

export type AgentSection = {
  slug: string;
  label: string;
  icon: LucideIcon;
  description: string;
  badge?: "Soon";
};

export type AgentNavGroup = {
  label: string;
  items: AgentSection[];
};

export const AGENT_NAV: AgentNavGroup[] = [
  {
    label: "Build",
    items: [
      {
        slug: "instructions",
        label: "Instructions",
        icon: BookOpen,
        description: "The core brief your agent follows on every run.",
      },
      {
        slug: "personality",
        label: "Personality",
        icon: Smile,
        description: "How your agent sounds: tone, cadence, memory and knowledge limits.",
      },
      {
        slug: "integrations",
        label: "Integrations",
        icon: Cable,
        description: "Connect outside tools your agent can call.",
      },
      {
        slug: "triggers",
        label: "Triggers",
        icon: Zap,
        description: "Events and hand-offs that wake this agent up.",
        badge: "Soon",
      },
      {
        slug: "channels",
        label: "Channels",
        icon: MessagesSquare,
        description: "Chat platforms where this agent answers people.",
      },
      {
        slug: "files",
        label: "Files",
        icon: FileText,
        description: "Company documents inherited automatically plus agent reference files.",
      },
      {
        slug: "skills",
        label: "Skills",
        icon: Sparkles,
        description: "Reusable abilities you can attach to this agent.",
      },
      {
        slug: "guardrails",
        label: "Guardrails",
        icon: ShieldCheck,
        description: "Company rules inherited automatically plus role-specific guardrails.",
      },
      {
        slug: "more",
        label: "More",
        icon: MoreHorizontal,
        description: "Model, details, starter prompts, status and run limits.",
      },
    ],
  },
  {
    label: "Monitor",
    items: [
      {
        slug: "history",
        label: "History",
        icon: History,
        description: "Decision lineage and governance activity for this agent.",
      },
      {
        slug: "analytics",
        label: "Analytics",
        icon: BarChart3,
        description: "Usage, cost and performance over time.",
      },
    ],
  },
  {
    label: "Improve",
    items: [
      {
        slug: "issues",
        label: "Issues",
        icon: TriangleAlert,
        description: "Problems found in this agent's answers, ready to fix.",
      },
      {
        slug: "evaluate",
        label: "Evaluate",
        icon: FlaskConical,
        description: "Live AI accuracy checks against your Active SOPs and Knowledge.",
      },
      {
        slug: "auto-improve",
        label: "Auto-improve",
        icon: TrendingUp,
        description: "Let the agent suggest better instructions from how it performs.",
      },
    ],
  },
];

export const SUPPORT_ITEM = { label: "Support & feedback", icon: LifeBuoy };

export const DEFAULT_SECTION = "instructions";

export function findSection(slug: string | undefined): AgentSection | null {
  for (const group of AGENT_NAV) {
    const match = group.items.find((i) => i.slug === slug);
    if (match) return match;
  }
  return null;
}
