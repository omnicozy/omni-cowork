import { KNOWLEDGE_LIMITS } from "@/convex/lib/knowledge.ts";

export const ACCEPTED_DOCUMENT_EXTENSIONS =
  ".pdf,.docx,.xlsx,.csv,.md,.markdown,.txt,.json,.html,.htm,.xml,.yaml,.yml,.log";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

export type ParsedDocument = {
  title: string;
  body: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  truncated: boolean;
};

function cleanTitleFromFileName(name: string): string {
  return name.replace(/\.[^/.]+$/, "").slice(0, KNOWLEDGE_LIMITS.title) || name.slice(0, KNOWLEDGE_LIMITS.title);
}

function stripHtmlTags(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, noscript").forEach((el) => el.remove());
  return (doc.body?.textContent ?? "").replace(/\s+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];

  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
      .filter(Boolean);
    const pageText = strings.join(" ").replace(/\s+/g, " ").trim();
    if (pageText) {
      pages.push(`[Page ${i}]\n${pageText}`);
    }
    if (pages.join("\n\n").length >= KNOWLEDGE_LIMITS.body) break;
  }

  return pages.join("\n\n");
}

async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ arrayBuffer: buffer });
  return result.value.trim();
}

function formatCsvCell(value: unknown): string {
  if (value == null) return "";
  const str = value instanceof Date ? value.toISOString() : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function extractSpreadsheetText(buffer: ArrayBuffer): Promise<string> {
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(buffer);
  const parts: string[] = [];
  for (const s of sheets) {
    const csvLines: string[] = [];
    for (const row of s.data) {
      if (row.every((cell) => cell == null || String(cell).trim() === "")) {
        continue;
      }
      csvLines.push(row.map(formatCsvCell).join(","));
    }
    const csv = csvLines.join("\n").trim();
    if (csv) {
      parts.push(`## Sheet: ${s.sheet}\n${csv}`);
    }
  }
  return parts.join("\n\n");
}

export async function parseDocumentFile(file: File): Promise<ParsedDocument> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${file.name} exceeds the 15 MB file size limit.`);
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  let rawText: string;

  if (ext === "pdf" || file.type === "application/pdf") {
    rawText = await extractPdfText(await file.arrayBuffer());
  } else if (
    ext === "docx" ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    rawText = await extractDocxText(await file.arrayBuffer());
  } else if (ext === "xls" || file.type === "application/vnd.ms-excel") {
    throw new Error("Legacy .xls files are not supported — please save as .xlsx or .csv first.");
  } else if (
    ext === "xlsx" ||
    file.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    rawText = await extractSpreadsheetText(await file.arrayBuffer());
  } else {
    const text = await file.text();
    if (text.includes("\u0000")) {
      throw new Error(`${file.name} is a binary format that cannot be indexed as text.`);
    }
    rawText = ext === "html" || ext === "htm" ? stripHtmlTags(text) : text;
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(`No readable text could be extracted from ${file.name}.`);
  }

  const truncated = trimmed.length > KNOWLEDGE_LIMITS.body;
  const body = truncated ? trimmed.slice(0, KNOWLEDGE_LIMITS.body) : trimmed;

  return {
    title: cleanTitleFromFileName(file.name),
    body,
    fileName: file.name,
    mimeType: file.type || (ext ? `application/${ext}` : "text/plain"),
    fileSize: file.size,
    truncated,
  };
}

export function formatFileSize(bytes?: number): string {
  if (typeof bytes !== "number" || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function parseAndUploadDocument(
  file: File,
  generateUploadUrl: () => Promise<string>,
) {
  const parsed = await parseDocumentFile(file);
  const uploadUrl = await generateUploadUrl();
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!res.ok) {
    throw new Error(`Upload failed for ${file.name}`);
  }
  const { storageId } = (await res.json()) as { storageId: string };
  return { ...parsed, storageId };
}
