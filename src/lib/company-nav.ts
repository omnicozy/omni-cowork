import {
  Brain,
  CreditCard,
  Heart,
  FileText,
  Network,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";

export type CompanySection = {
  slug: string;
  label: string;
  icon: LucideIcon;
  description: string;
};

/** Company Brain & Standards */
export const BRAIN_SECTIONS: CompanySection[] = [
  { slug: "knowledge", label: "Knowledge & Memory", icon: Brain, description: "Documents agents can search, and what they remember between conversations." },
  { slug: "sops", label: "Playbooks & SOPs", icon: FileText, description: "Standard operating procedures your agents and team follow." },
  { slug: "rules", label: "Rules & Guardrails", icon: ShieldAlert, description: "Brand voice and safety boundaries synced into agent guardrails." },
  { slug: "governance", label: "Governance & Checks", icon: ShieldCheck, description: "Decision audit trail and accuracy checks against your SOPs." },
];

/** Workspace & Human Access */
export const WORKSPACE_ADMIN_SECTIONS: CompanySection[] = [
  { slug: "members", label: "Team & Access", icon: UserPlus, description: "Invite human team members and manage their access." },
  { slug: "settings", label: "Settings", icon: Settings, description: "Your profile, appearance, notifications and workspace defaults." },
  { slug: "billing", label: "Billing & Usage", icon: CreditCard, description: "Your plan, usage and invoices." },
];

/** Preserved for full backwards compatibility so existing routes and tabs never 404 */
export const LEGACY_SECTIONS: CompanySection[] = [
  { slug: "team", label: "Human Team", icon: Users, description: "A directory of your people, with AI-written job descriptions." },
  { slug: "org-chart", label: "Organization Chart", icon: Network, description: "Humans and agents in one reporting structure, with permissions." },
  { slug: "values", label: "Company Shared Values", icon: Heart, description: "The culture framework every person and agent shares." },
];

export const COMPANY_SECTIONS = LEGACY_SECTIONS;
export const CONFIG_SECTIONS = BRAIN_SECTIONS;
export const ACCOUNT_SECTIONS = WORKSPACE_ADMIN_SECTIONS;

export const ALL_SECTIONS: CompanySection[] = [
  ...BRAIN_SECTIONS,
  ...WORKSPACE_ADMIN_SECTIONS,
  ...LEGACY_SECTIONS,
];
