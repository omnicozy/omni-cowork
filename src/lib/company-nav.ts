import {
  Brain,
  CreditCard,
  FileText,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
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
  { slug: "settings", label: "Settings", icon: SlidersHorizontal, description: "Workspace connections and company-wide agent defaults." },
  { slug: "billing", label: "Billing & Usage", icon: CreditCard, description: "Your plan, usage and invoices." },
];

export const ALL_SECTIONS: CompanySection[] = [
  ...BRAIN_SECTIONS,
  ...WORKSPACE_ADMIN_SECTIONS,
];
