import { useState } from "react";
import { AlertTriangle, Brain, Check, Copy } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import type { api } from "@/convex/_generated/api.js";
import AgentAvatar from "@/components/agent-avatar.tsx";
import HumanAvatar from "@/components/human-avatar.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import SentMessageQuotes from "@/components/sent-message-quotes.tsx";
import DirectPushFallback from "@/components/direct-push-fallback.tsx";
import CrmCopilotCard, {
  type CrmFollowDirectiveItem,
  type CrmProposalItem,
  type CrmStepItem,
} from "./crm-copilot-card.tsx";
import WorkspaceProposalCards, {
  type RoomAssistantProposal,
  type WorkspaceNavDirectiveItem,
} from "./workspace-proposal-cards.tsx";
import {
  parseQuotedMessage,
  useOptionalWorkspaceEditorBridge,
} from "../../_lib/workspace-editor-bridge-core.ts";
import MessageTrace from "../../agent/_components/test-chat/message-trace.tsx";

export type RoomMessageView = FunctionReturnType<typeof api.rooms.listMessages>[number];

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

function MessageQuickActions({
  text,
  onPinMemory,
}: {
  text: string;
  onPinMemory?: (text: string) => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [pinned, setPinned] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy text");
    }
  };

  const handlePin = async () => {
    if (!onPinMemory || pinning || pinned) return;
    setPinning(true);
    try {
      await onPinMemory(text);
      setPinned(true);
    } finally {
      setPinning(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1 pt-0.5">
      <button
        type="button"
        onClick={() => void handleCopy()}
        title="Copy reply"
        className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:bg-muted hover:text-foreground"
      >
        {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
        {copied ? "Copied" : "Copy"}
      </button>
      {onPinMemory && (
        <button
          type="button"
          onClick={() => void handlePin()}
          disabled={pinning || pinned}
          title="Save this reply to project memory"
          className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-60"
        >
          {pinning ? (
            <Spinner className="size-3" />
          ) : pinned ? (
            <Check className="size-3 text-emerald-500" />
          ) : (
            <Brain className="size-3" />
          )}
          {pinned ? "Saved" : "Pin Memory"}
        </button>
      )}
    </div>
  );
}

export default function RoomMessage({
  message,
  names,
  onPinMemory,
  onJumpToCrmDirective,
}: {
  message: RoomMessageView;
  names: string[];
  onPinMemory?: (text: string) => Promise<void>;
  onJumpToCrmDirective?: (directive: CrmFollowDirectiveItem) => void;
}) {
  const bridge = useOptionalWorkspaceEditorBridge();
  if (message.senderType === "system") {
    return (
      <p className="mx-auto flex max-w-md items-start gap-1.5 rounded-md bg-muted px-3 py-1.5 text-xs text-muted-foreground">
        <AlertTriangle className="mt-px size-3.5 shrink-0" /> {message.content}
      </p>
    );
  }
  const isLive = message.status === "pending" || message.status === "streaming";
  const isAgent = message.senderType === "agent";
  const parsedHuman = !isAgent ? parseQuotedMessage(message.content) : null;
  const renderedContent = parsedHuman ? parsedHuman.displayText : message.content;
  const dp = (
    message as unknown as {
      directPush?: { kind?: "text" | "build_patch"; content?: string; markdown?: string; status?: string };
    }
  ).directPush;
  const crmMeta = message as unknown as {
    crmSteps?: CrmStepItem[];
    crmFollowDirective?: CrmFollowDirectiveItem;
    crmProposals?: CrmProposalItem[];
    proposals?: RoomAssistantProposal[];
    workspaceNavDirective?: WorkspaceNavDirectiveItem;
  };
  const fallbackText = dp?.content?.trim() || dp?.markdown?.trim();
  const showFallback =
    isAgent &&
    dp?.kind !== "build_patch" &&
    Boolean(fallbackText) &&
    (dp?.status === "fallback" ||
      (dp?.status === "pending" && !bridge?.canPushToCenterPane));
  return (
    <div className="flex gap-2.5" data-quote-source={message.senderName}>
      {isAgent ? (
        <AgentAvatar
          name={message.senderName}
          color={message.senderColor}
          isChiefOfStaff={message.senderName === "Chief of Staff"}
          size="md"
          className="mt-0.5"
        />
      ) : (
        <HumanAvatar name={message.senderName} seed={message.senderName} size="md" className="mt-0.5" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-baseline gap-2 text-xs font-medium">
          {message.senderName}
          {isAgent && message.depth > 1 && (
            <span className="font-normal text-muted-foreground">hand-off step {message.depth - 1}</span>
          )}
        </p>
        {parsedHuman && <SentMessageQuotes quotes={parsedHuman.quotes} variant="flat" />}
        {renderedContent ? (
          <MarkdownContent
            text={renderedContent}
            highlightNames={names}
            streaming={message.status === "streaming"}
            className={message.status === "error" ? "text-destructive" : undefined}
          />
        ) : (
          isLive && <TypingDots />
        )}
        {showFallback && fallbackText && <DirectPushFallback content={fallbackText} />}
        {isAgent && (
          <>
            <WorkspaceProposalCards
              messageId={message._id}
              proposals={crmMeta.proposals}
              navDirective={crmMeta.workspaceNavDirective}
            />
            <CrmCopilotCard
              messageId={message._id}
              steps={crmMeta.crmSteps}
              followDirective={crmMeta.crmFollowDirective}
              proposals={crmMeta.crmProposals}
              onJumpToDirective={onJumpToCrmDirective}
            />
          </>
        )}
        {message.status === "error" && (
          <p className="text-sm text-destructive">{message.error ?? "Something went wrong."}</p>
        )}
        {message.status === "stopped" && <p className="text-xs text-muted-foreground italic">Stopped</p>}
        {isAgent && !isLive && message.content.trim() && (
          <MessageQuickActions text={message.content} onPinMemory={onPinMemory} />
        )}
        {isAgent && message.trace && !isLive && <MessageTrace trace={message.trace} />}
      </div>
    </div>
  );
}
