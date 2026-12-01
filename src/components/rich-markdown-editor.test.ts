import { describe, expect, it } from "vitest";
import { htmlElementToMarkdown, markdownToSafeHtml } from "@/lib/rich-markdown.ts";

describe("rich markdown editor conversion", () => {
  it("converts headings, bold, italic, lists, and blockquotes cleanly and round-trips", () => {
    const sample = [
      "# Living Project Brief",
      "",
      "**Type:** Internal / Department",
      "",
      "## Goals & Metrics",
      "",
      "- Increase trial conversions by *25%*",
      "- Cut onboarding time",
      "",
      "> Align scope before execution",
    ].join("\n");

    const html = markdownToSafeHtml(sample);
    expect(html).toContain("<h1>Living Project Brief</h1>");
    expect(html).toContain("<strong>Type:</strong>");
    expect(html).toContain("<h2>Goals &amp; Metrics</h2>");
    expect(html).toContain("<em>25%</em>");
    expect(html).toContain("<ul><li>Increase trial conversions by <em>25%</em></li>");
    expect(html).toContain("<blockquote>Align scope before execution</blockquote>");

    const host = document.createElement("div");
    host.innerHTML = html;
    const roundTrip = htmlElementToMarkdown(host);
    expect(roundTrip).toContain("# Living Project Brief");
    expect(roundTrip).toContain("**Type:** Internal / Department");
    expect(roundTrip).toContain("## Goals & Metrics");
    expect(roundTrip).toContain("- Increase trial conversions by *25%*");
    expect(roundTrip).toContain("> Align scope before execution");
  });

  it("escapes unsafe HTML tags instead of rendering executable markup", () => {
    const malicious = `# Title\n\n<script>alert(1)</script> and <img src=x onerror=alert(1)>`;
    const html = markdownToSafeHtml(malicious);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
