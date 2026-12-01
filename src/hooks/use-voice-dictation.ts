import { useEffect, useRef, useState, type RefObject } from "react";
import { useAction } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import {
  getSpeechRecognitionConstructor,
  type SpeechRecognitionLike,
} from "@/lib/chat-attachments.ts";

function openExtensionMicPermissionTab(): boolean {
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
}

async function blobToWavBlob(blob: Blob): Promise<Blob> {
  const arrayBuf = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf);
    const numChannels = 1;
    const sampleRate = decoded.sampleRate;
    const channelData = decoded.getChannelData(0);
    const numSamples = channelData.length;
    const wavBuffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(wavBuffer);
    const writeStr = (offset: number, s: string) => {
      for (let i = 0; i < s.length; i += 1) {
        view.setUint8(offset + i, s.charCodeAt(i));
      }
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * 2, true);
    view.setUint16(32, numChannels * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);
    for (let i = 0; i < numSamples; i += 1) {
      const s = Math.max(-1, Math.min(1, channelData[i] ?? 0));
      view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([wavBuffer], { type: "audio/wav" });
  } finally {
    await ctx.close().catch(() => {});
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read recorded audio."));
    reader.readAsDataURL(blob);
  });
}

type UseVoiceDictationOptions = {
  text: string;
  setText: (next: string) => void;
  maxLength: number;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
};

/**
 * Shared microphone dictation hook using MediaRecorder + AI transcription
 * with browser SpeechRecognition fallback.
 */
export function useVoiceDictation({
  text,
  setText,
  maxLength,
  textareaRef,
}: UseVoiceDictationOptions) {
  const transcribeAudio = useAction(api.audio.transcribe);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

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

  const toggleDictation = async () => {
    if (transcribing) return;
    if (listening) {
      stopDictation();
      return;
    }

    // Prefer MediaRecorder + AI transcription (works reliably in Chrome and Side Panel).
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
        const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
        let recorder: MediaRecorder;
        try {
          recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }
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

        recorder.onerror = (ev) => {
          const recErr = (ev as unknown as { error?: DOMException }).error;
          const detail = recErr?.message || recErr?.name || ev.type || "";
          console.error("[mic] MediaRecorder.onerror:", recErr ?? ev);
          mediaRecorderRef.current = null;
          releaseMediaStream();
          setListening(false);
          toast.error(
            detail
              ? `Could not capture microphone audio (recorder: ${detail}).`
              : "Could not capture microphone audio (recorder error).",
          );
        };

        mediaRecorderRef.current = recorder;
        try {
          recorder.start(250);
        } catch (startErr) {
          console.warn("[mic] recorder.start(250) failed, retrying without timeslice:", startErr);
          recorder.start();
        }
        setListening(true);
        return;
      } catch (err) {
        console.error("[mic] getUserMedia/MediaRecorder init failed:", err);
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
        if (name === "NotReadableError" || name === "TrackStartError") {
          toast.error("Microphone is busy or blocked by system settings. Close other apps using the mic and try again.");
          return;
        }
        if (name === "SecurityError") {
          toast.error("Microphone access requires HTTPS or localhost.");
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
        console.error("[mic] SpeechRecognition.onerror:", event.error, event);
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
          toast.error("Speech service unreachable in this browser window. Open http://localhost:5173 in Chrome to use your microphone.");
        } else {
          toast.error(
            errCode
              ? `Could not capture microphone audio (speech: ${errCode}).`
              : "Could not capture microphone audio (speech error).",
          );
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
      recognitionRef.current = null;
    }
  };

  return { listening, transcribing, toggleDictation, stopDictation };
}
