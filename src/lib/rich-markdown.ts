function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInlineMarkdown(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^_])_([^_\n]+)_(?!_)/g, "$1<em>$2</em>");
}

/** Converts Markdown to XSS-safe semantic HTML for the rich text canvas editor. */
export function markdownToSafeHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      out.push("</ul>");
      inUl = false;
    }
    if (inOl) {
      out.push("</ol>");
      inOl = false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeLists();
      continue;
    }
    if (/^---+$/.test(trimmed)) {
      closeLists();
      out.push("<hr>");
      continue;
    }
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      closeLists();
      const level = headingMatch[1].length;
      out.push(`<h${level}>${formatInlineMarkdown(headingMatch[2])}</h${level}>`);
      continue;
    }
    const quoteMatch = /^>\s?(.*)$/.exec(trimmed);
    if (quoteMatch) {
      closeLists();
      out.push(`<blockquote>${formatInlineMarkdown(quoteMatch[1])}</blockquote>`);
      continue;
    }
    const ulMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (ulMatch) {
      if (inOl) {
        out.push("</ol>");
        inOl = false;
      }
      if (!inUl) {
        out.push("<ul>");
        inUl = true;
      }
      out.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (olMatch) {
      if (inUl) {
        out.push("</ul>");
        inUl = false;
      }
      if (!inOl) {
        out.push("<ol>");
        inOl = true;
      }
      out.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }
    closeLists();
    out.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
  }
  closeLists();
  return out.join("") || "<p><br></p>";
}

function inlineNodeToMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? "").replace(/\u00a0/g, " ");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === "br") return "\n";
  const inner = Array.from(el.childNodes).map(inlineNodeToMarkdown).join("");
  if (tag === "strong" || tag === "b") return inner.trim() ? `**${inner}**` : "";
  if (tag === "em" || tag === "i") return inner.trim() ? `*${inner}*` : "";
  if (tag === "code") return inner ? `\`${inner}\`` : "";
  return inner;
}

/** Converts rich text DOM back into clean Markdown. */
export function htmlElementToMarkdown(root: HTMLElement): string {
  const blocks: string[] = [];

  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const t = (child.textContent ?? "").trim();
      if (t) blocks.push(t);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4") {
      const level = Number(tag[1]);
      const text = inlineNodeToMarkdown(el).trim();
      if (text) blocks.push(`${"#".repeat(level)} ${text}`);
      continue;
    }
    if (tag === "blockquote") {
      const text = inlineNodeToMarkdown(el).trim();
      if (text) blocks.push(`> ${text.replace(/\n+/g, "\n> ")}`);
      continue;
    }
    if (tag === "hr") {
      blocks.push("---");
      continue;
    }
    if (tag === "ul") {
      const items = Array.from(el.children)
        .map((li) => `- ${inlineNodeToMarkdown(li).trim()}`)
        .filter((line) => line !== "-");
      if (items.length > 0) blocks.push(items.join("\n"));
      continue;
    }
    if (tag === "ol") {
      const items = Array.from(el.children)
        .map((li, i) => `${i + 1}. ${inlineNodeToMarkdown(li).trim()}`)
        .filter((line) => !/^\d+\.$/.test(line));
      if (items.length > 0) blocks.push(items.join("\n"));
      continue;
    }
    const text = inlineNodeToMarkdown(el).trim();
    if (text) blocks.push(text);
  }

  return blocks.join("\n\n");
}
