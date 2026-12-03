import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright-core";

const PORT = Number(process.env.BROWSER_GATEWAY_PORT ?? 3216);
const GATEWAY_SECRET = process.env.BROWSER_GATEWAY_SECRET?.trim() || "";
const VIEWPORT = { width: 1280, height: 800 };
const IDLE_TTL_MS = 15 * 60 * 1000;
const MAX_SESSIONS = 10;

function findBrowserExecutable() {
  const fromEnv = process.env.BROWSER_EXECUTABLE_PATH?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function isBlockedHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h === "::1" ||
    h === "::" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localdomain")
  ) {
    return true;
  }
  if (/^(fc|fd|fe80|::ffff:)/i.test(h)) return true;
  if (/^(0x[0-9a-f]+|\d+)$/i.test(h)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function badRequest(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

function validatePublicUrl(rawUrl) {
  let candidate = String(rawUrl ?? "").trim();
  if (!candidate) throw badRequest("URL is required");
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw badRequest("Enter a valid http:// or https:// URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw badRequest("Only http:// and https:// URLs are allowed");
  }
  if (isBlockedHost(parsed.hostname)) {
    throw badRequest("Local or private network URLs are blocked");
  }
  return parsed.toString();
}

let browserPromise = null;
async function getBrowser() {
  if (!browserPromise) {
    const executablePath = findBrowserExecutable();
    browserPromise = chromium
      .launch({
        headless: true,
        ...(executablePath ? { executablePath } : {}),
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  return browserPromise;
}

/** @type {Map<string, { context: any; page: any; lastUsed: number; elements: any[] }>} */
const sessions = new Map();

async function closeSession(sessionId) {
  const entry = sessions.get(sessionId);
  if (!entry) return;
  sessions.delete(sessionId);
  await entry.context.close().catch(() => {});
}

setInterval(() => {
  const cutoff = Date.now() - IDLE_TTL_MS;
  for (const [id, s] of sessions.entries()) {
    if (s.lastUsed < cutoff) void closeSession(id);
  }
}, 60_000).unref();

async function getOrCreateSession(sessionId) {
  const safeId = String(sessionId || "default").slice(0, 120);
  const existing = sessions.get(safeId);
  if (existing && !existing.page.isClosed()) {
    existing.lastUsed = Date.now();
    return existing;
  }
  if (sessions.size >= MAX_SESSIONS) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
    if (oldest) await closeSession(oldest[0]);
  }
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: VIEWPORT,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const entry = { context, page, lastUsed: Date.now(), elements: [] };
  sessions.set(safeId, entry);
  return entry;
}

async function assertPageUrlAllowed(page) {
  const current = page.url();
  if (current && current.startsWith("http")) {
    try {
      validatePublicUrl(current);
    } catch (err) {
      await page.goto("about:blank").catch(() => {});
      throw err;
    }
  }
}

async function capturePageState(entry) {
  const { page } = entry;
  await assertPageUrlAllowed(page);
  entry.lastUsed = Date.now();
  const url = page.url();
  const title = await page.title().catch(() => "");

  const snapshot = await page
    .evaluate(() => {
      const text = (document.body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 12_000);
      const nodes = Array.from(
        document.querySelectorAll(
          'a[href], button, input, textarea, select, [role="button"], [role="link"]',
        ),
      );
      const elements = [];
      for (const el of nodes) {
        if (elements.length >= 40) break;
        const rect = el.getBoundingClientRect();
        if (rect.width < 4 || rect.height < 4) continue;
        if (rect.bottom < 0 || rect.top > window.innerHeight * 2) continue;
        const style = window.getComputedStyle(el);
        if (style.visibility === "hidden" || style.display === "none") continue;
        const label = (
          el.getAttribute("aria-label") ||
          el.getAttribute("placeholder") ||
          el.textContent ||
          el.getAttribute("value") ||
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 80);
        elements.push({
          index: elements.length + 1,
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute("type") || undefined,
          label: label || el.tagName.toLowerCase(),
          href: el.getAttribute("href") || undefined,
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.top + rect.height / 2),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
      return { text, elements };
    })
    .catch(() => ({ text: "", elements: [] }));

  entry.elements = snapshot.elements;
  const docHeight = await page
    .evaluate(() => Math.min(4800, Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0, 800)))
    .catch(() => VIEWPORT.height);
  const buf = await page
    .screenshot({
      type: "jpeg",
      quality: 75,
      clip: { x: 0, y: 0, width: VIEWPORT.width, height: docHeight },
    })
    .catch(() => page.screenshot({ type: "jpeg", quality: 75 }).catch(() => null));
  const screenshotDataUrl = buf ? `data:image/jpeg;base64,${buf.toString("base64")}` : undefined;

  return {
    ok: true,
    url,
    title: title || url,
    text: snapshot.text,
    interactiveElements: snapshot.elements,
    screenshotDataUrl,
    viewport: { width: VIEWPORT.width, height: docHeight },
  };
}

const ALLOWED_ORIGINS = new Set(
  [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    process.env.SITE_URL?.trim(),
    process.env.ALLOWED_ORIGIN?.trim(),
  ]
    .filter(Boolean)
    .map((u) => {
      try {
        return new URL(u).origin;
      } catch {
        return null;
      }
    })
    .filter(Boolean),
);

function getAllowedOrigin(req) {
  const origin = typeof req?.headers?.origin === "string" ? req.headers.origin : "";
  return ALLOWED_ORIGINS.has(origin) ? origin : "http://localhost:5173";
}

function sendJson(res, status, data, req) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": getAllowedOrigin(req),
    Vary: "Origin",
    "Access-Control-Allow-Headers": "Content-Type, x-browser-gateway-secret",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 512_000) {
      req.destroy();
      throw badRequest("Request body too large");
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw badRequest("Invalid JSON");
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": getAllowedOrigin(req),
      Vary: "Origin",
      "Access-Control-Allow-Headers": "Content-Type, x-browser-gateway-secret",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    });
    res.end();
    return;
  }

  if (GATEWAY_SECRET && req.headers["x-browser-gateway-secret"] !== GATEWAY_SECRET) {
    sendJson(res, 401, { ok: false, error: "Unauthorized" }, req);
    return;
  }

  const reqPath = (req.url || "/").split("?")[0];
  try {
    if (req.method === "GET" && reqPath === "/health") {
      sendJson(res, 200, { ok: true, engine: "chromium", sessions: sessions.size }, req);
      return;
    }

    if (req.method !== "POST") {
      sendJson(res, 404, { ok: false, error: "Not found" }, req);
      return;
    }

    const body = await readJsonBody(req);
    const sessionId = String(body.sessionId || "default");

    if (reqPath === "/session/close") {
      await closeSession(sessionId);
      sendJson(res, 200, { ok: true }, req);
      return;
    }

    const entry = await getOrCreateSession(sessionId);
    const { page } = entry;

    if (reqPath === "/session/navigate") {
      const targetUrl = validatePublicUrl(body.url);
      await page.goto(targetUrl, { waitUntil: "load", timeout: 15_000 }).catch(() =>
        page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 15_000 }),
      );
      await assertPageUrlAllowed(page);
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(800);
      sendJson(res, 200, await capturePageState(entry), req);
      return;
    }

    if (reqPath === "/session/state") {
      if (body.url && (page.url() === "about:blank" || !page.url().startsWith("http"))) {
        const targetUrl = validatePublicUrl(body.url);
        await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 15_000 });
        await assertPageUrlAllowed(page);
        await page.waitForTimeout(600);
      }
      sendJson(res, 200, await capturePageState(entry), req);
      return;
    }

    if (reqPath === "/session/act") {
      const action = String(body.action || "");
      let targetX = typeof body.x === "number" ? body.x : undefined;
      let targetY = typeof body.y === "number" ? body.y : undefined;

      if (typeof body.elementIndex === "number") {
        const match = entry.elements.find((el) => el.index === body.elementIndex);
        if (!match) {
          sendJson(res, 400, { ok: false, error: `Element #${body.elementIndex} not found` }, req);
          return;
        }
        targetX = match.x;
        targetY = match.y;
      }

      if (action === "click") {
        if (typeof body.selector === "string" && body.selector.trim()) {
          await page.locator(body.selector.trim()).first().click({ timeout: 5000 });
        } else if (typeof targetX === "number" && typeof targetY === "number") {
          const scrollY = await page.evaluate((y) => {
            if (y > window.innerHeight - 20 || y < window.scrollY) {
              window.scrollTo(0, Math.max(0, y - Math.floor(window.innerHeight / 2)));
            }
            return window.scrollY;
          }, targetY);
          await page.waitForTimeout(150);
          await page.mouse.click(targetX, Math.max(1, targetY - scrollY));
        } else {
          sendJson(res, 400, { ok: false, error: "Provide x/y, elementIndex, or selector to click" }, req);
          return;
        }
        await page.waitForTimeout(500);
      } else if (action === "type") {
        const text = String(body.text ?? "");
        if (typeof body.selector === "string" && body.selector.trim()) {
          await page.locator(body.selector.trim()).first().fill(text, { timeout: 5000 });
        } else if (typeof targetX === "number" && typeof targetY === "number") {
          await page.mouse.click(targetX, targetY);
          await page.keyboard.type(text, { delay: 15 });
        } else {
          await page.keyboard.type(text, { delay: 15 });
        }
        if (body.submit) {
          await page.keyboard.press("Enter");
          await page.waitForTimeout(600);
        } else {
          await page.waitForTimeout(250);
        }
      } else if (action === "press") {
        await page.keyboard.press(String(body.key || "Enter"));
        await page.waitForTimeout(400);
      } else if (action === "scroll") {
        const deltaY =
          typeof body.deltaY === "number"
            ? body.deltaY
            : body.direction === "up"
              ? -480
              : 480;
        await page.mouse.wheel(0, deltaY);
        await page.waitForTimeout(300);
      } else if (action === "back") {
        await page.goBack({ waitUntil: "domcontentloaded", timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(400);
      } else if (action === "forward") {
        await page.goForward({ waitUntil: "domcontentloaded", timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(400);
      } else if (action === "reload") {
        await page.reload({ waitUntil: "domcontentloaded", timeout: 12000 });
        await page.waitForTimeout(500);
      } else {
        sendJson(res, 400, { ok: false, error: `Unsupported browser action: ${action}` }, req);
        return;
      }

      sendJson(res, 200, await capturePageState(entry), req);
      return;
    }

    sendJson(res, 404, { ok: false, error: "Unknown endpoint" }, req);
  } catch (err) {
    const status = err && typeof err === "object" && "statusCode" in err && err.statusCode === 400 ? 400 : 500;
    if (status === 500) {
      console.error("[browser-gateway] request failed:", err);
    }
    sendJson(res, status, {
      ok: false,
      error: status === 400 && err instanceof Error ? err.message : "Browser gateway error",
    }, req);
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[browser-gateway] Listening on http://127.0.0.1:${PORT}`);
});
