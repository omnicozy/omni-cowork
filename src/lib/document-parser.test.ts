import { describe, expect, it, vi } from "vitest";
import { ACCEPTED_DOCUMENT_EXTENSIONS, parseDocumentFile } from "./document-parser";

vi.mock("read-excel-file/browser", () => ({
  default: vi.fn(async () => [
    {
      sheet: "Summary",
      data: [
        ["Name", "Notes", "Updated"],
        ["Alpha, Inc", 'Said "Hello"', new Date("2026-01-15T00:00:00.000Z")],
        [null, "", "   "],
      ],
    },
    {
      sheet: "EmptySheet",
      data: [[null, null]],
    },
  ]),
}));

describe("document-parser", () => {
  it("lists .xlsx and .csv but excludes legacy .xls from accepted extensions", () => {
    const exts = ACCEPTED_DOCUMENT_EXTENSIONS.split(",");
    expect(exts).toContain(".xlsx");
    expect(exts).toContain(".csv");
    expect(exts).not.toContain(".xls");
  });

  it("rejects legacy .xls files with a clear upgrade message", async () => {
    const file = new File(["legacy"], "old-report.xls", {
      type: "application/vnd.ms-excel",
    });

    await expect(parseDocumentFile(file)).rejects.toThrow(
      "Legacy .xls files are not supported — please save as .xlsx or .csv first.",
    );
  });

  it("parses plain CSV text files", async () => {
    const file = new File(["col1,col2\nval1,val2"], "q4_pipeline_data.csv", {
      type: "text/csv",
    });
    // Ensure .text() works even if the test DOM's File polyfill omits it.
    if (typeof file.text !== "function") {
      Object.defineProperty(file, "text", {
        value: async () => "col1,col2\nval1,val2",
      });
    }

    const parsed = await parseDocumentFile(file);
    expect(parsed.title).toBe("q4_pipeline_data");
    expect(parsed.body).toBe("col1,col2\nval1,val2");
  });

  it("extracts and CSV-escapes non-empty sheets from .xlsx files", async () => {
    const bytes = new Uint8Array([80, 75, 3, 4]);
    const file = new File([bytes], "metrics.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    if (typeof file.arrayBuffer !== "function") {
      Object.defineProperty(file, "arrayBuffer", {
        value: async () => bytes.buffer,
      });
    }

    const parsed = await parseDocumentFile(file);
    expect(parsed.body).toBe(
      '## Sheet: Summary\nName,Notes,Updated\n"Alpha, Inc","Said ""Hello""",2026-01-15T00:00:00.000Z',
    );
  });
});
