import { describe, expect, it } from "vitest";
import { cleanIntegrations, buildIntegrationsBlock } from "./integrations";
import { htmlToText, parseSafeUrl, parseSearchResults } from "./web_tools";

describe("integrations", () => {
  it("accepts only known, available, unique slugs", () => {
    expect(cleanIntegrations(["web", "web", "github", "growth-crm", "notion", "trello", "google-docs"])).toEqual([
      "web",
      "github",
      "growth-crm",
      "notion",
      "trello",
      "google-docs",
    ]);
    expect(() => cleanIntegrations(["figma"])).toThrow();
    expect(() => cleanIntegrations(["nope"])).toThrow();
  });

  it("only adds the prompt block when web is on", () => {
    expect(buildIntegrationsBlock([])).toBeNull();
    expect(buildIntegrationsBlock(["web"])).toContain("web_search");
  });
});

describe("web tools safety", () => {
  it("allows public https URLs only", () => {
    expect(parseSafeUrl("https://example.com/a")).not.toBeNull();
    for (const bad of [
      "http://example.com",
      "https://localhost/x",
      "https://127.0.0.1/",
      "https://10.0.0.5/",
      "https://192.168.1.1/",
      "https://169.254.169.254/latest",
      "https://[::1]/",
      "https://user:pw@example.com/",
      "https://intranet/",
      "file:///etc/passwd",
      "not a url",
    ]) {
      expect(parseSafeUrl(bad)).toBeNull();
    }
  });

  it("strips scripts and tags from pages", () => {
    expect(htmlToText("<p>Hi &amp; bye</p><script>evil()</script>")).toBe("Hi & bye");
  });

  it("parses search results and drops unsafe targets", () => {
    const html = `
      <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fpage&rut=x">Example <b>page</b></a>
      <a class="result__snippet" href="#">A snippet</a>
      <a class="result__a" href="//duckduckgo.com/l/?uddg=http%3A%2F%2Flocalhost%2F">Bad</a>
      <a class="result__snippet" href="#">Nope</a>`;
    expect(parseSearchResults(html)).toEqual([
      { title: "Example page", url: "https://example.com/page", snippet: "A snippet" },
    ]);
  });
});
