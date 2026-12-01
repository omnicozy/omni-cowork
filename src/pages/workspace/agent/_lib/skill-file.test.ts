import { describe, expect, it } from "vitest";
import { parseSkillFile } from "./skill-file";

describe("parseSkillFile", () => {
  it("reads name and description from a header block", () => {
    const d = parseSkillFile("x.md", "---\nname: SEO audit\ndescription: \"Audit a page\"\n---\n# Title\nBody");
    expect(d.name).toBe("SEO audit");
    expect(d.description).toBe("Audit a page");
    expect(d.instructions).toBe("# Title\nBody");
  });

  it("falls back to the heading, then the file name, and first paragraph", () => {
    expect(parseSkillFile("a.md", "# Cold email\nWrite short emails.\nMore").name).toBe("Cold email");
    const d = parseSkillFile("cold-email_helper.md", "Write short emails.");
    expect(d.name).toBe("cold email helper");
    expect(d.description).toBe("Write short emails.");
  });
});
