const MAX_IMAGE_DIM = 1400;
const MAX_DATA_URL_LEN = 550_000;
const MAX_REFERENCE_CHARS = 40_000;

export type SpeechRecognitionAlternativeLike = {
  transcript: string;
};

export type SpeechRecognitionResultLike = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
};

export type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
};

export type SpeechRecognitionErrorEventLike = {
  error: string;
};

export type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function compressCanvasToDataUrl(canvas: HTMLCanvasElement): string {
  let dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  if (dataUrl.length > MAX_DATA_URL_LEN) {
    dataUrl = canvas.toDataURL("image/jpeg", 0.65);
  }
  if (dataUrl.length > MAX_DATA_URL_LEN) {
    throw new Error("Screenshot is too large even after compression. Try cropping smaller.");
  }
  return dataUrl;
}

function drawScaledToDataUrl(source: CanvasImageSource, srcWidth: number, srcHeight: number): string {
  const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(srcWidth || 1, srcHeight || 1));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas image compression is unavailable.");
  ctx.drawImage(source, 0, 0, width, height);
  return compressCanvasToDataUrl(canvas);
}

export async function compressImageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image or screenshot.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not load image"));
      el.src = objectUrl;
    });
    return drawScaledToDataUrl(img, img.width, img.height);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function captureScreenToDataUrl(): Promise<string> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("Screen capture is not supported in this browser. Try pasting a screenshot (Ctrl+V) instead.");
  }
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
  });
  try {
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise<void>((resolve) => {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        resolve();
        return;
      }
      video.onloadeddata = () => resolve();
    });
    return drawScaledToDataUrl(video, video.videoWidth || 1280, video.videoHeight || 720);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

export async function readTextReferenceFile(
  file: File,
): Promise<{ name: string; content: string }> {
  const raw = await file.text();
  const content = raw.trim().slice(0, MAX_REFERENCE_CHARS);
  if (!content) {
    throw new Error("That file is empty.");
  }
  return {
    name: file.name.slice(0, 120) || "reference.txt",
    content,
  };
}
