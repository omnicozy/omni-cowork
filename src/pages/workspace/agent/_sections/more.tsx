import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Crown, Feather } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Badge } from "@/components/ui/badge.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Slider } from "@/components/ui/slider.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import { CONFIG_UI_LIMITS } from "../_lib/limits.ts";
import SectionCard from "../_components/section-card.tsx";
import TagInput from "../_components/tag-input.tsx";
import StarterPromptsCard from "../_components/starter-prompts-card.tsx";
import { AgentNameCard, DeleteAgentCard } from "../_components/agent-manage-cards.tsx";

const MODELS = [
  { value: "lite", label: "Lite", icon: Feather, note: "Fast and low cost" },
  { value: "pro", label: "Pro", icon: Crown, note: "Best reasoning" },
] as const;

function LimitSlider({
  id,
  label,
  value,
  min,
  max,
  step,
  unit,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between">
        <Label htmlFor={id}>{label}</Label>
        <span className="font-mono text-sm tabular-nums">
          {value} <span className="text-muted-foreground">{unit}</span>
        </span>
      </div>
      <Slider
        id={id}
        aria-label={label}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={[value]}
        onValueChange={([v]) => v !== undefined && onChange(v)}
      />
    </div>
  );
}

export default function MoreSection() {
  const { agent, draft, setField } = useAgentDraft();
  const defaults = useQuery(api.workspaces.getDefaults, { workspaceId: agent.workspaceId });
  const inheriting = Boolean(draft.useWorkspaceDefaults);
  const effectiveModel = inheriting && defaults ? defaults.defaultModel : draft.model;
  const effectiveRunsPerDay = inheriting && defaults ? defaults.defaultMaxRunsPerDay : draft.maxRunsPerDay;
  const effectiveStepsPerRun = inheriting && defaults ? defaults.defaultMaxStepsPerRun : draft.maxStepsPerRun;
  const { runsPerDay, stepsPerRun } = CONFIG_UI_LIMITS;

  return (
    <div className="space-y-4">
      <AgentNameCard />
      <SectionCard title="Details">
        <div className="space-y-2">
          <Label htmlFor="agent-description">Description</Label>
          <Textarea
            id="agent-description"
            maxLength={CONFIG_UI_LIMITS.description}
            placeholder="Triages inbound support tickets and drafts replies."
            value={draft.description}
            onChange={(e) => setField("description", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="agent-tags">Tags</Label>
          <TagInput
            id="agent-tags"
            value={draft.tags}
            onChange={(t) => setField("tags", t)}
            max={CONFIG_UI_LIMITS.maxTags}
            maxLength={CONFIG_UI_LIMITS.tagLength}
            placeholder="support, internal"
          />
        </div>
      </SectionCard>

      <StarterPromptsCard />

      <SectionCard
        title="Status"
        hint={
          agent.systemRole === "chief_of_staff"
            ? "Your Chief of Staff stays active across the workspace so it is always ready to help."
            : agent.systemRole === "marketing_strategist"
              ? "Your Growth Assistant stays active across Marketing and Sales & Operations so it is always ready to help."
              : "Deactivated agents ignore rooms, triggers and hand-offs. Save your changes to apply."
        }
      >
        <div className="flex items-center justify-between">
          <Label htmlFor="agent-enabled">
            {draft.enabled ? "Active" : "Deactivated"}
          </Label>
          <Switch
            id="agent-enabled"
            disabled={
              agent.systemRole === "chief_of_staff" ||
              agent.systemRole === "marketing_strategist"
            }
            checked={draft.enabled}
            onCheckedChange={(c) => setField("enabled", c)}
          />
        </div>
      </SectionCard>

      <SectionCard
        title="Model & Run limits"
        hint="Inherit company-wide defaults or turn inheritance off to customize this agent individually."
        action={
          <Link
            to={`/w/${agent.workspaceId}/settings`}
            className="text-xs font-medium text-primary hover:underline"
          >
            Company defaults
          </Link>
        }
      >
        <div className="flex items-center justify-between gap-3 rounded-lg border bg-background p-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Label htmlFor="inherit-defaults">Inherit company defaults</Label>
              {inheriting && <Badge variant="secondary">Inherited from Company</Badge>}
            </div>
            <p className="text-xs text-muted-foreground">
              Automatically uses your company&apos;s default model and safety run limits.
            </p>
          </div>
          <Switch
            id="inherit-defaults"
            checked={inheriting}
            onCheckedChange={(checked) => {
              setField("useWorkspaceDefaults", checked);
              if (!checked && defaults) {
                setField("model", defaults.defaultModel);
                setField("maxRunsPerDay", defaults.defaultMaxRunsPerDay);
                setField("maxStepsPerRun", defaults.defaultMaxStepsPerRun);
              }
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Label>Model</Label>
          <ToggleGroup
            type="single"
            size="sm"
            disabled={inheriting}
            value={effectiveModel}
            onValueChange={(v) => !inheriting && (v === "lite" || v === "pro") && setField("model", v)}
            className="rounded-md border"
          >
            {MODELS.map((m) => (
              <ToggleGroupItem
                key={m.value}
                value={m.value}
                className="cursor-pointer gap-1.5 px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                <m.icon className="size-3.5" />
                {m.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="text-xs text-muted-foreground">
            {MODELS.find((m) => m.value === effectiveModel)?.note}
          </span>
        </div>

        <LimitSlider
          id="runs-per-day"
          label="Runs per day"
          unit="runs"
          disabled={inheriting}
          value={effectiveRunsPerDay}
          min={runsPerDay.min}
          max={runsPerDay.max}
          step={10}
          onChange={(v) => setField("maxRunsPerDay", Math.max(runsPerDay.min, v))}
        />
        <LimitSlider
          id="steps-per-run"
          label="Steps per run"
          unit="steps"
          disabled={inheriting}
          value={effectiveStepsPerRun}
          min={stepsPerRun.min}
          max={stepsPerRun.max}
          step={1}
          onChange={(v) => setField("maxStepsPerRun", v)}
        />
      </SectionCard>
      <DeleteAgentCard />
    </div>
  );
}
