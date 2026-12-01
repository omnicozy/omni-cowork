import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { DEFAULT_TRAITS, TRAIT_LIMITS, resolveTraits } from "@/convex/lib/personality.ts";
import type { AgentTraits } from "@/convex/schema/agents.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import CadenceTags from "../_components/cadence-tags.tsx";
import SectionCard from "../_components/section-card.tsx";
import TraitSlider from "../_components/trait-slider.tsx";

const SLIDERS = [
  { key: "formality", label: "Formality", low: "Casual", high: "Corporate / academic" },
  { key: "assertiveness", label: "Assertiveness", low: "Passive", high: "Decisive" },
  { key: "empathy", label: "Empathy", low: "Analytical", high: "Supportive" },
] as const satisfies readonly { key: keyof AgentTraits; label: string; low: string; high: string }[];

const TEXT_FIELDS = [
  {
    key: "memory",
    label: "Custom memory",
    hint: "Facts the agent should always remember, like your brand voice, audience or past decisions.",
    placeholder: "Our audience is B2B finance teams. We never promise results we cannot measure.",
  },
  {
    key: "knowledgeBoundaries",
    label: "Knowledge boundaries",
    hint: "What the agent knows and where it stops. Outside this, it says so instead of guessing.",
    placeholder: "Expert in B2B marketing and SEO. Not a source for legal, tax or medical advice.",
  },
] as const satisfies readonly { key: keyof AgentTraits; label: string; hint: string; placeholder: string }[];

export default function PersonalitySection() {
  const { draft, setField } = useAgentDraft();
  const traits = resolveTraits(draft.traits);

  const update = <K extends keyof AgentTraits>(key: K, value: AgentTraits[K]) =>
    setField("traits", { ...traits, [key]: value });

  return (
    <div className="space-y-4">
      <SectionCard
        title="Tone"
        hint="Shapes how the agent writes. It never overrides your instructions or guardrails."
        action={
          <Button size="sm" variant="ghost" onClick={() => setField("traits", { ...DEFAULT_TRAITS })}>
            <RotateCcw className="size-3.5" /> Reset
          </Button>
        }
      >
        <div className="space-y-6">
          {SLIDERS.map((s) => (
            <TraitSlider
              key={s.key}
              id={`trait-${s.key}`}
              label={s.label}
              low={s.low}
              high={s.high}
              value={traits[s.key]}
              onChange={(value) => update(s.key, value)}
            />
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Cadence" hint="Habits in how the agent structures its replies.">
        <CadenceTags value={traits.cadenceTags} onChange={(tags) => update("cadenceTags", tags)} />
      </SectionCard>

      {TEXT_FIELDS.map((f) => (
        <SectionCard key={f.key} title={f.label} hint={f.hint}>
          <Label htmlFor={`trait-${f.key}`} className="sr-only">
            {f.label}
          </Label>
          <Textarea
            id={`trait-${f.key}`}
            value={traits[f.key]}
            maxLength={TRAIT_LIMITS.textLength}
            placeholder={f.placeholder}
            className="min-h-28"
            onChange={(e) => update(f.key, e.target.value)}
          />
          <p className="text-right font-mono text-xs text-muted-foreground tabular-nums">
            {traits[f.key].length} / {TRAIT_LIMITS.textLength}
          </p>
        </SectionCard>
      ))}
      <p className="pb-2 text-center text-xs text-muted-foreground">
        Try it in Test chat on the right. Changes apply before you save.
      </p>
    </div>
  );
}
