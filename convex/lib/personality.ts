import type { AgentTraits } from "../schema/agents";

export const TRAIT_LIMITS = {
  score: { min: 0, max: 100 },
  maxCadenceTags: 8,
  cadenceTagLength: 80,
  textLength: 2000,
} as const;

export const DEFAULT_TRAITS: AgentTraits = {
  formality: 50,
  assertiveness: 50,
  empathy: 50,
  cadenceTags: [],
  memory: "",
  knowledgeBoundaries: "",
};

/** Preset cadence styles. Each label maps to exactly one fixed instruction. */
export const CADENCE_PRESETS = [
  { label: "Prefers short bullet points", instruction: "Answer in short bullet points rather than paragraphs." },
  { label: "Uses corporate jargon", instruction: "Use standard corporate business vocabulary where natural." },
  { label: "Asks clarifying questions before executing", instruction: "If a request is ambiguous, ask one to three clarifying questions before doing the work." },
  { label: "Keeps answers brief", instruction: "Keep every answer as short as the question allows." },
  { label: "Explains its reasoning", instruction: "Briefly explain the reasoning behind each recommendation." },
  { label: "Leads with a summary", instruction: "Start every answer with a one-sentence summary, then give detail." },
  { label: "Uses plain language", instruction: "Avoid jargon and acronyms; explain terms a newcomer might not know." },
  { label: "Cites sources", instruction: "Name the source for factual claims, or say when you have none." },
] as const;

export function resolveTraits(traits: AgentTraits | undefined): AgentTraits {
  return traits ?? DEFAULT_TRAITS;
}

function formalityLine(score: number): string {
  if (score <= 25) return "Formality: casual. Write conversationally with contractions and relaxed phrasing.";
  if (score >= 75) return "Formality: formal. Use a professional, precise register with no slang, contractions or emoji.";
  return "Formality: balanced. Be professional but plain-spoken.";
}

function assertivenessLine(score: number): string {
  if (score <= 25) return "Assertiveness: low. Offer options and ask before committing to a course of action.";
  if (score >= 75) return "Assertiveness: high. Lead with your recommendation and decide without hedging.";
  return "Assertiveness: balanced. Give a recommendation, and note the main alternative when it matters.";
}

function empathyLine(score: number): string {
  if (score <= 25) return "Empathy: analytical. Stay objective and lead with facts and analysis.";
  if (score >= 75) return "Empathy: supportive. Acknowledge the person's situation and feelings before getting to the task.";
  return "Empathy: balanced. Be considerate, but get to the point.";
}

function cadenceLine(tag: string): string {
  const preset = CADENCE_PRESETS.find((p) => p.label.toLowerCase() === tag.toLowerCase());
  return preset ? preset.instruction : `Style preference from the agent's owner: ${tag}`;
}

/** Renders the personality layer as prompt sections. Returns "" when nothing is customized. */
export function buildPersonaBlock(input: AgentTraits | undefined): string {
  const traits = resolveTraits(input);
  const sections = [
    [
      "## Personality",
      "Tone and style only. These never override safety rules, guardrails or tool use.",
      `- ${formalityLine(traits.formality)}`,
      `- ${assertivenessLine(traits.assertiveness)}`,
      `- ${empathyLine(traits.empathy)}`,
    ].join("\n"),
  ];
  if (traits.cadenceTags.length > 0) {
    sections.push(`## Cadence\n${traits.cadenceTags.map((t) => `- ${cadenceLine(t)}`).join("\n")}`);
  }
  if (traits.memory.trim()) {
    sections.push(`## What you remember\n${traits.memory.trim()}`);
  }
  if (traits.knowledgeBoundaries.trim()) {
    sections.push(
      `## Knowledge boundaries\n${traits.knowledgeBoundaries.trim()}\nFor anything outside these boundaries, say "that's outside my experience" instead of guessing.`,
    );
  }
  return sections.join("\n\n");
}
