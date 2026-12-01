import { describe, expect, it } from "vitest";
import { buildPageContextBlock, cleanPageContext } from "./page_context";

describe("page_context", () => {
  it("sanitizes page context and rejects non-image screenshot URLs", () => {
    const cleaned = cleanPageContext({
      url: "  https://example.com/pricing  ",
      title: "  Acme Pricing  ",
      selection: "  Pro plan is $29/mo  ",
      text: "Full page body text",
      screenshotDataUrl: "javascript:alert(1)",
    });
    expect(cleaned).toEqual({
      url: "https://example.com/pricing",
      title: "Acme Pricing",
      selection: "Pro plan is $29/mo",
      text: "Full page body text",
      screenshotDataUrl: undefined,
      fields: undefined,
    });
  });

  it("keeps valid image data URLs and builds a clean system prompt block", () => {
    const cleaned = cleanPageContext({
      url: "https://example.com",
      title: "Example",
      selection: "Highlighted snippet",
      text: "Page body",
      screenshotDataUrl: "data:image/jpeg;base64,/9j/4AAQ",
    });
    expect(cleaned?.screenshotDataUrl).toBe("data:image/jpeg;base64,/9j/4AAQ");
    const block = buildPageContextBlock(cleaned);
    expect(block).toContain("## Active Browser Tab");
    expect(block).toContain("Title: Example");
    expect(block).toContain("URL: https://example.com");
    expect(block).toContain("Highlighted snippet");
    expect(block).toContain("Visual snapshot:");
  });

  it("strips sensitive password/card/token fields while keeping safe editable fields", () => {
    const cleaned = cleanPageContext({
      url: "https://mail.example.com",
      title: "Compose",
      fields: [
        { id: "f1", label: "Subject", kind: "input", placeholder: "Email subject" },
        { id: "f2", label: "Password", kind: "input", placeholder: "Enter password" },
        { id: "f3", label: "Card", kind: "input", placeholder: "Credit card number" },
        { id: "f4", label: "API Secret", kind: "input" },
        { id: "f5", label: "Message Body", kind: "textarea" },
      ],
    });
    expect(cleaned?.fields).toEqual([
      { id: "f1", label: "Subject", kind: "input", placeholder: "Email subject" },
      { id: "f5", label: "Message Body", kind: "textarea", placeholder: undefined },
    ]);
    const block = buildPageContextBlock(cleaned);
    expect(block).toContain("### Editable Fields on Page");
    expect(block).toContain("[f1] Subject (input");
    expect(block).toContain("browser-actions");
    expect(block).not.toContain("Password");
    expect(block).not.toContain("Credit card");
  });
});
