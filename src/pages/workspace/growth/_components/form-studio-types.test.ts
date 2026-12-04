import { describe, expect, it } from "vitest";
import { applyPatchToDraft, createStarterDraft } from "./form-studio-types.ts";

describe("applyPatchToDraft", () => {
  it("preserves existing calculator & contact fields and slug when AI uses addFields", () => {
    const starter = createStarterDraft("quote_calculator", undefined);
    const updated = applyPatchToDraft(starter, {
      title: "Custom Kitchen Estimator",
      submitButtonText: "Get My Estimate",
      design: { surfaceTone: "warm" },
      addFields: [
        {
          id: "city",
          label: "City",
          type: "text",
          required: true,
          mapTo: "notes",
        },
      ],
    });

    expect(updated.title).toBe("Custom Kitchen Estimator");
    expect(updated.submitButtonText).toBe("Get My Estimate");
    expect(updated.design.surfaceTone).toBe("warm");
    expect(updated.slug).toBe(starter.slug);
    expect(updated.fields.map((f) => f.id)).toEqual([
      "package_tier",
      "area_sqm",
      "city",
      "full_name",
      "phone",
    ]);
  });

  it("removes fields when removeFieldIds is provided", () => {
    const starter = createStarterDraft("quote_calculator", undefined);
    const updated = applyPatchToDraft(starter, {
      removeFieldIds: ["area_sqm"],
    });
    expect(updated.fields.some((f) => f.id === "area_sqm")).toBe(false);
    expect(updated.fields.length).toBe(3);
  });
});
