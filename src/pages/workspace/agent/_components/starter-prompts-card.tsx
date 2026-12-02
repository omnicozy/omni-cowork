import { useState } from "react";
import { useAction } from "convex/react";
import { GripVertical, MessageSquarePlus, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import { CONFIG_UI_LIMITS } from "../_lib/limits.ts";
import SectionCard from "./section-card.tsx";

export default function StarterPromptsCard() {
  const { agent, draft, setField } = useAgentDraft();
  const generate = useAction(api.generate.starterPrompts);
  const [generating, setGenerating] = useState(false);
  const prompts = draft.starterPrompts;
  const max = CONFIG_UI_LIMITS.maxStarterPrompts;
  const full = prompts.length >= max;

  const update = (next: string[]) => setField("starterPrompts", next);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const suggestions = await generate({ agentId: agent._id });
      const merged = [...prompts.filter((p) => p.trim()), ...suggestions].slice(0, max);
      update(merged);
      if (suggestions.length === 0) toast("No suggestions this time. Try adding a description first.");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not generate prompts"));
    } finally {
      setGenerating(false);
    }
  };

  const actions = (
    <div className="flex gap-1.5">
      <Button size="sm" onClick={handleGenerate} disabled={generating || full}>
        {generating ? <Spinner /> : <Sparkles className="size-3.5" />}
        Generate
      </Button>
      <Button size="sm" variant="secondary" disabled={full} onClick={() => update([...prompts, ""])}>
        <Plus className="size-3.5" /> Add prompt
      </Button>
    </div>
  );

  return (
    <SectionCard
      title="Starter prompts"
      hint="Suggested first messages shown to people who open this agent."
      action={prompts.length > 0 ? actions : undefined}
    >
      {prompts.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-md border border-dashed px-4 py-8 text-center">
          <MessageSquarePlus className="size-5 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">No starter prompts</p>
          {actions}
        </div>
      ) : (
        <ul className="space-y-2">
          {prompts.map((prompt, i) => (
            <li key={i} className="flex items-center gap-2">
              <GripVertical className="size-4 shrink-0 text-muted-foreground/50" aria-hidden />
              <Input
                aria-label={`Starter prompt ${i + 1}`}
                value={prompt}
                maxLength={CONFIG_UI_LIMITS.starterPromptLength}
                placeholder="Summarize this week's support tickets"
                onChange={(e) =>
                  update(prompts.map((p, j) => (j === i ? e.target.value : p)))
                }
              />
              <ConfirmDeleteButton
                itemName={prompt.trim() || `Starter prompt ${i + 1}`}
                itemType="starter prompt"
                ariaLabel={`Remove starter prompt ${i + 1}`}
                onConfirm={() => update(prompts.filter((_, j) => j !== i))}
              />
            </li>
          ))}
          <p className="text-xs text-muted-foreground">
            {prompts.length} of {max}
          </p>
        </ul>
      )}
    </SectionCard>
  );
}
