import { describe, expect, it } from "vitest";
import {
  parseBrowserActions,
  resolveLastUsedAgentName,
  summarizeForMemory,
} from "./browser-actions";

describe("parseBrowserActions", () => {
  it("extracts a valid browser-actions proposal and strips it from display text", () => {
    const raw = [
      "I prepared the email draft for you below.",
      "",
      "```browser-actions",
      JSON.stringify({
        summary: "Fill Subject and Body",
        actions: [
          { type: "fill", fieldId: "f1", label: "Subject", value: "Q4 Proposal" },
          { type: "fill", fieldId: "f2", label: "Message Body", value: "Hi team, attached is the deck." },
        ],
      }),
      "```",
    ].join("\n");

    const result = parseBrowserActions(raw);
    expect(result.displayContent).toBe("I prepared the email draft for you below.");
    expect(result.proposal).toEqual({
      summary: "Fill Subject and Body",
      done: true,
      hasCritical: false,
      actions: [
        { type: "fill", fieldId: "f1", label: "Subject", value: "Q4 Proposal", critical: false },
        { type: "fill", fieldId: "f2", label: "Message Body", value: "Hi team, attached is the deck.", critical: false },
      ],
    });
  });

  it("parses click, scroll, and multi-step done=false actions and flags critical buttons automatically", () => {
    const safeRaw = [
      "Opening reports.",
      "```browser-actions",
      JSON.stringify({
        summary: "Open Reports and scroll",
        done: false,
        actions: [
          { type: "click", targetId: "e2", label: "Reports" },
          { type: "scroll", direction: "down" },
        ],
      }),
      "```",
    ].join("\n");
    const safeParsed = parseBrowserActions(safeRaw);
    expect(safeParsed.proposal?.done).toBe(false);
    expect(safeParsed.proposal?.hasCritical).toBe(false);
    expect(safeParsed.proposal?.actions).toHaveLength(2);

    const criticalRaw = [
      "Ready to pay.",
      "```browser-actions",
      JSON.stringify({
        summary: "Click Pay Now",
        actions: [{ type: "click", targetId: "e5", label: "Pay Now" }],
      }),
      "```",
    ].join("\n");
    const criticalParsed = parseBrowserActions(criticalRaw);
    expect(criticalParsed.proposal?.hasCritical).toBe(true);
    expect(criticalParsed.proposal?.actions[0].critical).toBe(true);

    const dragRaw = [
      "Moving the card to Won.",
      "```browser-actions",
      JSON.stringify({
        summary: "Drag Test Data - Nico to Won",
        actions: [{ type: "drag", sourceId: "e12", targetId: "e18", label: "Drag Test Data - Nico to Won" }],
      }),
      "```",
    ].join("\n");
    const dragParsed = parseBrowserActions(dragRaw);
    expect(dragParsed.proposal?.actions[0]).toEqual({
      type: "drag",
      sourceId: "e12",
      targetId: "e18",
      label: "Drag Test Data - Nico to Won",
      critical: false,
    });

    const drawRaw = [
      "Drawing on the canvas.",
      "```browser-actions",
      JSON.stringify({
        summary: "Select Brush and draw",
        actions: [
          { type: "click_at", x: 26, y: 80, label: "Brush tool" },
          {
            type: "draw",
            strokes: [[{ x: 30, y: 40 }, { x: 50, y: 40 }]],
            label: "Draw line",
          },
        ],
      }),
      "```",
    ].join("\n");
    const drawParsed = parseBrowserActions(drawRaw);
    expect(drawParsed.proposal?.actions).toEqual([
      { type: "click_at", x: 26, y: 80, label: "Brush tool", critical: false },
      {
        type: "draw",
        strokes: [[{ x: 30, y: 40 }, { x: 50, y: 40 }]],
        label: "Draw line",
        critical: false,
      },
    ]);

    const docsRaw = [
      "Typing into Google Docs.",
      "```browser-actions",
      JSON.stringify({
        summary: "Open Find & Replace and type name",
        actions: [
          { type: "press_key", key: "h", ctrl: true, label: "Find & Replace" },
          { type: "type_text", text: "Bapak Thomas Watanasen", x: 35, y: 42, label: "Type customer" },
        ],
      }),
      "```",
    ].join("\n");
    const docsParsed = parseBrowserActions(docsRaw);
    expect(docsParsed.proposal?.actions).toEqual([
      {
        type: "press_key",
        key: "h",
        ctrl: true,
        shift: false,
        alt: false,
        meta: false,
        label: "Find & Replace",
        critical: false,
      },
      {
        type: "type_text",
        text: "Bapak Thomas Watanasen",
        x: 35,
        y: 42,
        label: "Type customer",
        critical: false,
      },
    ]);

    const phase1Raw = [
      "Using advanced pointer and clipboard controls.",
      "```browser-actions",
      JSON.stringify({
        summary: "Hover, double-click, right-click, and paste",
        actions: [
          { type: "hover", targetId: "e1", label: "Menu" },
          { type: "double_click", x: 40, y: 50, label: "Cell" },
          { type: "right_click", targetId: "e2", label: "Row" },
          { type: "clipboard", operation: "paste", text: "Hello", label: "Paste Hello" },
        ],
      }),
      "```",
    ].join("\n");
    const phase1Parsed = parseBrowserActions(phase1Raw);
    expect(phase1Parsed.proposal?.actions).toHaveLength(4);
    expect(phase1Parsed.proposal?.actions[0].type).toBe("hover");
    expect(phase1Parsed.proposal?.actions[1].type).toBe("double_click");
    expect(phase1Parsed.proposal?.actions[2].type).toBe("right_click");
    expect(phase1Parsed.proposal?.actions[3].type).toBe("clipboard");
  });

  it("ignores malformed JSON and strips sensitive field targets", () => {
    const malformed = "Hello ```browser-actions\n{not-json\n```";
    expect(parseBrowserActions(malformed)).toEqual({ displayContent: malformed, proposal: null });

    const withSensitive = [
      "Ready.",
      "```browser-actions",
      JSON.stringify({
        summary: "Test",
        actions: [
          { type: "fill", fieldId: "f1", label: "Password", value: "secret123" },
          { type: "fill", fieldId: "f2", label: "Note", value: "Safe value" },
        ],
      }),
      "```",
    ].join("\n");
    const parsed = parseBrowserActions(withSensitive);
    expect(parsed.proposal?.actions).toEqual([
      { type: "fill", fieldId: "f2", label: "Note", value: "Safe value", critical: false },
    ]);
  });
});

