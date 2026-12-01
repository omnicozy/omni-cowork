import { SKILL_LIMITS } from "@/convex/lib/skills.ts";

export type SkillDraft = {
  name: string;
  description: string;
  instructions: string;
  appUrl?: string;
};

export const GOOGLE_DOCS_SALES_QUOTE_STARTER: SkillDraft = {
  name: "Google Docs Sales Quote",
  appUrl: "docs.google.com",
  description: "Fill or update a Sales Quote template in Google Docs using customer details.",
  instructions: [
    "When asked to prepare a sales quote or invoice on an open Google Docs template:",
    "1. Check if the document is a shared template. If the user asks for a new quote (not editing the master), open File -> Make a copy first.",
    "2. Use `press_key` with `Ctrl+H` (Find & Replace) to cleanly replace template placeholders like `CUSTOMER NAME`, `123 CUSTOMER STREET`, `Item 1`, or `QUOTE #0135`.",
    "3. Use `type_text` to enter the exact replacement text, `Tab` to move to Replace, and `Enter` to apply.",
    "4. If Find & Replace is not needed, use `click_at` + `type_text` directly on the target line.",
    "5. Always inspect the updated screenshot after editing to confirm all customer details, quantities, and totals look clean.",
  ].join("\n"),
};

export const MAX_SKILL_FILE_BYTES = 100_000;

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

function readField(block: string, key: string): string {
  const match = block.match(new RegExp(`^${key}:\\s*(.+)$`, "im"));
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : "";
}

function nameFromFile(fileName: string): string {
  return fileName
    .replace(/\.(md|markdown|txt)$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
}

/** Turns a markdown skill file into a draft. Reads name/description from a header block when present. */
export function parseSkillFile(fileName: string, text: string): SkillDraft {
  const header = text.match(FRONTMATTER);
  const meta = header ? header[1] : "";
  const body = (header ? text.slice(header[0].length) : text).trim();
  const lines = body.split(/\r?\n/);
  const heading = lines.find((l) => /^#\s+/.test(l))?.replace(/^#\s+/, "").trim();
  const firstParagraph = lines.find((l) => l.trim() && !l.startsWith("#"))?.trim() ?? "";
  const appUrl = (readField(meta, "appUrl") || readField(meta, "app_url")).slice(0, SKILL_LIMITS.appUrl);
  return {
    name: (readField(meta, "name") || heading || nameFromFile(fileName)).slice(0, SKILL_LIMITS.name),
    description: (readField(meta, "description") || firstParagraph).slice(0, SKILL_LIMITS.description),
    instructions: body,
    ...(appUrl ? { appUrl } : {}),
  };
}
