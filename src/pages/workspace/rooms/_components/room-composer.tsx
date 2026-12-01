import { useEffect, useRef, useState } from "react";
import { ArrowUp, Camera, FileText, Image as ImageIcon, Mic, MicOff, Plus, Square, X } from "lucide-react";
import { toast } from "sonner";
import { ROOM_LIMITS } from "@/convex/lib/room_limits.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import {
  captureScreenToDataUrl,
  compressImageFileToDataUrl,
  getSpeechRecognitionConstructor,
  readTextReferenceFile,
  type SpeechRecognitionLike,
} from "@/lib/chat-attachments.ts";

type Participant = { _id: string; name: string; color: string; systemRole?: string | null };

export type RoomComposerPayload = {
  text: string;
  imageDataUrl?: string;
  referenceFile?: { name: string; content: string };
};

type RoomComposerProps = {
  participants: Participant[];
  busy: boolean;
  selectedSnippet?: { title: string; text: string } | null;
  onClearSnippet?: () => void;
  onSend: (payload: RoomComposerPayload) => Promise<boolean>;
  onStop: () => void;
  renderParticipantBar?: (insertMention: (name: string) => void) => React.ReactNode;
};

export default function RoomComposer({
  participants,
  busy,
  selectedSnippet,
  onClearSnippet,
  onSend,
  onStop,
  renderParticipantBar,
}: RoomComposerProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [referenceFile, setReferenceFile] = useState<{ name: string; content: string } | null>(null);
  const [listening, setListening] = useState(false);

  const docInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef("");

  const canSend =
    (text.trim().length > 0 || Boolean(imageDataUrl) || Boolean(referenceFile)) && !sending;

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors if speech session already ended.
      }
    };
  }, []);

  const stopDictation = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors.
    }
    recognitionRef.current = null;
    setListening(false);
  };

  const toggleDictation = () => {
    if (listening) {
      stopDictation();
      return;
    }
    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      toast.error("Voice dictation is not supported in this browser.");
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || "en-US";
      baseTextRef.current = text.trimEnd();
      rec.onresult = (event) => {
        let finalSeg = "";
        let interimSeg = "";
        for (let i = 0; i < event.results.length; i += 1) {
          const res = event.results[i];
          const chunk = res?.[0]?.transcript ?? "";
          if (res?.isFinal) finalSeg += chunk;
          else interimSeg += chunk;
        }
        const spoken = `${finalSeg} ${interimSeg}`.replace(/\s+/g, " ").trim();
        const prefix = baseTextRef.current;
        const combined = prefix ? (spoken ? `${prefix} ${spoken}` : prefix) : spoken;
        setText(combined.slice(0, ROOM_LIMITS.messageLength));
      };
      rec.onerror = (event) => {
        if (event.error !== "aborted") {
          toast.error("Could not capture microphone audio.");
        }
        setListening(false);
        recognitionRef.current = null;
      };
      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      toast.error("Could not start voice dictation.");
      setListening(false);
    }
  };

  const attachImage = async (file: File) => {
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setImageDataUrl(dataUrl);
      toast.success("Screenshot attached");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not attach image");
    }
  };

  const attachReference = async (file: File) => {
    try {
      const ref = await readTextReferenceFile(file);
      setReferenceFile(ref);
      toast.success(`Attached ${ref.name}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read file");
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void attachImage(file);
          return;
        }
      }
    }
  };

  const submit = async () => {
    if (!canSend) return;
    if (listening) stopDictation();
    setSending(true);
    const sent = await onSend({
      text: text.trim(),
      imageDataUrl: imageDataUrl ?? undefined,
      referenceFile: referenceFile ?? undefined,
    });
    setSending(false);
    if (sent) {
      setText("");
      setImageDataUrl(null);
      setReferenceFile(null);
    }
  };

  const mention = (name: string) =>
    setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}@${name} `);

  return (
    <div className="space-y-2">
      {renderParticipantBar ? (
        renderParticipantBar(mention)
      ) : (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mention an agent">
          {participants.map((p) => (
            <button
              key={p._id}
              type="button"
              onClick={() => mention(p.name)}
              className="flex cursor-pointer items-center gap-1.5 rounded-full border bg-card py-0.5 pr-2.5 pl-1 text-xs hover:border-primary/50 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <AgentAvatar
                name={p.name}
                color={p.color}
                isChiefOfStaff={p.systemRole === "chief_of_staff"}
                size="sm"
                className="rounded-full"
              />
              @{p.name}
            </button>
          ))}
        </div>
      )}

      {(imageDataUrl || referenceFile || selectedSnippet || listening) && (
        <div className="flex flex-wrap items-center gap-2">
          {selectedSnippet && (
            <div className="flex max-w-full items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/8 px-2 py-1 text-xs">
              <FileText className="size-3.5 shrink-0 text-primary" />
              <span className="max-w-[200px] truncate text-[11px] font-medium">
                Selection from {selectedSnippet.title}
              </span>
              {onClearSnippet && (
                <button
                  type="button"
                  aria-label="Remove selection"
                  onClick={onClearSnippet}
                  className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          )}
          {imageDataUrl && (
            <div className="flex items-center gap-1.5 rounded-lg border bg-card p-1 pr-2 text-xs">
              <img
                src={imageDataUrl}
                alt="Attached screenshot"
                className="size-8 rounded object-cover"
              />
              <span className="text-[11px] text-muted-foreground">Screenshot</span>
              <button
                type="button"
                aria-label="Remove screenshot"
                onClick={() => setImageDataUrl(null)}
                className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </div>
          )}
          {referenceFile && (
            <div className="flex items-center gap-1.5 rounded-lg border bg-card px-2 py-1 text-xs">
              <FileText className="size-3.5 text-primary" />
              <span className="max-w-[160px] truncate text-[11px]">{referenceFile.name}</span>
              <button
                type="button"
                aria-label="Remove reference file"
                onClick={() => setReferenceFile(null)}
                className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </div>
          )}
          {listening && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/15 px-2.5 py-0.5 text-[11px] font-medium text-destructive">
              <span className="size-1.5 animate-pulse rounded-full bg-destructive" />
              Listening...
            </span>
          )}
        </div>
      )}

      <input
        ref={docInputRef}
        type="file"
        accept=".txt,.md,.markdown,.csv,.json,.log,.html"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void attachReference(file);
        }}
      />
      <input
        ref={imgInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void attachImage(file);
        }}
      />

      <form
        className="rounded-xl border bg-background focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="room-input" className="sr-only">
          Message the room
        </label>
        <Textarea
          id="room-input"
          value={text}
          maxLength={ROOM_LIMITS.messageLength}
          onPaste={handlePaste}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder="Message, paste a screenshot, or dictate..."
          className="max-h-40 min-h-11 resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="flex items-center justify-between px-2 pb-2">
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7 cursor-pointer rounded-full text-muted-foreground hover:text-foreground"
                  aria-label="Add reference or screenshot"
                  title="Upload reference or screenshot"
                >
                  <Plus className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                <DropdownMenuItem
                  className="cursor-pointer"
                  onSelect={() => {
                    void captureScreenToDataUrl()
                      .then((dataUrl) => {
                        setImageDataUrl(dataUrl);
                        toast.success("Screen capture attached");
                      })
                      .catch((error: unknown) => {
                        if (error instanceof DOMException && error.name === "AbortError") return;
                        toast.error(error instanceof Error ? error.message : "Could not capture screen");
                      });
                  }}
                >
                  <Camera className="size-4" /> Capture screen / tab
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer"
                  onSelect={() => docInputRef.current?.click()}
                >
                  <FileText className="size-4" /> Upload reference file
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer"
                  onSelect={() => imgInputRef.current?.click()}
                >
                  <ImageIcon className="size-4" /> Upload image / screenshot
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              type="button"
              size="icon"
              variant={listening ? "destructive" : "ghost"}
              className="size-7 cursor-pointer rounded-full text-muted-foreground hover:text-foreground data-[listening=true]:text-destructive-foreground"
              data-listening={listening}
              onClick={toggleDictation}
              aria-label={listening ? "Stop voice dictation" : "Start voice dictation"}
              title={listening ? "Stop dictation" : "Voice dictation"}
            >
              {listening ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
            </Button>
          </div>

          <div className="flex items-center gap-1">
            {busy && (
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="size-7 cursor-pointer"
                onClick={onStop}
                aria-label="Stop agents"
              >
                <Square className="size-3.5 fill-current" />
              </Button>
            )}
            <Button
              type="submit"
              size="icon"
              className="size-7 cursor-pointer"
              disabled={!canSend}
              aria-label="Send message"
            >
              <ArrowUp className="size-4" />
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
