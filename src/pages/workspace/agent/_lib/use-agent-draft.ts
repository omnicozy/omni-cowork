import { createContext, useContext } from "react";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import type { AgentConfig } from "@/convex/schema/agents.ts";
import { resolveTraits } from "@/convex/lib/personality.ts";

export type { AgentConfig };

export type DraftAgent = Doc<"agents"> & { hasUnpublishedChanges: boolean };

export type AgentDraftValue = {
  agent: DraftAgent;
  draft: AgentConfig;
  isDirty: boolean;
  setField: <K extends keyof AgentConfig>(key: K, value: AgentConfig[K]) => void;
  replaceDraft: (config: AgentConfig) => void;
  save: () => Promise<void>;
};

export const AgentDraftContext = createContext<AgentDraftValue | null>(null);

export function toConfig(agent: Doc<"agents">): AgentConfig {
  return {
    description: agent.description,
    instructions: agent.instructions,
    model: agent.model,
    tags: agent.tags,
    starterPrompts: agent.starterPrompts,
    enabled: agent.enabled,
    maxRunsPerDay: agent.maxRunsPerDay,
    maxStepsPerRun: agent.maxStepsPerRun,
    useWorkspaceDefaults: agent.useWorkspaceDefaults ?? false,
    traits: resolveTraits(agent.traits),
    skills: agent.skills ?? [],
    integrations: agent.integrations ?? [],
    guardrails: agent.guardrails ?? [],
  };
}

export function useOptionalAgentDraft(): AgentDraftValue | null {
  return useContext(AgentDraftContext);
}

export function useAgentDraft(): AgentDraftValue {
  const ctx = useContext(AgentDraftContext);
  if (!ctx) throw new Error("useAgentDraft must be used inside AgentDraftProvider");
  return ctx;
}
