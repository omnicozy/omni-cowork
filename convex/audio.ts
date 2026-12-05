import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { extractResponseText, GATEWAY_URL, requireApiKey, resolveOpenAiKey } from "./lib/gateway";

const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const TRANSCRIPTION_URL = "https://api.openai.com/v1/audio/transcriptions";
const CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";
const MAX_AUDIO_BASE64_LEN = 8_000_000;
const FETCH_TIMEOUT_MS = 8_000;

async function requestGeminiTranscription(
  geminiKey: string,
  audioBase64: string,
  mimeType: string,
): Promise<{ ok: boolean; text?: string }> {
  const baseMime = (mimeType || "audio/wav").split(";")[0].trim() || "audio/wav";
  const prompt =
    "Transcribe the user's spoken audio verbatim into plain text. Preserve the original language (English, Indonesian, or mixed). Return ONLY the exact spoken words with no quotes, labels, timestamps, or extra commentary. If there is only silence or background noise, return an empty string.";

  // 1. Try fast Gemini models via Interactions API
  for (const model of ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-4-hydrogen"]) {
    try {
      const resp = await fetch(GEMINI_INTERACTIONS_URL, {
        method: "POST",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey,
          "Api-Revision": "2026-05-20",
        },
        body: JSON.stringify({
          model,
          input: [
            { type: "text", text: prompt },
            { type: "audio", data: audioBase64, mime_type: baseMime },
          ],
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          output_text?: string;
          outputs?: {
            type?: string;
            text?: string;
            content?: string | { type?: string; text?: string }[];
          }[];
        };
        const collected: string[] = [];
        if (typeof data.output_text === "string" && data.output_text.trim()) {
          collected.push(data.output_text);
        } else {
          for (const out of data.outputs ?? []) {
            if (typeof out.text === "string" && out.text.trim()) {
              collected.push(out.text);
            } else if (typeof out.content === "string" && out.content.trim()) {
              collected.push(out.content);
            } else if (Array.isArray(out.content)) {
              for (const part of out.content) {
                if (typeof part.text === "string" && part.text.trim()) {
                  collected.push(part.text);
                }
              }
            }
          }
        }
        const text = collected.join(" ").trim();
        if (!text) {
          console.warn(
            `Gemini Interactions (${model}) returned empty text. Bytes=${audioBase64.length}, Resp=${JSON.stringify(data).slice(0, 400)}`,
          );
        }
        return { ok: true, text };
      }
      const detail = await resp.text().catch(() => "");
      console.error(`Gemini Interactions (${model}) audio failed:`, resp.status, detail.slice(0, 300));
    } catch (err) {
      console.error(`Gemini Interactions (${model}) audio error:`, err);
    }
  }

  // 2. Fallback to Gemini generateContent
  for (const model of ["gemini-3.5-flash-lite", "gemini-3.8-flash"]) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const resp = await fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: baseMime, data: audioBase64 } },
              ],
            },
          ],
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text =
          data.candidates?.[0]?.content?.parts
            ?.map((p) => p.text ?? "")
            .join("") ?? "";
        return { ok: true, text: text.trim() };
      }
      const detail = await resp.text().catch(() => "");
      console.error(`Gemini generateContent (${model}) audio failed:`, resp.status, detail.slice(0, 300));
    } catch (err) {
      console.error(`Gemini generateContent (${model}) audio error:`, err);
    }
  }

  return { ok: false };
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes("mp4") || lower.includes("m4a")) return "mp4";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("wav")) return "wav";
  return "webm";
}

