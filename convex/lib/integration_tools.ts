import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ToolDefinition } from "./gateway";

type WorkspaceConn = {
  _id: Id<"workspaceConnections">;
  agentId?: Id<"agents">;
  provider: string;
  accountLabel: string;
  baseUrl?: string;
  accessToken: string;
  refreshToken?: string;
  secondarySecret?: string;
  expiresAt?: number;
};

const SLUG_TO_PROVIDER: Record<string, string> = {
  "growth-crm": "growth_crm",
  notion: "notion",
  trello: "trello",
  github: "github",
  "google-docs": "google",
  "google-drive": "google",
  "google-sheets": "google",
  gmail: "google",
  "google-calendar": "google",
};

const TOOL_DEFS: Record<string, ToolDefinition> = {
  "growth-crm": {
    type: "function",
    function: {
      name: "growth_crm_action",
      description: "Call Growth CRM External Messaging API v1 to list templates or send WhatsApp/WABA messages.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["get_templates", "send_whatsapp_text", "send_whatsapp_template", "send_waba_text"],
          },
          phone: { type: "string", description: "Recipient phone in international format without + or leading 0, e.g. 628123456789" },
          message: { type: "string", description: "Text message to send" },
          templateId: { type: "string", description: "Template ID for template messages" },
          deviceKey: { type: "string", description: "Optional device_key if required by business" },
        },
        required: ["action"],
      },
    },
  },
  notion: {
    type: "function",
    function: {
      name: "notion_action",
      description: "Search Notion pages/databases, read page content, create pages, or append text.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["search", "read_page", "create_page", "append_text"] },
          query: { type: "string" },
          pageId: { type: "string" },
          parentId: { type: "string", description: "Parent page or database ID for create_page" },
          title: { type: "string" },
          text: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  trello: {
    type: "function",
    function: {
      name: "trello_action",
      description: "List Trello boards, lists, and cards, create cards, or move cards across lists.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["list_boards", "list_lists", "list_cards", "create_card", "move_card"],
          },
          boardId: { type: "string" },
          listId: { type: "string" },
          cardId: { type: "string" },
          name: { type: "string" },
          desc: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  github: {
    type: "function",
    function: {
      name: "github_action",
      description: "Search GitHub repositories, list issues, create issues, or add comments.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["search_repos", "list_issues", "create_issue", "comment_issue"],
          },
          query: { type: "string" },
          owner: { type: "string" },
          repo: { type: "string" },
          issueNumber: { type: "number" },
          title: { type: "string" },
          body: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  "google-drive": {
    type: "function",
    function: {
      name: "google_drive_action",
      description: "Search Google Drive files or duplicate an existing file/template.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["search_files", "copy_file"] },
          query: { type: "string" },
          fileId: { type: "string" },
          newTitle: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  "google-docs": {
    type: "function",
    function: {
      name: "google_docs_action",
      description: "Read, create, replace placeholders in, or append text to a Google Doc.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["read_doc", "create_doc", "replace_text", "append_text"] },
          documentId: { type: "string" },
          title: { type: "string" },
          text: { type: "string" },
          replacements: {
            type: "array",
            items: {
              type: "object",
              properties: {
                find: { type: "string" },
                replace: { type: "string" },
              },
              required: ["find", "replace"],
            },
          },
        },
        required: ["action"],
      },
    },
  },
  "google-sheets": {
    type: "function",
    function: {
      name: "google_sheets_action",
      description: "Read ranges, append rows, or update cells in Google Sheets.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["read_range", "append_row", "update_range"] },
          spreadsheetId: { type: "string" },
          range: { type: "string", description: "A1 range like Sheet1!A1:D10" },
          values: {
            type: "array",
            items: { type: "array", items: { type: "string" } },
          },
        },
        required: ["action", "spreadsheetId", "range"],
      },
    },
  },
  gmail: {
    type: "function",
    function: {
      name: "gmail_action",
      description: "Search, read, draft, or send emails via Gmail.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["search_messages", "read_message", "create_draft", "send_email"] },
          query: { type: "string" },
          messageId: { type: "string" },
          to: { type: "string" },
          subject: { type: "string" },
          body: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  "google-calendar": {
    type: "function",
    function: {
      name: "google_calendar_action",
      description: "List upcoming Google Calendar events or create a new event.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list_events", "create_event"] },
          timeMin: { type: "string", description: "ISO datetime" },
          timeMax: { type: "string", description: "ISO datetime" },
          summary: { type: "string" },
          description: { type: "string" },
          startTime: { type: "string", description: "ISO datetime" },
          endTime: { type: "string", description: "ISO datetime" },
        },
        required: ["action"],
      },
    },
  },
};

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function safeFetchJson(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: unknown }> {
  const resp = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  const text = await resp.text().catch(() => "");
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // Keep text fallback
  }
  return { ok: resp.ok, status: resp.status, data };
}

