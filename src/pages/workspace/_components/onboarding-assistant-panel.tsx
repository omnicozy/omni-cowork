import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReference } from "convex/server";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  GraduationCap,
  HelpCircle,
  ListChecks,
  PanelRightClose,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Input } from "@/components/ui/input.tsx";
import ChatComposer, { type ChatComposerSubmitPayload } from "@/components/chat-composer.tsx";
import { captureWorkspaceSnapshot } from "@/pages/workspace/meeting/_lib/capture-board.ts";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { findSection } from "@/lib/agent-nav.ts";
import { ALL_SECTIONS } from "@/lib/company-nav.ts";
import { useOptionalAgentDraft } from "../agent/_lib/use-agent-draft.ts";
import {
  parseQuotedMessage,
  useOptionalWorkspaceEditorBridge,
} from "../_lib/workspace-editor-bridge.tsx";
import SentMessageQuotes from "@/components/sent-message-quotes.tsx";
import DirectPushFallback from "@/components/direct-push-fallback.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import HumanAvatar from "@/components/human-avatar.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { CHIEF_OF_STAFF_BADGE_CLASSES } from "@/lib/badge-styles.ts";
import MarkdownContent from "@/components/markdown-content.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type DirectPushField = {
  id?: string;
  kind?: "text" | "build_patch";
  targetTab?: string;
  content?: string;
  markdown?: string;
  title?: string;
  status: "pending" | "applied" | "fallback";
};

const markAssistantDirectPushAppliedRef = (
  api.assistant as unknown as {
    markDirectPushApplied: FunctionReference<
      "mutation",
      "public",
      { messageId: Id<"assistantMessages">; status?: "applied" | "fallback" },
      unknown
    >;
  }
).markDirectPushApplied;

function extractAgentTabSlug(pathname: string): string | undefined {
  const parts = pathname.split("/").filter(Boolean);
  const idx = parts.indexOf("agents");
  if (idx >= 0 && parts.length > idx + 2) {
    return parts[idx + 2];
  }
  return undefined;
}

function describePageContext(pathname: string, agentName?: string): {
  label: string;
  agentTab?: string;
  prompts: string[];
} {
  if (agentName) {
    const tabSlug = extractAgentTabSlug(pathname);
    const section = findSection(tabSlug);
    const tabLabel = section?.label ?? "Instructions";
    const activeSlug = section?.slug ?? "instructions";

    const tabPrompts: Record<string, string[]> = {
      skills: [
        `Add a new repeatable skill to ${agentName}.`,
        `Suggest 2 useful skills for ${agentName} based on its role.`,
        `Review or improve ${agentName}'s existing skills.`,
      ],
      personality: [
        `Adjust ${agentName}'s tone and cadence to be warmer and clearer.`,
        `Set knowledge boundaries for ${agentName} so it never guesses.`,
      ],
      integrations: [
        `Which integrations should be enabled for ${agentName}?`,
      ],
      guardrails: [
        `Add a safety guardrail for ${agentName} on this tab.`,
        `What role-specific guardrails should ${agentName} follow?`,
      ],
      more: [
        `Recommend model and run limits for ${agentName}.`,
        `Write 3 helpful starter prompts for ${agentName}.`,
      ],
    };

    return {
      label: `${agentName} · ${tabLabel}`,
      agentTab: activeSlug,
      prompts: tabPrompts[activeSlug] ?? [
        `Help me write clear instructions for ${agentName}.`,
        `Draft a new specialist agent to pair with ${agentName}.`,
        "What company rules or SOPs should apply to this role?",
      ],
    };
  }
  if (pathname.endsWith("/sops")) {
    return {
      label: "Playbooks & Rules",
      prompts: [
        "Draft an SOP for handling customer support escalations.",
        "Suggest 3 essential company rules every AI agent must follow.",
        "What core SOPs should a small business create first?",
      ],
    };
  }
  if (pathname.endsWith("/rules")) {
    return {
      label: "Playbooks & Rules",
      prompts: [
        "Suggest 3 essential company rules every AI agent must follow.",
        "Draft a guardrail rule preventing unauthorized refunds or discounts.",
        "Draft a rule for escalating legal or sensitive questions to humans.",
      ],
    };
  }
  if (pathname.endsWith("/knowledge")) {
    return {
      label: "Knowledge Base",
      prompts: [
        "What company documents should I upload first for our agents?",
        "How should we organize company knowledge for accurate answers?",
      ],
    };
  }
  if (pathname.endsWith("/governance")) {
    return {
      label: "Activity & Audits",
      prompts: [
        "Review how our agents are checked against company SOPs and rules.",
      ],
    };
  }
  if (pathname.endsWith("/account")) {
    return {
      label: "Personal Settings",
      prompts: [
        "Explain how My Personal Memory & AI Style works.",
        "How does WhatsApp clearance recognize me as a teammate?",
      ],
    };
  }
  if (pathname.endsWith("/settings")) {
    return {
      label: "Settings",
      prompts: [
        "Recommend default model and safety limits for a new team.",
        "Help me review our overall company setup.",
      ],
    };
  }
  if (pathname.endsWith("/meeting")) {
    return {
      label: "Meeting Room",
      prompts: [
        "Help me prepare a clear agenda and key questions for our next meeting.",
        "Summarize our goals and decide which specialist agents should join.",
      ],
    };
  }
  if (pathname.endsWith("/lounge")) {
    return {
      label: "The Lounge",
      prompts: [
        "Let's brainstorm ideas casually with the team.",
        "What should we focus on next to grow the company?",
      ],
    };
  }
  if (pathname.includes("/rooms")) {
    return {
      label: "Project Suites",
      prompts: [
        "Which SOPs and agents do we have ready for Project Suites?",
        "Draft a new specialist agent to collaborate in Project Suites.",
      ],
    };
  }
  const matchedSection = ALL_SECTIONS.find((s) => pathname.endsWith(`/${s.slug}`));
  if (matchedSection) {
    return {
      label: matchedSection.label,
      prompts: [
        `Help me with ${matchedSection.label}.`,
        "Walk me through setting up my company step by step.",
      ],
    };
  }
  return {
    label: "Agents Roster",
    prompts: [
      "Walk me through setting up my company step by step.",
      "Draft our first customer support SOP and an agent to follow it.",
    ],
  };
}

