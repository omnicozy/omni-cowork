import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import AgentAvatar from "@/components/agent-avatar.tsx";
import HumanAvatar from "@/components/human-avatar.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
import SentMessageQuotes from "@/components/sent-message-quotes.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { parseQuotedMessage } from "../../../_lib/workspace-editor-bridge-core.ts";
import MessageTrace from "./message-trace.tsx";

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

type ChatMessageProps = {
  message: Doc<"testMessages">;
  agentName: string;
  agentColor: string;
};

export default function ChatMessage({ message, agentName, agentColor }: ChatMessageProps) {
  const { user } = useAuth();
  const userName = user?.profile?.name?.trim() || "You";

  if (message.role === "user") {
    const { quotes, displayText } = parseQuotedMessage(message.content);
    return (
      <div className="flex gap-2.5" data-quote-source={userName}>
        <HumanAvatar name={userName} seed={userName} size="md" className="mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-xs font-medium">{userName}</p>
          {message.imageDataUrl && (
            <img
              src={message.imageDataUrl}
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

  const isLive = message.status === "pending" || message.status === "streaming";
  return (
    <div className="flex gap-2.5" data-quote-source={agentName}>
      <AgentAvatar
        name={agentName}
        color={agentColor}
        isChiefOfStaff={agentName === "Chief of Staff"}
        size="md"
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-xs font-medium">{agentName}</p>
        {message.content ? (
          <MarkdownContent
            text={message.content}
            streaming={message.status === "streaming"}
            className={message.status === "error" ? "text-destructive" : undefined}
          />
        ) : (
          isLive && <TypingDots />
        )}
        {message.status === "error" && (
          <p className="text-sm text-destructive">{message.error ?? "Something went wrong."}</p>
        )}
        {message.status === "stopped" && (
          <p className="text-xs text-muted-foreground italic">Stopped</p>
        )}
        {message.trace && !isLive && <MessageTrace trace={message.trace} />}
      </div>
    </div>
  );
}
