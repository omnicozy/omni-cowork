import { Eye, Filter, Key, Ban, ShieldAlert, BadgeCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type GuardrailAction = "warn" | "block";
export type GuardrailStage = "input" | "tool" | "output";

export type GuardrailTemplate = {
  slug: string;
  name: string;
  description: string;
  icon: LucideIcon;
  action: GuardrailAction;
  stage: GuardrailStage;
};

export type MockGuardrail = {
  id: string;
  name: string;
  rule: string;
  action: GuardrailAction;
  stage: GuardrailStage;
  enabled: boolean;
};

export const STAGE_LABELS: Record<GuardrailStage, string> = {
  input: "What people ask",
  tool: "What the agent does",
  output: "What it says back",
};

export const GUARDRAIL_TEMPLATES: GuardrailTemplate[] = [
  { slug: "prompt-injection", name: "Prompt injection", description: "Flags messages trying to override the agent's instructions.", icon: ShieldAlert, action: "warn", stage: "input" },
  { slug: "off-topic", name: "Off-topic requests", description: "Flags requests outside what this agent is for.", icon: Filter, action: "warn", stage: "input" },
  { slug: "destructive-tool", name: "Destructive tool action", description: "Blocks irreversible tool calls the user did not ask for.", icon: Ban, action: "block", stage: "tool" },
  { slug: "secret-exfiltration", name: "Secret exfiltration", description: "Blocks credentials and tokens in the agent's replies.", icon: Key, action: "block", stage: "output" },
  { slug: "personal-data", name: "Personal data disclosure", description: "Flags personal data the agent introduces into a reply.", icon: Eye, action: "warn", stage: "output" },
  { slug: "competitor-mention", name: "Competitor mention", description: "Flags replies that steer users toward a competitor.", icon: BadgeCheck, action: "warn", stage: "output" },
];

export const GUARDRAIL_LIMIT = 20;
