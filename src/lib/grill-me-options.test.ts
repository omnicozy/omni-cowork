import { describe, expect, it } from "vitest";
import { parseGrillMeOptions } from "./grill-me-options.ts";

describe("parseGrillMeOptions", () => {
  it("extracts numbered options and marks (Recommended)", () => {
    const content = [
      "Before we draft the offer, let's align on the discount structure:",
      "",
      "1. (Recommended) Tiered 15–25% bundle discount — protects margins while lifting order value",
      "2. Flat 20% sitewide discount — simpler to advertise",
      "3. Free bonus add-on instead of a price cut",
    ].join("\n");

    const parsed = parseGrillMeOptions(content);
    expect(parsed).toEqual([
      {
        id: "opt-1",
        label: "Tiered 15–25% bundle discount — protects margins while lifting order value",
        recommended: true,
      },
      {
        id: "opt-2",
        label: "Flat 20% sitewide discount — simpler to advertise",
        recommended: false,
      },
      {
        id: "opt-3",
        label: "Free bonus add-on instead of a price cut",
        recommended: false,
      },
    ]);
  });

  it("ignores regular numbered lists without a question or (Recommended)", () => {
    const content = [
      "Here are the 3 deliverables I created:",
      "1. Campaign Brief",
      "2. Ad Copy",
      "3. WhatsApp Broadcast",
    ].join("\n");

    expect(parseGrillMeOptions(content)).toEqual([]);
  });
});