describe("summarizeForMemory", () => {
  it("normalizes whitespace and caps long text at 280 chars", () => {
    expect(summarizeForMemory("  Hello\n\n  world  ")).toBe("Hello world");
    const longText = "a ".repeat(200);
    const summarized = summarizeForMemory(longText);
    expect(summarized.length).toBeLessThanOrEqual(280);
    expect(summarized.endsWith("...")).toBe(true);
  });
});

describe("resolveLastUsedAgentName", () => {
  const participants = [
    { _id: "a1", name: "Researcher", enabled: true },
    { _id: "a2", name: "AIFOS", enabled: true },
    { _id: "a3", name: "DisabledBot", enabled: false },
  ];

  it("picks the most recent agent reply in the conversation", () => {
    const name = resolveLastUsedAgentName(
      [
        { senderType: "user", senderName: "Nico" },
        { senderType: "agent", senderName: "AIFOS" },
        { senderType: "user", senderName: "Nico" },
      ],
      participants,
    );
    expect(name).toBe("AIFOS");
  });

  it("uses the latest @mention if no agent has replied yet, and falls back to first enabled", () => {
    expect(
      resolveLastUsedAgentName(
        [{ senderType: "user", senderName: "Nico", mentionedAgentIds: ["a2"] }],
        participants,
      ),
    ).toBe("AIFOS");

    expect(resolveLastUsedAgentName([], participants)).toBe("Researcher");
  });
});