function TypingDots() {
  return (
    <span className="inline-flex gap-1 py-1" aria-label="Thinking">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60"
          style={{ animationDelay: `${i * 150}ms` }}
        />
      ))}
    </span>
  );
}

type OnboardingAssistantPanelProps = {
  agentId?: Id<"agents">;
  agentName?: string;
  onClose?: () => void;
  compactHeader?: boolean;
};

export default function OnboardingAssistantPanel({
  agentId,
  agentName,
  onClose,
  compactHeader,
}: OnboardingAssistantPanelProps) {
  const { workspaceId } = useParams();
  const navigate = useNavigate();
  const wsId = workspaceId as Id<"workspaces">;
  const { pathname } = useLocation();
  const setup = useQuery(api.assistant.getSetupStatus, { workspaceId: wsId });
  const agents = useQuery(api.agents.list, { workspaceId: wsId });
  const messages = useQuery(api.assistant.listMessages, { workspaceId: wsId });
  const send = useMutation(api.assistant.send);
  const clearHistory = useMutation(api.assistant.clearHistory);
  const renameAgent = useMutation(api.agents.rename);
  const setOnboardingStepState = useMutation(api.assistant.setOnboardingStepState);
  const applyProposal = useMutation(api.assistant.applyProposal);
  const dismissProposal = useMutation(api.assistant.dismissProposal);
  const markDirectPushApplied = useMutation(markAssistantDirectPushAppliedRef);
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);

  const { user } = useAuth();
  const userName = user?.profile?.name?.trim() || "You";
  const draftCtx = useOptionalAgentDraft();
  const bridge = useOptionalWorkspaceEditorBridge();
  const cos = agents?.find((a) => a.systemRole === "chief_of_staff");
  const cosName = cos?.name ?? "Chief of Staff";

  const [sending, setSending] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(true);
  const [tuckedState, setTuckedState] = useState<{
    wsId: string;
    pref: "tucked" | "open" | null;
  }>(() => {
    let pref: "tucked" | "open" | null = null;
    try {
      const saved = window.localStorage.getItem(`cos-checklist-tucked:${wsId}`);
      if (saved === "true") pref = "tucked";
      else if (saved === "false") pref = "open";
    } catch {
      // Ignore storage errors.
    }
    return { wsId, pref };
  });

  const tuckedPref: "tucked" | "open" | null = (() => {
    if (tuckedState.wsId === wsId) return tuckedState.pref;
    try {
      const saved = window.localStorage.getItem(`cos-checklist-tucked:${wsId}`);
      if (saved === "true") return "tucked";
      if (saved === "false") return "open";
    } catch {
      // Ignore storage errors.
    }
    return null;
  })();
  const [cosNameInput, setCosNameInput] = useState("");
  const [renamingCos, setRenamingCos] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fallbackMarkedIdsRef = useRef<Set<string>>(new Set());

  const page = describePageContext(pathname, agentName);
  const last = messages?.at(-1);
  const live = Boolean(
    last?.role === "assistant" && (last.status === "pending" || last.status === "streaming"),
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages?.length, last?.content]);

  useEffect(() => {
    if (!bridge || !messages) return;
    for (const m of messages) {
      const dp = (m as unknown as { directPush?: DirectPushField }).directPush;
      const pushText = dp?.content?.trim() || dp?.markdown?.trim();
      if (dp?.status === "pending" && pushText) {
        if (dp.kind === "build_patch") {
          const applied = bridge.applyBuildPatch({
            pushId: dp.id ?? `assistant:${m._id}`,
            patchJson: pushText,
            targetTab: dp.targetTab,
          });
          if (applied) {
            void markDirectPushApplied({ messageId: m._id, status: "applied" }).catch(() => {});
          } else if (!fallbackMarkedIdsRef.current.has(m._id)) {
            fallbackMarkedIdsRef.current.add(m._id);
            void markDirectPushApplied({ messageId: m._id, status: "fallback" }).catch(() => {
              fallbackMarkedIdsRef.current.delete(m._id);
            });
          }
          continue;
        }
        if (bridge.hasCenterPaneTarget()) {
          void bridge
            .pushToCenterPane({
              pushId: dp.id ?? `assistant:${m._id}`,
              markdown: pushText,
              title: dp.title,
              sourceLabel: cosName,
            })
            .then((applied) => {
              if (applied) {
                void markDirectPushApplied({ messageId: m._id, status: "applied" }).catch(() => {});
              }
            });
        } else if (!fallbackMarkedIdsRef.current.has(m._id)) {
          fallbackMarkedIdsRef.current.add(m._id);
          void markDirectPushApplied({ messageId: m._id, status: "fallback" }).catch(() => {
            fallbackMarkedIdsRef.current.delete(m._id);
          });
        }
      }
    }
  }, [bridge, messages, cosName, markDirectPushApplied]);

  const handleSendPayload = async (payload: ChatComposerSubmitPayload): Promise<boolean> => {
    const trimmed = payload.text.trim();
    if ((!trimmed && !payload.referenceFile && !payload.imageDataUrl) || sending || live) {
      return false;
    }
    const combined = payload.referenceFile
      ? `${trimmed || "Please review the attached reference."}\n\n[Reference: ${payload.referenceFile.name}]\n${payload.referenceFile.content.slice(0, 3000)}`.slice(
          0,
          4000,
        )
      : trimmed || "Please review this screenshot.";
    setSending(true);
    try {
      const autoSnapshot = !payload.imageDataUrl
        ? await captureWorkspaceSnapshot("workspace-main-stage").catch(() => undefined)
        : undefined;
      await send({
        workspaceId: wsId,
        content: combined,
        pageContext: page.label,
        agentId,
        agentTab: page.agentTab,
        draftSnapshot: draftCtx ? JSON.stringify(draftCtx.draft) : undefined,
        imageDataUrl: payload.imageDataUrl || autoSnapshot,
        imageAutoCaptured: !payload.imageDataUrl && autoSnapshot ? true : undefined,
        canPushToCenterPane: bridge?.hasCenterPaneTarget() ?? false,
        centerPaneLabel: bridge?.getCenterPaneLabel(),
      });
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send message"));
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleSend = (raw: string) => handleSendPayload({ text: raw });

  const handleClear = async () => {
    try {
      await clearHistory({ workspaceId: wsId });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not clear chat"));
    }
  };

  const handleRenameCos = async () => {
    const trimmed = cosNameInput.trim();
    if (!cos || !trimmed || renamingCos) return;
    setRenamingCos(true);
    try {
      await renameAgent({ agentId: cos._id, name: trimmed });
      toast.success(`Your Chief of Staff is now named ${trimmed}!`);
      setCosNameInput("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not rename Chief of Staff"));
    } finally {
      setRenamingCos(false);
    }
  };

  const handleStepState = async (stepKey: string, state: "done" | "skipped" | "reset") => {
    try {
      await setOnboardingStepState({ workspaceId: wsId, stepKey, state });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update onboarding step"));
    }
  };

  const journey = setup?.journey ?? [];
  const completedCount = journey.filter((s) => s.done).length;
  const totalSteps = journey.length || 5;
  const requiredSteps = journey.filter((s) => !s.optional);
  const coreFinished =
    requiredSteps.length > 0 && requiredSteps.every((s) => s.done);
  const allFinished =
    journey.length > 0 && journey.every((s) => s.done || s.skipped);
  const isChecklistTucked =
    tuckedPref === "tucked" || (tuckedPref === null && (allFinished || coreFinished));
  const nextStep = journey.find((s) => !s.done && !s.skipped) ?? null;

  const setChecklistTucked = (tucked: boolean) => {
    setTuckedState({ wsId, pref: tucked ? "tucked" : "open" });
    if (!tucked) setChecklistOpen(true);
    try {
      window.localStorage.setItem(
        `cos-checklist-tucked:${wsId}`,
        tucked ? "true" : "false",
      );
    } catch {
      // Ignore storage errors.
    }
  };

  return (
    <div data-right-pane className="flex h-full min-h-0 flex-col bg-sidebar">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        {allFinished ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Help and tutorial"
                title="Help & Getting Started tutorial"
                className={`box-border flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md border backdrop-blur-sm transition-opacity hover:opacity-90 ${CHIEF_OF_STAFF_BADGE_CLASSES}`}
              >
                <HelpCircle className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuItem
                className="cursor-pointer gap-2 text-xs"
                disabled={sending || live}
                onSelect={() => {
                  void handleSend(
                    `Please explain the "${page.label}" page I currently have open in plain English, including what I can do here and a few quick tips.`,
                  );
                }}
              >
                <HelpCircle className="size-3.5 text-primary" />
                <span>Help with this page</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer gap-2 text-xs"
                onSelect={() => setChecklistTucked(!isChecklistTucked)}
              >
                <GraduationCap className="size-3.5 text-primary" />
                <span>
                  {isChecklistTucked
                    ? "Show Getting Started tutorial"
                    : "Hide Getting Started tutorial"}
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span
            className={`box-border flex size-8 shrink-0 items-center justify-center rounded-md border backdrop-blur-sm ${CHIEF_OF_STAFF_BADGE_CLASSES}`}
            title="Onboarding Guide"
          >
            <GraduationCap className="size-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">
            {cosName}
          </h2>
        </div>
        {setup && isChecklistTucked && !allFinished && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 cursor-pointer gap-1.5 rounded-full px-2.5 text-[11px] font-medium"
            onClick={() => setChecklistTucked(false)}
            title="Show Getting Started checklist"
          >
            {coreFinished ? (
              <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <ListChecks className="size-3 text-muted-foreground" />
            )}
            <span>Setup</span>
            <span className="text-muted-foreground">
              {completedCount}/{totalSteps}
            </span>
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="size-8 cursor-pointer"
          aria-label="Reset setup chat"
          title="Clear conversation"
          disabled={!messages || messages.length === 0}
          onClick={() => void handleClear()}
        >
          <RotateCcw className="size-3.5" />
        </Button>
        {onClose && (
          <Button
            size="icon"
            variant="ghost"
            className="size-8 cursor-pointer"
            aria-label="Close assistant"
            onClick={onClose}
          >
            <PanelRightClose className="size-4" />
          </Button>
        )}
      </header>

      {setup && !isChecklistTucked && (
        <div className="shrink-0 border-b bg-card/50 px-3 py-2.5">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => setChecklistOpen((v) => !v)}
              className="flex min-w-0 flex-1 cursor-pointer items-center justify-between text-left"
            >
              <div>
                <span className="text-xs font-medium">
                  Getting started: {completedCount} / {totalSteps}
                </span>
                <p className="text-[11px] text-muted-foreground">
                  {coreFinished
                    ? "Core setup complete! Hide this anytime."
                    : "Go at your own pace — skip or pause anytime."}
                </p>
              </div>
              {checklistOpen ? (
                <ChevronUp className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setChecklistTucked(true)}
              className="mt-0.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="Tuck checklist into header"
            >
              <span>Hide</span>
              <X className="size-3" />
            </button>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${(completedCount / totalSteps) * 100}%` }}
            />
          </div>
          {checklistOpen && (
            <div className="mt-2.5 space-y-2">
              {nextStep && (
                <div className="rounded-md border border-primary/25 bg-primary/5 px-2.5 py-2 text-[11px]">
                  <span className="font-semibold text-primary">Next up:</span>{" "}
                  <span className="text-foreground">{nextStep.description}</span>
                </div>
              )}
              <ul className="space-y-1.5">
                {journey.map((step) => (
                  <li key={step.key} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={step.done ? `Mark ${step.title} not done` : `Mark ${step.title} done`}
                        onClick={() => void handleStepState(step.key, step.done ? "reset" : "done")}
                        className="shrink-0 cursor-pointer"
                      >
                        {step.done ? (
                          <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Circle
                            className={
                              step.skipped
                                ? "size-3.5 text-muted-foreground/40"
                                : "size-3.5 text-muted-foreground hover:text-primary"
                            }
                          />
                        )}
                      </button>
                      <Link
                        to={step.route}
                        className={
                          step.done
                            ? "min-w-0 truncate text-muted-foreground line-through hover:underline"
                            : step.skipped
                              ? "min-w-0 truncate text-muted-foreground/60 hover:underline"
                              : "min-w-0 truncate hover:underline"
                        }
                      >
                        {step.title}
                      </Link>
                      {step.optional && !step.done && (
                        <Badge variant="secondary" className="shrink-0 px-1 py-0 text-[9px] font-normal">
                          Optional
                        </Badge>
                      )}
                    </div>
                    {!step.done && !step.skipped && (
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (step.key === "learn_cos") {
                              void handleStepState(step.key, "done");
                            }
                            void handleSend(step.prompt);
                          }}
                          className="cursor-pointer text-[11px] font-medium text-primary hover:underline"
                        >
                          {step.actionLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStepState(step.key, "skipped")}
                          className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                        >
                          Skip
                        </button>
                      </div>
                    )}
                    {step.skipped && !step.done && (
                      <button
                        type="button"
                        onClick={() => void handleStepState(step.key, "reset")}
                        className="shrink-0 cursor-pointer text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                      >
                        Resume
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {messages === undefined ? (
          <div className="space-y-4 p-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-4 py-6 text-center">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <GraduationCap className="size-5" />
            </div>
            <div>
              <p className="font-serif text-lg font-semibold">
                Hi! I&apos;m {cosName}
              </p>
              <p className="pt-0.5 text-xs text-muted-foreground">
                Your personal right-hand partner in {setup?.workspaceName ?? "OMNI-COWORK"}. Work directly with me anytime, or ask me to help hire specialists when you need them.
              </p>
            </div>
            {cos && setup?.isAdmin && (
              <div className="flex w-full items-center gap-1.5 rounded-lg border bg-card p-2">
                <Input
                  value={cosNameInput}
                  onChange={(e) => setCosNameInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleRenameCos();
                    }
                  }}
                  placeholder={`Give me a name (e.g. Agy, Mira)...`}
                  maxLength={60}
                  className="h-7 text-xs"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!cosNameInput.trim() || renamingCos}
                  onClick={() => void handleRenameCos()}
                  className="h-7 shrink-0 cursor-pointer px-2.5 text-xs"
                >
                  Save
                </Button>
              </div>
            )}
            <div className="flex w-full flex-col gap-1.5">
              {page.prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void handleSend(p)}
                  className="cursor-pointer rounded-lg border bg-card px-3 py-2 text-left text-xs hover:border-primary/50 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-4" aria-live="polite">
            {messages.map((m) => {
              if (m.role === "user") {
                const { quotes, displayText } = parseQuotedMessage(m.content);
                return (
                  <div key={m._id} className="flex gap-2.5" data-quote-source={userName}>
                    <HumanAvatar name={userName} seed={userName} size="md" className="mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-xs font-medium">{userName}</p>
                      {m.imageDataUrl && !m.imageAutoCaptured && (
                        <img
                          src={m.imageDataUrl}
                          alt="Attached screenshot"
                          className="max-h-48 w-auto rounded-lg object-contain"
                        />
                      )}
                      <SentMessageQuotes quotes={quotes} variant="flat" />
                      {displayText && <p className="whitespace-pre-wrap text-sm">{displayText}</p>}
                    </div>
                  </div>
                );
              }
              const dp = (m as unknown as { directPush?: DirectPushField }).directPush;
              const fallbackText = dp?.content?.trim() || dp?.markdown?.trim();
              const showFallback =
                dp?.kind !== "build_patch" &&
                Boolean(fallbackText) &&
                (dp?.status === "fallback" ||
                  (dp?.status === "pending" && !bridge?.canPushToCenterPane));
              return (
                <div key={m._id} className="flex gap-2.5" data-quote-source={cosName}>
                  <AgentAvatar name={cosName} color="indigo" isChiefOfStaff size="md" className="mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-xs font-medium">{cosName}</p>
                    {m.content ? (
                      <MarkdownContent
                        text={m.content}
                        streaming={m.status === "streaming"}
                        className={m.status === "error" ? "text-destructive" : undefined}
                      />
                    ) : (
                      (m.status === "pending" || m.status === "streaming") && <TypingDots />
                    )}
                    {showFallback && fallbackText && <DirectPushFallback content={fallbackText} />}
                    {m.proposals && m.proposals.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {m.proposals.map((p) => {
                          let bp: {
                            skills?: unknown[];
                            guardrails?: unknown[];
                            starterPrompts?: unknown[];
                          } = {};
                          if (p.kind === "create_agent" && p.payloadJson) {
                            try {
                              bp = JSON.parse(p.payloadJson) as typeof bp;
                            } catch {
                              bp = {};
                            }
                          }
                          return (
                            <div key={p.id} className="rounded-lg border bg-card p-3 text-xs shadow-xs">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                                    {p.kind === "create_agent" ? (
                                      <Bot className="size-3.5 shrink-0 text-primary" />
                                    ) : (
                                      <Sparkles className="size-3.5 shrink-0 text-primary" />
                                    )}
                                    <span className="truncate">{p.title}</span>
                                  </div>
                                  {p.subtitle && (
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">{p.subtitle}</p>
                                  )}
                                </div>
                                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] capitalize text-muted-foreground">
                                  {p.status}
                                </span>
                              </div>
                              {p.kind === "create_agent" && (
                                <div className="mt-2 flex flex-wrap gap-1">
                                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                    Instructions
                                  </span>
                                  {(bp.skills?.length ?? 0) > 0 && (
                                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                      {bp.skills!.length} Skills
                                    </span>
                                  )}
                                  {(bp.guardrails?.length ?? 0) > 0 && (
                                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                      {bp.guardrails!.length} Guardrails
                                    </span>
                                  )}
                                  {(bp.starterPrompts?.length ?? 0) > 0 && (
                                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                      {bp.starterPrompts!.length} Starter Prompts
                                    </span>
                                  )}
                                </div>
                              )}
                              {p.kind !== "create_agent" && p.body && (
                                <p className="mt-2 line-clamp-3 whitespace-pre-wrap rounded bg-muted/40 p-2 text-[11px] text-muted-foreground">
                                  {p.body}
                                </p>
                              )}
                              {p.status === "pending" && (
                                <div className="mt-2.5 flex items-center gap-1.5">
                                  <Button
                                    size="sm"
                                    className="h-7 cursor-pointer gap-1 text-xs"
                                    disabled={busyProposalId === p.id}
                                    onClick={() => {
                                      setBusyProposalId(p.id);
                                      void applyProposal({ messageId: m._id, proposalId: p.id })
                                        .then((res) => {
                                          toast.success(
                                            res.kind === "create_agent"
                                              ? `${p.title} created!`
                                              : `Updated ${p.title}`,
                                          );
                                          if (res.kind === "create_agent" && res.createdId) {
                                            navigate(`/w/${wsId}/agents/${res.createdId}/instructions`);
                                          }
                                        })
                                        .catch((err) => {
                                          toast.error(err instanceof Error ? err.message : "Could not apply");
                                        })
                                        .finally(() => setBusyProposalId(null));
                                    }}
                                  >
                                    <Check className="size-3" />
                                    {p.kind === "create_agent" ? "Create & Open Agent" : "Apply Update"}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 cursor-pointer text-xs text-muted-foreground"
                                    disabled={busyProposalId === p.id}
                                    onClick={() => {
                                      setBusyProposalId(p.id);
                                      void dismissProposal({ messageId: m._id, proposalId: p.id }).finally(() =>
                                        setBusyProposalId(null),
                                      );
                                    }}
                                  >
                                    Dismiss
                                  </Button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {m.status === "error" && (
                      <p className="text-xs text-destructive">{m.error ?? "Something went wrong."}</p>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-2 border-t p-3">
        <p className="text-[11px] leading-snug text-muted-foreground">
          Context: <span className="font-medium text-foreground">{page.label}</span>
        </p>
        <ChatComposer
          inputId="setup-assistant-input"
          ariaLabel={`Ask ${cosName}`}
          placeholder="Message, paste a screenshot, or dictate..."
          maxLength={4000}
          busy={sending || live}
          onSend={handleSendPayload}
        />
      </div>
    </div>
  );
}
