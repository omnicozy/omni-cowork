import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  ArrowUp,
  Camera,
  FileText,
  ImagePlus,
  Mic,
  MicOff,
  Plus,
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
import {
  captureScreenToDataUrl,
  compressImageFileToDataUrl,
  getSpeechRecognitionConstructor,
  readTextReferenceFile,
  type SpeechRecognitionLike,
} from "@/lib/chat-attachments.ts";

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

  const transcribeAudio = useAction(api.audio.transcribe);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [referenceFile, setReferenceFile] = useState<{ name: string; content: string } | null>(null);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [sending, setSending] = useState(false);

  const imgInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const baseTextRef = useRef("");

  const releaseMediaStream = () => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors.
      }
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // Ignore cleanup errors.
      }
      releaseMediaStream();
    };
  }, []);

  const stopDictation = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        releaseMediaStream();
      }
      setListening(false);
      return;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors.
    }
    recognitionRef.current = null;
    releaseMediaStream();
    setListening(false);
  };

  const openExtensionMicPermissionTab = () => {
    const c = (
      globalThis as {
        chrome?: {
          runtime?: { id?: string; getURL?: (path: string) => string };
          tabs?: { create?: (opts: { url: string }) => Promise<unknown> };
        };
      }
    ).chrome;
    if (c?.runtime?.id && c.runtime.getURL && c.tabs?.create) {
      void c.tabs.create({ url: c.runtime.getURL("sidepanel.html?mic=1") });
      toast.message("Allow microphone access in the tab that just opened, then try dictation again.");
      return true;
    }
    return false;
  };

  const blobToWavBlob = async (blob: Blob): Promise<Blob> => {
    const arrayBuf = await blob.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const targetRate = 16000;
      const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
      const offline = new OfflineAudioContext(1, frameCount, targetRate);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      const samples = rendered.getChannelData(0);
      const wavBuffer = new ArrayBuffer(44 + samples.length * 2);
      const view = new DataView(wavBuffer);
      const writeStr = (offset: number, s: string) => {
        for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
      };
      writeStr(0, "RIFF");
      view.setUint32(4, 36 + samples.length * 2, true);
      writeStr(8, "WAVE");
      writeStr(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, targetRate, true);
      view.setUint32(28, targetRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, "data");
      view.setUint32(40, samples.length * 2, true);
      for (let i = 0; i < samples.length; i += 1) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      }
      return new Blob([wavBuffer], { type: "audio/wav" });
    } finally {
      await ctx.close().catch(() => {});
    }
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === "string" ? reader.result : "";
        const idx = result.indexOf(",");
        resolve(idx >= 0 ? result.slice(idx + 1) : result);
      };
      reader.onerror = () => reject(new Error("Could not read recorded audio."));
      reader.readAsDataURL(blob);
    });

  const toggleDictation = async () => {
    if (transcribing) return;
    if (listening) {
      stopDictation();
      return;
    }

    // Prefer MediaRecorder + AI transcription (works reliably in Chrome, Antigravity, and Side Panel).
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
        const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        audioChunksRef.current = [];
        baseTextRef.current = text.trimEnd();

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          const recordedType = recorder.mimeType || mimeType || "audio/webm";
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];
          mediaRecorderRef.current = null;
          releaseMediaStream();
          setListening(false);

          if (chunks.length === 0) {
            toast.error("No audio was captured — check your microphone input.");
            return;
          }
          const blob = new Blob(chunks, { type: recordedType });
          if (blob.size < 100) {
            toast.error("Audio clip was too short — please speak for a moment before stopping.");
            return;
          }

          setTranscribing(true);
          try {
            let finalBlob = blob;
            let finalMime = recordedType;
            try {
              finalBlob = await blobToWavBlob(blob);
              finalMime = "audio/wav";
            } catch {
              // Fall back to original recorded blob if AudioContext decoding fails.
            }
            const audioBase64 = await blobToBase64(finalBlob);
            const res = await Promise.race([
              transcribeAudio({ audioBase64, mimeType: finalMime }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error("Voice transcription timed out. Please try again.")), 20_000),
              ),
            ]);
            const spoken = res.text.trim();
            if (spoken) {
              const prefix = baseTextRef.current;
              const combined = prefix ? `${prefix} ${spoken}` : spoken;
              setText(combined.slice(0, maxLength));
              textareaRef?.current?.focus();
            }
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not transcribe microphone audio.");
          } finally {
            setTranscribing(false);
          }
        };

        recorder.onerror = () => {
          mediaRecorderRef.current = null;
          releaseMediaStream();
          setListening(false);
          toast.error("Could not capture microphone audio.");
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
        setListening(true);
        return;
      } catch (err) {
        releaseMediaStream();
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          if (!openExtensionMicPermissionTab()) {
            toast.error("Microphone permission was blocked. Please allow mic access in your browser.");
          }
          return;
        }
        if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          toast.error("No microphone found. Please connect or enable a microphone.");
          return;
        }
        // Fall through to browser SpeechRecognition if MediaRecorder failed to initialize.
      }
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
        const parts: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const res = event.results[i];
          const chunk = (res?.[0]?.transcript ?? "").trim();
          if (chunk) parts.push(chunk);
        }
        const spoken = parts.join(" ").replace(/\s+/g, " ").trim();
        const prefix = baseTextRef.current;
        const combined = prefix ? (spoken ? `${prefix} ${spoken}` : prefix) : spoken;
        setText(combined.slice(0, maxLength));
      };
      rec.onerror = (event) => {
        const errCode = event.error || "";
        if (errCode === "aborted" || errCode === "no-speech") {
          setListening(false);
          recognitionRef.current = null;
          return;
        }
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          if (!openExtensionMicPermissionTab()) {
            toast.error("Microphone access is blocked. Please allow microphone permission in your browser.");
          }
        } else if (errCode === "audio-capture") {
          toast.error("No working microphone detected. Check your Windows or Chrome mic settings.");
        } else if (errCode === "network") {
          toast.error("Voice dictation could not reach the speech service. Check your connection.");
        } else {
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

  const hasContent = Boolean(text.trim() || imageDataUrl || referenceFile);
  const canSend = hasContent && !disabled && !busy && !sending;

  const submit = async () => {
    if (!canSend) return;
    if (listening) stopDictation();
    setSending(true);
    try {
      const ok = await onSend({
        text: text.trim(),
        imageDataUrl: imageDataUrl ?? undefined,
        referenceFile,
      });
      if (ok !== false) {
        setText("");
        setImageDataUrl(null);
        setReferenceFile(null);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-2">
      {(imageDataUrl || referenceFile || listening || transcribing) && (
        <div className="flex flex-wrap items-center gap-1.5">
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
          ref={textareaRef}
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
