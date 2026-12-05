import { beforeEach, describe, expect, it } from "vitest";
import {
  collectWorkspaceUiSnapshot,
  UI_SNAPSHOT_MAX_CHARS,
  UI_SNAPSHOT_MAX_ELEMENTS,
  type WorkspaceUiSnapshot,
} from "./collect-ui-snapshot.ts";

function parseSnapshot(raw: string | undefined): WorkspaceUiSnapshot {
  expect(raw).toBeDefined();
  return JSON.parse(raw!) as WorkspaceUiSnapshot;
}

describe("collectWorkspaceUiSnapshot", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    document.title = "Growth Agent";
  });

  it("scopes strictly to left sidebar and center main stage while excluding right pane, cursor overlay, and hidden elements", () => {
    document.body.innerHTML = `
      <div data-sidebar="sidebar">
        <a href="/w/1/rooms">Project Suites</a>
        <button type="button" style="display: none">Hidden Sidebar Button</button>
      </div>
      <div id="workspace-main-stage">
        <h1>Workspace Settings</h1>
        <p>Manage company preferences safely.</p>
        <button type="button">Save Preferences</button>
        <button type="button" aria-hidden="true">Screen Reader Skip</button>
        <div style="visibility: hidden">
          <button type="button">Invisible Button</button>
        </div>
        <aside data-right-pane>
          <h2>Co-Pilot Chat</h2>
          <p>Private right-pane prompt context</p>
          <button type="button">Right Pane Nested Button</button>
        </aside>
      </div>
      <aside data-right-pane>
        <button type="button">Global Right Pane Button</button>
      </aside>
      <div data-omni-cursor-overlay>
        <button type="button">Cursor Overlay Control</button>
      </div>
    `;

    const parsed = parseSnapshot(collectWorkspaceUiSnapshot());
    const labels = parsed.elements.map((el) => el.label);

    expect(parsed.heading).toBe("Workspace Settings");
    expect(parsed.visibleTextExcerpt).toContain("Manage company preferences safely.");
    expect(parsed.visibleTextExcerpt).not.toContain("Private right-pane prompt context");
    expect(parsed.visibleTextExcerpt).not.toContain("Co-Pilot Chat");

    expect(labels).toEqual(["Project Suites", "Save Preferences"]);
    expect(parsed.elements[0]?.region).toBe("sidebar");
    expect(parsed.elements[1]?.region).toBe("main");
  });

  it("excludes 0x0 rect elements when layout rects are measured", () => {
    document.body.innerHTML = `
      <div id="workspace-main-stage">
        <button id="visible-btn" type="button">Visible Action</button>
        <button id="collapsed-btn" type="button">Collapsed Action</button>
      </div>
    `;

    const stage = document.getElementById("workspace-main-stage")!;
    const visibleBtn = document.getElementById("visible-btn")!;
    const collapsedBtn = document.getElementById("collapsed-btn")!;

    stage.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
    visibleBtn.getBoundingClientRect = () => new DOMRect(10, 10, 120, 36);
    collapsedBtn.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);

    const parsed = parseSnapshot(collectWorkspaceUiSnapshot());
    expect(parsed.elements.map((e) => e.label)).toEqual(["Visible Action"]);
  });

  it("excludes sensitive fields and redacts secret-like values", () => {
    document.body.innerHTML = `
      <div id="workspace-main-stage">
        <h1>Integrations</h1>
        <label for="display-name">Display Name</label>
        <input id="display-name" type="text" value="Acme Studio" />

        <label for="user-pass">Password</label>
        <input id="user-pass" type="password" value="super-secret-pass" />

        <input id="csrf-hidden" type="hidden" value="hidden-val" />

        <div data-sensitive>
          <label for="custom-field">Custom Field</label>
          <input id="custom-field" type="text" value="should-never-appear" />
        </div>

        <label for="otp-code">Verification</label>
        <input id="otp-code" type="text" autocomplete="one-time-code" value="123456" />

        <label for="cc-num">Card</label>
        <input id="cc-num" type="text" autocomplete="cc-number" value="4111111111111111" />

        <label for="openai-key">OpenAI Key</label>
        <input id="openai-key" name="apiKey" type="text" value="sk-live-secret-123456" />

        <label for="notes-a">Notes A</label>
        <input id="notes-a" type="text" value="sk-proj-abc123xyz" />

        <label for="notes-b">Notes B</label>
        <input id="notes-b" type="text" value="pk_live_999988887777" />

        <label for="notes-c">Notes C</label>
        <input id="notes-c" type="text" value="whsec_abcdef123456" />

        <label for="notes-d">Notes D</label>
        <input id="notes-d" type="text" value="xoxb-1234-5678" />

        <label for="notes-e">Notes E</label>
        <input id="notes-e" type="text" value="AIzaSyDummyKey12345" />

        <label for="notes-f">Notes F</label>
        <input id="notes-f" type="text" value="Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig" />
      </div>
    `;

    const raw = collectWorkspaceUiSnapshot()!;
    expect(raw).not.toContain("super-secret-pass");
    expect(raw).not.toContain("hidden-val");
    expect(raw).not.toContain("should-never-appear");
    expect(raw).not.toContain("123456");
    expect(raw).not.toContain("4111111111111111");
    expect(raw).not.toContain("sk-live-secret-123456");
    expect(raw).not.toContain("sk-proj-abc123xyz");
    expect(raw).not.toContain("pk_live_999988887777");
    expect(raw).not.toContain("whsec_abcdef123456");
    expect(raw).not.toContain("xoxb-1234-5678");
    expect(raw).not.toContain("AIzaSyDummyKey12345");
    expect(raw).not.toContain("eyJhbGciOiJIUzI1NiJ9");

    const parsed = parseSnapshot(raw);
    const byLabel = new Map(parsed.elements.map((e) => [e.label, e]));
    expect(byLabel.get("Display Name")?.currentValue).toBe("Acme Studio");
    expect(byLabel.get("Notes A")?.currentValue).toBe("[REDACTED]");
    expect(byLabel.get("Notes B")?.currentValue).toBe("[REDACTED]");
    expect(byLabel.get("Notes C")?.currentValue).toBe("[REDACTED]");
    expect(byLabel.get("Notes D")?.currentValue).toBe("[REDACTED]");
    expect(byLabel.get("Notes E")?.currentValue).toBe("[REDACTED]");
    expect(byLabel.get("Notes F")?.currentValue).toBe("[REDACTED]");

    expect(byLabel.has("Password")).toBe(false);
    expect(byLabel.has("Custom Field")).toBe(false);
    expect(byLabel.has("Verification")).toBe(false);
    expect(byLabel.has("Card")).toBe(false);
    expect(byLabel.has("OpenAI Key")).toBe(false);
  });

  it("reuses existing data-omni-ui-id values and assigns monotonic IDs for new elements", () => {
    document.body.innerHTML = `
      <div id="workspace-main-stage">
        <button id="first" data-omni-ui-id="ui-100" type="button">Existing Button</button>
        <button id="second" type="button">New Button</button>
      </div>
    `;

    const firstSnap = parseSnapshot(collectWorkspaceUiSnapshot());
    expect(firstSnap.elements.map((e) => e.uiId)).toEqual(["ui-100", "ui-101"]);
    expect(document.getElementById("first")?.getAttribute("data-omni-ui-id")).toBe("ui-100");
    expect(document.getElementById("second")?.getAttribute("data-omni-ui-id")).toBe("ui-101");

    const secondSnap = parseSnapshot(collectWorkspaceUiSnapshot());
    expect(secondSnap.elements.map((e) => e.uiId)).toEqual(["ui-100", "ui-101"]);
  });

  it("caps elements at 80 and serialized JSON at <= 12,000 characters", () => {
    const buttons = Array.from({ length: 120 }, (_, i) => {
      const longTitle = `Action Button ${i} ${"x".repeat(90)}`;
      return `<button type="button">${longTitle}</button>`;
    }).join("");
    const longBodyText = "Lorem ipsum dolor sit amet ".repeat(200);

    document.body.innerHTML = `
      <div id="workspace-main-stage">
        <h1>Large Dashboard</h1>
        <p>${longBodyText}</p>
        ${buttons}
      </div>
    `;

    const raw = collectWorkspaceUiSnapshot()!;
    expect(raw.length).toBeLessThanOrEqual(UI_SNAPSHOT_MAX_CHARS);

    const parsed = JSON.parse(raw) as WorkspaceUiSnapshot;
    expect(parsed.elements.length).toBeLessThanOrEqual(UI_SNAPSHOT_MAX_ELEMENTS);
    expect(parsed.elements.length).toBeGreaterThan(0);
  });
});
