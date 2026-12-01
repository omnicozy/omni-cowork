import ChatComposer, { type ChatComposerSubmitPayload } from "@/components/chat-composer.tsx";
import { TEST_CHAT_LIMITS } from "@/convex/lib/test_chat_limits.ts";

type ComposerProps = {
  busy: boolean;
  onSend: (text: string, imageDataUrl?: string) => Promise<boolean>;
  onStop: () => void;
};

export default function Composer({ busy, onSend, onStop }: ComposerProps) {
  const handleSend = async (payload: ChatComposerSubmitPayload) => {
    const combined = payload.referenceFile
      ? `${payload.text || "Please review the attached reference."}\n\n[Reference: ${payload.referenceFile.name}]\n${payload.referenceFile.content.slice(0, 3000)}`.slice(
          0,
          TEST_CHAT_LIMITS.messageLength,
        )
      : payload.text || (payload.imageDataUrl ? "Please review this screenshot." : "");
    return await onSend(combined, payload.imageDataUrl);
  };

  return (
    <ChatComposer
      inputId="test-chat-input"
      ariaLabel="Message your agent"
      placeholder="Message, paste a screenshot, or dictate..."
      maxLength={TEST_CHAT_LIMITS.messageLength}
      busy={busy}
      onSend={handleSend}
      onStop={onStop}
    />
  );
}
