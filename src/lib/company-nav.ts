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
  { slug: "knowledge", label: "Knowledge Base", icon: Brain, description: "Documents, memory, knowledge graph, and memory frameworks your agents use." },
  { slug: "sops", label: "Playbooks & Rules", icon: FileText, description: "Standard operating procedures, brand voice, and safety boundaries." },
  { slug: "governance", label: "Activity & Audits", icon: ShieldCheck, description: "Decision audit trail and accuracy checks against your SOPs." },
];

/** Workspace & Admin */
export const WORKSPACE_ADMIN_SECTIONS: CompanySection[] = [
  { slug: "members", label: "Team & Permissions", icon: UserPlus, description: "Invite human team members and manage their permissions." },
  { slug: "settings", label: "Connections & Defaults", icon: SlidersHorizontal, description: "Workspace connections and company-wide agent defaults." },
  { slug: "billing", label: "Billing & Plan", icon: CreditCard, description: "Your plan, usage and invoices." },
];

export const ALL_SECTIONS: CompanySection[] = [
  ...BRAIN_SECTIONS,
  ...WORKSPACE_ADMIN_SECTIONS,
];
