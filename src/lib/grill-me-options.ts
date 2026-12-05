export type GrillMeOption = {
  id: string;
  label: string;
  recommended: boolean;
};

const OPTION_LINE_RE = /^\s*(?:(\d+)[.)]|([A-Da-d])[.)])\s+(.+)$/;

/**
 * Extracts trailing 2–5 multiple-choice options from an agent's `/grill-me` facilitation message.
 * Requires either a `(Recommended)` marker or a question mark in the prompt text.
 */
export function parseGrillMeOptions(content: string): GrillMeOption[] {
  if (!content.trim()) return [];
  const lines = content.trimEnd().split(/\r?\n/);

  // Collect contiguous option lines from the bottom (allowing blank lines between options).
  const collected: Array<{ raw: string }> = [];
  let nonOptionStartIdx = lines.length - 1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    if (!line.trim()) {
      if (collected.length > 0) continue;
      nonOptionStartIdx = i - 1;
      continue;
    }
    const match = OPTION_LINE_RE.exec(line);
    if (match) {
      collected.unshift({ raw: match[3]!.trim() });
      nonOptionStartIdx = i - 1;
    } else {
      break;
    }
  }

  if (collected.length < 2 || collected.length > 5) return [];

  const hasRecommended = collected.some((o) => /\(recommended\)/i.test(o.raw));
  const preamble = lines.slice(0, nonOptionStartIdx + 1).join("\n");
  if (!hasRecommended && !preamble.includes("?")) return [];

  return collected.map((item, idx) => {
    const recommended = /\(recommended\)/i.test(item.raw);
    const cleaned = item.raw
      .replace(/^\*\*|\*\*$/g, "")
      .replace(/\(recommended\)\s*/i, "")
      .replace(/^\*\*|\*\*$/g, "")
      .trim();
    return {
      id: `opt-${idx + 1}`,
      label: cleaned,
      recommended,
    };
  });
}
