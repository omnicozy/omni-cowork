import type React from "react";
import MoreSection from "../_sections/more.tsx";
import InstructionsSection from "../_sections/instructions.tsx";
import PersonalitySection from "../_sections/personality.tsx";
import ChannelsSection from "../_sections/channels.tsx";
import SkillsSection from "../_sections/skills.tsx";
import IntegrationsSection from "../_sections/integrations.tsx";
import TriggersSection from "../_sections/triggers.tsx";
import FilesSection from "../_sections/files.tsx";
import GuardrailsSection from "../_sections/guardrails.tsx";
import HistorySection from "../_sections/history.tsx";
import AnalyticsSection from "../_sections/analytics.tsx";
import IssuesSection from "../_sections/issues.tsx";
import EvaluateSection from "../_sections/evaluate.tsx";
import AutoImproveSection from "../_sections/auto-improve.tsx";

export const SECTION_VIEWS: Record<string, () => React.ReactElement> = {
  history: HistorySection,
  analytics: AnalyticsSection,
  issues: IssuesSection,
  evaluate: EvaluateSection,
  "auto-improve": AutoImproveSection,
  guardrails: GuardrailsSection,
  files: FilesSection,
  triggers: TriggersSection,
  integrations: IntegrationsSection,
  more: MoreSection,
  instructions: InstructionsSection,
  personality: PersonalitySection,
  channels: ChannelsSection,
  skills: SkillsSection,
};
