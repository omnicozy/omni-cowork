export type DiffSegment = {
  kind: "unchanged" | "removed" | "added";
  text: string;
};

/**
 * Computes a clean line-level diff between `oldText` and `newText` for the
 * Google Docs–style inline approval preview.
 */
export function computeLineDiff(oldText: string, newText: string): DiffSegment[] {
  const oldLines = oldText.split("\n");
  const newLines = newText.split("\n");

  if (oldText === newText) {
    return oldLines.map((text) => ({ kind: "unchanged", text }));
  }
  if (!oldText.trim()) {
    return newLines.map((text) => ({ kind: "added", text }));
  }
  if (!newText.trim()) {
    return oldLines.map((text) => ({ kind: "removed", text }));
  }

  // Trim shared prefix & suffix first so large documents with small edits stay fast.
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);

  const result: DiffSegment[] = [];
  for (let i = 0; i < prefix; i += 1) {
    result.push({ kind: "unchanged", text: oldLines[i] });
  }

  if (midOld.length * midNew.length > 40_000) {
    for (const line of midOld) result.push({ kind: "removed", text: line });
    for (const line of midNew) result.push({ kind: "added", text: line });
  } else {
    const m = midOld.length;
    const n = midNew.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        dp[i][j] =
          midOld[i] === midNew[j]
            ? dp[i + 1][j + 1] + 1
            : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        result.push({ kind: "unchanged", text: midOld[i] });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        result.push({ kind: "removed", text: midOld[i] });
        i += 1;
      } else {
        result.push({ kind: "added", text: midNew[j] });
        j += 1;
      }
    }
    while (i < m) {
      result.push({ kind: "removed", text: midOld[i] });
      i += 1;
    }
    while (j < n) {
      result.push({ kind: "added", text: midNew[j] });
      j += 1;
    }
  }

  for (let i = oldLines.length - suffix; i < oldLines.length; i += 1) {
    result.push({ kind: "unchanged", text: oldLines[i] });
  }

  return result;
}

/** Parses a standalone Markdown image line `![alt](src)` so previews show the actual image. */
export function parseImageMarkdownLine(line: string): { alt: string; src: string } | null {
  const match = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line.trim());
  if (!match) return null;
  return { alt: match[1] ?? "", src: match[2] ?? "" };
}
