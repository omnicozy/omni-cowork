import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MarkdownContent from "./markdown-content";

describe("MarkdownContent", () => {
  it("renders headings, bold text, bullet lists, and tables", () => {
    const md = [
      "### Summary",
      "",
      "Here is **important** info:",
      "",
      "- First item",
      "- Second item",
      "",
      "| Category | Details |",
      "|---|---|",
      "| **Price** | Rp7.2 million |",
    ].join("\n");

    const { container } = render(<MarkdownContent text={md} />);
    expect(screen.getByRole("heading", { name: "Summary" })).toBeInTheDocument();
    expect(screen.getByText("important").tagName).toBe("STRONG");
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("table")).toBeInTheDocument();
    expect(screen.getByText("Rp7.2 million")).toBeInTheDocument();
  });

  it("highlights @mentions cleanly", () => {
    render(<MarkdownContent text="Please check with @Researcher today." highlightNames={["Researcher"]} />);
    expect(screen.getByText("@Researcher")).toBeInTheDocument();
  });
});
