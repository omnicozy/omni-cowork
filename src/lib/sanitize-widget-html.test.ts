import { describe, expect, it } from "vitest";
import {
  sanitizeWidgetCss,
  sanitizeWidgetHtml,
} from "./sanitize-widget-html.ts";

describe("sanitizeWidgetHtml", () => {
  it("preserves safe SVG, animations, and data-wa-action attributes", () => {
    const input = `<button data-wa-action="open" class="wa-bot"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg></button>`;
    expect(sanitizeWidgetHtml(input)).toBe(input);
  });

  it("strips script tags, inline event handlers, and javascript URLs", () => {
    const input = `<div onclick="alert(1)"><script>steal()</script><a href="javascript:alert(2)" data-wa-action="chat">Chat</a></div>`;
    const out = sanitizeWidgetHtml(input);
    expect(out).not.toContain("<script");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("javascript:");
    expect(out).toContain('data-wa-action="chat"');
  });
});

describe("sanitizeWidgetCss", () => {
  it("preserves @keyframes animations and strips @import or expression", () => {
    const input = `@import url("https://evil.test/x.css"); @keyframes pulse { 0% { transform: scale(1); } 50% { transform: scale(1.1); } } .wa-bot { animation: pulse 2s infinite; width: expression(alert(1)); }`;
    const out = sanitizeWidgetCss(input);
    expect(out).toContain("@keyframes pulse");
    expect(out).toContain("animation: pulse 2s infinite;");
    expect(out).not.toContain("@import");
    expect(out).not.toContain("expression(");
  });
});