export async function ensureFreshGoogleToken(ctx: ActionCtx, conn: WorkspaceConn): Promise<string> {
  const needsRefresh =
    conn.expiresAt !== undefined && conn.expiresAt - Date.now() < 120_000 && Boolean(conn.refreshToken);
  if (!needsRefresh) return conn.accessToken;

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret || !conn.refreshToken) return conn.accessToken;

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: conn.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!resp.ok) return conn.accessToken;
  const tokens = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!tokens.access_token) return conn.accessToken;

  const nextExpiry = Date.now() + (tokens.expires_in ?? 3600) * 1000;
  await ctx.runMutation(internal.connections.updateAccessTokenInternal, {
    connectionId: conn._id,
    accessToken: tokens.access_token,
    expiresAt: nextExpiry,
  });
  conn.accessToken = tokens.access_token;
  conn.expiresAt = nextExpiry;
  return tokens.access_token;
}

function encodeMimeEmail(to: string, subject: string, body: string): string {
  const raw = [`To: ${to}`, `Subject: ${subject}`, "Content-Type: text/plain; charset=utf-8", "", body].join(
    "\r\n",
  );
  const bytes = new TextEncoder().encode(raw);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function notConnectedMsg(providerLabel: string): string {
  return JSON.stringify({
    error: `${providerLabel} is not connected for this workspace yet. Ask a Workspace Admin to connect ${providerLabel} in Settings -> Connections.`,
  });
}

/** Builds executable integration tools for an agent run, preferring per-agent connection overrides. */
export async function buildIntegrationToolset(
  ctx: ActionCtx,
  workspaceId: Id<"workspaces">,
  enabledSlugs: string[] | undefined,
  agentId?: Id<"agents">,
): Promise<{
  definitions: ToolDefinition[];
  run: (name: string, rawArguments: string) => Promise<string>;
} | undefined> {
  const slugs = [...new Set(enabledSlugs ?? [])].filter((s) => s in TOOL_DEFS);
  if (slugs.length === 0) return undefined;

  const definitions = slugs.map((s) => TOOL_DEFS[s]);
  const connections = (await ctx.runQuery(internal.connections.getAllForWorkspaceInternal, {
    workspaceId,
    agentId,
  })) as WorkspaceConn[];
  const byProvider = new Map<string, WorkspaceConn>();
  for (const c of connections) {
    if (!c.agentId) byProvider.set(c.provider, c);
  }
  if (agentId) {
    for (const c of connections) {
      if (c.agentId === agentId) byProvider.set(c.provider, c);
    }
  }

  const run = async (name: string, rawArguments: string): Promise<string> => {
    const args = parseArgs(rawArguments);
    const action = String(args.action ?? "");

    try {
      if (name === "growth_crm_action") {
        const conn = byProvider.get("growth_crm");
        if (!conn?.baseUrl) return notConnectedMsg("Growth CRM");
        const headers = { "Content-Type": "application/json" };
        const base = conn.baseUrl.replace(/\/$/, "");
        if (action === "get_templates") {
          const res = await safeFetchJson(
            `${base}/api/v1/integration/get-templates?api_key=${encodeURIComponent(conn.accessToken)}`,
          );
          return JSON.stringify(res.data).slice(0, 8000);
        }
        if (action === "send_whatsapp_text") {
          const res = await safeFetchJson(`${base}/api/v1/whatsapp/send-message`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              api_key: conn.accessToken,
              ...(args.deviceKey ? { device_key: String(args.deviceKey) } : {}),
              phone: String(args.phone ?? ""),
              method: "text",
              text: String(args.message ?? ""),
            }),
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
        if (action === "send_whatsapp_template") {
          const res = await safeFetchJson(`${base}/api/v1/whatsapp/send-message`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              api_key: conn.accessToken,
              ...(args.deviceKey ? { device_key: String(args.deviceKey) } : {}),
              phone: String(args.phone ?? ""),
              method: "template",
              template: String(args.templateId ?? ""),
            }),
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
        if (action === "send_waba_text") {
          const res = await safeFetchJson(`${base}/api/v1/waba/messages/simple`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              api_key: conn.accessToken,
              phone: String(args.phone ?? ""),
              type: "text",
              text: String(args.message ?? ""),
            }),
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
      }

      if (name === "notion_action") {
        const conn = byProvider.get("notion");
        if (!conn) return notConnectedMsg("Notion");
        const headers = {
          Authorization: `Bearer ${conn.accessToken}`,
          "Notion-Version": "2022-06-28",
          "Content-Type": "application/json",
        };
        if (action === "search") {
          const res = await safeFetchJson("https://api.notion.com/v1/search", {
            method: "POST",
            headers,
            body: JSON.stringify({ query: String(args.query ?? ""), page_size: 10 }),
          });
          return JSON.stringify(res.data).slice(0, 8000);
        }
        if (action === "read_page") {
          const pid = encodeURIComponent(String(args.pageId ?? ""));
          const res = await safeFetchJson(`https://api.notion.com/v1/blocks/${pid}/children?page_size=50`, {
            headers,
          });
          return JSON.stringify(res.data).slice(0, 8000);
        }
        if (action === "create_page") {
          const res = await safeFetchJson("https://api.notion.com/v1/pages", {
            method: "POST",
            headers,
            body: JSON.stringify({
              parent: { page_id: String(args.parentId ?? "") },
              properties: { title: [{ text: { content: String(args.title ?? "Untitled") } }] },
              children: args.text
                ? [
                    {
                      object: "block",
                      type: "paragraph",
                      paragraph: { rich_text: [{ text: { content: String(args.text) } }] },
                    },
                  ]
                : [],
            }),
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
        if (action === "append_text") {
          const pid = encodeURIComponent(String(args.pageId ?? ""));
          const res = await safeFetchJson(`https://api.notion.com/v1/blocks/${pid}/children`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({
              children: [
                {
                  object: "block",
                  type: "paragraph",
                  paragraph: { rich_text: [{ text: { content: String(args.text ?? "") } }] },
                },
              ],
            }),
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
      }

      if (name === "trello_action") {
        const conn = byProvider.get("trello");
        if (!conn || !conn.secondarySecret) return notConnectedMsg("Trello");
        const auth = `key=${encodeURIComponent(conn.accessToken)}&token=${encodeURIComponent(conn.secondarySecret)}`;
        if (action === "list_boards") {
          const res = await safeFetchJson(`https://api.trello.com/1/members/me/boards?fields=name,url&${auth}`);
          return JSON.stringify(res.data).slice(0, 8000);
        }
        if (action === "list_lists") {
          const bid = encodeURIComponent(String(args.boardId ?? ""));
          const res = await safeFetchJson(`https://api.trello.com/1/boards/${bid}/lists?${auth}`);
          return JSON.stringify(res.data).slice(0, 8000);
        }
        if (action === "list_cards") {
          const lid = encodeURIComponent(String(args.listId ?? ""));
          const res = await safeFetchJson(`https://api.trello.com/1/lists/${lid}/cards?${auth}`);
          return JSON.stringify(res.data).slice(0, 8000);
        }
        if (action === "create_card") {
          const params = new URLSearchParams({
            idList: String(args.listId ?? ""),
            name: String(args.name ?? "New card"),
            desc: String(args.desc ?? ""),
          });
          const res = await safeFetchJson(`https://api.trello.com/1/cards?${auth}&${params.toString()}`, {
            method: "POST",
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
        if (action === "move_card") {
          const cid = encodeURIComponent(String(args.cardId ?? ""));
          const params = new URLSearchParams({ idList: String(args.listId ?? "") });
          const res = await safeFetchJson(`https://api.trello.com/1/cards/${cid}?${auth}&${params.toString()}`, {
            method: "PUT",
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
      }

      if (name === "github_action") {
        const conn = byProvider.get("github");
        if (!conn) return notConnectedMsg("GitHub");
        const headers = {
          Authorization: `Bearer ${conn.accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "OMNI-COWORK",
          "Content-Type": "application/json",
        };
        if (action === "search_repos") {
          const q = encodeURIComponent(String(args.query ?? ""));
          const res = await safeFetchJson(`https://api.github.com/search/repositories?q=${q}&per_page=10`, {
            headers,
          });
          return JSON.stringify(res.data).slice(0, 8000);
        }
        if (action === "list_issues") {
          const o = encodeURIComponent(String(args.owner ?? ""));
          const r = encodeURIComponent(String(args.repo ?? ""));
          const res = await safeFetchJson(`https://api.github.com/repos/${o}/${r}/issues?per_page=15`, {
            headers,
          });
          return JSON.stringify(res.data).slice(0, 8000);
        }
        if (action === "create_issue") {
          const o = encodeURIComponent(String(args.owner ?? ""));
          const r = encodeURIComponent(String(args.repo ?? ""));
          const res = await safeFetchJson(`https://api.github.com/repos/${o}/${r}/issues`, {
            method: "POST",
            headers,
            body: JSON.stringify({ title: args.title, body: args.body }),
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
        if (action === "comment_issue") {
          const o = encodeURIComponent(String(args.owner ?? ""));
          const r = encodeURIComponent(String(args.repo ?? ""));
          const n = encodeURIComponent(String(args.issueNumber ?? ""));
          const res = await safeFetchJson(`https://api.github.com/repos/${o}/${r}/issues/${n}/comments`, {
            method: "POST",
            headers,
            body: JSON.stringify({ body: args.body }),
          });
          return JSON.stringify(res.data).slice(0, 4000);
        }
      }

      if (name.startsWith("google_") || name === "gmail_action") {
        const conn = byProvider.get("google");
        if (!conn) return notConnectedMsg("Google");
        const token = await ensureFreshGoogleToken(ctx, conn);
        const headers = {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        };

        if (name === "google_drive_action") {
          if (action === "search_files") {
            const rawQ = String(args.query ?? "").trim();
            const filter = rawQ
              ? `name contains '${rawQ.replace(/'/g, "\\'")}' and trashed = false`
              : "trashed = false";
            const q = encodeURIComponent(filter);
            const res = await safeFetchJson(
              `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,webViewLink)&pageSize=15`,
              { headers },
            );
            return JSON.stringify(res.data).slice(0, 8000);
          }
          if (action === "copy_file") {
            const fid = encodeURIComponent(String(args.fileId ?? ""));
            const res = await safeFetchJson(
              `https://www.googleapis.com/drive/v3/files/${fid}/copy?supportsAllDrives=true&fields=id,name,webViewLink`,
              {
                method: "POST",
                headers,
                body: JSON.stringify({ name: String(args.newTitle ?? "Copy") }),
              },
            );
            return JSON.stringify(res.data).slice(0, 4000);
          }
        }

        if (name === "google_docs_action") {
          if (action === "read_doc") {
            const did = encodeURIComponent(String(args.documentId ?? ""));
            const res = await safeFetchJson(`https://docs.googleapis.com/v1/documents/${did}`, { headers });
            return JSON.stringify(res.data).slice(0, 8000);
          }
          if (action === "create_doc") {
            const res = await safeFetchJson("https://docs.googleapis.com/v1/documents", {
              method: "POST",
              headers,
              body: JSON.stringify({ title: String(args.title ?? "Untitled Document") }),
            });
            return JSON.stringify(res.data).slice(0, 4000);
          }
          if (action === "replace_text") {
            const did = encodeURIComponent(String(args.documentId ?? ""));
            const reps = Array.isArray(args.replacements) ? args.replacements : [];
            const requests = reps.map((r: { find?: string; replace?: string }) => ({
              replaceAllText: {
                containsText: { text: String(r.find ?? ""), matchCase: false },
                replaceText: String(r.replace ?? ""),
              },
            }));
            const res = await safeFetchJson(`https://docs.googleapis.com/v1/documents/${did}:batchUpdate`, {
              method: "POST",
              headers,
              body: JSON.stringify({ requests }),
            });
            return JSON.stringify(res.data).slice(0, 4000);
          }
          if (action === "append_text") {
            const did = encodeURIComponent(String(args.documentId ?? ""));
            const res = await safeFetchJson(`https://docs.googleapis.com/v1/documents/${did}:batchUpdate`, {
              method: "POST",
              headers,
              body: JSON.stringify({
                requests: [{ insertText: { endOfSegmentLocation: {}, text: `\n${String(args.text ?? "")}` } }],
              }),
            });
            return JSON.stringify(res.data).slice(0, 4000);
          }
        }

        if (name === "google_sheets_action") {
          const sid = encodeURIComponent(String(args.spreadsheetId ?? ""));
          const range = encodeURIComponent(String(args.range ?? "Sheet1!A1:Z50"));
          if (action === "read_range") {
            const res = await safeFetchJson(`https://sheets.googleapis.com/v4/spreadsheets/${sid}/values/${range}`, {
              headers,
            });
            return JSON.stringify(res.data).slice(0, 8000);
          }
          if (action === "append_row") {
            const res = await safeFetchJson(
              `https://sheets.googleapis.com/v4/spreadsheets/${sid}/values/${range}:append?valueInputOption=USER_ENTERED`,
              {
                method: "POST",
                headers,
                body: JSON.stringify({ values: Array.isArray(args.values) ? args.values : [] }),
              },
            );
            return JSON.stringify(res.data).slice(0, 4000);
          }
          if (action === "update_range") {
            const res = await safeFetchJson(
              `https://sheets.googleapis.com/v4/spreadsheets/${sid}/values/${range}?valueInputOption=USER_ENTERED`,
              {
                method: "PUT",
                headers,
                body: JSON.stringify({ values: Array.isArray(args.values) ? args.values : [] }),
              },
            );
            return JSON.stringify(res.data).slice(0, 4000);
          }
        }

        if (name === "gmail_action") {
          if (action === "search_messages") {
            const q = encodeURIComponent(String(args.query ?? ""));
            const res = await safeFetchJson(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=10`,
              { headers },
            );
            return JSON.stringify(res.data).slice(0, 8000);
          }
          if (action === "read_message") {
            const mid = encodeURIComponent(String(args.messageId ?? ""));
            const res = await safeFetchJson(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${mid}?format=full`,
              { headers },
            );
            return JSON.stringify(res.data).slice(0, 8000);
          }
          if (action === "create_draft") {
            const raw = encodeMimeEmail(String(args.to ?? ""), String(args.subject ?? ""), String(args.body ?? ""));
            const res = await safeFetchJson("https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
              method: "POST",
              headers,
              body: JSON.stringify({ message: { raw } }),
            });
            return JSON.stringify(res.data).slice(0, 4000);
          }
          if (action === "send_email") {
            const raw = encodeMimeEmail(String(args.to ?? ""), String(args.subject ?? ""), String(args.body ?? ""));
            const res = await safeFetchJson("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
              method: "POST",
              headers,
              body: JSON.stringify({ raw }),
            });
            return JSON.stringify(res.data).slice(0, 4000);
          }
        }

        if (name === "google_calendar_action") {
          if (action === "list_events") {
            const params = new URLSearchParams({
              singleEvents: "true",
              orderBy: "startTime",
              maxResults: "15",
              timeMin: String(args.timeMin ?? new Date().toISOString()),
            });
            if (args.timeMax) params.set("timeMax", String(args.timeMax));
            const res = await safeFetchJson(
              `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
              { headers },
            );
            return JSON.stringify(res.data).slice(0, 8000);
          }
          if (action === "create_event") {
            const res = await safeFetchJson("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
              method: "POST",
              headers,
              body: JSON.stringify({
                summary: String(args.summary ?? "Meeting"),
                description: args.description ? String(args.description) : undefined,
                start: { dateTime: String(args.startTime ?? "") },
                end: { dateTime: String(args.endTime ?? "") },
              }),
            });
            return JSON.stringify(res.data).slice(0, 4000);
          }
        }
      }

      return JSON.stringify({ error: `Unsupported integration call: ${name}.${action}` });
    } catch (err) {
      return JSON.stringify({
        error: err instanceof Error ? err.message : "Integration request failed.",
      });
    }
  };

  return { definitions, run };
}

export function requiredProviderForSlug(slug: string): string | undefined {
  return SLUG_TO_PROVIDER[slug];
}
