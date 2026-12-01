// GrowthAgents — Manifest V3 Service Worker
// Stateless and event-driven: manages native Side Panel launch, tab context extraction,
// safe text insertion, and approved form-fill actions.

async function enableActionSidePanel() {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (err) {
    console.warn("Could not set sidePanel behavior:", err);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void enableActionSidePanel();
});

chrome.runtime.onStartup.addListener(() => {
  void enableActionSidePanel();
});

void enableActionSidePanel();

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith("chrome://") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("edge://") ||
    url.startsWith("about:") ||
    url.startsWith("https://chrome.google.com/webstore") ||
    url.startsWith("https://chromewebstore.google.com")
  );
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab ?? null;
}

async function resolveTargetTab(requestedTabId, allowedTabIds) {
  if (typeof requestedTabId === "number" && Number.isFinite(requestedTabId)) {
    if (Array.isArray(allowedTabIds) && allowedTabIds.length > 0 && !allowedTabIds.includes(requestedTabId)) {
      const active = await getActiveTab();
      if (!active || active.id !== requestedTabId) {
        return { error: "That tab is not pinned for this task." };
      }
    }
    try {
      const tab = await chrome.tabs.get(requestedTabId);
      return { tab };
    } catch {
      return { error: "Target tab was closed." };
    }
  }
  const tab = await getActiveTab();
  return tab ? { tab } : { error: "No active browser tab found." };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function dispatchRealClick(tabId, x, y, opts) {
  const target = { tabId };
  let attached = false;
  try {
    await chrome.debugger.attach(target, "1.3");
    attached = true;
    await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
    });
    if (opts?.hoverOnly) {
      return true;
    }
    const button = opts?.button === "right" ? "right" : "left";
    const clickCount = opts?.clickCount === 2 ? 2 : 1;
    for (let c = 1; c <= clickCount; c += 1) {
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button,
        clickCount: c,
      });
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x,
        y,
        button,
        clickCount: c,
      });
    }
    return true;
  } catch (err) {
    console.warn("Real-click fallback failed:", err);
    return false;
  } finally {
    if (attached) {
      try {
        await chrome.debugger.detach(target);
      } catch {
        // Ignore if already detached or tab closed.
      }
    }
  }
}

async function dispatchRealDrag(tabId, sx, sy, tx, ty) {
  const target = { tabId };
  let attached = false;
  try {
    await chrome.debugger.attach(target, "1.3");
    attached = true;
    await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: sx,
      y: sy,
    });
    await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: sx,
      y: sy,
      button: "left",
      clickCount: 1,
    });
    const steps = 10;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const mx = Math.round(sx + (tx - sx) * t);
      const my = Math.round(sy + (ty - sy) * t);
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: mx,
        y: my,
        button: "left",
      });
      await sleep(28);
    }
    await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: tx,
      y: ty,
      button: "left",
      clickCount: 1,
    });
    return true;
  } catch (err) {
    console.warn("Real-drag failed:", err);
    return false;
  } finally {
    if (attached) {
      try {
        await chrome.debugger.detach(target);
      } catch {
        // Ignore if already detached or tab closed.
      }
    }
  }
}

async function dispatchRealStrokes(tabId, pixelStrokes) {
  const target = { tabId };
  let attached = false;
  try {
    await chrome.debugger.attach(target, "1.3");
    attached = true;
    for (const stroke of pixelStrokes) {
      if (!Array.isArray(stroke) || stroke.length === 0) continue;
      const first = stroke[0];
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: first.x,
        y: first.y,
      });
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: first.x,
        y: first.y,
        button: "left",
        clickCount: 1,
      });
      for (let i = 1; i < stroke.length; i += 1) {
        const prev = stroke[i - 1];
        const curr = stroke[i];
        const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
        const subSteps = Math.max(1, Math.min(8, Math.ceil(dist / 18)));
        for (let s = 1; s <= subSteps; s += 1) {
          const t = s / subSteps;
          await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: Math.round(prev.x + (curr.x - prev.x) * t),
            y: Math.round(prev.y + (curr.y - prev.y) * t),
            button: "left",
          });
          await sleep(12);
        }
      }
      const last = stroke[stroke.length - 1];
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: last.x,
        y: last.y,
        button: "left",
        clickCount: 1,
      });
      await sleep(60);
    }
    return true;
  } catch (err) {
    console.warn("Real-strokes failed:", err);
    return false;
  } finally {
    if (attached) {
      try {
        await chrome.debugger.detach(target);
      } catch {
        // Ignore if already detached or tab closed.
      }
    }
  }
}

async function dispatchRealTypeText(tabId, text, clickCoords) {
  const target = { tabId };
  let attached = false;
  try {
    await chrome.debugger.attach(target, "1.3");
    attached = true;
    if (clickCoords && typeof clickCoords.cx === "number" && typeof clickCoords.cy === "number") {
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: clickCoords.cx,
        y: clickCoords.cy,
      });
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: clickCoords.cx,
        y: clickCoords.cy,
        button: "left",
        clickCount: 1,
      });
      await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: clickCoords.cx,
        y: clickCoords.cy,
        button: "left",
        clickCount: 1,
      });
      await sleep(120);
    }
    await chrome.debugger.sendCommand(target, "Input.insertText", { text });
    return true;
  } catch (err) {
    console.warn("Real-type failed:", err);
    return false;
  } finally {
    if (attached) {
      try {
        await chrome.debugger.detach(target);
      } catch {
        // Ignore if already detached or tab closed.
      }
    }
  }
}

const KEY_CODES = {
  Enter: { code: "Enter", keyCode: 13 },
  Tab: { code: "Tab", keyCode: 9 },
  Backspace: { code: "Backspace", keyCode: 8 },
  Delete: { code: "Delete", keyCode: 46 },
  Escape: { code: "Escape", keyCode: 27 },
  ArrowUp: { code: "ArrowUp", keyCode: 38 },
  ArrowDown: { code: "ArrowDown", keyCode: 40 },
  ArrowLeft: { code: "ArrowLeft", keyCode: 37 },
  ArrowRight: { code: "ArrowRight", keyCode: 39 },
};

async function dispatchRealKey(tabId, key, opts) {
  const target = { tabId };
  let attached = false;
  try {
    await chrome.debugger.attach(target, "1.3");
    attached = true;
    let modifiers = 0;
    if (opts?.alt) modifiers |= 1;
    if (opts?.ctrl) modifiers |= 2;
    if (opts?.meta) modifiers |= 4;
    if (opts?.shift) modifiers |= 8;

    const special = KEY_CODES[key];
    const upper = key.length === 1 ? key.toUpperCase() : key;
    const windowsVirtualKeyCode = special
      ? special.keyCode
      : key.length === 1
        ? upper.charCodeAt(0)
        : 0;
    const code = special
      ? special.code
      : key.length === 1 && /[a-z]/i.test(key)
        ? `Key${upper}`
        : key;

    await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
    await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
    return true;
  } catch (err) {
    console.warn("Real-key failed:", err);
    return false;
  } finally {
    if (attached) {
      try {
        await chrome.debugger.detach(target);
      } catch {
        // Ignore if already detached or tab closed.
      }
    }
  }
}