async function requestTranscription(
  apiKey: string,
  bytes: Uint8Array,
  mimeType: string,
  model: string,
): Promise<{ ok: boolean; text?: string; status: number }> {
  const baseMime = (mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const ext = extensionForMime(baseMime);
  const form = new FormData();
  const safeBytes = new Uint8Array(bytes);
  form.append("file", new Blob([safeBytes], { type: baseMime }), `dictation.${ext}`);
  form.append("model", model);

  const response = await fetch(TRANSCRIPTION_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(`Audio transcription (${model}) failed:`, response.status, detail.slice(0, 300));
    return { ok: false, status: response.status };
  }
  const data = (await response.json()) as { text?: string };
  return { ok: true, status: response.status, text: (data.text ?? "").trim() };
}

async function requestResponsesAudioTranscription(
  apiKey: string,
  audioBase64: string,
  format: "wav" | "mp3",
): Promise<{ ok: boolean; text?: string }> {
  const response = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-6-luna",
      instructions:
        "Transcribe the user's spoken audio verbatim into plain text. Return ONLY the exact transcription with no quotes, labels, or commentary.",
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: "Transcribe this audio." },
            { type: "input_audio", input_audio: { data: audioBase64, format } },
          ],
        },
      ],
      reasoning: { effort: "none" },
      max_output_tokens: 1000,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("Responses audio transcription failed:", response.status, detail.slice(0, 300));
    return { ok: false };
  }
  const data = (await response.json()) as Parameters<typeof extractResponseText>[0];
  return { ok: true, text: extractResponseText(data).trim() };
}

async function requestChatAudioTranscription(
  apiKey: string,
  audioBase64: string,
  format: "wav" | "mp3",
  model: string,
): Promise<{ ok: boolean; text?: string }> {
  const response = await fetch(CHAT_COMPLETIONS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content:
            "Transcribe the user's spoken audio verbatim into plain text. Return ONLY the exact transcription.",
        },
        {
          role: "user",
          content: [{ type: "input_audio", input_audio: { data: audioBase64, format } }],
        },
      ],
      max_tokens: 1000,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(`Chat audio transcription (${model}) failed:`, response.status, detail.slice(0, 300));
    return { ok: false };
  }
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return { ok: true, text: (data.choices?.[0]?.message?.content ?? "").trim() };
}

/** Transcribes short voice dictation clips using OpenAI's audio transcription API. */
export const transcribe = action({
  args: {
    audioBase64: v.string(),
    mimeType: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new ConvexError({ code: "UNAUTHORIZED", message: "Sign in to use voice dictation" });
    }
    const cleanB64 = args.audioBase64.trim();
    if (!cleanB64 || cleanB64.length > MAX_AUDIO_BASE64_LEN) {
      throw new ConvexError({
        code: "INVALID_ARGUMENT",
        message: "Audio clip is empty or too long.",
      });
    }

    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
      const gemRes = await requestGeminiTranscription(geminiKey, cleanB64, args.mimeType);
      if (gemRes.ok) {
        return { text: gemRes.text ?? "" };
      }
      throw new ConvexError({
        code: "EXTERNAL_SERVICE_ERROR",
        message: "Gemini speech service is busy right now — please try again in a moment.",
      });
    }

    const apiKey = requireApiKey(await resolveOpenAiKey(ctx));
    const bytes = decodeBase64ToBytes(cleanB64);

    for (const model of ["gpt-4o-mini-transcribe", "whisper-1", "gpt-4o-transcribe"]) {
      const res = await requestTranscription(apiKey, bytes, args.mimeType, model);
      if (res.ok) return { text: res.text ?? "" };
    }

    const audioFormat: "wav" | "mp3" = args.mimeType.toLowerCase().includes("mp3") ? "mp3" : "wav";
    if (args.mimeType.toLowerCase().includes("wav") || args.mimeType.toLowerCase().includes("mp3")) {
      const respRes = await requestResponsesAudioTranscription(apiKey, cleanB64, audioFormat);
      if (respRes.ok) return { text: respRes.text ?? "" };

      for (const chatModel of ["gpt-4o-audio-preview", "gpt-4o-mini-audio-preview"]) {
        const chatRes = await requestChatAudioTranscription(apiKey, cleanB64, audioFormat, chatModel);
        if (chatRes.ok) return { text: chatRes.text ?? "" };
      }
    }

    throw new ConvexError({
      code: "EXTERNAL_SERVICE_ERROR",
      message: "Could not transcribe microphone audio.",
    });
  },
});
