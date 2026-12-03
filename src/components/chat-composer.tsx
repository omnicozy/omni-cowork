import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowUp,
  Camera,
  FileText,
  ImagePlus,
  Mic,
  MicOff,
  Plus,
  Quote,
  Square,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useVoiceDictation } from "@/hooks/use-voice-dictation.ts";
import {
  captureScreenToDataUrl,
  compressImageFileToDataUrl,
  readTextReferenceFile,
} from "@/lib/chat-attachments.ts";
import {
  formatQuotesForMessage,
  useOptionalWorkspaceEditorBridge,
} from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";

export type ChatComposerSubmitPayload = {
  text: string;
  imageDataUrl?: string;
  referenceFile?: { name: string; content: string } | null;
};

type ChatComposerProps = {
  inputId?: string;
  placeholder?: string;
  ariaLabel?: string;
  maxLength?: number;
  disabled?: boolean;
  busy?: boolean;
  onSend: (payload: ChatComposerSubmitPayload) => Promise<boolean | void> | boolean | void;
  onStop?: () => void;
  /** Optional override for screen capture (e.g. Chrome Side Panel tab capture). */
  onCaptureScreen?: () => Promise<string | null | void>;
  /** Controlled text value when caller needs @mention or draft sync. */
  value?: string;
  onValueChange?: (next: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  compact?: boolean;
};

export default function ChatComposer({
  inputId = "chat-composer-input",
  placeholder = "Message, paste a screenshot, or dictate...",
  ariaLabel = "Message",
  maxLength = 4000,
  disabled = false,
  busy = false,
  onSend,
  onStop,
  onCaptureScreen,
  value,
  onValueChange,
  onKeyDown,
  textareaRef,
  compact = false,
}: ChatComposerProps) {
  const [internalText, setInternalText] = useState("");
  const text = value !== undefined ? value : internalText;
  const setText = (next: string) => {
    if (onValueChange) onValueChange(next);
    else setInternalText(next);
  };

  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [referenceFile, setReferenceFile] = useState<{ name: string; content: string } | null>(null);
  const [sending, setSending] = useState(false);

  const imgInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const fallbackTextareaRef = useRef<HTMLTextAreaElement>(null);
  const activeTextareaRef = textareaRef ?? fallbackTextareaRef;
  const composerId = useId();
  const bridge = useOptionalWorkspaceEditorBridge();
  const quotes = bridge?.quotes ?? [];

  useEffect(() => {
    if (!bridge) return;
    return bridge.registerComposer({
      id: `chat-composer-${composerId}`,
      focus: () => activeTextareaRef.current?.focus(),
    });
  }, [bridge, composerId, activeTextareaRef]);

  const { listening, transcribing, toggleDictation, stopDictation } = useVoiceDictation({
    text,
    setText,
    maxLength,
    textareaRef: activeTextareaRef,
  });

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

  const handleCapture = async () => {
    try {
      const dataUrl = onCaptureScreen
        ? await onCaptureScreen()
        : await captureScreenToDataUrl();
      if (typeof dataUrl === "string" && dataUrl) {
        setImageDataUrl(dataUrl);
        toast.success("Screen capture attached");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error(error instanceof Error ? error.message : "Could not capture screen");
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

  const hasContent = Boolean(text.trim() || imageDataUrl || referenceFile || quotes.length > 0);
  const canSend = hasContent && !disabled && !busy && !sending;

  const submit = async () => {
    if (!canSend) return;
    if (listening) stopDictation();
    setSending(true);
    try {
      const combinedText = formatQuotesForMessage(quotes, text).slice(0, maxLength);
      const ok = await onSend({
        text: combinedText,
        imageDataUrl: imageDataUrl ?? undefined,
        referenceFile,
      });
      if (ok !== false) {
        setText("");
        setImageDataUrl(null);
        setReferenceFile(null);
        bridge?.clearQuotes();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div data-chat-composer className="space-y-2">
      {(quotes.length > 0 || imageDataUrl || referenceFile || listening || transcribing) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {quotes.map((q) => (
            <div
              key={q.id}
              title={q.text}
              className="flex max-w-full items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/8 px-2 py-1 text-xs"
            >
              <Quote className="size-3 shrink-0 text-primary" />
              <span className="max-w-[200px] truncate text-[11px]">
                <span className="font-medium text-foreground">{q.sourceLabel}:</span>{" "}
                <span className="text-muted-foreground">{q.text.replace(/\s+/g, " ")}</span>
              </span>
              <button
                type="button"
                aria-label={`Remove quote from ${q.sourceLabel}`}
                onClick={() => bridge?.removeQuote(q.id)}
                className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
          {imageDataUrl && (
            <div className="flex items-center gap-1.5 rounded-lg border bg-card px-2 py-1 text-xs">
              <img
                src={imageDataUrl}
                alt="Attached screenshot"
                className="size-7 rounded object-cover"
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
              Listening... click mic to stop
            </span>
          )}
          {!listening && transcribing && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/15 px-2.5 py-0.5 text-[11px] font-medium text-blue-400">
              <Spinner className="size-3" />
              Transcribing...
            </span>
          )}
        </div>
      )}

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

      <form
        className="rounded-xl border bg-background focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {ariaLabel}
        </label>
        <Textarea
          ref={activeTextareaRef}
          id={inputId}
          value={text}
          maxLength={maxLength}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            onKeyDown?.(e);
            if (e.defaultPrevented) return;
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={placeholder}
          className={
            compact
              ? "max-h-28 min-h-9 resize-none border-0 bg-transparent px-2.5 pt-2 pb-1 text-xs shadow-none focus-visible:ring-0 dark:bg-transparent"
              : "max-h-36 min-h-11 resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
          }
        />
        <div className="flex items-center justify-between px-2 pb-2">
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  disabled={disabled}
                  className="size-7 cursor-pointer rounded-full text-muted-foreground hover:text-foreground"
                  aria-label="Insert screen capture, image, or file"
                  title="Capture screen, upload image, or attach file"
                >
                  <Plus className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                <DropdownMenuItem
                  className="cursor-pointer gap-2 text-xs"
                  onClick={() => void handleCapture()}
                >
                  <Camera className="size-3.5" />
                  Capture screen / tab
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer gap-2 text-xs"
                  onClick={() => imgInputRef.current?.click()}
                >
                  <ImagePlus className="size-3.5" />
                  Upload image / screenshot
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer gap-2 text-xs"
                  onClick={() => docInputRef.current?.click()}
                >
                  <FileText className="size-3.5" />
                  Upload reference file
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              type="button"
              size="icon"
              variant={listening ? "destructive" : "ghost"}
              disabled={disabled || transcribing}
              className="size-7 cursor-pointer rounded-full text-muted-foreground hover:text-foreground"
              aria-label={
                transcribing
                  ? "Transcribing voice..."
                  : listening
                    ? "Stop voice dictation"
                    : "Start voice dictation"
              }
              title={
                transcribing
                  ? "Transcribing voice..."
                  : listening
                    ? "Click to stop and transcribe"
                    : "Voice dictation"
              }
              onClick={() => void toggleDictation()}
            >
              {transcribing ? (
                <Spinner className="size-3.5" />
              ) : listening ? (
                <MicOff className="size-3.5" />
              ) : (
                <Mic className="size-3.5" />
              )}
            </Button>
          </div>

          {busy && onStop ? (
            <Button
              type="button"
              size="icon"
              variant="secondary"
              className="size-7 cursor-pointer"
              onClick={onStop}
              aria-label="Stop response"
            >
              <Square className="size-3 fill-current" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              className="size-7 cursor-pointer"
              disabled={!canSend}
              aria-label="Send message"
            >
              {sending || busy ? <Spinner className="size-4" /> : <ArrowUp className="size-4" />}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
