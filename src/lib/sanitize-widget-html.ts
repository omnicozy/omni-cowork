/**
 * Sanitize AI-generated widget HTML and CSS for safe rendering in
 * RotatorWidgetCard (Studio Live Preview and public /wa/:slug embeds).
 * Strips scripts, event handlers, javascript: URLs, and unsafe tags while
 * preserving SVG graphics, CSS @keyframes animations, and data-wa-action hooks.
 */

const BLOCKED_TAGS_RE =
  /<\s*(script|iframe|object|embed|link|meta|base|form|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>|<\s*(script|iframe|object|embed|link|meta|base|form|style)\b[^>]*\/?>/gi;

const EVENT_ATTR_RE = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

const JS_URL_RE =
  /(href|src|xlink:href|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi;

export function sanitizeWidgetHtml(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .replace(BLOCKED_TAGS_RE, "")
    .replace(EVENT_ATTR_RE, "")
    .replace(JS_URL_RE, '$1="#"')
    .trim();
}

export function sanitizeWidgetCss(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .replace(/<\s*\/?\s*style\b[^>]*>/gi, "")
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript):[^)]*\)/gi, "none")
    .trim();
}