function broadcastActiveTab(tab) {
  if (!tab) return;
  chrome.runtime
    .sendMessage({
      type: "ACTIVE_TAB_CHANGED",
      tab: {
        id: tab.id ?? null,
        url: tab.url ?? "",
        title: tab.title ?? "",
        favIconUrl: tab.favIconUrl ?? "",
        restricted: isRestrictedUrl(tab.url),
      },
    })
    .catch(() => {
      // Side panel may not be open right now; ignore cleanly.
    });
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    broadcastActiveTab(tab);
  } catch {
    // Tab may have closed.
  }
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (!tab.active) return;
  if (changeInfo.status === "complete" || changeInfo.title || changeInfo.url) {
    broadcastActiveTab(tab);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message?.type === "GET_ACTIVE_TAB_META") {
        const tab = await getActiveTab();
        if (!tab) {
          sendResponse({ ok: false, error: "No active browser tab found." });
          return;
        }
        sendResponse({
          ok: true,
          tab: {
            id: tab.id ?? null,
            url: tab.url ?? "",
            title: tab.title ?? "",
            favIconUrl: tab.favIconUrl ?? "",
            restricted: isRestrictedUrl(tab.url),
          },
        });
        return;
      }

      if (message?.type === "LIST_OPEN_TABS") {
        const tabs = await chrome.tabs.query({ currentWindow: true });
        const safeTabs = tabs
          .filter((t) => t.id && !isRestrictedUrl(t.url))
          .map((t) => ({
            id: t.id,
            title: t.title || t.url || "Untitled tab",
            url: t.url || "",
            favIconUrl: t.favIconUrl || "",
            active: Boolean(t.active),
          }));
        sendResponse({ ok: true, tabs: safeTabs });
        return;
      }

      if (message?.type === "EXTRACT_PAGE_CONTEXT") {
        const resolved = await resolveTargetTab(message.tabId, message.allowedTabIds);
        const tab = resolved.tab;
        if (!tab?.id) {
          sendResponse({ ok: false, error: resolved.error || "No active browser tab found." });
          return;
        }
        if (isRestrictedUrl(tab.url)) {
          sendResponse({
            ok: false,
            restricted: true,
            error: "Chrome blocks extensions from reading internal browser pages.",
            tab: {
              url: tab.url ?? "",
              title: tab.title ?? "",
              favIconUrl: tab.favIconUrl ?? "",
            },
          });
          return;
        }

        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            const SENSITIVE_RE =
              /passw|pwd|secret|token|card|cc-|credit|cvv|cvc|ssn|social.?sec|pin\b|otp|2fa|mfa|auth/i;
            const SKIP_INPUT_TYPES = new Set([
              "password",
              "hidden",
              "file",
              "submit",
              "button",
              "reset",
              "image",
              "checkbox",
              "radio",
            ]);

            const isVisible = (el) => {
              const rect = el.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return false;
              const style = window.getComputedStyle(el);
              return style.visibility !== "hidden" && style.display !== "none";
            };

            const resolveLabel = (el) => {
              const aria = el.getAttribute("aria-label") || "";
              const placeholder = el.getAttribute("placeholder") || "";
              const name = el.getAttribute("name") || "";
              const id = el.getAttribute("id") || "";
              let labelText = "";
              if (id) {
                const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
                if (lbl) labelText = (lbl.textContent || "").trim();
              }
              if (!labelText) {
                const parentLabel = el.closest("label");
                if (parentLabel) labelText = (parentLabel.textContent || "").trim();
              }
              return {
                primary: (aria || labelText || placeholder || name || id || "").trim(),
                rawCombined: `${aria} ${labelText} ${placeholder} ${name} ${id} ${el.getAttribute("autocomplete") || ""}`,
              };
            };

            const fields = [];
            const seen = new Set();
            const candidates = document.querySelectorAll(
              'input, textarea, select, [contenteditable="true"], [role="textbox"]',
            );

            for (const el of candidates) {
              if (fields.length >= 25) break;
              if (seen.has(el)) continue;
              seen.add(el);
              if (!isVisible(el)) continue;
              if (el.disabled || el.readOnly) continue;

              const tag = el.tagName.toLowerCase();
              if (tag === "input") {
                const type = (el.getAttribute("type") || "text").toLowerCase();
                if (SKIP_INPUT_TYPES.has(type)) continue;
              }

              const { primary, rawCombined } = resolveLabel(el);
              if (SENSITIVE_RE.test(rawCombined)) continue;

              const fieldId = `f${fields.length + 1}`;
              el.dataset.raField = fieldId;
              const kind = el.isContentEditable ? "contenteditable" : tag;
              const label = (primary || `${kind} field`).slice(0, 100);
              const placeholder = (el.getAttribute("placeholder") || "").trim().slice(0, 100) || undefined;

              fields.push({ id: fieldId, label, kind, placeholder });
            }

            const elements = [];
            const seenEls = new Set();
            const elCandidates = document.querySelectorAll(
              '[draggable="true"], [data-rbd-draggable-id], [aria-roledescription="sortable"], [data-rbd-droppable-id], [role="list"], button, a[href], [role="button"], [role="menuitem"], [role="tab"], [role="option"], [role="checkbox"], [role="switch"], input[type="submit"], input[type="button"], input[type="checkbox"], input[type="radio"], summary',
            );
            for (const el of elCandidates) {
              if (elements.length >= 60) break;
              if (seenEls.has(el)) continue;
              seenEls.add(el);
              if (!isVisible(el)) continue;
              if (el.disabled || el.getAttribute("aria-disabled") === "true") continue;

              const tag = el.tagName.toLowerCase();
              const role = el.getAttribute("role") || "";
              const isDraggable =
                el.getAttribute("draggable") === "true" ||
                el.hasAttribute("data-rbd-draggable-id") ||
                el.getAttribute("aria-roledescription") === "sortable";
              const isDropzone =
                el.hasAttribute("data-rbd-droppable-id") || role === "list";
              const aria = (el.getAttribute("aria-label") || "").trim();
              const titleAttr = (el.getAttribute("title") || "").trim();
              const text = (el.innerText || el.textContent || el.value || "").replace(/\s+/g, " ").trim();
              const rawCombined = `${aria} ${titleAttr} ${text} ${el.getAttribute("name") || ""} ${el.getAttribute("id") || ""}`;
              if (SENSITIVE_RE.test(rawCombined)) continue;

              const label = (aria || text || titleAttr || role || tag).slice(0, 80);
              if (!label) continue;

              const elId = `e${elements.length + 1}`;
              el.dataset.raEl = elId;
              const kind = isDraggable
                ? "draggable"
                : isDropzone
                  ? "dropzone"
                  : role || (tag === "a" ? "link" : tag === "input" ? el.getAttribute("type") || "button" : tag);
              elements.push({ id: elId, label, kind });
            }

            const canvasNotes = [];
            for (const c of document.querySelectorAll("canvas")) {
              if (!isVisible(c)) continue;
              const r = c.getBoundingClientRect();
              if (r.width < 100 || r.height < 100) continue;
              const x1 = Math.max(0, Math.round((r.left / window.innerWidth) * 100));
              const y1 = Math.max(0, Math.round((r.top / window.innerHeight) * 100));
              const x2 = Math.min(100, Math.round((r.right / window.innerWidth) * 100));
              const y2 = Math.min(100, Math.round((r.bottom / window.innerHeight) * 100));
              canvasNotes.push(`[Drawing Canvas Bounds: x ${x1}%..${x2}%, y ${y1}%..${y2}%]`);
              if (canvasNotes.length >= 2) break;
            }

            const selection = (window.getSelection?.()?.toString() ?? "").trim().slice(0, 4000);
            const rawText = (document.body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim();
            const combinedText = [canvasNotes.join("\n"), rawText].filter(Boolean).join("\n\n");
            return {
              url: window.location.href,
              title: document.title || window.location.hostname,
              selection,
              text: combinedText.slice(0, 12000),
              fields,
              elements,
            };
          },
        });

        const extracted = results?.[0]?.result;
        if (!extracted) {
          sendResponse({ ok: false, error: "Could not read text from this page." });
          return;
        }
        sendResponse({
          ok: true,
          pageContext: extracted,
          favIconUrl: tab.favIconUrl ?? "",
        });
        return;
      }

      if (message?.type === "CAPTURE_SCREENSHOT") {
        const tab = await getActiveTab();
        if (!tab?.windowId) {
          sendResponse({ ok: false, error: "No active browser window found." });
          return;
        }
        if (isRestrictedUrl(tab.url)) {
          sendResponse({
            ok: false,
            restricted: true,
            error: "Chrome blocks screenshots of internal browser pages.",
          });
          return;
        }
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
          format: "jpeg",
          quality: 60,
        });
        sendResponse({ ok: true, screenshotDataUrl: dataUrl });
        return;
      }

      if (message?.type === "INSERT_TEXT_INTO_PAGE") {
        const tab = await getActiveTab();
        if (!tab?.id) {
          sendResponse({ ok: false, error: "No active browser tab found." });
          return;
        }
        if (isRestrictedUrl(tab.url)) {
          sendResponse({
            ok: false,
            error: "Cannot insert text into Chrome internal pages.",
          });
          return;
        }
        const text = typeof message.text === "string" ? message.text : "";
        if (!text.trim()) {
          sendResponse({ ok: false, error: "Nothing to insert." });
          return;
        }

        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [text],
          func: (insertValue) => {
            const SENSITIVE_RE =
              /passw|pwd|secret|token|card|cc-|credit|cvv|cvc|ssn|social.?sec|pin\b|otp|2fa|mfa|auth/i;
            const ALLOWED_INPUT_TYPES = new Set(["text", "email", "search", "url", "tel"]);

            const isVisible = (el) => {
              if (!el) return false;
              const rect = el.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return false;
              const style = window.getComputedStyle(el);
              return style.visibility !== "hidden" && style.display !== "none";
            };

            const isUsableEditable = (el) => {
              if (!el || !isVisible(el)) return false;
              if (el.disabled || el.readOnly) return false;
              const meta = `${el.getAttribute?.("name") || ""} ${el.getAttribute?.("id") || ""} ${el.getAttribute?.("aria-label") || ""} ${el.getAttribute?.("placeholder") || ""}`;
              if (SENSITIVE_RE.test(meta)) return false;
              const tag = el.tagName?.toLowerCase();
              if (tag === "textarea") return true;
              if (tag === "input") {
                const t = (el.getAttribute("type") || "text").toLowerCase();
                return ALLOWED_INPUT_TYPES.has(t);
              }
              return Boolean(el.isContentEditable || el.getAttribute?.("role") === "textbox");
            };

            let target = isUsableEditable(document.activeElement) ? document.activeElement : null;
            if (!target) {
              const selectors = [
                '[role="textbox"][contenteditable="true"]',
                "textarea",
                '[contenteditable="true"]',
                'input[type="text"], input:not([type]), input[type="email"], input[type="search"]',
              ];
              for (const sel of selectors) {
                const list = document.querySelectorAll(sel);
                for (const candidate of list) {
                  if (isUsableEditable(candidate)) {
                    target = candidate;
                    break;
                  }
                }
                if (target) break;
              }
            }

            if (!target) {
              return {
                ok: false,
                error: "Click inside a text box or reply box on the page first, then click Insert.",
              };
            }

            target.focus();
            const tag = target.tagName.toLowerCase();
            if (tag === "input" || tag === "textarea") {
              const proto =
                tag === "textarea"
                  ? window.HTMLTextAreaElement.prototype
                  : window.HTMLInputElement.prototype;
              const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
              if (setter) {
                setter.call(target, insertValue);
              } else {
                target.value = insertValue;
              }
              target.dispatchEvent(new Event("input", { bubbles: true }));
              target.dispatchEvent(new Event("change", { bubbles: true }));
            } else {
              const inserted = document.execCommand?.("insertText", false, insertValue);
              if (!inserted) {
                target.innerText = insertValue;
                target.dispatchEvent(new InputEvent("input", { bubbles: true, data: insertValue }));
              }
            }

            const prevOutline = target.style.outline;
            target.style.outline = "2px solid #3b82f6";
            setTimeout(() => {
              target.style.outline = prevOutline;
            }, 1200);

            const targetLabel =
              target.getAttribute("aria-label") ||
              target.getAttribute("placeholder") ||
              target.getAttribute("name") ||
              tag;
            return { ok: true, targetLabel: String(targetLabel).slice(0, 60) };
          },
        });

        sendResponse(results?.[0]?.result ?? { ok: false, error: "Could not insert text." });
        return;
      }

      if (message?.type === "APPLY_BROWSER_ACTIONS") {
        const tab = await getActiveTab();
        if (!tab?.id) {
          sendResponse({ ok: false, error: "No active browser tab found." });
          return;
        }
        if (isRestrictedUrl(tab.url)) {
          sendResponse({
            ok: false,
            error: "Cannot modify Chrome internal pages.",
          });
          return;
        }
        const actions = Array.isArray(message.actions) ? message.actions.slice(0, 15) : [];
        if (actions.length === 0) {
          sendResponse({ ok: false, error: "No actions to apply." });
          return;
        }

        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [actions],
          func: (actionList) => {
            const SENSITIVE_RE =
              /passw|pwd|secret|token|card|cc-|credit|cvv|cvc|ssn|social.?sec|pin\b|otp|2fa|mfa|auth/i;
            let appliedCount = 0;
            let skippedCount = 0;
            let firstEl = null;

            for (const act of actionList) {
              if (act?.type !== "fill" || typeof act.fieldId !== "string" || typeof act.value !== "string") {
                skippedCount += 1;
                continue;
              }
              const el = document.querySelector(`[data-ra-field="${CSS.escape(act.fieldId)}"]`);
              if (!el || el.disabled || el.readOnly) {
                skippedCount += 1;
                continue;
              }
              const tag = el.tagName.toLowerCase();
              const inputType = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : "";
              if (inputType === "password" || inputType === "hidden") {
                skippedCount += 1;
                continue;
              }
              const meta = `${el.getAttribute("name") || ""} ${el.getAttribute("id") || ""} ${el.getAttribute("aria-label") || ""} ${el.getAttribute("placeholder") || ""}`;
              if (SENSITIVE_RE.test(meta)) {
                skippedCount += 1;
                continue;
              }

              el.focus();
              if (tag === "input" || tag === "textarea") {
                const proto =
                  tag === "textarea"
                    ? window.HTMLTextAreaElement.prototype
                    : window.HTMLInputElement.prototype;
                const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
                if (setter) setter.call(el, act.value);
                else el.value = act.value;
                el.dispatchEvent(new Event("input", { bubbles: true }));
                el.dispatchEvent(new Event("change", { bubbles: true }));
              } else if (tag === "select") {
                el.value = act.value;
                el.dispatchEvent(new Event("change", { bubbles: true }));
              } else if (el.isContentEditable) {
                el.innerText = act.value;
                el.dispatchEvent(new InputEvent("input", { bubbles: true, data: act.value }));
              } else {
                skippedCount += 1;
                continue;
              }

              if (!firstEl) firstEl = el;
              const prevOutline = el.style.outline;
              el.style.outline = "2px solid #10b981";
              setTimeout(() => {
                el.style.outline = prevOutline;
              }, 1500);
              appliedCount += 1;
            }

            if (firstEl) {
              firstEl.scrollIntoView({ behavior: "smooth", block: "center" });
            }

            return { ok: appliedCount > 0, appliedCount, skippedCount };
          },
        });

        const res = results?.[0]?.result;
        if (!res) {
          sendResponse({ ok: false, error: "Could not apply actions on this page." });
          return;
        }
        sendResponse(
          res.ok
            ? res
            : { ok: false, error: "Matching form fields could not be found on this page.", ...res },
        );
        return;
      }

      if (message?.type === "SET_AGENT_OVERLAY") {
        const resolved = await resolveTargetTab(message.tabId, message.allowedTabIds);
        const tab = resolved.tab;
        const agentName =
          typeof message.agentName === "string" && message.agentName.trim()
            ? message.agentName.trim().slice(0, 24)
            : "Gaia";
        const labelText =
          typeof message.label === "string" && message.label.trim()
            ? message.label.trim().slice(0, 36)
            : "Working on page...";
        if (tab?.id && !isRestrictedUrl(tab.url)) {
          await chrome.scripting
            .executeScript({
              target: { tabId: tab.id },
              args: [agentName, labelText],
              func: (name, label) => {
                let styleEl = document.getElementById("ra-agent-cursor-style");
                if (!styleEl) {
                  styleEl = document.createElement("style");
                  styleEl.id = "ra-agent-cursor-style";
                  styleEl.textContent = `
                    @keyframes ra-cursor-bob {
                      0%, 100% { transform: translateY(0px) scale(1); }
                      50% { transform: translateY(-2px) scale(1.06); }
                    }
                    @keyframes ra-sparkle-pop {
                      0% { transform: translate(-50%, -50%) scale(0.35); opacity: 0.95; }
                      100% { transform: translate(-50%, -50%) scale(2.6); opacity: 0; }
                    }
                    @keyframes ra-dot-pulse {
                      0%, 100% { opacity: 1; transform: scale(1); }
                      50% { opacity: 0.45; transform: scale(0.75); }
                    }
                    @keyframes ra-frame-breathe {
                      0%, 100% { box-shadow: inset 0 0 0 3px rgba(59,130,246,0.75), inset 0 0 24px rgba(59,130,246,0.22); }
                      50% { box-shadow: inset 0 0 0 3px rgba(96,165,250,0.95), inset 0 0 36px rgba(59,130,246,0.34); }
                    }
                    #ra-agent-frame-root {
                      position: fixed;
                      inset: 0;
                      pointer-events: none;
                      z-index: 2147483646;
                      animation: ra-frame-breathe 2.4s ease-in-out infinite;
                      transition: opacity 250ms ease;
                    }
                    #ra-agent-cursor-root {
                      position: fixed;
                      top: 0;
                      left: 0;
                      pointer-events: none;
                      z-index: 2147483647;
                      transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 250ms ease;
                      will-change: transform, opacity;
                    }
                  `;
                  document.documentElement.appendChild(styleEl);
                }

                let frame = document.getElementById("ra-agent-frame-root");
                if (!frame) {
                  frame = document.createElement("div");
                  frame.id = "ra-agent-frame-root";
                  document.documentElement.appendChild(frame);
                }
                frame.style.opacity = "1";

                let root = document.getElementById("ra-agent-cursor-root");
                if (!root) {
                  root = document.createElement("div");
                  root.id = "ra-agent-cursor-root";
                  root.style.transform = `translate3d(${Math.round(window.innerWidth * 0.5)}px, ${Math.round(window.innerHeight * 0.25)}px, 0)`;
                  root.innerHTML = `
                    <div style="position:relative; display:flex; align-items:flex-start;">
                      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" style="filter:drop-shadow(0 4px 10px rgba(59,130,246,0.55)); animation: ra-cursor-bob 1.6s ease-in-out infinite;">
                        <path d="M5.5 3.5L21.5 13.5L13.5 15.8L10.2 23.5L5.5 3.5Z" fill="url(#raCursorGrad)" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
                        <circle cx="22" cy="6" r="2.2" fill="#60A5FA"/>
                        <defs>
                          <linearGradient id="raCursorGrad" x1="5" y1="3" x2="21" y2="23" gradientUnits="userSpaceOnUse">
                            <stop stop-color="#3B82F6"/>
                            <stop offset="1" stop-color="#8B5CF6"/>
                          </linearGradient>
                        </defs>
                      </svg>
                      <div id="ra-agent-cursor-pill" style="margin-left:6px; margin-top:14px; display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; background:rgba(15,23,42,0.92); color:#F8FAFC; border:1px solid rgba(96,165,250,0.55); box-shadow:0 6px 20px rgba(15,23,42,0.35); font-family:system-ui,-apple-system,sans-serif; font-size:11.5px; font-weight:600; white-space:nowrap; backdrop-filter:blur(8px);">
                        <span style="width:7px; height:7px; border-radius:999px; background:#60A5FA; animation: ra-dot-pulse 1s ease-in-out infinite;"></span>
                        <span id="ra-agent-cursor-text"></span>
                      </div>
                    </div>
                  `;
                  document.documentElement.appendChild(root);
                }
                root.style.opacity = "1";
                const textEl = document.getElementById("ra-agent-cursor-text");
                if (textEl) textEl.textContent = `${name} • ${label}`;

                if (window.__raCursorHideTimer) clearTimeout(window.__raCursorHideTimer);
                window.__raCursorHideTimer = setTimeout(() => {
                  const c = document.getElementById("ra-agent-cursor-root");
                  const f = document.getElementById("ra-agent-frame-root");
                  if (c) c.style.opacity = "0";
                  if (f) f.style.opacity = "0";
                }, 15000);
              },
            })
            .catch(() => {});
        }
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === "HIDE_AGENT_CURSOR") {
        const resolved = await resolveTargetTab(message.tabId, message.allowedTabIds);
        const tab = resolved.tab;
        if (tab?.id && !isRestrictedUrl(tab.url)) {
          await chrome.scripting
            .executeScript({
              target: { tabId: tab.id },
              func: () => {
                const root = document.getElementById("ra-agent-cursor-root");
                const frame = document.getElementById("ra-agent-frame-root");
                if (root) {
                  root.style.opacity = "0";
                  setTimeout(() => root.remove(), 300);
                }
                if (frame) {
                  frame.style.opacity = "0";
                  setTimeout(() => frame.remove(), 300);
                }
              },
            })
            .catch(() => {});
        }
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === "EXECUTE_BROWSER_STEP") {
        const action = message.action;
        const agentName = typeof message.agentName === "string" && message.agentName.trim()
          ? message.agentName.trim().slice(0, 24)
          : "Gaia";
        const allowedTabIds = Array.isArray(message.allowedTabIds) ? message.allowedTabIds : [];

        if (!action || typeof action.type !== "string") {
          sendResponse({ ok: false, error: "Invalid browser action." });
          return;
        }

        if (action.type === "switch_tab") {
          const nextTabId = Number(action.tabId);
          if (!Number.isFinite(nextTabId) || !allowedTabIds.includes(nextTabId)) {
            sendResponse({ ok: false, error: "Cannot switch to an unpinned tab." });
            return;
          }
          await chrome.tabs.update(nextTabId, { active: true });
          await sleep(300);
          sendResponse({ ok: true, detail: `Switched to tab ${nextTabId}` });
          return;
        }

        const resolved = await resolveTargetTab(message.tabId, allowedTabIds);
        const tab = resolved.tab;
        if (!tab?.id) {
          sendResponse({ ok: false, error: resolved.error || "No active browser tab found." });
          return;
        }
        if (isRestrictedUrl(tab.url)) {
          sendResponse({ ok: false, error: "Cannot act on internal browser pages." });
          return;
        }

        if (action.type === "navigate") {
          const url = typeof action.url === "string" ? action.url.trim() : "";
          if (!/^https?:\/\//i.test(url)) {
            sendResponse({ ok: false, error: "Only http/https URLs are allowed." });
            return;
          }
          await chrome.tabs.update(tab.id, { url });
          await sleep(1200);
          sendResponse({ ok: true, detail: `Navigated to ${url}` });
          return;
        }

        if (action.type === "wait") {
          const ms = Math.min(Math.max(Number(action.ms) || 700, 200), 2500);
          await sleep(ms);
          sendResponse({ ok: true, detail: `Waited ${ms}ms` });
          return;
        }

        const execResults = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [action, agentName],
          func: async (act, name) => {
            const SENSITIVE_RE =
              /passw|pwd|secret|token|card|cc-|credit|cvv|cvc|ssn|social.?sec|pin\b|otp|2fa|mfa|auth/i;

            function ensureCursor() {
              let styleEl = document.getElementById("ra-agent-cursor-style");
              if (!styleEl) {
                styleEl = document.createElement("style");
                styleEl.id = "ra-agent-cursor-style";
                styleEl.textContent = `
                  @keyframes ra-cursor-bob {
                    0%, 100% { transform: translateY(0px) scale(1); }
                    50% { transform: translateY(-2px) scale(1.06); }
                  }
                  @keyframes ra-sparkle-pop {
                    0% { transform: translate(-50%, -50%) scale(0.35); opacity: 0.95; }
                    100% { transform: translate(-50%, -50%) scale(2.6); opacity: 0; }
                  }
                  @keyframes ra-dot-pulse {
                    0%, 100% { opacity: 1; transform: scale(1); }
                    50% { opacity: 0.45; transform: scale(0.75); }
                  }
                  @keyframes ra-frame-breathe {
                    0%, 100% { box-shadow: inset 0 0 0 3px rgba(59,130,246,0.75), inset 0 0 24px rgba(59,130,246,0.22); }
                    50% { box-shadow: inset 0 0 0 3px rgba(96,165,250,0.95), inset 0 0 36px rgba(59,130,246,0.34); }
                  }
                  #ra-agent-frame-root {
                    position: fixed;
                    inset: 0;
                    pointer-events: none;
                    z-index: 2147483646;
                    animation: ra-frame-breathe 2.4s ease-in-out infinite;
                    transition: opacity 250ms ease;
                  }
                  #ra-agent-cursor-root {
                    position: fixed;
                    top: 0;
                    left: 0;
                    pointer-events: none;
                    z-index: 2147483647;
                    transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 250ms ease;
                    will-change: transform, opacity;
                  }
                `;
                document.documentElement.appendChild(styleEl);
              }

              let frame = document.getElementById("ra-agent-frame-root");
              if (!frame) {
                frame = document.createElement("div");
                frame.id = "ra-agent-frame-root";
                document.documentElement.appendChild(frame);
              }
              frame.style.opacity = "1";

              let root = document.getElementById("ra-agent-cursor-root");
              if (!root) {
                root = document.createElement("div");
                root.id = "ra-agent-cursor-root";
                root.style.transform = `translate3d(${Math.round(window.innerWidth * 0.5)}px, ${Math.round(window.innerHeight * 0.35)}px, 0)`;
                root.style.opacity = "1";
                root.innerHTML = `
                  <div style="position:relative; display:flex; align-items:flex-start;">
                    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" style="filter:drop-shadow(0 4px 10px rgba(59,130,246,0.55)); animation: ra-cursor-bob 1.6s ease-in-out infinite;">
                      <path d="M5.5 3.5L21.5 13.5L13.5 15.8L10.2 23.5L5.5 3.5Z" fill="url(#raCursorGrad)" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
                      <circle cx="22" cy="6" r="2.2" fill="#60A5FA"/>
                      <defs>
                        <linearGradient id="raCursorGrad" x1="5" y1="3" x2="21" y2="23" gradientUnits="userSpaceOnUse">
                          <stop stop-color="#3B82F6"/>
                          <stop offset="1" stop-color="#8B5CF6"/>
                        </linearGradient>
                      </defs>
                    </svg>
                    <div id="ra-agent-cursor-pill" style="margin-left:6px; margin-top:14px; display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; background:rgba(15,23,42,0.92); color:#F8FAFC; border:1px solid rgba(96,165,250,0.55); box-shadow:0 6px 20px rgba(15,23,42,0.35); font-family:system-ui,-apple-system,sans-serif; font-size:11.5px; font-weight:600; white-space:nowrap; backdrop-filter:blur(8px);">
                      <span style="width:7px; height:7px; border-radius:999px; background:#60A5FA; animation: ra-dot-pulse 1s ease-in-out infinite;"></span>
                      <span id="ra-agent-cursor-text"></span>
                    </div>
                  </div>
                `;
                document.documentElement.appendChild(root);
              }
              root.style.opacity = "1";
              if (window.__raCursorHideTimer) {
                clearTimeout(window.__raCursorHideTimer);
              }
              window.__raCursorHideTimer = setTimeout(() => {
                const el = document.getElementById("ra-agent-cursor-root");
                const fr = document.getElementById("ra-agent-frame-root");
                if (el) el.style.opacity = "0";
                if (fr) fr.style.opacity = "0";
              }, 4000);
              return root;
            }

            function moveCursor(x, y, labelText) {
              const root = ensureCursor();
              const textEl = document.getElementById("ra-agent-cursor-text");
              if (textEl) textEl.textContent = `${name} • ${labelText}`;
              const clampedX = Math.max(8, Math.min(window.innerWidth - 36, Math.round(x)));
              const clampedY = Math.max(8, Math.min(window.innerHeight - 36, Math.round(y)));
              root.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0)`;
            }

            function spawnRipple(x, y) {
              const ring = document.createElement("div");
              ring.style.cssText = `
                position: fixed;
                left: ${Math.round(x)}px;
                top: ${Math.round(y)}px;
                width: 24px;
                height: 24px;
                border-radius: 999px;
                border: 2.5px solid #60A5FA;
                background: rgba(96, 165, 250, 0.22);
                pointer-events: none;
                z-index: 2147483647;
                animation: ra-sparkle-pop 520ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
              `;
              document.documentElement.appendChild(ring);
              setTimeout(() => ring.remove(), 550);
            }

            function flashOutline(el, color) {
              const prev = el.style.outline;
              const prevOffset = el.style.outlineOffset;
              el.style.outline = `2.5px solid ${color}`;
              el.style.outlineOffset = "2px";
              setTimeout(() => {
                el.style.outline = prev;
                el.style.outlineOffset = prevOffset;
              }, 1400);
            }

            const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

            if (act.type === "scroll") {
              const dir = act.direction || "down";
              const amount = Math.min(Math.max(Number(act.amount) || 520, 120), 2000);
              moveCursor(window.innerWidth * 0.55, window.innerHeight * 0.45, `Scrolling ${dir}`);
              await waitMs(220);
              if (dir === "top") {
                window.scrollTo({ top: 0, behavior: "smooth" });
              } else if (dir === "bottom") {
                window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
              } else if (dir === "up") {
                window.scrollBy({ top: -amount, behavior: "smooth" });
              } else {
                window.scrollBy({ top: amount, behavior: "smooth" });
              }
              await waitMs(420);
              return { ok: true, detail: `Scrolled ${dir}` };
            }

            if (act.type === "click") {
              const selector = act.targetId
                ? `[data-ra-el="${CSS.escape(act.targetId)}"], [data-ra-field="${CSS.escape(act.targetId)}"]`
                : "";
              const el = selector ? document.querySelector(selector) : null;
              if (!el) {
                return { ok: false, error: `Could not find "${act.label || act.targetId}" on this page.` };
              }
              const meta = `${el.getAttribute("aria-label") || ""} ${el.getAttribute("name") || ""} ${el.getAttribute("id") || ""} ${el.innerText || ""}`;
              if (SENSITIVE_RE.test(meta)) {
                return { ok: false, error: "Blocked clicking a sensitive field or control." };
              }

              el.scrollIntoView({ behavior: "smooth", block: "center" });
              await waitMs(260);
              const rect = el.getBoundingClientRect();
              const cx = rect.left + rect.width / 2;
              const cy = rect.top + rect.height / 2;
              const shortLabel = (act.label || el.innerText || "button").trim().slice(0, 28);

              moveCursor(cx, cy, `Clicking "${shortLabel}"`);
              await waitMs(420);
              spawnRipple(cx, cy);
              flashOutline(el, "#3B82F6");

              const role = el.getAttribute("role") || "";
              const needsRealClick = Boolean(act.useRealClick) || role === "button" || role === "menuitem" || role === "tab" || role === "option";

              if (!needsRealClick) {
                el.focus?.();
                el.click();
              }

              await waitMs(180);
              return {
                ok: true,
                needsRealClick,
                cx: Math.round(cx),
                cy: Math.round(cy),
                detail: `Clicked "${shortLabel}"`,
              };
            }

            if (act.type === "fill" || act.type === "select") {
              const el = act.fieldId
                ? document.querySelector(`[data-ra-field="${CSS.escape(act.fieldId)}"]`)
                : null;
              if (!el || el.disabled || el.readOnly) {
                return { ok: false, error: `Field "${act.label || act.fieldId}" is not editable.` };
              }
              const tag = el.tagName.toLowerCase();
              const inputType = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : "";
              if (inputType === "password" || inputType === "hidden") {
                return { ok: false, error: "Blocked filling a sensitive field." };
              }
              const meta = `${el.getAttribute("name") || ""} ${el.getAttribute("id") || ""} ${el.getAttribute("aria-label") || ""} ${el.getAttribute("placeholder") || ""}`;
              if (SENSITIVE_RE.test(meta)) {
                return { ok: false, error: "Blocked filling a sensitive field." };
              }

              el.scrollIntoView({ behavior: "smooth", block: "center" });
              await waitMs(220);
              const rect = el.getBoundingClientRect();
              const cx = rect.left + Math.min(rect.width * 0.4, 80);
              const cy = rect.top + rect.height / 2;
              const shortLabel = (act.label || "field").trim().slice(0, 24);

              moveCursor(cx, cy, `Typing in "${shortLabel}"`);
              await waitMs(380);
              spawnRipple(cx, cy);
              flashOutline(el, "#10B981");

              el.focus();
              if (tag === "input" || tag === "textarea") {
                const proto =
                  tag === "textarea"
                    ? window.HTMLTextAreaElement.prototype
                    : window.HTMLInputElement.prototype;
                const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
                if (setter) setter.call(el, act.value ?? "");
                else el.value = act.value ?? "";
                el.dispatchEvent(new Event("input", { bubbles: true }));
                el.dispatchEvent(new Event("change", { bubbles: true }));
              } else if (tag === "select") {
                const targetVal = String(act.value ?? "");
                const matchedOpt = Array.from(el.options).find(
                  (o) => o.value === targetVal || o.text.trim().toLowerCase() === targetVal.toLowerCase(),
                );
                el.value = matchedOpt ? matchedOpt.value : targetVal;
                el.dispatchEvent(new Event("change", { bubbles: true }));
              } else if (el.isContentEditable) {
                el.innerText = act.value ?? "";
                el.dispatchEvent(new InputEvent("input", { bubbles: true, data: act.value ?? "" }));
              } else {
                return { ok: false, error: "Unsupported field type." };
              }

              await waitMs(200);
              return { ok: true, detail: `Filled "${shortLabel}"` };
            }

            if (act.type === "drag") {
              const sourceEl = act.sourceId
                ? document.querySelector(`[data-ra-el="${CSS.escape(act.sourceId)}"]`)
                : null;
              const targetEl = act.targetId
                ? document.querySelector(`[data-ra-el="${CSS.escape(act.targetId)}"]`)
                : null;
              if (!sourceEl) {
                return { ok: false, error: `Could not find item "${act.sourceId}" to drag.` };
              }
              if (!targetEl) {
                return { ok: false, error: `Could not find drop target "${act.targetId}".` };
              }

              sourceEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
              await waitMs(260);
              const sRect = sourceEl.getBoundingClientRect();
              const sx = Math.round(sRect.left + sRect.width / 2);
              const sy = Math.round(sRect.top + sRect.height / 2);

              moveCursor(sx, sy, "Grabbing card...");
              await waitMs(380);
              spawnRipple(sx, sy);
              flashOutline(sourceEl, "#3B82F6");

              targetEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
              await waitMs(260);
              const sRect2 = sourceEl.getBoundingClientRect();
              const tRect = targetEl.getBoundingClientRect();
              const sx2 = Math.round(sRect2.left + sRect2.width / 2);
              const sy2 = Math.round(sRect2.top + sRect2.height / 2);
              const tx = Math.round(tRect.left + tRect.width / 2);
              const ty = Math.round(tRect.top + Math.min(tRect.height / 2, 90));

              const shortLabel = (act.label || "Moving item").trim().slice(0, 28);
              moveCursor(tx, ty, shortLabel);
              await waitMs(450);
              spawnRipple(tx, ty);
              flashOutline(targetEl, "#10B981");

              return {
                ok: true,
                needsRealDrag: true,
                sx: sx2,
                sy: sy2,
                tx,
                ty,
                detail: shortLabel,
              };
            }

            if (act.type === "click_at") {
              const xPct = Math.max(0, Math.min(100, Number(act.x) || 0));
              const yPct = Math.max(0, Math.min(100, Number(act.y) || 0));
              const cx = Math.round((xPct / 100) * window.innerWidth);
              const cy = Math.round((yPct / 100) * window.innerHeight);
              const shortLabel = (act.label || "Clicking spot").trim().slice(0, 28);
              moveCursor(cx, cy, `Clicking "${shortLabel}"`);
              await waitMs(380);
              spawnRipple(cx, cy);
              return {
                ok: true,
                needsRealClick: true,
                cx,
                cy,
                detail: `Clicked "${shortLabel}"`,
              };
            }

            if (act.type === "draw") {
              const rawStrokes = Array.isArray(act.strokes) ? act.strokes : [];
              const pixelStrokes = rawStrokes
                .slice(0, 20)
                .map((stroke) =>
                  Array.isArray(stroke)
                    ? stroke
                        .slice(0, 60)
                        .map((pt) => ({
                          x: Math.round((Math.max(0, Math.min(100, Number(pt?.x) || 0)) / 100) * window.innerWidth),
                          y: Math.round((Math.max(0, Math.min(100, Number(pt?.y) || 0)) / 100) * window.innerHeight),
                        }))
                    : [],
                )
                .filter((s) => s.length >= 2);

              if (pixelStrokes.length === 0) {
                return { ok: false, error: "No valid drawing strokes provided." };
              }

              const shortLabel = (act.label || "Drawing").trim().slice(0, 28);
              const firstPt = pixelStrokes[0][0];
              moveCursor(firstPt.x, firstPt.y, shortLabel);
              await waitMs(340);
              spawnRipple(firstPt.x, firstPt.y);

              return {
                ok: true,
                needsRealStrokes: true,
                pixelStrokes,
                detail: shortLabel,
              };
            }

            if (act.type === "type_text") {
              const textVal = typeof act.text === "string" ? act.text : "";
              if (!textVal) {
                return { ok: false, error: "No text provided to type." };
              }
              const shortLabel = (act.label || `Typing "${textVal.slice(0, 18)}"`).trim().slice(0, 28);
              let clickCoords = null;
              if (typeof act.x === "number" && typeof act.y === "number") {
                const cx = Math.round((Math.max(0, Math.min(100, act.x)) / 100) * window.innerWidth);
                const cy = Math.round((Math.max(0, Math.min(100, act.y)) / 100) * window.innerHeight);
                clickCoords = { cx, cy };
                moveCursor(cx, cy, shortLabel);
                await waitMs(360);
                spawnRipple(cx, cy);
              } else {
                moveCursor(window.innerWidth * 0.5, window.innerHeight * 0.45, shortLabel);
                await waitMs(220);
              }
              return {
                ok: true,
                needsRealType: true,
                textVal,
                clickCoords,
                detail: shortLabel,
              };
            }

            if (act.type === "press_key") {
              const keyVal = typeof act.key === "string" ? act.key.trim() : "";
              if (!keyVal) {
                return { ok: false, error: "No key provided." };
              }
              const shortLabel = (act.label || `Pressing ${keyVal}`).trim().slice(0, 28);
              moveCursor(window.innerWidth * 0.5, window.innerHeight * 0.45, shortLabel);
              await waitMs(180);
              return {
                ok: true,
                needsRealKey: true,
                keyVal,
                keyOpts: {
                  ctrl: Boolean(act.ctrl),
                  shift: Boolean(act.shift),
                  alt: Boolean(act.alt),
                  meta: Boolean(act.meta),
                },
                detail: shortLabel,
              };
            }

            if (act.type === "hover" || act.type === "double_click" || act.type === "right_click") {
              let cx = 0;
              let cy = 0;
              let targetEl = null;
              if (act.targetId) {
                targetEl = document.querySelector(
                  `[data-ra-el="${CSS.escape(act.targetId)}"], [data-ra-field="${CSS.escape(act.targetId)}"]`,
                );
                if (!targetEl) {
                  return { ok: false, error: `Could not find "${act.label || act.targetId}" on this page.` };
                }
                targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
                await waitMs(220);
                const r = targetEl.getBoundingClientRect();
                cx = Math.round(r.left + r.width / 2);
                cy = Math.round(r.top + r.height / 2);
              } else if (typeof act.x === "number" && typeof act.y === "number") {
                cx = Math.round((Math.max(0, Math.min(100, act.x)) / 100) * window.innerWidth);
                cy = Math.round((Math.max(0, Math.min(100, act.y)) / 100) * window.innerHeight);
              } else {
                return { ok: false, error: "Target element or coordinates required." };
              }

              const verb =
                act.type === "hover"
                  ? "Hovering"
                  : act.type === "double_click"
                    ? "Double-clicking"
                    : "Right-clicking";
              const shortLabel = (act.label || verb).trim().slice(0, 28);
              moveCursor(cx, cy, `${verb} "${shortLabel}"`);
              await waitMs(380);
              if (act.type !== "hover") {
                spawnRipple(cx, cy);
              }
              if (targetEl) {
                flashOutline(targetEl, "#3B82F6");
                if (act.type === "hover") {
                  targetEl.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
                  targetEl.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
                }
              }

              return {
                ok: true,
                needsRealClick: true,
                cx,
                cy,
                mouseOpts: {
                  hoverOnly: act.type === "hover",
                  clickCount: act.type === "double_click" ? 2 : 1,
                  button: act.type === "right_click" ? "right" : "left",
                },
                detail: `${verb} "${shortLabel}"`,
              };
            }

            if (act.type === "clipboard") {
              const op = act.operation || "copy";
              const shortLabel = (act.label || `Clipboard ${op}`).trim().slice(0, 28);
              moveCursor(window.innerWidth * 0.5, window.innerHeight * 0.45, shortLabel);
              await waitMs(180);
              if (op === "paste" && typeof act.text === "string" && act.text.length > 0) {
                return {
                  ok: true,
                  needsRealType: true,
                  textVal: act.text,
                  clickCoords: null,
                  detail: shortLabel,
                };
              }
              const keyMap = { copy: "c", paste: "v", select_all: "a" };
              return {
                ok: true,
                needsRealKey: true,
                keyVal: keyMap[op] || "c",
                keyOpts: { ctrl: true },
                detail: shortLabel,
              };
            }

            return { ok: false, error: `Unsupported action type: ${act.type}` };
          },
        });

        const res = execResults?.[0]?.result;
        if (!res) {
          sendResponse({ ok: false, error: "Could not run browser step." });
          return;
        }
        if (
          res.ok &&
          res.needsRealDrag &&
          typeof res.sx === "number" &&
          typeof res.sy === "number" &&
          typeof res.tx === "number" &&
          typeof res.ty === "number"
        ) {
          const dragged = await dispatchRealDrag(tab.id, res.sx, res.sy, res.tx, res.ty);
          // Also dispatch HTML5 DragEvents for native draggable="true" boards if needed.
          await chrome.scripting
            .executeScript({
              target: { tabId: tab.id },
              args: [action.sourceId, action.targetId, dragged],
              func: (sid, tid) => {
                const src = document.querySelector(`[data-ra-el="${CSS.escape(sid)}"]`);
                const dst = document.querySelector(`[data-ra-el="${CSS.escape(tid)}"]`);
                if (!src || !dst) return;
                if (src.getAttribute("draggable") === "true" || src.closest('[draggable="true"]')) {
                  try {
                    const dt = new DataTransfer();
                    src.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
                    dst.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }));
                    dst.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
                    dst.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
                    src.dispatchEvent(new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: dt }));
                  } catch {
                    // Ignore if DataTransfer is restricted.
                  }
                }
              },
            })
            .catch(() => {});
          await sleep(280);
        } else if (res.ok && res.needsRealStrokes && Array.isArray(res.pixelStrokes)) {
          const drawn = await dispatchRealStrokes(tab.id, res.pixelStrokes);
          const lastStroke = res.pixelStrokes[res.pixelStrokes.length - 1];
          const endPt = lastStroke?.[lastStroke.length - 1];
          if (endPt) {
            await chrome.scripting
              .executeScript({
                target: { tabId: tab.id },
                args: [endPt.x, endPt.y, action.label || "Finished drawing"],
                func: (ex, ey, lbl) => {
                  const root = document.getElementById("ra-agent-cursor-root");
                  const textEl = document.getElementById("ra-agent-cursor-text");
                  if (root) {
                    root.style.transform = `translate3d(${Math.round(ex)}px, ${Math.round(ey)}px, 0)`;
                  }
                  if (textEl) textEl.textContent = `Gaia • ${String(lbl).slice(0, 28)}`;
                },
              })
              .catch(() => {});
          }
          if (!drawn) {
            sendResponse({ ok: false, error: "Could not draw on canvas (debugger permission needed)." });
            return;
          }
          await sleep(200);
        } else if (res.ok && res.needsRealType && typeof res.textVal === "string") {
          const typed = await dispatchRealTypeText(tab.id, res.textVal, res.clickCoords);
          if (!typed) {
            sendResponse({ ok: false, error: "Could not type text into the page." });
            return;
          }
          await sleep(180);
        } else if (res.ok && res.needsRealKey && typeof res.keyVal === "string") {
          const pressed = await dispatchRealKey(tab.id, res.keyVal, res.keyOpts);
          if (!pressed) {
            sendResponse({ ok: false, error: "Could not press key on the page." });
            return;
          }
          await sleep(180);
        } else if (res.ok && res.needsRealClick && typeof res.cx === "number" && typeof res.cy === "number") {
          const clicked = await dispatchRealClick(tab.id, res.cx, res.cy, res.mouseOpts);
          if (!clicked && action.targetId && !res.mouseOpts?.hoverOnly) {
            // Fallback to DOM click if debugger attach was declined or unavailable.
            await chrome.scripting
              .executeScript({
                target: { tabId: tab.id },
                args: [action.targetId],
                func: (tid) => {
                  const el = document.querySelector(`[data-ra-el="${CSS.escape(tid)}"]`);
                  if (el) {
                    el.focus?.();
                    el.click();
                  }
                },
              })
              .catch(() => {});
          }
          await sleep(220);
        }
        sendResponse(res);
        return;
      }

      sendResponse({ ok: false, error: "Unknown message type." });
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : "Extension request failed.",
      });
    }
  })();
  return true;
});
