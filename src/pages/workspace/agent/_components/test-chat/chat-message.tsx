import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import AgentAvatar from "@/components/agent-avatar.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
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
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] space-y-2 rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground">
          {message.imageDataUrl && (
            <img
              src={message.imageDataUrl}
              alt="Attached screenshot"
              className="max-h-48 w-auto rounded-lg object-contain"
            />
          )}
          <p className="whitespace-pre-wrap">{message.content}</p>
        </div>
      </div>
    );
  }

  const isLive = message.status === "pending" || message.status === "streaming";
  return (
    <div className="flex gap-2.5">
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
