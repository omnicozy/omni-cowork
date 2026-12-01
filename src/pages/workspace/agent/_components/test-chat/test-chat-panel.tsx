import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { FlaskConical, Info, SquarePen } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { useAgentDraft } from "../../_lib/use-agent-draft.ts";
import ChatMessage from "./chat-message.tsx";
import Composer from "./composer.tsx";
import SessionPicker from "./session-picker.tsx";

function Welcome({ prompts, onPick }: { prompts: string[]; onPick: (p: string) => void }) {
  const { agent } = useAgentDraft();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
        <FlaskConical className="size-5" />
      </div>
      <div>
        <p className="font-serif text-lg font-semibold">Test {agent.name}</p>
        <p className="text-sm text-muted-foreground">Send a message to try your draft.</p>
      </div>
      {prompts.length > 0 && (
        <div className="flex w-full flex-col gap-1.5">
          {prompts.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onPick(p)}
              className="cursor-pointer rounded-lg border bg-card px-3 py-2 text-left text-sm hover:border-primary/50 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Messages({ sessionId }: { sessionId: Id<"testSessions"> }) {
  const { agent } = useAgentDraft();
  const messages = useQuery(api.test_chat.listMessages, { sessionId });
  const endRef = useRef<HTMLDivElement>(null);
  const last = messages?.at(-1);

  // Keep the newest streamed text in view.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages?.length, last?.content]);

  if (messages === undefined) {
    return (
      <div className="space-y-4 p-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-5 p-4" aria-live="polite">
      {messages.map((m) => (
        <ChatMessage key={m._id} message={m} agentName={agent.name} agentColor={agent.color} />
      ))}
      <div ref={endRef} />
    </div>
  );
}

type TestChatPanelProps = {
  sessionId: Id<"testSessions"> | null;
  onSessionChange: (id: Id<"testSessions"> | null) => void;
};

export default function TestChatPanel({ sessionId, onSessionChange: setSessionId }: TestChatPanelProps) {
  const { agent, draft } = useAgentDraft();
  const send = useMutation(api.test_chat.send);
  const stop = useMutation(api.test_chat.stop);
  const messages = useQuery(api.test_chat.listMessages, sessionId ? { sessionId } : "skip");
  const lastMessage = messages?.at(-1);
  const live =
    lastMessage?.role === "assistant" &&
    (lastMessage.status === "pending" || lastMessage.status === "streaming")
      ? lastMessage
      : undefined;

  const handleSend = async (content: string, imageDataUrl?: string): Promise<boolean> => {
    try {
      const id = await send({
        agentId: agent._id,
        sessionId: sessionId ?? undefined,
        content,
        draft,
        imageDataUrl,
      });
      setSessionId(id);
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send your message"));
      return false;
    }
  };

  const handleStop = () => {
    if (live) void stop({ messageId: live._id });
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
        <h2 className="flex-1 text-sm font-semibold">Test chat</h2>
        <SessionPicker agentId={agent._id} activeId={sessionId} onSelect={setSessionId} />
        <Button
          size="icon"
          variant="ghost"
          className="size-8"
          aria-label="New test session"
          disabled={!sessionId}
          onClick={() => setSessionId(null)}
        >
          <SquarePen className="size-4" />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {sessionId ? (
          <Messages key={sessionId} sessionId={sessionId} />
        ) : (
          <Welcome prompts={draft.starterPrompts.filter((p) => p.trim())} onPick={(p) => void handleSend(p)} />
        )}
      </div>
      <div className="shrink-0 space-y-2 border-t p-3">
        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
          <Info className="mt-px size-3 shrink-0" />
          Testing your current draft, including unsaved changes. Real tools and credits are used.
        </p>
        <Composer busy={Boolean(live)} onSend={handleSend} onStop={handleStop} />
      </div>
    </div>
  );
}
