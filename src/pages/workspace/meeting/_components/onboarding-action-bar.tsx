import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

export default function OnboardingActionBar({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const navigate = useNavigate();
  const state = useQuery(api.onboarding.getState, { workspaceId });
  const billing = useQuery(api.billing.get, { workspaceId });
  const addDoc = useMutation(api.knowledge.addDoc);
  const markKnowledgePushed = useMutation(api.onboarding.markKnowledgePushed);
  const pushCompanyRules = useMutation(api.onboarding.pushCompanyRules);
  const pushStarterAgent = useMutation(api.onboarding.pushStarterAgent);
  const pushPersonal = useMutation(api.onboarding.pushPersonalPreferences);
  const setStatus = useMutation(api.onboarding.setStatus);

  const [busy, setBusy] = useState<string | null>(null);

  if (!state || state.status !== "in_progress") return null;

  const isAdmin = state.isAdmin;
  const draft = state.draft as {
    websiteUrl?: string;
    companySummary?: string;
    companyGoal?: string;
    toneAndRules?: string;
    recommendedAgentName?: string;
    recommendedAgentRole?: string;
    personalRole?: string;
    personalStyle?: string;
    pushedCompanyKnowledge?: boolean;
    pushedCompanyRules?: boolean;
    pushedStarterAgent?: boolean;
    pushedPersonal?: boolean;
  };

  const hasKnowledge = Boolean(draft.websiteUrl?.trim() || draft.companySummary?.trim());
  const hasRules = Boolean(draft.companyGoal?.trim() || draft.toneAndRules?.trim());
  const hasAgent = Boolean(draft.recommendedAgentName?.trim() || draft.recommendedAgentRole?.trim());
  const hasPersonal = Boolean(draft.personalRole?.trim() || draft.personalStyle?.trim());

  const handleSaveKnowledge = async () => {
    const body = [
      draft.websiteUrl?.trim() ? `Website: ${draft.websiteUrl.trim()}` : "",
      draft.companySummary?.trim() ?? "",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (!body) return;
    setBusy("knowledge");
    try {
      await addDoc({
        workspaceId,
        title: "Company Overview (Onboarding)",
        body,
      });
      await markKnowledgePushed({ workspaceId });
      toast.success("Saved to Company Brain!");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save to Company Brain"));
    } finally {
      setBusy(null);
    }
  };

  const handleSaveRules = async () => {
    setBusy("rules");
    try {
      await pushCompanyRules({ workspaceId });
      toast.success("Saved to Playbooks & Rules!");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save rules"));
    } finally {
      setBusy(null);
    }
  };

  const handleCreateAgent = async () => {
    setBusy("agent");
    try {
      const res = await pushStarterAgent({ workspaceId });
      toast.success(`Created starter AI coworker: ${res.name}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create starter agent"));
    } finally {
      setBusy(null);
    }
  };

  const handleSavePersonal = async () => {
    setBusy("personal");
    try {
      await pushPersonal({ workspaceId });
      toast.success("Saved to your Personal Preferences!");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save personal preferences"));
    } finally {
      setBusy(null);
    }
  };

  const steps = [
    ...(isAdmin
      ? [
          {
            key: "knowledge",
            step: 1,
            label: "Company Brain",
            done: Boolean(draft.pushedCompanyKnowledge) || (billing?.usage.knowledgeDocs ?? 0) > 0,
            ready: hasKnowledge,
            onSave: handleSaveKnowledge,
            viewPath: `/w/${workspaceId}/knowledge`,
          },
          {
            key: "rules",
            step: 2,
            label: "Rules & Tone",
            done: Boolean(draft.pushedCompanyRules),
            ready: hasRules,
            onSave: handleSaveRules,
            viewPath: `/w/${workspaceId}/sops?tab=rules`,
          },
          {
            key: "agent",
            step: 3,
            label: "Starter Agent",
            done: Boolean(draft.pushedStarterAgent) || (billing?.usage.agents ?? 0) > 0,
            ready: hasAgent,
            onSave: handleCreateAgent,
            viewPath: `/w/${workspaceId}`,
          },
        ]
      : []),
    {
      key: "personal",
      step: isAdmin ? 4 : 1,
      label: "Your Preferences",
      done: Boolean(draft.pushedPersonal),
      ready: hasPersonal,
      onSave: handleSavePersonal,
      viewPath: `/w/${workspaceId}/account`,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;

  return (
    <div className="mx-3 mt-3 space-y-2 rounded-lg border bg-primary/5 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Sparkles className="size-3.5" />
            Setup Checklist ({completedCount}/{steps.length})
          </span>
          <span className="text-xs text-muted-foreground">
            Chat with your Chief of Staff on the right to complete setup, or Skip to explore.
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {completedCount === steps.length && (
            <Button
              size="sm"
              variant="default"
              className="h-7 cursor-pointer gap-1 px-2.5 text-xs"
              onClick={() => {
                void setStatus({ workspaceId, status: "completed" });
                toast.success("Onboarding complete! Your workspace is ready.");
                navigate(`/w/${workspaceId}`);
              }}
            >
              <CheckCircle2 className="size-3.5" /> Finish Setup
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="h-7 cursor-pointer gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              void setStatus({ workspaceId, status: "dismissed" });
            }}
          >
            <X className="size-3" /> Skip
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {steps.map((item) => {
          if (item.done) {
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigate(item.viewPath)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 transition hover:bg-emerald-500/15 dark:text-emerald-300"
              >
                <Check className="size-3" />
                <span>{item.step}. {item.label}</span>
                <ArrowUpRight className="size-3 opacity-70" />
              </button>
            );
          }

          if (item.ready) {
            return (
              <Button
                key={item.key}
                size="sm"
                variant="default"
                disabled={busy === item.key}
                onClick={() => void item.onSave()}
                className="h-7 cursor-pointer gap-1.5 px-2.5 text-xs"
              >
                {busy === item.key ? (
                  <Spinner className="size-3" />
                ) : (
                  <CheckCircle2 className="size-3" />
                )}
                Save {item.label}
              </Button>
            );
          }

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigate(item.viewPath)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-border/80 bg-background/60 px-2.5 py-1 text-xs text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
            >
              <span className="size-1.5 rounded-full bg-muted-foreground/40" />
              <span>{item.step}. {item.label}</span>
              <ArrowUpRight className="size-3 opacity-60" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
