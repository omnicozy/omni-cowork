import type { ToolDefinition } from "./gateway";

export type CrmFollowTab =
  | "inbox"
  | "pipeline"
  | "contacts"
  | "links"
  | "forms"
  | "broadcasts"
  | "automations"
  | "settings";

export type CrmProposalActionType =
  | "move_stage"
  | "update_contact"
  | "send_whatsapp_reply"
  | "upsert_rotator_link"
  | "create_broadcast";

export const CRM_COPILOT_TOOL_NAMES = {
  inspect: "crm_inspect",
  followScreen: "crm_follow_screen",
  createInternalNote: "crm_create_internal_note",
  proposeAction: "crm_propose_action",
} as const;

export const CRM_COPILOT_TOOL_NAMES_SET = new Set<string>(
  Object.values(CRM_COPILOT_TOOL_NAMES),
);

export const CRM_COPILOT_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: CRM_COPILOT_TOOL_NAMES.inspect,
      description:
        "Read live Omni-Growth CRM records for this workspace (contacts, inbox conversations & messages, pipeline stages, tasks, rotator links, broadcasts, or automations & runs). Always call this before referencing lead IDs or statuses you don't already see in pageContext.",
      parameters: {
        type: "object",
        properties: {
          scope: {
            type: "string",
            enum: [
              "overview",
              "contacts",
              "conversations",
              "conversation_detail",
              "pipelines",
              "tasks",
              "links",
              "broadcasts",
              "automations",
            ],
            description: "Which slice of CRM data to read.",
          },
          search: {
            type: "string",
            description: "Optional search keyword (name, phone, company, or tag).",
          },
          stageId: {
            type: "string",
            description: "Optional pipeline stage ID filter (for contacts scope).",
          },
          statusFilter: {
            type: "string",
            enum: ["all", "needs_human", "open", "closed"],
            description: "Optional conversation status filter.",
          },
          contactId: { type: "string", description: "Optional contact ID." },
          conversationId: {
            type: "string",
            description: "Optional conversation ID (required for conversation_detail).",
          },
          limit: {
            type: "number",
            description: "Optional max rows (1-30, default 15).",
          },
        },
        required: ["scope"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: CRM_COPILOT_TOOL_NAMES.followScreen,
      description:
        "Drive the user's CRM center pane in Follow-Me Mode: switch tabs (inbox, pipeline, contacts, links, forms, broadcasts, automations, settings), highlight a specific contact or conversation, apply a search filter, or drop an UNSENT draft reply into the Inbox composer / pre-fill Broadcast composer.",
      parameters: {
        type: "object",
        properties: {
          tab: {
            type: "string",
            enum: [
              "inbox",
              "pipeline",
              "contacts",
              "links",
              "forms",
              "broadcasts",
              "automations",
              "settings",
            ],
          },
          contactId: { type: "string", description: "Optional contact ID to focus/highlight." },
          conversationId: {
            type: "string",
            description: "Optional conversation ID to open inside Inbox.",
          },
          search: { type: "string", description: "Optional search filter to apply on the tab." },
          highlightLabel: {
            type: "string",
            description: "Short human-readable label of what you highlighted on screen.",
          },
          draftReply: {
            type: "string",
            description: "Optional unsent reply text to place in the Inbox composer box.",
          },
          broadcastDraft: {
            type: "object",
            description: "Optional Broadcast composer prefill when switching to broadcasts tab.",
            properties: {
              name: { type: "string" },
              targetStageId: { type: "string" },
              targetTag: { type: "string" },
              messageTemplate: { type: "string" },
              followUpSteps: {
                type: "array",
                description: "Optional timed follow-up sequence steps if customer does not reply.",
                items: {
                  type: "object",
                  properties: {
                    delayHours: { type: "number" },
                    messageTemplate: { type: "string" },
                  },
                  required: ["delayHours", "messageTemplate"],
                },
              },
            },
          },
          rotatorDesignDraft: {
            type: "object",
            description:
              "Optional live Talk-to-Design preview update when switching to links tab. Supports custom HTML+CSS (no <script> tags; use data-wa-action='open'|'close'|'chat' on clickable elements).",
            properties: {
              useCustomCode: { type: "boolean" },
              customBubbleHtml: { type: "string" },
              customHtml: { type: "string" },
              customCss: { type: "string" },
              embedStyle: { type: "string", enum: ["floating_bubble", "inline_card"] },
              position: { type: "string", enum: ["bottom_right", "bottom_left"] },
              brandName: { type: "string" },
              greetingTitle: { type: "string" },
              greetingMessage: { type: "string" },
              ctaLabel: { type: "string" },
              accentColor: { type: "string" },
              surfaceTone: { type: "string", enum: ["light", "dark", "warm"] },
            },
          },
          stepSummary: {
            type: "string",
            description: "Short 4-10 word action feed description (e.g. 'Opened Budi in Inbox with reply draft').",
          },
        },
        required: ["tab"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: CRM_COPILOT_TOOL_NAMES.createInternalNote,
      description:
        "Safely add an internal team Whisper note on a conversation OR create a CRM Follow-up Task for a contact. Executes immediately (internal team only, never sent to customers).",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["whisper", "task"] },
          conversationId: {
            type: "string",
            description: "Required when kind is 'whisper'.",
          },
          contactId: {
            type: "string",
            description: "Optional contact ID for kind 'task'.",
          },
          title: {
            type: "string",
            description: "Task title when kind is 'task'.",
          },
          body: {
            type: "string",
            description: "Whisper note content or task description.",
          },
          dueAt: {
            type: "string",
            description: "Optional ISO date or YYYY-MM-DD due date for task.",
          },
        },
        required: ["kind", "body"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: CRM_COPILOT_TOOL_NAMES.proposeAction,
      description:
        "Stage a state-changing or customer-facing CRM action for 1-click human Approve in the chat bubble (moving Pipeline stage, updating contact info/tags/dealValue, sending a WhatsApp reply, creating or updating a Rotator Link & its widgetDesign, or creating a Broadcast draft). NEVER bypasses human approval.",
      parameters: {
        type: "object",
        properties: {
          actionType: {
            type: "string",
            enum: [
              "move_stage",
              "update_contact",
              "send_whatsapp_reply",
              "upsert_rotator_link",
              "create_broadcast",
            ],
          },
          title: {
            type: "string",
            description: "Short action title shown on the Approve card (max 90 chars).",
          },
          summary: {
            type: "string",
            description: "Plain-English summary of what happens when Approved (max 240 chars).",
          },
          contactId: { type: "string" },
          conversationId: { type: "string" },
          stageId: { type: "string" },
          pipelineId: { type: "string" },
          dealValue: { type: "number" },
          currency: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
          notes: { type: "string" },
          message: {
            type: "string",
            description: "Customer WhatsApp reply text (for send_whatsapp_reply).",
          },
          rotatorId: {
            type: "string",
            description:
              "Optional existing rotator link ID to update (omit when creating a new rotator link).",
          },
          rotatorName: { type: "string" },
          rotatorSlug: { type: "string" },
          rotatorMode: { type: "string", enum: ["round_robin", "random", "sequential"] },
          widgetDesign: {
            type: "object",
            description:
              "Optional WhatsApp widget design configuration for Talk-to-Design.",
            properties: {
              embedStyle: { type: "string", enum: ["floating_bubble", "inline_card"] },
              position: { type: "string", enum: ["bottom_right", "bottom_left"] },
              avatarType: { type: "string", enum: ["preset", "upload"] },
              avatarPreset: {
                type: "string",
                enum: ["concierge", "whatsapp", "headset", "sparkles"],
              },
              brandName: { type: "string" },
              greetingTitle: { type: "string" },
              greetingMessage: { type: "string" },
              ctaLabel: { type: "string" },
              accentColor: {
                type: "string",
                description: "6-digit hex color (e.g. #10b981)",
              },
              surfaceTone: { type: "string", enum: ["light", "dark", "warm"] },
              showOnlineDot: { type: "boolean" },
              showOperatorAvatars: { type: "boolean" },
              designNotes: { type: "string" },
              useCustomCode: { type: "boolean" },
              customBubbleHtml: {
                type: "string",
                description: "Custom HTML/SVG for the collapsed floating bubble (no <script>; use data-wa-action='open').",
              },
              customHtml: {
                type: "string",
                description: "Custom HTML/SVG for the expanded widget card (no <script>; use data-wa-action='close' and data-wa-action='chat').",
              },
              customCss: {
                type: "string",
                description: "Custom CSS including @keyframes animations for the widget.",
              },
            },
          },
          operators: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                phone: { type: "string" },
              },
              required: ["name", "phone"],
            },
          },
          broadcastName: { type: "string" },
          broadcastTemplate: { type: "string" },
          targetStageId: { type: "string" },
          targetTag: { type: "string" },
        },
        required: ["actionType", "title", "summary"],
      },
    },
  },
];

export function wrapUntrustedCrmText(raw: string): string {
  const cleaned = raw.replace(/<\/?untrusted_customer_message>/gi, "");
  return `<untrusted_customer_message>${cleaned}</untrusted_customer_message>`;
}

const VALID_TABS = new Set<CrmFollowTab>([
  "inbox",
  "pipeline",
  "contacts",
  "links",
  "forms",
  "broadcasts",
  "automations",
  "settings",
]);

export function parseFollowTab(raw: unknown): CrmFollowTab | null {
  if (typeof raw !== "string") return null;
  return VALID_TABS.has(raw as CrmFollowTab) ? (raw as CrmFollowTab) : null;
}

const VALID_PROPOSAL_TYPES = new Set<CrmProposalActionType>([
  "move_stage",
  "update_contact",
  "send_whatsapp_reply",
  "upsert_rotator_link",
  "create_broadcast",
]);

export function parseProposalActionType(raw: unknown): CrmProposalActionType | null {
  if (typeof raw !== "string") return null;
  return VALID_PROPOSAL_TYPES.has(raw as CrmProposalActionType)
    ? (raw as CrmProposalActionType)
    : null;
}
