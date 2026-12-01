import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";

const PORT = Number(process.env.WA_GATEWAY_PORT || 3215);
const CONVEX_SITE_URL = (
  process.env.VITE_CONVEX_SITE_URL ||
  process.env.CONVEX_SITE_URL ||
  "http://127.0.0.1:3211"
).replace(/\/$/, "");
const GATEWAY_SECRET = process.env.WA_GATEWAY_SECRET?.trim() || "";
const SESSIONS_DIR = path.join(process.cwd(), ".whatsapp-sessions");

fs.mkdirSync(SESSIONS_DIR, { recursive: true });

const logger = pino({ level: "silent" });
const sessions = new Map();

function sanitizeAgentId(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^a-zA-Z0-9_-]/g, "");
}

function formatPhoneFromJid(jid) {
  if (!jid) return undefined;
  const userPart = jid.split("@")[0]?.split(":")[0] || "";
  const digits = userPart.replace(/\D/g, "");
  return digits ? `+${digits}` : undefined;
}

function normalizeTargetJid(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  const normalized = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  return `${normalized}@s.whatsapp.net`;
}

function extractMessageText(msg) {
  const m = msg?.message;
  if (!m) return "";
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ""
  ).trim();
}

async function postConvex(route, payload) {
  const headers = { "Content-Type": "application/json" };
  if (GATEWAY_SECRET) headers["x-wa-gateway-secret"] = GATEWAY_SECRET;
  const res = await fetch(`${CONVEX_SITE_URL}${route}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Convex ${route} failed (${res.status}): ${text}`);
  }
  return res.json().catch(() => ({}));
}

async function syncStatus(agentId, state) {
  try {
    await postConvex("/webhooks/whatsapp/status", {
      agentId,
      ...state,
    });
  } catch (err) {
    console.error(`[wa-gateway] status sync error for ${agentId}:`, err.message);
  }
}

async function startSession(agentId) {
  const safeId = sanitizeAgentId(agentId);
  if (!safeId) throw new Error("Invalid agentId");

  const existing = sessions.get(safeId);
  if (existing && (existing.status === "connected" || existing.status === "qr_ready")) {
    return existing;
  }

  const sessionDir = path.join(SESSIONS_DIR, safeId);
  fs.mkdirSync(sessionDir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  let version;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch {
    version = undefined;
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger,
    browser: Browsers.ubuntu("GrowthAgents"),
    printQRInTerminal: false,
    syncFullHistory: false,
  });

  const entry = {
    agentId: safeId,
    sock,
    status: "disconnected",
    qrDataUrl: undefined,
    phoneNumber: undefined,
    displayName: undefined,
    manualDisconnect: false,
  };
  sessions.set(safeId, entry);

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      try {
        const qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
        entry.status = "qr_ready";
        entry.qrDataUrl = qrDataUrl;
        await syncStatus(safeId, { status: "qr_ready", qrDataUrl });
      } catch (err) {
        console.error(`[wa-gateway] QR error for ${safeId}:`, err.message);
      }
    }

    if (connection === "open") {
      entry.status = "connected";
      entry.qrDataUrl = undefined;
      entry.phoneNumber = formatPhoneFromJid(sock.user?.id);
      entry.displayName = sock.user?.name || undefined;
      console.log(`[wa-gateway] Connected ${safeId} (${entry.phoneNumber || "unknown"})`);
      await syncStatus(safeId, {
        status: "connected",
        phoneNumber: entry.phoneNumber,
        displayName: entry.displayName,
      });
    }

    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;

      if (entry.manualDisconnect || loggedOut) {
        sessions.delete(safeId);
        if (loggedOut) {
          fs.rmSync(sessionDir, { recursive: true, force: true });
        }
        await syncStatus(safeId, { status: "disconnected" });
        return;
      }

      // Transient disconnect — reconnect automatically.
      sessions.delete(safeId);
      setTimeout(() => {
        if (fs.existsSync(sessionDir)) {
          void startSession(safeId).catch((err) => {
            console.error(`[wa-gateway] reconnect failed for ${safeId}:`, err.message);
          });
        }
      }, 2500);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      if (!msg.key || msg.key.fromMe) continue;
      const remoteJid = msg.key.remoteJid;
      if (!remoteJid || remoteJid === "status@broadcast") continue;
      const text = extractMessageText(msg);
      if (!text) continue;

      const isGroup = remoteJid.endsWith("@g.us");
      const senderName = msg.pushName || undefined;

      try {
        const res = await postConvex("/webhooks/whatsapp/inbound", {
          agentId: safeId,
          remoteJid,
          isGroup,
          senderName,
          text,
        });
        if (res?.reply) {
          await sock.sendMessage(remoteJid, { text: res.reply });
        }
      } catch (err) {
        console.error(`[wa-gateway] inbound error for ${safeId}:`, err.message);
      }
    }
  });

  return entry;
}

async function disconnectSession(agentId) {
  const safeId = sanitizeAgentId(agentId);
  if (!safeId) return;
  const entry = sessions.get(safeId);
  const sessionDir = path.join(SESSIONS_DIR, safeId);

  if (entry) {
    entry.manualDisconnect = true;
    try {
      await entry.sock.logout();
    } catch {
      try {
        entry.sock.end(undefined);
      } catch {
        // Ignore close errors.
      }
    }
    sessions.delete(safeId);
  }
  fs.rmSync(sessionDir, { recursive: true, force: true });
  await syncStatus(safeId, { status: "disconnected" });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 100_000) reject(new Error("Payload too large"));
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    return sendJson(res, 200, { ok: true });
  }

  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  const parts = url.pathname.split("/").filter(Boolean);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        sessions: Array.from(sessions.values()).map((s) => ({
          agentId: s.agentId,
          status: s.status,
          phoneNumber: s.phoneNumber,
        })),
      });
    }

    if (req.method === "POST" && parts[0] === "sessions" && parts[1] && parts[2] === "connect") {
      const entry = await startSession(parts[1]);
      return sendJson(res, 200, {
        ok: true,
        status: entry.status,
        qrDataUrl: entry.qrDataUrl,
        phoneNumber: entry.phoneNumber,
      });
    }

    if (req.method === "POST" && parts[0] === "sessions" && parts[1] && parts[2] === "disconnect") {
      await disconnectSession(parts[1]);
      return sendJson(res, 200, { ok: true, status: "disconnected" });
    }

    if (req.method === "POST" && parts[0] === "sessions" && parts[1] && parts[2] === "send") {
      const safeId = sanitizeAgentId(parts[1]);
      const entry = sessions.get(safeId);
      if (!entry || entry.status !== "connected") {
        return sendJson(res, 400, { error: "WhatsApp is not connected for this agent yet." });
      }
      const body = await readJson(req);
      const jid = normalizeTargetJid(body.phone);
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!jid || !text) {
        return sendJson(res, 400, { error: "Phone number and message text are required." });
      }
      await entry.sock.sendMessage(jid, { text });
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    return sendJson(res, 500, { error: err instanceof Error ? err.message : "Server error" });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[wa-gateway] Listening on http://127.0.0.1:${PORT} -> Convex ${CONVEX_SITE_URL}`);
  try {
    const dirs = fs.readdirSync(SESSIONS_DIR, { withFileTypes: true });
    for (const d of dirs) {
      if (d.isDirectory()) {
        void startSession(d.name).catch((err) => {
          console.error(`[wa-gateway] failed restoring ${d.name}:`, err.message);
        });
      }
    }
  } catch {
    // Ignore restore errors.
  }
});
