import type { ToolDefinition } from "./gateway";

export const WEB_SEARCH_TOOL = "web_search";
export const WEB_READ_TOOL = "web_read";
export const WEB_TOOL_NAMES: readonly string[] = [WEB_SEARCH_TOOL, WEB_READ_TOOL];

const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
const MAX_BYTES = 400_000;
const MAX_TEXT_CHARS = 8000;
const MAX_RESULTS = 5;

export const WEB_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: WEB_SEARCH_TOOL,
      description: "Search the web. Returns up to 5 results with title, URL and snippet.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: WEB_READ_TOOL,
      description: "Read the text of a public https web page.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
        additionalProperties: false,
      },
    },
  },
];

const PRIVATE_HOST = /^(localhost|.*\.(local|internal|localdomain))$/i;

function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
  );
}

/** Allows only public https URLs. Blocks IP literals in private ranges and internal host names. */
export function parseSafeUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || PRIVATE_HOST.test(host)) return null;
  if (host.startsWith("[") || isPrivateIpv4(host)) return null;
  return url;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

export function htmlToText(html: string): string {
  const stripped = html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(stripped).replace(/\s+/g, " ").trim();
}

export type SearchResult = { title: string; url: string; snippet: string };

/** Parses DuckDuckGo's HTML results page. Result links are wrapped in a redirect with the target in `uddg`. */
export function parseSearchResults(html: string): SearchResult[] {
  const results: SearchResult[] = [];
  const link = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippets = [...html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)];
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = link.exec(html)) && results.length < MAX_RESULTS) {
    const href = decodeEntities(match[1]);
    const target = /[?&]uddg=([^&]+)/.exec(href)?.[1];
    const url = target ? decodeURIComponent(target) : href;
    if (parseSafeUrl(url)) {
      results.push({
        title: htmlToText(match[2]),
        url,
        snippet: snippets[index] ? htmlToText(snippets[index][1]) : "",
      });
    }
    index += 1;
  }
  return results;
}

/** Fetches with a timeout, re-validating every redirect target, and caps the bytes read. */
async function safeFetch(start: URL, headers: Record<string, string>): Promise<{ type: string; body: string }> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        headers,
        redirect: "manual",
        signal: controller.signal,
      });
      if (response.status >= 300 && response.status < 400) {
        const next = parseSafeUrl(new URL(response.headers.get("location") ?? "", url).toString());
        if (!next) throw new Error("Redirected to a blocked address");
        url = next;
        continue;
      }
      if (!response.ok) throw new Error(`The page responded with status ${response.status}`);
      const type = response.headers.get("content-type") ?? "";
      const raw = new Uint8Array(await response.arrayBuffer());
      return { type, body: new TextDecoder().decode(raw.slice(0, MAX_BYTES)) };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Too many redirects");
}

export function readStringArg(rawArguments: string, key: string): string {
  try {
    const parsed: unknown = JSON.parse(rawArguments || "{}");
    if (typeof parsed === "object" && parsed !== null && key in parsed) {
      const value = (parsed as Record<string, unknown>)[key];
      return typeof value === "string" ? value.trim() : "";
    }
  } catch {
    // Fall through to the empty result.
  }
  return "";
}

export async function searchWebStructured(query: string): Promise<SearchResult[]> {
  const q = query.trim().slice(0, 300);
  if (!q) return [];
  const page = await safeFetch(
    new URL(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`),
    { "User-Agent": "Mozilla/5.0 (compatible; GrowthAgents/1.0)" },
  );
  return parseSearchResults(page.body);
}

export async function readWebStructured(rawUrl: string): Promise<{
  ok: boolean;
  title?: string;
  url: string;
  text: string;
}> {
  const url = parseSafeUrl(rawUrl);
  if (!url) {
    return {
      ok: false,
      url: rawUrl,
      text: "Only public https:// URLs can be read in Reader View.",
    };
  }
  try {
    const page = await safeFetch(url, { "User-Agent": "Mozilla/5.0 (compatible; GrowthAgents/1.0)" });
    if (!/text\/|json|xml/i.test(page.type)) {
      return { ok: false, url: url.toString(), text: "This page is not readable text." };
    }
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(page.body);
    const title = titleMatch ? htmlToText(titleMatch[1]).slice(0, 120) : undefined;
    const text = /html/i.test(page.type) ? htmlToText(page.body) : page.body;
    return {
      ok: true,
      title: title || url.hostname,
      url: url.toString(),
      text: text.slice(0, MAX_TEXT_CHARS) || "The page has no readable text.",
    };
  } catch (error) {
    return {
      ok: false,
      url: url.toString(),
      text: `Could not load page: ${error instanceof Error ? error.message : "unknown error"}`,
    };
  }
}

async function runSearch(query: string): Promise<string> {
  if (!query) return "Provide a search query.";
  const results = await searchWebStructured(query);
  if (results.length === 0) return "No results found.";
  return results.map((r, i) => `${i + 1}. ${r.title}\n${r.url}\n${r.snippet}`).join("\n\n");
}

async function runRead(rawUrl: string): Promise<string> {
  const url = parseSafeUrl(rawUrl);
  if (!url) return "Only public https URLs can be read.";
  const res = await readWebStructured(url.toString());
  return res.text;
}

/** Runs one web tool call. Never throws: failures become text the model can explain. */
export async function runWebTool(name: string, rawArguments: string): Promise<string> {
  try {
    if (name === WEB_SEARCH_TOOL) return await runSearch(readStringArg(rawArguments, "query"));
    if (name === WEB_READ_TOOL) return await runRead(readStringArg(rawArguments, "url"));
    return "Unknown tool.";
  } catch (error) {
    return `The web request failed: ${error instanceof Error ? error.message : "unknown error"}`;
  }
}
