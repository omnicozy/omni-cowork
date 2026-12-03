import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Bot, Brain, Check, CheckCircle2, FileText, Sparkles, User, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

export default function OnboardingActionBar({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const state = useQuery(api.onboarding.getState, { workspaceId });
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

  return (
    <div className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-primary/5 px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
          <Sparkles className="size-3.5" />
          Onboarding
        </span>
        <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
          {isAdmin ? "Company + Personal (Admin)" : "Personal Setup"}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {isAdmin && (
          <>
            <Button
              size="sm"
              variant={draft.pushedCompanyKnowledge ? "outline" : "default"}
              className="h-7 cursor-pointer gap-1 px-2 text-xs"
              disabled={!hasKnowledge || busy === "knowledge"}
              onClick={() => void handleSaveKnowledge()}
            >
              {busy === "knowledge" ? (
                <Spinner className="size-3" />
              ) : draft.pushedCompanyKnowledge ? (
                <Check className="size-3 text-emerald-500" />
              ) : (
                <Brain className="size-3" />
              )}
              {draft.pushedCompanyKnowledge ? "Company Brain" : "Save Company Brain"}
            </Button>
            <Button
              size="sm"
              variant={draft.pushedCompanyRules ? "outline" : "default"}
              className="h-7 cursor-pointer gap-1 px-2 text-xs"
              disabled={!hasRules || busy === "rules"}
              onClick={() => void handleSaveRules()}
            >
              {busy === "rules" ? (
                <Spinner className="size-3" />
              ) : draft.pushedCompanyRules ? (
                <Check className="size-3 text-emerald-500" />
              ) : (
                <FileText className="size-3" />
              )}
              {draft.pushedCompanyRules ? "Rules Saved" : "Save Rules"}
            </Button>
            <Button
              size="sm"
              variant={draft.pushedStarterAgent ? "outline" : "default"}
              className="h-7 cursor-pointer gap-1 px-2 text-xs"
              disabled={!hasAgent || busy === "agent"}
              onClick={() => void handleCreateAgent()}
            >
              {busy === "agent" ? (
                <Spinner className="size-3" />
              ) : draft.pushedStarterAgent ? (
                <Check className="size-3 text-emerald-500" />
              ) : (
                <Bot className="size-3" />
              )}
              {draft.pushedStarterAgent ? "Agent Created" : "Create Starter Agent"}
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant={draft.pushedPersonal ? "outline" : "default"}
          className="h-7 cursor-pointer gap-1 px-2 text-xs"
          disabled={!hasPersonal || busy === "personal"}
          onClick={() => void handleSavePersonal()}
        >
          {busy === "personal" ? (
            <Spinner className="size-3" />
          ) : draft.pushedPersonal ? (
            <Check className="size-3 text-emerald-500" />
          ) : (
            <User className="size-3" />
          )}
          {draft.pushedPersonal ? "Personal Saved" : "Save Personal"}
        </Button>

        <Button
          size="sm"
          variant="secondary"
          className="h-7 cursor-pointer gap-1 px-2 text-xs"
          onClick={() => {
            void setStatus({ workspaceId, status: "completed" });
            toast.success("Onboarding complete! Your workspace is ready.");
          }}
        >
          <CheckCircle2 className="size-3 text-emerald-600" /> Finish
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 cursor-pointer gap-1 px-2 text-xs text-muted-foreground"
          onClick={() => {
            void setStatus({ workspaceId, status: "dismissed" });
          }}
        >
          <X className="size-3" /> Skip
        </Button>
      </div>
    </div>
  );
}
