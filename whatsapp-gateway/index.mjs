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

function sanitizeId(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^a-zA-Z0-9_-]/g, "");
}

function makeSessionKey(kind, entityId) {
  return kind === "channel" ? `ch_${entityId}` : entityId;
}

function sessionIdentityPayload(kind, entityId) {
  return kind === "channel" ? { channelId: entityId } : { agentId: entityId };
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

async function syncStatus(kind, entityId, state) {
  try {
    await postConvex("/webhooks/whatsapp/status", {
      ...sessionIdentityPayload(kind, entityId),
      ...state,
    });
  } catch (err) {
    console.error(`[wa-gateway] status sync error for ${kind}:${entityId}:`, err.message);
  }
}

async function startSession(entityId, kind = "agent") {
  const safeId = sanitizeId(entityId);
  if (!safeId) throw new Error("Invalid session id");

  const sessionKey = makeSessionKey(kind, safeId);
  const existing = sessions.get(sessionKey);
  if (existing && (existing.status === "connected" || existing.status === "qr_ready")) {
    return existing;
  }

  const sessionDir = path.join(SESSIONS_DIR, sessionKey);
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
    browser: Browsers.ubuntu("OMNI-COWORK"),
    printQRInTerminal: false,
    syncFullHistory: false,
  });

  const entry = {
    sessionKey,
    kind,
    entityId: safeId,
    ...(kind === "channel" ? { channelId: safeId } : { agentId: safeId }),
    sock,
    status: "disconnected",
    qrDataUrl: undefined,
    phoneNumber: undefined,
    displayName: undefined,
    manualDisconnect: false,
  };
  sessions.set(sessionKey, entry);

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      try {
        const qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
        entry.status = "qr_ready";
        entry.qrDataUrl = qrDataUrl;
        await syncStatus(kind, safeId, { status: "qr_ready", qrDataUrl });
      } catch (err) {
        console.error(`[wa-gateway] QR error for ${sessionKey}:`, err.message);
      }
    }

    if (connection === "open") {
      entry.status = "connected";
      entry.qrDataUrl = undefined;
      entry.phoneNumber = formatPhoneFromJid(sock.user?.id);
      entry.displayName = sock.user?.name || undefined;
      console.log(`[wa-gateway] Connected ${sessionKey} (${entry.phoneNumber || "unknown"})`);
      await syncStatus(kind, safeId, {
        status: "connected",
        phoneNumber: entry.phoneNumber,
        displayName: entry.displayName,
      });
    }

    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;

      if (entry.manualDisconnect || loggedOut) {
        sessions.delete(sessionKey);
        if (loggedOut) {
          fs.rmSync(sessionDir, { recursive: true, force: true });
        }
        await syncStatus(kind, safeId, { status: "disconnected" });
        return;
      }

      // Transient disconnect — reconnect automatically.
      sessions.delete(sessionKey);
      setTimeout(() => {
        if (fs.existsSync(sessionDir)) {
          void startSession(safeId, kind).catch((err) => {
            console.error(`[wa-gateway] reconnect failed for ${sessionKey}:`, err.message);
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
          ...sessionIdentityPayload(kind, safeId),
          remoteJid,
          isGroup,
          senderName,
          text,
        });
        if (res?.reply) {
          await sock.sendMessage(remoteJid, { text: res.reply });
        }
      } catch (err) {
        console.error(`[wa-gateway] inbound error for ${sessionKey}:`, err.message);
      }
    }
  });

  return entry;
}

async function disconnectSession(entityId, kind = "agent") {
  const safeId = sanitizeId(entityId);
  if (!safeId) return;
  const sessionKey = makeSessionKey(kind, safeId);
  const entry = sessions.get(sessionKey);
  const sessionDir = path.join(SESSIONS_DIR, sessionKey);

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
    sessions.delete(sessionKey);
  }
  fs.rmSync(sessionDir, { recursive: true, force: true });
  await syncStatus(kind, safeId, { status: "disconnected" });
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
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-wa-gateway-secret",
  });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 100_000) {
        req.destroy();
        reject(new Error("Payload too large"));
      }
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
    return sendJson(res, 200, { ok: true }, req);
  }

  if (GATEWAY_SECRET && req.headers["x-wa-gateway-secret"] !== GATEWAY_SECRET) {
    return sendJson(res, 401, { ok: false, error: "Unauthorized" }, req);
  }

  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  const parts = url.pathname.split("/").filter(Boolean);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        sessions: Array.from(sessions.values()).map((s) => ({
          sessionKey: s.sessionKey,
          kind: s.kind,
          ...(s.channelId ? { channelId: s.channelId } : {}),
          ...(s.agentId ? { agentId: s.agentId } : {}),
          status: s.status,
          phoneNumber: s.phoneNumber,
        })),
      }, req);
    }

    const sessionKind =
      parts[0] === "channels" ? "channel" : parts[0] === "sessions" ? "agent" : null;

    if (req.method === "POST" && sessionKind && parts[1] && parts[2] === "connect") {
      const entry = await startSession(parts[1], sessionKind);
      return sendJson(res, 200, {
        ok: true,
        status: entry.status,
        qrDataUrl: entry.qrDataUrl,
        phoneNumber: entry.phoneNumber,
      }, req);
    }

    if (req.method === "POST" && sessionKind && parts[1] && parts[2] === "disconnect") {
      await disconnectSession(parts[1], sessionKind);
      return sendJson(res, 200, { ok: true, status: "disconnected" }, req);
    }

    if (req.method === "POST" && sessionKind && parts[1] && parts[2] === "send") {
      const safeId = sanitizeId(parts[1]);
      const entry = sessions.get(makeSessionKey(sessionKind, safeId));
      if (!entry || entry.status !== "connected") {
        return sendJson(res, 400, { error: "WhatsApp is not connected for this channel yet." }, req);
      }
      const body = await readJson(req);
      const jid = normalizeTargetJid(body.phone);
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!jid || !text) {
        return sendJson(res, 400, { error: "Phone number and message text are required." }, req);
      }
      await entry.sock.sendMessage(jid, { text });
      return sendJson(res, 200, { ok: true }, req);
    }

    return sendJson(res, 404, { error: "Not found" }, req);
  } catch (err) {
    console.error("[wa-gateway] request failed:", err);
    return sendJson(res, 500, { ok: false, error: "WhatsApp gateway error" }, req);
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[wa-gateway] Listening on http://127.0.0.1:${PORT} -> Convex ${CONVEX_SITE_URL}`);
  try {
    const dirs = fs.readdirSync(SESSIONS_DIR, { withFileTypes: true });
    for (const d of dirs) {
      if (d.isDirectory()) {
        const isChannel = d.name.startsWith("ch_");
        const entityId = isChannel ? d.name.slice(3) : d.name;
        const kind = isChannel ? "channel" : "agent";
        void startSession(entityId, kind).catch((err) => {
          console.error(`[wa-gateway] failed restoring ${d.name}:`, err.message);
        });
      }
    }
  } catch {
    // Ignore restore errors.
  }
});
